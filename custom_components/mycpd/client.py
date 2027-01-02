"""myCPD client. The query texts come from the maintainer's store as a
"query pack", kept in memory for up to a week and checked before use
(pack.py). The store is told nothing about the user for that. Only the blank
official forms need proof of a RACGP login: see template(). Ported from the
Cloudflare helper."""
from __future__ import annotations

import asyncio
import datetime as dt
import re
import time
from typing import Any
from urllib.parse import quote, unquote

import aiohttp

from .auth import SignInError, find_client_id, sign_in
from .const import BLOCKED, MAX_BYTES, NEW_FORM, NOTES_MAX, STORE_URL, UA, is_new_form
from .pack import pack_problem

BNE = dt.timezone(dt.timedelta(hours=10))
PACK_TTL = 7 * 24 * 3600
CID_TTL = 7 * 24 * 3600


class StoreError(Exception):
    """The query store couldn't be used."""


# saveQuickLogActivity answers with a temporary key ("23-50#completed#<uuid>#self_recorded")
# that myCPD can't open; the real key shows in the activity list a few seconds later.
# For a moment the list can show the temporary key itself, so it never counts.
PROVISIONAL_KEY_ERROR = ("That's a temporary key from quick_log and myCPD hasn't shown the entry's real key yet. "
                         "Call mycpd.list_activities and use the key shown there.")
KEY_WAIT = 2.0  # seconds between list checks; 6 checks is about 10 s


def is_provisional_key(key: str | None) -> bool:
    return str(key or "").endswith("#self_recorded")


def find_new_key(acts: list[dict], date: str, title: str, before: set[str] | list[str]) -> str | None:
    old = set(before)
    return next((x["key"] for x in acts if x["key"] not in old and not is_provisional_key(x["key"])
                 and x["date"] == date and x["title"] == title), None)


def today() -> str:
    return dt.datetime.now(BNE).date().isoformat()


def today_in_words() -> str:
    """Today in Brisbane with its weekday, for AIs that don't know the date."""
    return f"{dt.datetime.now(BNE):%Y-%m-%d (%A, Brisbane)}"


def to_mycpd(day: str) -> str:
    d = dt.date.fromisoformat(day)
    return (dt.datetime.combine(d, dt.time(), tzinfo=dt.timezone.utc) - dt.timedelta(hours=10)).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def from_mycpd(value: str | None) -> str:
    if not value:
        return ""
    try:
        t = dt.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if t.tzinfo is None:
            t = t.replace(tzinfo=dt.timezone.utc)
        return t.astimezone(BNE).date().isoformat()
    except ValueError:
        return str(value)[:10]


def can_save_new_form(pack: dict) -> bool:
    """Whether the store's requests can carry the 2027 form's title, type and declaration."""
    q = pack["queries"]
    return (bool(re.search(r"\$activitydetails\b", q["saveQuickLog"]) and re.search(r"\$agreedToDeclaration\b", q["saveQuickLog"]))
            and all(re.search(r"\bactivity_details\b", q[n]) for n in ("activityByKey", "listActivities")))


def _titles(a: dict) -> dict:
    """An entry's title. On the 2027 form it has a field of its own, and what was the title is the activity type."""
    if is_new_form(from_mycpd(a.get("date"))) and (a.get("activity_details") or "").strip():
        return {"title": a["activity_details"], "activity_type": a.get("title")}
    return {"title": a.get("title")}


def _activity(a: dict) -> dict:
    return {
        "key": a.get("activitykey"), "date": from_mycpd(a.get("date")), **_titles(a), "hours": a.get("hours"),
        "types": {t["type"]: t["hours"] for t in (a.get("cpd_types") or [])},
        "kind": a.get("history_record_type") or a.get("activity_type"), "provider": a.get("provider_name"),
    }


class MyCpd:
    """One account. Signs in when needed and keeps the token for its hour."""

    def __init__(self, http: aiohttp.ClientSession, username: str, password: str, cache: dict):
        self.http = http
        self.username = username
        self.password = password
        self.cache = cache  # shared dict: pack, client id, session
        self.pass_store: Any = None  # Home Assistant storage for the forms pass
        self._lock = asyncio.Lock()

    # ---------- sign-in and pack ----------

    async def client_id(self, refresh: bool = False) -> str:
        c = self.cache.get("client_id")
        if c and not refresh and c[1] > time.time():
            return c[0]
        cid = await find_client_id(self.http)
        self.cache["client_id"] = (cid, time.time() + CID_TTL)
        return cid

    async def session(self) -> dict:
        async with self._lock:
            s = self.cache.get("session")
            if s and s["expires_at"] - 60 > time.time():
                return s
            if self.cache.get(BLOCKED):
                raise SignInError(self.cache[BLOCKED], rejected=True)
            from_cache = bool(self.cache.get("client_id"))
            cid = await self.client_id()
            try:
                s = await sign_in(self.username, self.password, cid)
            except SignInError as e:
                if e.rejected:  # trying it again could lock the account
                    self.cache[BLOCKED] = str(e)
                # A stale cached client ID shows up as a failed last step: forget it. Never retried here.
                if from_cache and ("last step" in str(e) or "didn't complete" in str(e)):
                    self.cache.pop("client_id", None)
                raise
            self.cache["session"] = s
            return s

    @property
    def member(self) -> str | None:
        s = self.cache.get("session")
        return s["member_id"] if s else None

    async def pack(self) -> dict:
        p = self.cache.get("pack")
        if p and p[1] > time.time():
            return p[0]
        try:
            async with self.http.get(STORE_URL + "/v1/pack") as r:
                if r.status != 200:
                    raise StoreError(f"The CPD helper's query store refused this request ({r.status}). Tell Duncan.")
                pack = await r.json(content_type=None)
        except aiohttp.ClientError as e:
            raise StoreError("The CPD helper's query store can't be reached. Try again later.") from e
        except ValueError:
            pack = None
        problem = pack_problem(pack)
        if problem:
            raise StoreError(f"The CPD helper's query store sent something unexpected ({problem}), so nothing was sent to RACGP. Tell Duncan.")
        self.cache["pack"] = (pack, time.time() + (PACK_TTL if can_save_new_form(pack) else 3600))
        return pack

    async def saves_new_form(self) -> bool:
        return can_save_new_form(await self.pack())

    async def _raw(self, query: str, variables: dict) -> dict:
        s = await self.session()
        pack = await self.pack()
        op = re.search(r"(?:query|mutation)\s+(\w+)", query)
        async with self.http.post(pack["graphql_url"], json={
            "operationName": op.group(1) if op else None, "query": query,
            "variables": {"memberid": s["member_id"], **variables},
        }, headers={"Authorization": "Bearer " + s["access_token"], "Accept": "application/json", "User-Agent": UA}) as r:
            body = await r.json(content_type=None) if r.status != 204 else {}
            if r.status != 200 or (body or {}).get("errors"):
                msg = "; ".join(e.get("message", "") for e in (body or {}).get("errors") or []) or f"HTTP {r.status}"
                raise RuntimeError(f"myCPD said: {msg[:300]}")
        return body.get("data") or {}

    async def _gql(self, name: str, variables: dict) -> dict:
        return await self._raw((await self.pack())["queries"][name], variables)

    # ---------- reading ----------

    async def list(self, year: int) -> list[dict]:
        items, token = [], None
        for _ in range(10):
            page = (await self._gql("listActivities", {"cycleName": str(year), "nextToken": token})).get("getMemberActivities") or {}
            items += page.get("items") or []
            token = page.get("nextToken")
            if not token:
                break
        return sorted((_activity(a) for a in items), key=lambda a: a["date"], reverse=True)

    async def resolve_key(self, key: str) -> str:
        """A temporary quick_log key becomes the entry's real key where it can be found."""
        if not is_provisional_key(key):
            return key
        p = (self.cache.get("pending_keys") or {}).get(key)
        if not p:
            return key
        if not p.get("real"):
            p["real"] = await self.real_key(p["date"], p["title"], set(p["before"]))
        return p["real"] or key

    def remember_pending(self, key: str, date: str, title: str, before: set[str]) -> None:
        self.cache.setdefault("pending_keys", {})[key] = {"date": date, "title": title, "before": sorted(before)}

    async def get(self, key: str) -> dict | None:
        k = await self.resolve_key(key)
        try:
            a = (await self._gql("activityByKey", {"activitykey": k})).get("getMemberActivityByKey")
        except RuntimeError as e:
            if is_provisional_key(k):
                raise RuntimeError(PROVISIONAL_KEY_ERROR) from e
            if "is not found" in str(e):  # "Activity for (member number with key ...) is not found"
                return None
            raise
        if not a and is_provisional_key(k):
            raise RuntimeError(PROVISIONAL_KEY_ERROR)
        if not a:
            return None
        out = _activity(a)
        out.update(kind="QUICK_LOG", raw_date=a.get("date"), notes=a.get("description") or "",
                   program_levels=a.get("program_levels") or [],
                   **({"declaration_agreed": bool(a.get("agreedtoDeclaration"))} if is_new_form(out["date"]) else {}),
                   attachments=[{k: x.get(k) for k in ("attachment_name", "attachment_type", "retrieval_key")} for x in a.get("attachments") or []])
        return out

    async def details(self, keys: list[str], max_single: int = 25) -> dict[str, Any]:
        out: dict[str, Any] = {}
        q = (await self.pack())["queries"]["activityByKey"]
        m = re.search(r"(\w+)\(memberid: \$memberid, activitykey: \$activitykey\)\s*(\{[\s\S]*\})\s*\}\s*$", q)
        if m:
            try:
                for i in range(0, len(keys), 20):
                    chunk = keys[i:i + 20]
                    body = "\n".join(f"a{j}: {m.group(1)}(memberid: $memberid, activitykey: $k{j}) {m.group(2)}" for j in range(len(chunk)))
                    sig = ", ".join(f"$k{j}: String" for j in range(len(chunk)))
                    data = await self._raw(f"query batchActivities($memberid: String, {sig}) {{\n{body}\n}}", {f"k{j}": k for j, k in enumerate(chunk)})
                    for j, k in enumerate(chunk):
                        out[k] = data.get(f"a{j}")
                return out
            except (RuntimeError, aiohttp.ClientError, TimeoutError):
                pass
        # One entry that can't be read is left out of the answer; the others still count.
        for k in [x for x in keys if x not in out][:max_single]:
            try:
                out[k] = (await self._gql("activityByKey", {"activitykey": k})).get("getMemberActivityByKey")
            except (RuntimeError, aiohttp.ClientError, TimeoutError):
                pass
        return out

    async def _new_forms_pass(self) -> str | None:
        """Swap one proof of a RACGP login for the store's forms pass. This is the
        only request that shows the store the RACGP access token, which carries
        the user's name and member number. The pass is the same for everyone."""
        s = await self.session()
        async with self.http.post(STORE_URL + "/v1/forms-pass", headers={"Authorization": "Bearer " + s["access_token"]},
                                  timeout=aiohttp.ClientTimeout(total=60)) as r:
            if r.status != 200:
                return None
            p = (await r.json(content_type=None) or {}).get("pass")
        if not isinstance(p, str) or not re.fullmatch(r"[\w-]{8,200}", p):
            return None
        if self.pass_store:
            await self.pass_store.async_save({"pass": p})
        self.cache["forms_pass"] = p
        return p

    async def template(self, form_id: str, year: int) -> bytes | None:
        """The maintainer's blank copy of an official form, or None if the store hasn't got it."""
        try:
            saved = self.cache.get("forms_pass")
            if not saved and self.pass_store:
                saved = ((await self.pass_store.async_load()) or {}).get("pass")
            # A saved pass is used first; a new one is asked for only if there's none or the store has withdrawn it.
            for p in ([saved] if saved else []) + [None]:
                p = p or await self._new_forms_pass()
                if not p:
                    return None
                async with self.http.get(f"{STORE_URL}/v1/templates/{form_id}/{year}", headers={"Authorization": "Bearer " + p},
                                         timeout=aiohttp.ClientTimeout(total=60)) as r:
                    if r.status == 401:
                        continue
                    if r.status != 200:
                        return None
                    data = await r.read()
                    return data if len(data) <= 10 * 1024 * 1024 else None
        except (aiohttp.ClientError, TimeoutError, ValueError):
            pass
        return None

    async def requirements(self, year: int) -> dict:
        return (await self._gql("requirements", {"date": f"{year}-01-01"})).get("getRequirementsSummary") or {}

    async def pdp(self, year: int) -> dict | None:
        return (await self._gql("pdp", {"pdp_year": str(year)})).get("getPdpDetails")

    async def statement(self, as_at: str) -> tuple[str, bytes]:
        st = (await self._gql("statement", {"asAtDate": as_at})).get("getCpdStatement") or {}
        if not st.get("url"):
            raise RuntimeError("myCPD returned no statement for that date.")
        async with self.http.get(st["url"], headers={"User-Agent": UA}) as r:
            if r.status != 200:
                raise RuntimeError(f"Downloading the statement failed (HTTP {r.status}).")
            return st.get("attachment_name") or "myCPD statement.pdf", await r.read()

    # ---------- writing ----------

    async def upload(self, files: list[tuple[str, str, bytes]]) -> list[dict]:
        if not files:
            return []
        for name, _, data in files:
            if len(data) > MAX_BYTES:
                raise RuntimeError(f"{name} is over 15 MB.")
        pack = await self.pack()
        wanted = [{"attachment_name": quote(name), "attachment_type": pack["attachment_type"]} for name, _, _ in files]
        urls = (await self._gql("uploadUrls", {"attachments": wanted})).get("getGeneratedUrlToUploadMemberAttachments") or []
        if len(urls) != len(files):
            raise RuntimeError("myCPD didn't give upload addresses for every file.")
        out = []
        for (name, ctype, data), u in zip(files, urls):
            async with self.http.put(u["url"], data=data, headers={"x-ms-blob-type": "BlockBlob", "Content-Type": ctype or "application/octet-stream", "User-Agent": UA}) as r:
                if r.status not in (200, 201):
                    raise RuntimeError(f"Uploading {name} failed (HTTP {r.status}).")
            out.append({k: u.get(k) for k in ("attachment_name", "attachment_type", "retrieval_key")})
        return out

    async def save(self, f: dict, key: str | None, attachments: list, raw_date: str | None = None) -> dict:
        is_new = is_new_form(f["date"])
        if is_new and not await self.saves_new_form():  # every save goes through here
            raise RuntimeError(NEW_FORM)
        cpd_types = [{"type": t, "hours": f[h]} for t, h in (("MO", "mo_hours"), ("RP", "rp_hours"), ("EA", "ea_hours")) if f[h] > 0]
        res = (await self._gql("saveQuickLog", {
            "activitykey": key, "hours": f["ea_hours"] + f["rp_hours"] + f["mo_hours"],
            "date": raw_date or to_mycpd(f["date"]), "title": (f.get("activity_type") or f["title"]) if is_new else f["title"], "cpd_types": cpd_types,
            **({"activitydetails": f["title"], "agreedToDeclaration": f.get("declaration_agreed") is True} if is_new else {}),
            "program_levels": f["program_levels"], "description": (f["notes"] or "")[:NOTES_MAX], "attachments": attachments,
        })).get("saveQuickLogActivity") or {}
        return {"key": res.get("activitykey") or key, "title": f["title"] if is_new else res.get("title") or f["title"]}

    async def real_key(self, date: str, title: str, before: set[str]) -> str | None:
        """The save answers with a temporary key; find the real one in the list (about 10 s)."""
        for i in range(6):
            try:
                acts = await self.list(int(date[:4]))
            except SignInError:  # never retried
                raise
            except Exception:  # noqa: BLE001  tried again like a list without the entry: by now it is saved
                acts = []
            hit = find_new_key(acts, date, title, before)
            if hit:
                return hit
            if i < 5:
                await asyncio.sleep(KEY_WAIT)
        return None

    async def remove(self, key: str) -> None:
        await self._gql("deleteQuickLog", {"activitykey": key})

    async def save_pdp(self, year: int, details: dict) -> dict:
        return (await self._gql("savePdp", {"pdp_year": str(year), "pdp_details": details})).get("savePdpDetails") or {}


def fields_of(cur: dict) -> dict:
    return {"title": cur["title"], "date": cur["date"], "ea_hours": cur["types"].get("EA", 0), "rp_hours": cur["types"].get("RP", 0),
            "mo_hours": cur["types"].get("MO", 0), "program_levels": cur["program_levels"], "notes": cur["notes"],
            **({"activity_type": cur.get("activity_type") or cur["title"], "declaration_agreed": cur.get("declaration_agreed")} if is_new_form(cur["date"]) else {})}


def attachment_names(cur: dict) -> list[str]:
    return [unquote(x.get("attachment_name") or "") for x in cur.get("attachments") or []]
