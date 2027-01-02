"""Home Assistant actions, mirroring the Cloudflare helper's tools. Every
action can hand its answer back (return_response), which is how an AI
assistant reads the result. Write actions are only to be called after the
user said yes to a draft; the rules text (mycpd.get_rules) says so."""
from __future__ import annotations

import base64
import binascii
import calendar
import csv
import io
import json
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Awaitable, Callable
from urllib.parse import quote, unquote

import voluptuous as vol
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .auth import SignInError
from .client import StoreError, attachment_names, fields_of, is_provisional_key, today, today_in_words
from . import bodies, forms
from .const import (
    DECLARATION, DECLARATION_LINE, DECLARATION_NEEDED, EVIDENCE_NEEDED, TYPE_NEEDED,
    ACASM, BLOCKED, COLLEGES, CONF_ACASM, CONF_COLLEGES, CONF_EMPLOYER, CONF_IAM, CONF_ROLE, CONF_SUBMIT_EMAIL, DOMAIN, EMPLOYERS, FOLDER, MAX_ATTACHMENTS, MAX_BYTES, PLRS,
    RETURN_CONTENT_MAX, ROLES, VERSION,
)
from .logbook import acasm_csv, acasm_pdf, ahs_pdf, college_csv, college_pdf, iam_pdf, totals_of
from .pdf import text_pdf, word_count
from .web import check_file, links, page_script
from .rules import (
    year_end_guide, COLLEGE_DATA, college_likelihood, has_college, set_college, split_flags,
    ACASM_REGISTRAR_NOTE, AVMO_PATTERNS as P, EMAIL_HINTS, OPTIONAL_NOTE, is_vague_title, RULE_TEXT, RULES_VERSION, acasm_minimums, aviation_likelihood, in_acasm, check_draft, has_avmo, is_aviation, is_optional_requirement,
    ACASM_FORMS, ACASM_LOG, form_values, is_real_date, sort_log, normalise_title, quick_log_link, NEW_FORM, NEW_FORM_NEXT, is_new_form, rules_for, with_avmo, without_avmo,
)

UPSTREAM = "dmacwalter/mycpd-helper"
TYPES = {"pdf": "application/pdf", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "heic": "image/heic",
         "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "doc": "application/msword"}

ENTRY = vol.Optional("config_entry_id")
YEAR = vol.Optional("year")
def _as_list(v: Any) -> list:
    """A list, or one written as text such as iam, serco_ahs or ['iam']."""
    return [x for x in (w.strip().strip("'\"") for w in v.strip().strip("[]").split(",")) if x] if isinstance(v, str) else cv.ensure_list(v)


def _plr(v: Any) -> Any:
    return v.strip().upper() if isinstance(v, str) else v


HOURS = vol.All(vol.Coerce(float), vol.Range(min=0, max=100))
DRAFT = {
    vol.Required("title"): cv.string, vol.Required("date"): cv.string, vol.Optional("activity_type"): cv.string,
    vol.Optional("ea_hours", default=0): HOURS, vol.Optional("rp_hours", default=0): HOURS, vol.Optional("mo_hours", default=0): HOURS,
    vol.Optional("program_levels", default=[]): vol.All(_as_list, [vol.All(_plr, vol.In(PLRS))]),
    vol.Optional("notes", default=""): cv.string,
}

DECLARED = {vol.Optional("declaration_agreed"): cv.boolean}


def _year(call: ServiceCall) -> int:
    return int(call.data.get("year") or today()[:4])


def _forms_year(call: ServiceCall) -> int:
    """The year to make forms for when it's left out: last year's until the end of April."""
    now = today()
    return int(call.data.get("year") or int(now[:4]) - (int(now[5:7]) <= 4))


def _draft(d: dict) -> dict:
    return {"title": str(d.get("title", "")).strip(), "date": str(d.get("date") or today()),
            "ea_hours": float(d.get("ea_hours") or 0), "rp_hours": float(d.get("rp_hours") or 0), "mo_hours": float(d.get("mo_hours") or 0),
            "program_levels": list(d.get("program_levels") or []), "notes": str(d.get("notes") or ""),
            **({"activity_type": str(d["activity_type"]).strip()} if d.get("activity_type") else {})}


def _num(v: float) -> float | int:
    return int(v) if float(v).is_integer() else v


# ---------- context ----------

class Ctx:
    def __init__(self, hass: HomeAssistant, call: ServiceCall):
        entries = [e for e in hass.config_entries.async_entries(DOMAIN) if e.state is ConfigEntryState.LOADED]
        want = call.data.get("config_entry_id")
        if want:
            entries = [e for e in entries if e.entry_id == want]
        if not entries:
            raise ServiceValidationError("The myCPD helper isn't set up (or that entry isn't loaded). Add it under Settings, Devices & services.")
        if len(entries) > 1 and not want:
            raise ServiceValidationError("More than one myCPD account is set up; give config_entry_id.")
        self.hass, self.entry = hass, entries[0]
        self.data = self.entry.runtime_data
        self.m = self.data.client
        self.used_files: list[Path] = []

    @property
    def role(self) -> str:
        return self.entry.options.get(CONF_ROLE, "MO")

    @property
    def acasm(self) -> str:
        return self.entry.options.get(CONF_ACASM, "none")

    @property
    def iam(self) -> bool:
        """Submits to IAM: anyone with an aviation credential unless they said otherwise."""
        return bool(self.entry.options.get(CONF_IAM, is_aviation(self.role)))

    @property
    def employer(self) -> str:
        return self.entry.options.get(CONF_EMPLOYER, "none")

    @property
    def colleges(self) -> list[str]:
        return [x for x in COLLEGES if x in (self.entry.options.get(CONF_COLLEGES) or [])]

    def profile(self) -> dict:
        return {"role": self.role, "iam": self.iam, "employer_submission": self.employer, "acasm": self.acasm, **({"colleges": self.colleges} if self.colleges else {}),
                **({"submission_email": self.entry.options[CONF_SUBMIT_EMAIL]} if self.entry.options.get(CONF_SUBMIT_EMAIL) else {})}

    async def settings(self) -> dict:
        return (await self.data.settings.async_load()) or {}

    async def save_settings(self, st: dict) -> None:
        await self.data.settings.async_save(st)

    async def rules_of(self, body: str, year: int) -> dict:
        return bodies.resolve(body, year, self.role, self.acasm, (await self.settings()).get("requirements"))

    async def declared(self, date: str) -> bool:
        """Whether they've already agreed to myCPD's declaration, shown as a line, for an entry from that year."""
        return date[:4] in ((await self.settings()).get("declaration_years") or [])

    async def remember_declared(self, date: str) -> None:
        """Runs after a save, so it must never raise."""
        try:
            st = await self.settings()
            years = st.get("declaration_years") or []
            if date[:4] not in years:
                await self.save_settings({**st, "declaration_years": [*years, date[:4]]})
        except Exception:  # noqa: BLE001
            pass

    async def tags(self) -> set[str]:
        return set((await self.data.tags.async_load()) or [])

    async def save_tags(self, tags: set[str]) -> None:
        await self.data.tags.async_save(sorted(tags))

    async def college_tags(self, college: str) -> set[str]:
        return set(((await self.settings()).get("college_tags") or {}).get(college) or [])

    async def save_college_tags(self, college: str, tags: set[str]) -> None:
        st = await self.settings()
        await self.save_settings({**st, "college_tags": {**(st.get("college_tags") or {}), college: sorted(tags)}})

    def out_dir(self) -> Path:
        media = self.hass.config.media_dirs.get("local")
        return Path(media) / FOLDER if media else Path(self.hass.config.path(FOLDER, "files"))

    async def write_out(self, name: str, data: bytes, return_content: bool = False) -> dict:
        folder = self.out_dir()
        path = folder / re.sub(r'[\\/:*?"<>|]', "_", name)

        def write() -> None:
            folder.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        await self.hass.async_add_executor_job(write)
        in_media = self.hass.config.media_dirs.get("local") and str(path).startswith(str(self.hass.config.media_dirs["local"]))
        out: dict = {"file": str(path), "find_it": f"Home Assistant: Media, My media, {FOLDER}, {path.name}" if in_media else f"config folder: {FOLDER}/files/{path.name}"}
        lk = links(self.hass)
        base, problem = lk.base_url()
        if base:
            out["download"] = f"{base}/api/{DOMAIN}/file/{lk.new_download(path)}/{quote(path.name)}"
            out["download_expires"] = "in 1 hour"
        if problem:
            out["download_note"] = problem
        if return_content:
            if len(data) <= RETURN_CONTENT_MAX:
                out["content_base64"] = base64.b64encode(data).decode()
            else:
                out["content_note"] = f"{len(data) // 1024} KB is over the {RETURN_CONTENT_MAX // 1048576} MB limit for returning the file itself; use the download link."
        return out

    def evidence_roots(self) -> list[Path]:
        roots = [Path(self.hass.config.path(FOLDER, "evidence"))]
        roots += [Path(p) for p in self.hass.config.media_dirs.values()]
        roots += [Path(p) / FOLDER for p in self.hass.config.media_dirs.values()]
        return roots


PAUSED = " Sign-in is paused so the account isn't locked: fix the password under Settings, Devices & services, myCPD helper."


def _guard(fn: Callable[[Ctx, ServiceCall], Awaitable[dict]], aviation: bool | str = False):
    async def handler(call: ServiceCall) -> ServiceResponse:
        c = Ctx(call.hass, call)
        if aviation == "acasm" and not in_acasm(c.acasm):
            res: dict = {"note": "This is for ACAsM (Australasian College of Aerospace Medicine) members and registrars, and no ACAsM standing is saved. For CPD hours or what's left to do, call mycpd.progress now instead; don't ask about ACAsM. Only if the user asked about ACAsM, ask their ACAsM standing (registrar, associate or fellow) and call mycpd.set_role with acasm first."}
        elif aviation is True and not is_aviation(c.role):
            res = {"note": "This is for aviation medical officers. The role is MO. For CPD hours or what's left to do, call mycpd.progress instead. If they hold an aviation credential, call mycpd.set_role first."}
        elif aviation == "college" and call.data["college"] not in c.colleges:
            res = {"note": f"This is for members of a college for {COLLEGE_DATA[call.data['college']]['covers']}, and the profile doesn't list one. For CPD hours or what's left to do, call mycpd.progress instead. Only if the user says they're a member, call mycpd.set_role with colleges first."}
        else:
            if c.data.cache.get(BLOCKED) and fn is not version:  # version reports it instead
                c.entry.async_start_reauth(call.hass)  # does nothing if already asked
                raise HomeAssistantError(c.data.cache[BLOCKED] + PAUSED)
            try:
                res = await fn(c, call)
            except SignInError as e:
                msg = str(e)
                if e.rejected:
                    c.data.cache[BLOCKED] = msg
                    c.entry.async_start_reauth(call.hass)
                call.hass.bus.async_fire(f"{DOMAIN}_result", {"state": "error", "stage": call.service, "error": msg[:500]})
                raise HomeAssistantError(msg) from e
            except StoreError as e:
                raise HomeAssistantError(str(e)) from e
            except RuntimeError as e:
                call.hass.bus.async_fire(f"{DOMAIN}_result", {"state": "error", "stage": call.service, "error": str(e)[:500]})
                raise HomeAssistantError(str(e)) from e
        return res if call.return_response else None
    return handler


# ---------- rules and profile ----------

async def get_rules(c: Ctx, call: ServiceCall) -> dict:
    return {"today": today_in_words(), "version": RULES_VERSION, "role": c.role, "acasm": c.acasm, "colleges": c.colleges, "rules": rules_for(c.role, c.acasm, c.colleges)}


async def set_role(c: Ctx, call: ServiceCall) -> dict:
    """The submitter profile: role, IAM, employer submission, ACAsM standing, employer's address."""
    old_role, old_acasm = c.role, c.acasm
    role, acasm = call.data.get("role", old_role), call.data.get("acasm", old_acasm)
    opts = {**c.entry.options, CONF_ROLE: role, CONF_ACASM: acasm}
    if "iam" in call.data:
        opts[CONF_IAM] = call.data["iam"]
    if "employer_submission" in call.data:
        opts[CONF_EMPLOYER] = call.data["employer_submission"]
    if "submission_email" in call.data:
        opts[CONF_SUBMIT_EMAIL] = call.data["submission_email"].strip()
    had = c.colleges
    if "colleges" in call.data:
        opts[CONF_COLLEGES] = call.data["colleges"]
    c.hass.config_entries.async_update_entry(c.entry, options=opts)
    added = ([RULE_TEXT["avmo"]] if is_aviation(role) and not is_aviation(old_role) else []) + ([RULE_TEXT["acasm"]] if in_acasm(acasm) and not in_acasm(old_acasm) else []) + ([RULE_TEXT["colleges"]] if c.colleges and not had else [])
    return {"saved": c.profile(), "year_end_sets": _sets_for(c), **({"rules_added": "\n\n".join(added)} if added else {}),
            "note": "Saved. Follow the rules, plus any added here, from now on."}


def _sets_for(c: Ctx) -> list[str]:
    """The official year-end sets this profile makes. Generic only when asked."""
    return (["iam"] if c.iam else []) + (["serco_ahs"] if c.employer == "serco_ahs" else [])


async def set_requirements(c: Ctx, call: ServiceCall) -> dict:
    """The user's own requirements for a body and year: what they uploaded (wins), or their override."""
    d = call.data
    body, y, layer = d["body"], int(d["year"]), d.get("kind", "uploaded")
    st = await c.settings()
    req = st.setdefault("requirements", {})
    slot = req.setdefault(f"{body}/{y}", {})
    if d.get("clear"):
        slot.pop(layer, None)
    else:
        val: dict = {"source": d.get("source") or ""}
        if d.get("minimums"):
            mins = {k: float(v) for k, v in d["minimums"].items() if k in ("total", "EA", "RP", "MO", "RP_MO")}
            if not mins:
                raise ServiceValidationError("minimums takes total, EA, RP, MO and RP_MO (hours).")
            val["minimums_all"] = mins
        for k in bodies.FIELDS:
            if k in d:
                val[k] = d[k]
        if layer == "uploaded" and not val["source"]:
            raise ServiceValidationError("Say which document these come from (source), e.g. the directive's name and date.")
        slot[layer] = val
    if not slot:
        req.pop(f"{body}/{y}", None)
    await c.save_settings(st)
    return {"saved": not d.get("clear"), "now_in_use": await c.rules_of(body, y)}


async def acasm_reference(c: Ctx, call: ServiceCall) -> dict:
    return {"section": call.data["section"], "text": RULE_TEXT["acasm_reference"][call.data["section"]]}


async def version(c: Ctx, call: ServiceCall) -> dict:
    latest, problem = None, "GitHub couldn't be reached"
    try:
        async with async_get_clientsession(c.hass).get(f"https://api.github.com/repos/{UPSTREAM}/releases/latest",
                                                      headers={"Accept": "application/vnd.github+json"}) as r:
            problem = f"GitHub's API answered HTTP {r.status}"
            if r.status == 200:
                m = re.fullmatch(r"v?(\d+(?:\.\d+)+)", str((await r.json()).get("tag_name", "")))
                latest = m[1] if m else None
    except Exception:  # noqa: BLE001
        pass
    if latest:
        release = {"latest_release": latest, "update_waiting": tuple(map(int, latest.split("."))) > tuple(map(int, VERSION.split(".")))}
    else:  # not known isn't the same as up to date
        release = {"latest_release": "unknown", "update_waiting": None,
                   "update_check": f"Couldn't check for updates: {problem}. This doesn't mean the helper is up to date."}
    try:
        await c.m.session()
        sign = "works"
    except SignInError as e:
        sign = str(e)
        if e.rejected:
            sign += PAUSED
            c.entry.async_start_reauth(c.hass)
    return {"version": VERSION, **release, "racgp_sign_in": sign, "role": c.role, "acasm": c.acasm,
            "where": "Home Assistant integration (updates through HACS)"}


# ---------- reading ----------

HOURS_NOTE = "total_hours and hours_by_type count every entry: quote these. groups is how myCPD shares those same hours out between its minimums, so no single group is the total."


def _hours_by_type(acts: list[dict]) -> dict:
    return {k: sum((a.get("types") or {}).get(k, 0) for a in acts) for k in ("EA", "RP", "MO")}


async def progress(c: Ctx, call: ServiceCall) -> dict:
    y = _year(call)
    s = await c.m.requirements(y)
    groups, outstanding, optional = [], [], []
    for req in s.get("requirements") or []:
        for g in req.get("category_group_requirements") or []:
            opt = is_optional_requirement(g.get("category_group_code"), g.get("description"))
            parts = []
            for x in g.get("category_requirements") or []:
                part = {"code": x.get("category_code"), "name": x.get("description"), "hours": x.get("hours"),
                        "minimum": x.get("minimum"), "completed": x.get("completed")}
                if is_optional_requirement(x.get("category_code"), x.get("description")):
                    part["optional"] = True
                    if not opt:
                        optional.append(x.get("description") or x.get("category_code"))
                parts.append(part)
            group = {"code": g.get("category_group_code"), "name": g.get("description"), "hours": g.get("hours"), "minimum": g.get("minimum"),
                     "completed": g.get("completed"), "parts": parts}
            if opt:
                group["optional"] = True
                optional.append(g.get("description") or g.get("category_group_code"))
            elif not g.get("completed"):
                outstanding.append(g.get("description") or g.get("category_group_code"))
            groups.append(group)
    try:
        pdp_status = ((await c.m.pdp(y)) or {}).get("pdp_status")
    except Exception:  # noqa: BLE001
        pdp_status = None
    r = await c.rules_of("racgp", y)
    t = _hours_by_type(await c.m.list(y))
    thin = _thin_margins(t, r["minimums"])  # myCPD splits each type across groups (minimum first, rest under "any"), so sum the entries
    extra = _margin_out(thin)
    return {"year": y, "total_hours": _num(sum(t.values())), "hours_by_type": {k: _num(v) for k, v in t.items()}, "hours_note": HOURS_NOTE,
            **({"year_note": f"No year was given, so this is {y}, which has only just started. If they meant last year, call again with year {y - 1}."} if not call.data.get("year") and today()[5:] < "03-01" else {}),
            "cycle": s.get("cycle"), "state": f"{len(outstanding)} outstanding" if outstanding else "complete",
            "outstanding": outstanding, **({"optional": optional, "optional_note": OPTIONAL_NOTE} if optional else {}), "pdp_status": pdp_status,
            "minimums": r["minimums"], "minimums_source": r["source"], "standing": r.get("standing"), **extra, "groups": groups}


def _margin_out(thin: list[dict]) -> dict:
    return {"no_margin": thin, "no_margin_note": "These sit at (or under 1 h above) the minimum, so one deleted or changed entry would fail them."} if thin else {}


def _thin_margins(acts: list[dict] | dict, mins: dict) -> list[dict]:
    """Categories that are met but with less than 1 h to spare. Takes totals, or entries to add up."""
    t = dict(acts) if isinstance(acts, dict) else _hours_by_type(acts)
    t["RP_MO"], t["total"] = t["RP"] + t["MO"], t["EA"] + t["RP"] + t["MO"]
    return [{"category": k.replace("_", " + "), "hours": _num(t[k]), "minimum": _num(m), "margin": _num(round(t[k] - m, 2))}
            for k, m in mins.items() if k in t and m and m <= t[k] < m + 1]


async def list_activities(c: Ctx, call: ServiceCall) -> dict:
    y = _year(call)
    acts = await c.m.list(y)
    if call.data.get("title_contains"):
        want = call.data["title_contains"].lower()
        acts = [a for a in acts if want in (a["title"] or "").lower()]
    if call.data.get("since"):
        acts = [a for a in acts if str(a["date"]) >= str(call.data["since"])]
    count, limit = len(acts), call.data.get("limit") or 0
    if limit and count > limit:
        acts = acts[:limit]
    # Fields with no value (such as provider on your own entries) are left out: they only cost tokens.
    out = {"year": y, "count": count, "activities": [{k: v for k, v in a.items() if v is not None} for a in acts]}
    if len(acts) < count:
        out["more"] = count - len(acts)
    return out


async def get_activity(c: Ctx, call: ServiceCall) -> dict:
    x = await c.m.get(call.data["key"])
    if not x:
        raise HomeAssistantError("No Quick Log entry with that key. Only Quick Log entries can be opened this way.")
    out = {k: v for k, v in x.items() if k != "raw_date"}
    out["attachments"] = attachment_names(x)
    return out


async def check_draft_svc(c: Ctx, call: ServiceCall) -> dict:
    d = _draft(call.data)
    cur = None
    if call.data.get("key"):  # rechecking an edit: that entry isn't its own duplicate
        cur = await c.m.get(call.data["key"])
        if not cur:
            raise HomeAssistantError("No Quick Log entry with that key.")
    try:
        existing = await c.m.list(int(d["date"][:4]))
    except Exception:  # noqa: BLE001
        existing = []
    if cur:
        existing = [x for x in existing if x["key"] not in (cur["key"], call.data["key"])]
    if cur and cur.get("activity_type"):
        d.setdefault("activity_type", cur["activity_type"])
    try:
        can_save_new = is_new_form(d["date"]) and await c.m.saves_new_form()
    except Exception:  # noqa: BLE001
        can_save_new = False
    out = {**check_draft(d, c.role, existing, can_save_new=can_save_new, declared=can_save_new and await c.declared(d["date"]), keep_date=bool(cur) and d["date"] == cur["date"], colleges=c.colleges), "title_as_saved": normalise_title(d["title"], c.colleges)}
    if cur:
        out.update(checked_as="edit", key=cur["key"])
    return out


async def email_search_hints(c: Ctx, call: ServiceCall) -> dict:
    h = {k: v for k, v in EMAIL_HINTS.items() if k != "search_senders_aviation"}
    h["search_senders"] = list(EMAIL_HINTS["search_senders"]) + (list(EMAIL_HINTS["search_senders_aviation"]) if is_aviation(c.role) else [])
    return h


async def quick_log_link_svc(c: Ctx, call: ServiceCall) -> dict:
    return {"link": quick_log_link(_draft(call.data))}


# ---------- files ----------

async def _read_evidence(c: Ctx, paths: list[str]) -> list[tuple[str, str, bytes]]:
    roots = c.evidence_roots()

    def find(p: str) -> Path:
        raw = Path(p)
        cands = [raw] if raw.is_absolute() else [r / raw for r in roots]
        for f in cands:
            f = f.resolve()
            allowed = any(f.is_relative_to(r.resolve()) for r in roots)  # only Media and mycpd/evidence, never other files
            if allowed and f.is_file():
                return f
        raise HomeAssistantError(f"Couldn't find {p} in Media or the config folder's {FOLDER}/evidence folder.")

    def load() -> list[tuple[str, str, bytes]]:
        out = []
        for p in paths:
            f = find(p)
            if f.stat().st_size > MAX_BYTES * 1.4:
                raise HomeAssistantError(f"{f.name} is over 15 MB.")
            data, name = f.read_bytes(), f.name
            c.used_files.append(f)
            if name.lower().endswith(".b64"):
                try:
                    data = base64.b64decode(re.sub(rb"\s", b"", data), validate=False)
                except binascii.Error as e:
                    raise HomeAssistantError(f"{name} isn't valid base64.") from e
                name = name[:-4]
            out.append((name, TYPES.get(name.rsplit(".", 1)[-1].lower(), "application/octet-stream"), data))
        return out
    return await c.hass.async_add_executor_job(load)


async def _remove_used(c: Ctx) -> list[str]:
    """Evidence isn't kept in Home Assistant once it's safely in myCPD."""
    def rm() -> list[str]:
        gone = []
        for f in c.used_files:
            try:
                f.unlink()
                gone.append(f.name)
            except OSError:
                pass
        return gone
    return await c.hass.async_add_executor_job(rm)


NOT_READ_BACK = "Saved, but myCPD couldn't be read again to confirm it. Don't save it again; check with mycpd.get_activity."


async def _read_back(c: Ctx, key: str) -> dict | None:
    """The entry after a save, or None. The save has already worked, so a failed read must not look like a failed save."""
    try:
        return await c.m.get(key)
    except Exception:  # noqa: BLE001
        return None


async def _attach(c: Ctx, key: str, files: list[tuple[str, str, bytes]]) -> dict:
    cur = await c.m.get(key)
    if not cur:
        raise HomeAssistantError("No Quick Log entry with that key.")
    if len(cur["attachments"]) + len(files) > MAX_ATTACHMENTS:
        return {"attached": False, "error": f"That would make {len(cur['attachments']) + len(files)} files; myCPD allows {MAX_ATTACHMENTS}."}
    if is_new_form(cur["date"]) and not await c.m.saves_new_form():
        return {"attached": False, "error": NEW_FORM, "next": "The user can attach it in myCPD."}
    added = await c.m.upload(files)
    await c.m.save(fields_of(cur), cur["key"], cur["attachments"] + added, cur["raw_date"])
    after = await _read_back(c, cur["key"])
    return {"attached": True, "title": cur["title"], "files": [f[0] for f in files], "attachments_now": attachment_names(after) if after else None,
            **({} if after else {"read_back": NOT_READ_BACK})}


async def attach_files(c: Ctx, call: ServiceCall) -> dict:
    res = await _attach(c, call.data["key"], await _read_evidence(c, call.data["paths"]))
    if res.get("attached"):
        res["removed_from_home_assistant"] = await _remove_used(c)
    return res


async def attach_file(c: Ctx, call: ServiceCall) -> dict:
    try:
        data = base64.b64decode(re.sub(r"\s", "", call.data["base64"]).replace("-", "+").replace("_", "/") + "==", validate=False)
    except binascii.Error as e:
        raise HomeAssistantError("That isn't valid base64. Ask the user to upload it in Home Assistant Media and use mycpd.attach_files.") from e
    if len(data) > 3 * 1024 * 1024:
        raise HomeAssistantError("That file is over 3 MB. Ask the user to upload it in Home Assistant Media and use mycpd.attach_files.")
    name = re.sub(r"[^\w .()-]", "_", call.data["name"])[:100] or "evidence"
    return await _attach(c, call.data["key"], [(name, TYPES.get(name.rsplit(".", 1)[-1].lower(), "application/octet-stream"), data)])




async def attach_text_document(c: Ctx, call: ServiceCall) -> dict:
    title, text = call.data["title"], call.data["text"]
    kind = call.data.get("document_type") or ("reflection" if P["reflection"].search(title) else "other")
    if kind == "reflection":  # a recognisable name, so iam_progress can tell the entry has its reflection
        cur = await c.m.get(call.data["key"])
        if not cur:
            raise HomeAssistantError("No Quick Log entry with that key.")
        base = f"Reflection - {without_avmo(cur['title'])}"
    else:
        base = title
    name = re.sub(r"[^\w .()-]", "", base)[:80].strip() or "Document"
    res = await _attach(c, call.data["key"], [(f"{name}.pdf", "application/pdf", text_pdf(title, text))])
    words = word_count(text)
    if res.get("attached") and kind == "reflection":
        st = await c.settings()
        st.setdefault("reflections", {})[cur["key"]] = {"file": f"{name}.pdf", "words": words}
        await c.save_settings(st)
    return {**res, "words": words, "document_type": kind}


# ---------- writing ----------

async def quick_log(c: Ctx, call: ServiceCall) -> dict:
    d = _draft(call.data)
    d["title"] = normalise_title(d["title"], c.colleges)
    first = check_draft(d, c.role)
    if not first["ok"]:  # before asking myCPD for a year that may not exist
        return {"saved": False, "errors": first["errors"]}
    is_new = is_new_form(d["date"])
    if is_new and not await c.m.saves_new_form():
        return {"saved": False, "reason": NEW_FORM, "link": quick_log_link(d), "next": NEW_FORM_NEXT}
    if is_new and not d.get("activity_type"):
        return {"saved": False, "errors": [TYPE_NEEDED]}
    if is_new and call.data.get("declaration_agreed") is not True:
        return {"saved": False, "errors": [DECLARATION_NEEDED], "declaration_line": DECLARATION_LINE, "declaration": DECLARATION}
    if is_new and not call.data.get("paths") and len(d["notes"].strip()) < 3:
        return {"saved": False, "errors": [EVIDENCE_NEEDED]}
    if is_new:
        d["declaration_agreed"] = True
    existing = await c.m.list(int(d["date"][:4]))
    check = check_draft(d, c.role, existing, can_save_new=is_new, colleges=c.colleges)
    files = await _read_evidence(c, call.data.get("paths") or [])
    if len(files) > MAX_ATTACHMENTS:
        return {"saved": False, "errors": [f"At most {MAX_ATTACHMENTS} files per entry."]}
    attachments = await c.m.upload(files)
    res = await c.m.save(d, None, attachments)
    if is_new:
        await c.remember_declared(d["date"])
    removed = await _remove_used(c)
    title, before = res["title"] or d["title"], {x["key"] for x in existing}
    try:  # saved by now: an error here would look like "not saved" and invite a second copy
        real = await c.m.real_key(d["date"], title, before)
    except Exception:  # noqa: BLE001
        real = None
    temporary = not real and is_provisional_key(res.get("key"))
    if temporary:
        c.m.remember_pending(res["key"], d["date"], title, before)
    key = real or res.get("key")
    out = {"saved": True, "key": key, "title": res["title"], "date": d["date"], "hours": check["total_hours"],
           "evidence": [f[0] for f in files], "removed_from_home_assistant": removed, "warnings": check["warnings"], "note": "Shows in the CPD statement within about 5 minutes."}
    if temporary:
        out["key_note"] = ("Temporary key: myCPD hasn't shown the real one yet. The other mycpd actions accept it and look the real key up; "
                           "if one says it can't, call mycpd.list_activities.")
    elif not key:
        out["key_note"] = "Couldn't find the new entry's key yet; call mycpd.list_activities before attaching anything."
    return out


async def update_activity(c: Ctx, call: ServiceCall) -> dict:
    cur = await c.m.get(call.data["key"])
    if not cur:
        raise HomeAssistantError("No Quick Log entry with that key. Only Quick Log entries can be changed.")
    is_new = is_new_form(call.data.get("date") or cur["date"])
    if (is_new or is_new_form(cur["date"])) and not await c.m.saves_new_form():
        return {"saved": False, "errors": [NEW_FORM], "next": "The user can change it in myCPD."}
    before = fields_of(cur)
    after = dict(before)
    for k in ("title", "date", "ea_hours", "rp_hours", "mo_hours", "program_levels", "notes", "activity_type"):
        if k in call.data:
            after[k] = call.data[k]
    after["title"] = normalise_title(after["title"], c.colleges)
    if call.data.get("add_program_levels"):
        after["program_levels"] = list(dict.fromkeys(list(after["program_levels"]) + call.data["add_program_levels"]))
    if call.data.get("append_notes"):
        extra = call.data["append_notes"].strip()
        if extra in after["notes"]:
            return {"saved": False, "errors": ["That text is already in the notes."]}
        after["notes"] = f"{after['notes'].rstrip()}\n\n{extra}" if after["notes"].strip() else extra
    same_date = after["date"] == before["date"]
    check = check_draft(after, c.role, None, keep_date=same_date, can_save_new=True, colleges=c.colleges)
    if not check["ok"]:
        return {"saved": False, "errors": check["errors"]}
    if is_new and call.data.get("declaration_agreed") is not True:
        return {"saved": False, "errors": [DECLARATION_NEEDED], "declaration_line": DECLARATION_LINE, "declaration": DECLARATION}
    if is_new and not call.data.get("paths") and not cur["attachments"] and len(after["notes"].strip()) < 3:
        return {"saved": False, "errors": [EVIDENCE_NEEDED]}
    after["declaration_agreed"] = is_new
    files = await _read_evidence(c, call.data.get("paths") or [])
    if len(cur["attachments"]) + len(files) > MAX_ATTACHMENTS:
        return {"saved": False, "errors": [f"At most {MAX_ATTACHMENTS} files per entry."]}
    attachments = cur["attachments"] + await c.m.upload(files)
    await c.m.save(after, cur["key"], attachments, cur["raw_date"] if same_date else None)
    if is_new:
        await c.remember_declared(after["date"])
    removed = await _remove_used(c)
    back = await _read_back(c, cur["key"])
    return {"saved": True, "key": cur["key"], "before": before,
            "after": {"title": back["title"], "date": back["date"], "types": back["types"], "program_levels": back["program_levels"],
                      "notes": back["notes"], "attachments": attachment_names(back)} if back else after,
            **({} if back else {"read_back": NOT_READ_BACK}),
            "removed_from_home_assistant": removed, "warnings": check["warnings"]}


async def delete_activity(c: Ctx, call: ServiceCall) -> dict:
    cur = await c.m.get(call.data["key"])
    if not cur:
        raise HomeAssistantError("No Quick Log entry with that key.")
    if cur["title"].strip() != call.data["title"].strip():
        return {"deleted": False, "error": f'The title doesn\'t match the entry ("{cur["title"]}"). Nothing deleted.'}
    await c.m.remove(cur["key"])
    return {"deleted": True, "title": cur["title"], "date": cur["date"]}


# ---------- PDP and statement ----------

async def get_pdp(c: Ctx, call: ServiceCall) -> dict:
    p = await c.m.pdp(_year(call))
    if not p:
        return {"found": False}
    return {"found": True, **{k: v for k, v in p.items() if k != "attachments"}, "attachments": [x.get("attachment_name") for x in p.get("attachments") or []]}


async def append_pdp(c: Ctx, call: ServiceCall) -> dict:
    y, text = _year(call), call.data["text"].strip()
    cur = await c.m.pdp(y)
    if not cur:
        return {"saved": False, "error": f"No PDP found for {y}."}
    if cur.get("pdp_type") != "template":
        return {"saved": False, "error": "This PDP is an uploaded document. Edit it in myCPD."}
    if cur.get("attachments"):
        return {"saved": False, "error": "This PDP has attachments that saving would drop. Edit it in myCPD."}
    review = cur.get("annual_review_and_reflection") or ""
    if text in review:
        return {"saved": False, "error": "That text is already in the annual review."}
    details = {  # mirrors the myCPD PDP editor's save payload
        "scope_of_practice": "", "goals": cur.get("goals") or "", "general_comments": "", "quick_log_reflection_comments": "",
        "annual_review_and_reflection": f"{review.rstrip()}\n\n{text}" if review.strip() else text,
        "commented_activities": [], "cpd_activity_key": "",
        "cpdActivityPlans": [{"type": p.get("type"), "tags": p.get("tags") or [], "hours": p.get("hours") or 0} for p in cur.get("cpdActivityPlans") or []],
        "attachments": [], "pdp_type": "template", "exempt": False, "current_situation": cur.get("current_situation") or "",
        "reflection_culturally_save_practice": cur.get("reflection_culturally_save_practice") or "",
        "reflection_professionalism_ethical_practice": cur.get("reflection_professionalism_ethical_practice") or "",
        "reflection_health_inequities": cur.get("reflection_health_inequities") or "",
        "hours_spent": cur.get("hours_spent") or 0,
    }
    res = await c.m.save_pdp(y, details)
    return {"saved": True, "year": y, "status_before": cur.get("pdp_status"), "status_after": res.get("pdp_status"),
            "text_saved": text in str(res.get("annual_review_and_reflection") or "")}


def _as_at(y: int) -> str:
    return today() if str(y) == today()[:4] else f"{y}-12-30"


async def statement(c: Ctx, call: ServiceCall) -> dict:
    y = _year(call)
    _, data = await c.m.statement(_as_at(y))
    return {"year": y, "as_at": _as_at(y), **await c.write_out(f"myCPD statement {y} as at {_as_at(y)}.pdf", data, call.data.get("return_content", False))}


async def backup_all(c: Ctx, call: ServiceCall) -> dict:
    to = int(today()[:4])
    frm = max(2023, min(to, int(call.data.get("from_year") or 2023)))
    files: list[tuple[str, bytes | str]] = []
    summary = []
    for y in range(frm, to + 1):
        acts = await c.m.list(y)
        det = await c.m.details([a["key"] for a in acts if a["kind"] == "QUICK_LOG"])
        rows = []
        for a in acts:
            d = det.get(a["key"]) or {}
            rows.append({**a, "notes": d.get("description") or "", "program_levels": d.get("program_levels") or [],
                         "attachments": [unquote(f.get("attachment_name") or "") for f in d.get("attachments") or []]})
        files.append((f"{y}/activities.json", json.dumps(rows, indent=2)))
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\r\n")
        w.writerow(["date", "title", "kind", "provider", "EA", "RP", "MO", "total", "PLRs", "notes", "attachments", "key"])
        for r in rows:
            t = r["types"]
            w.writerow([r["date"], r["title"], r["kind"], r["provider"], t.get("EA", 0), t.get("RP", 0), t.get("MO", 0), r["hours"],
                        " ".join(r["program_levels"]), r["notes"], "; ".join(r["attachments"]), r["key"]])
        files.append((f"{y}/activities.csv", buf.getvalue()))
        try:
            files.append((f"{y}/pdp.json", json.dumps(await c.m.pdp(y), indent=2)))
        except Exception:  # noqa: BLE001
            pass
        got = False
        if call.data.get("statements", True):
            try:
                _, pdf = await c.m.statement(_as_at(y))
                files.append((f"{y}/myCPD statement {y}.pdf", pdf))
                got = True
            except Exception:  # noqa: BLE001
                pass
        missing = sum(1 for r in rows if r["kind"] == "QUICK_LOG" and r["key"] not in det)
        summary.append({"year": y, "activities": len(rows), "statement": got, **({"details_missing": missing} if missing else {})})
    files.insert(0, ("README.txt", f"myCPD backup made {today()} by the CPD helper.\r\nOne folder per year: activities.csv (opens in Excel), "
                     "activities.json, pdp.json and the CPD statement PDF.\r\nAttachments themselves are not included; their names are listed. "
                     "Keep CPD records for at least 3 years.\r\n"))
    files.append(("helper-settings.json", json.dumps({"profile": c.profile(), "avmo_tags": sorted(await c.tags()), **(await c.settings())}, indent=2)))

    def build() -> bytes:
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in files:
                z.writestr(name, data)
        return out.getvalue()
    data = await c.hass.async_add_executor_job(build)
    return {"years": summary, **await c.write_out(f"myCPD backup {frm}-{to} ({today()}).zip", data, call.data.get("return_content", False)),
            "note": "Suggest saving it somewhere safe; RACGP asks you to keep CPD records for 3 years."}


# ---------- AVMO ----------

def _sum(acts: list[dict]) -> dict:
    t = {k: sum(a["types"].get(k, 0) for a in acts) for k in ("EA", "RP", "MO")}
    return {**t, "total": t["EA"] + t["RP"] + t["MO"]}


def _short(t: dict, mn: dict) -> list[str]:
    rp_mo = t["RP"] + t["MO"]
    pairs = [("total", t["total"], mn["total"]), ("EA", t["EA"], mn["EA"]), ("RP", t["RP"], mn["RP"]), ("MO", t["MO"], mn["MO"]), ("RP + MO", rp_mo, mn["RP_MO"])]
    return [f"{n} {_num(v)}/{_num(m)} h" for n, v, m in pairs if v < m]


CUT_LENGTHS = (200, 250, 255)  # where other systems cut notes; the cut can land a character or two either side
BRIEF_WORDS = 100
NO_REFLECTION = {
    "none": "RP claimed but no reflection is attached. IAM wants a written professional reflection as evidence (250 words is a guide; short and specific is fine).",
    "unconfirmed": "RP claimed. Attachments present, reflection not confirmed: the helper goes by file names, and none of these says it is a reflection. Ask the user whether one is (then dismiss this flag); if not, IAM wants a written professional reflection as evidence.",
    "unchecked": "RP claimed. This entry's attachments couldn't be checked, so a reflection is not confirmed. Ask the user what they have; IAM wants a written professional reflection as evidence.",
}


def _looks_cut(notes: str) -> bool:
    return notes[-1:].isalnum() and any(abs(len(notes) - n) <= 2 for n in CUT_LENGTHS)


async def _pool(c: Ctx, y: int, body: str, include_pdp: bool | None) -> tuple[dict, bool, list[dict], list[dict]]:
    """The entries a body counts: aviation entries ("AVMO: " or tagged), plus the PDP where that body takes it."""
    r = await c.rules_of(body, y)
    inc = bool(r.get("include_pdp", False)) if include_pdp is None else include_pdp
    tags = await c.tags()
    acts = await c.m.list(y)
    pick = [x for x in acts if (inc if x["kind"] == "PDP" else has_avmo(x["title"] or "") or x["key"] in tags)]
    return r, inc, acts, sorted(pick, key=lambda a: a["date"])


async def _review(c: Ctx, picked: list[dict]) -> tuple[list[dict], list[dict], list[dict]]:
    """IAM checks per entry (for the user to confirm or dismiss), and RP entries still without a reflection."""
    try:
        det = await c.m.details([x["key"] for x in picked if x["kind"] == "QUICK_LOG"])
    except Exception:  # noqa: BLE001
        det = {}
    st = await c.settings()
    dismissed, words = st.get("iam_flags_dismissed") or {}, st.get("reflections") or {}
    flags, gone, need = [], [], []
    for x in picked:
        d = det.get(x["key"]) or {}
        notes = d.get("description") or ""
        files = [unquote(f.get("attachment_name") or "") for f in d.get("attachments") or []]
        refl = [f for f in files if P["reflection"].search(f)]
        missing = "unchecked" if not d else "unconfirmed" if files else "none"
        found: list[tuple[str, str]] = []
        if x["types"].get("MO", 0) > 0 and not P["mo_words"].search(f"{x['title']} {notes}") and not P["structured_mo"].search(f"{x['title']} {notes}"):
            found.append(("mo_no_audit", f"{_num(x['types']['MO'])} h MO, but the title and notes show no audit, QA or data element. For IAM a conference or case "
                          "discussion is EA (plus RP with a reflection). Confirm the MO is backed by audit or data evidence, or move the hours."))
        if x["types"].get("RP", 0) > 0 and x["kind"] != "PDP" and not refl:
            found.append(("rp_no_reflection", NO_REFLECTION[missing]))
        if is_vague_title(x["title"] or ""):
            found.append(("vague_title", "The title isn't specific enough for an auditor (say what, who ran it and the topic)."))
        if x["kind"] == "QUICK_LOG" and _looks_cut(notes):
            found.append(("notes_may_be_cut", f"The notes stop abruptly at {len(notes)} characters, which looks like they were cut off when imported. myCPD allows 1000."))
        for code, why in found:
            item = {"key": x["key"], "date": x["date"], "title": x["title"], "flag": code, "why": why}
            (gone if code in dismissed.get(x["key"], []) else flags).append(item)
        if x["types"].get("RP", 0) > 0 and x["kind"] != "PDP":
            known = words.get(x["key"])
            confirmed = missing != "none" and "rp_no_reflection" in dismissed.get(x["key"], [])  # the user said one of the files is it
            if not refl:
                if not confirmed:
                    need.append({"key": x["key"], "title": x["title"], "rp": x["types"]["RP"],
                                 **({} if missing == "none" else {"attachments": files, "why": "Attachments present, reflection not confirmed." if files
                                                                       else "Attachments couldn't be checked, reflection not confirmed."})})
            elif known and known.get("words", 0) < BRIEF_WORDS:  # 250 is IAM's guide only; just catch the few-word ones
                need.append({"key": x["key"], "title": x["title"], "rp": x["types"]["RP"], "reflection": known["file"], "words": known["words"],
                             "why": f"The reflection attached is only {known['words']} words. Short is fine, but this may be too thin to show what was reflected on."})
    return flags, gone, need


async def iam_progress(c: Ctx, call: ServiceCall) -> dict:
    y = _year(call)
    r, inc, acts, pick = await _pool(c, y, "iam", call.data.get("include_pdp"))
    totals, mn = _sum(pick), r["minimums"]
    gaps = _short(totals, mn)
    flags, gone, need = await _review(c, pick)
    tags = await c.tags()
    keys = {x["key"] for x in pick}
    maybe = []
    for x in acts:
        if x["key"] not in keys and x["kind"] != "PDP":
            lk = aviation_likelihood(x["title"] or "")
            if lk["level"] != "unlikely":
                maybe.append({"date": x["date"], "title": x["title"], "key": x["key"], **lk})
    return {"year": y, "role": c.role, "minimums": mn, "minimums_source": r["source"], "standing": r.get("standing"), "pdp_included": inc and any(x["kind"] == "PDP" for x in pick),
            "totals": totals, "met": not gaps, "short_of": gaps, **_margin_out(_thin_margins(totals, mn)),
            **({"assumption": "RAVMOs share the AVMO 15 h minimum; the AVMO split is assumed."} if c.role == "RAVMO" else {}),
            "avmo_entries": [{"date": x["date"], "title": x["title"], "key": x["key"], "types": x["types"], "kind": x["kind"],
                              "tagged_locally": x["key"] in tags and not has_avmo(x["title"] or "")} for x in pick],
            "iam_flags": flags, **({"iam_flags_dismissed": gone} if gone else {}),
            "rp_entries_needing_reflection": need, "maybe_aviation_unprefixed": maybe, **({"notes": r["notes"]} if r.get("notes") else {})}


async def iam_flag(c: Ctx, call: ServiceCall) -> dict:
    """The user confirmed an IAM flag is fine (dismiss) or wants it back (restore)."""
    st = await c.settings()
    d = st.setdefault("iam_flags_dismissed", {})
    codes = set(d.get(call.data["key"], []))
    (codes.add if call.data.get("action", "dismiss") == "dismiss" else codes.discard)(call.data["flag"])
    if codes:
        d[call.data["key"]] = sorted(codes)
    else:
        d.pop(call.data["key"], None)
    await c.save_settings(st)
    return {"key": call.data["key"], "dismissed": sorted(codes)}


# ---------- year-end forms ----------

SET_BODY = {"iam": "iam", "serco_ahs": "serco_ahs"}
BLANK_TITLES = {"iam_coversheet": "IAM coversheet", "iam_log": "IAM CPD log", "ahs_coversheet": "Serco AHS coversheet", "ahs_log": "Serco AHS CPD log"}


def _template_roots(c: Ctx) -> list[Path]:
    roots = [Path(c.hass.config.path(FOLDER, "templates"))]
    roots += [Path(p) / FOLDER / "templates" for p in c.hass.config.media_dirs.values()]
    return roots


async def _template(c: Ctx, form_id: str, year: int, path: str | None) -> tuple[forms.Template | None, list[str]]:
    """The user's own copy wins; then the maintainer's copy from the store. Refuses anything it can't identify."""
    roots = _template_roots(c) + c.evidence_roots()

    def scan() -> list[tuple[Path, bytes]]:
        if path:
            raw = Path(path)
            for f in ([raw] if raw.is_absolute() else [r / raw for r in roots]):
                f = f.resolve()
                if any(f.is_relative_to(r.resolve()) for r in roots) and f.is_file():
                    return [(f, f.read_bytes())]
            raise HomeAssistantError(f"Couldn't find {path} in Media or the config folder's {FOLDER}/templates folder.")
        out = []
        for r in _template_roots(c):
            if r.is_dir():
                for f in r.rglob("*"):
                    if f.suffix.lower() in (".pdf", ".docx") and f.is_file() and f.stat().st_size < 10 * 1024 * 1024:
                        out.append((f, f.read_bytes()))
        return out
    found = await c.hass.async_add_executor_job(scan)
    if path:
        f, data = found[0]
        k, why = forms.identify(data, f.name, form_id)
        if not k:
            return None, why
        t = forms.Template(k, data, f"your copy: {f.name}", f.name)
        forms.check_year(t, year)
        return t, []
    mine = []
    for f, data in found:
        try:
            k, _ = forms.identify(data, f.name)
        except Exception:  # noqa: BLE001  (a damaged or unrelated file)
            k = None
        if k == form_id:
            mine.append((forms.year_in_name(f.name) == year, f.stat().st_mtime, f, data))
    if mine:
        _, _, f, data = sorted(mine, key=lambda m: (m[0], m[1]))[-1]
        t = forms.Template(form_id, data, f"your copy: {f.name}", f.name)
        forms.check_year(t, year)
        return t, []
    data = await c.m.template(form_id, year)
    if data:
        k, why = forms.identify(data, f"the maintainer's {form_id} template", form_id)
        if not k:
            return None, why
        t = forms.Template(k, data, "the maintainer's copy", f"{form_id}_{year}")
        forms.check_year(t, year)
        return t, []
    return None, [f"No blank {forms.FORMS[form_id]['title']} for {year} was found. Put the official blank form in Home Assistant Media, "
                  f"{FOLDER}, templates (or the config folder's {FOLDER}/templates) and ask again. Nothing was made for this set."]


async def blank_forms(c: Ctx, call: ServiceCall) -> dict:
    """The official blank coversheet and log themselves: the user's own copies, or the maintainer's."""
    y = _forms_year(call)
    which = {"ahs": "serco_ahs"}.get(call.data["layout"], call.data["layout"])
    out, missing = [], []
    for form_id in forms.SETS[which]:
        tp, why = await _template(c, form_id, y, None)
        if not tp:
            missing += why
            continue
        title = BLANK_TITLES[form_id]
        out.append({"form": title, "origin": tp.origin, **({"checks": tp.notes} if tp.notes else {}),
                    **await c.write_out(f"{title} {y} (blank).{'pdf' if tp.data[:4] == b'%PDF' else 'docx'}", tp.data)})
    return {"year": y, "layout": which, "official_blank_forms": out, **({"forms_note": " ".join(missing)} if missing else {})}


async def _signature(c: Ctx) -> bytes | None:
    def find() -> bytes | None:
        for r in [Path(c.hass.config.path(FOLDER, "private"))] + [Path(p) / FOLDER / "private" for p in c.hass.config.media_dirs.values()]:
            for n in ("signature.png", "signature.jpg", "signature.jpeg"):
                if (r / n).is_file():
                    return (r / n).read_bytes()
        return None
    return await c.hass.async_add_executor_job(find)


def _person(d: dict) -> dict:
    p = {k: str(d[k]).strip() for k in ("name", "family_name", "given_names", "title", "role", "employer", "unit", "pmkeys") if d.get(k)}
    if d.get("rank") and not p.get("title"):
        p["title"] = str(d["rank"]).strip()
    return p


def _display_name(p: dict) -> str:
    return p.get("name") or " ".join(x for x in (p.get("title"), p.get("given_names"), p.get("family_name")) if x).strip()


async def _make_set(c: Ctx, call: ServiceCall, y: int, which: str, pool_set: str | None = None) -> dict:
    d = call.data
    body = SET_BODY.get(which) or SET_BODY.get(pool_set or "") or "serco_ahs"
    r, inc, _, pick = await _pool(c, y, body, d.get("include_pdp"))
    desc = d.get("descriptions") or {}
    official = which != "generic"
    rows = [{"key": x["key"], "kind": x["kind"], "date": x["date"], "title": (x["title"] or "") if official else without_avmo(x["title"] or ""),
             "description": desc.get(x["key"]), "EA": x["types"].get("EA", 0), "RP": x["types"].get("RP", 0), "MO": x["types"].get("MO", 0)} for x in pick]
    if not rows:
        return {"set": which, "made": False, "note": f"No AVMO entries in {y}. Use mycpd.iam_progress or mycpd.tag_avmo first.{_last_year_note(y)}"}
    t = totals_of(rows)
    mn = r["minimums"]
    short = _short(t, mn)
    p = _person(d)
    role = p.get("role") if p.get("role") in ("AVMO", "RAVMO", "SAVMO") else (c.role if c.role in ("AVMO", "RAVMO", "SAVMO") else "AVMO")
    signed = d.get("signed_on", "")
    flags, gone, need = await _review(c, pick)
    out: dict = {"set": which, "body": r["name"], "year": y, "entries": len(rows), "pdp_included": any(x["kind"] == "PDP" for x in pick),
                 "totals": t, "minimums": mn, "minimums_source": r["source"], "standing": r.get("standing"), "met": not short, "short_of": short, **_margin_out(_thin_margins(t, mn)),
                 "iam_flags": flags, **({"iam_flags_dismissed": gone} if gone else {}), **({"rp_entries_needing_reflection": need} if need else {})}
    checks: list[str] = list(r.get("notes") or [])
    files: list[dict] = []
    surname = p.get("family_name") or (_display_name(p).split()[-1] if _display_name(p) else "")
    rc = d.get("return_content", False)
    if which == "generic":
        out["pool"] = body
        if body == "iam":
            pdf = iam_pdf(y, role, {"family_name": p.get("family_name", ""), "given_names": p.get("given_names", ""), "pmkeys": p.get("pmkeys", ""),
                                    "rank": p.get("title", ""), "unit": p.get("unit", "")}, rows, signed)
            printed = {k: p.get(k, "") for k in ("family_name", "given_names", "title", "unit", "pmkeys")} | {"role": role}
        else:
            pdf = ahs_pdf(y, _display_name(p), rows, signed)
            printed = {"name": _display_name(p)}
        files.append(await c.write_out(f"AVMO CPD {y} {surname} {'IAM' if body == 'iam' else 'Serco-Bupa'} (helper layout).pdf".replace("  ", " "), pdf, rc))
    else:
        tpls = d.get("templates") or {}
        got: dict[str, forms.Template] = {}
        for form_id in forms.SETS[which]:
            tp, why = await _template(c, form_id, y, tpls.get(forms.FORMS[form_id]["kind"]))
            if not tp:
                return {**out, "made": False, "refused": why, "files": [],
                        "offer": "The helper's own layout (generic) can be made instead if the user asks; it isn't the official form."}
            got[form_id] = tp
            checks += tp.notes
            checks += forms.minimums_mismatch(form_id, role, mn)
            out.setdefault("templates_used", {})[forms.FORMS[form_id]["kind"]] = tp.origin
        if which == "iam":
            person = {k: p[k] for k in ("family_name", "given_names", "title", "unit", "pmkeys") if p.get(k)}
            cover = await c.hass.async_add_executor_job(forms.fill_iam_coversheet, got["iam_coversheet"].data, role, person, t)
            log, pages = await c.hass.async_add_executor_job(forms.fill_iam_log, got["iam_log"].data, role, person, rows)
            files.append(await c.write_out(forms.file_name("iam_coversheet", surname, y), cover, rc))
            files.append(await c.write_out(forms.file_name("iam_log", surname, y), log, rc))
            printed = {**person, "role": role, "log_pages": pages}
            out["left_for_the_user"] = [k for k in ("PMKeyS", "unit", "signature") if not (k == "PMKeyS" and p.get("pmkeys")) and not (k == "unit" and p.get("unit"))]
        else:
            name = _display_name(p)
            sig = None
            if d.get("use_signature"):
                sig = await _signature(c)
                if not sig:
                    checks.append(f"No signature image found (put signature.png in the config folder's {FOLDER}/private, or Media, {FOLDER}, private). The signature was left blank.")
            dated = signed or (today() if d.get("use_signature") else "")
            cover = await c.hass.async_add_executor_job(forms.fill_ahs_coversheet, got["ahs_coversheet"].data, name, t, dated, sig)
            log = await c.hass.async_add_executor_job(forms.fill_ahs_log, got["ahs_log"].data, name, y, rows)
            files.append(await c.write_out(forms.file_name("ahs_coversheet", surname, y), cover, rc))
            files.append(await c.write_out(forms.file_name("ahs_log", surname, y), log, rc))
            printed = {"name": name, "period": f"01/{y} to 12/{y}", "signature": "image inserted" if sig else "left blank", "dated": forms.dmy(dated) if dated else "left blank"}
            if len(rows) > forms.FORMS["ahs_log"]["rows"]:
                checks.append(f"{len(rows)} entries is more than the form's {forms.FORMS['ahs_log']['rows']} rows; rows were added to the one table. "
                              "The form says to use a second copy past 18 rows, so check this is acceptable.")
            if not name:
                checks.append("No name was given, so the Name boxes are blank.")
    send_to = r.get("submit_to")
    if body == "serco_ahs" and c.entry.options.get(CONF_SUBMIT_EMAIL):
        send_to = c.entry.options[CONF_SUBMIT_EMAIL]
    due = r.get("due")
    out.update(made=True, files=files, printed=printed, send_to=send_to, **({"submit_note": r["submit_note"]} if r.get("submit_note") else {}),
               **({"due": f"{due[3:5]}/{due[0:2]}/{y + 1}"} if due else {}), checks=checks,
               rows=[{"date": forms.dmy(x["date"]), "title": x["title"], "EA": x["EA"], "RP": x["RP"], "MO": x["MO"]} for x in rows],
               note="Only the details listed under printed went on the forms; nothing personal is saved. Show the user the files and the checks before they sign.")
    return out


def _last_year_note(y: int) -> str:
    """Year-end forms are mostly made early the next year, when the default year is still empty."""
    now = today()
    return f" Early in the year these forms are usually for last year: try year {y - 1}." if now[:4] == str(y) and int(now[5:7]) <= 4 else ""


async def avmo_logbook(c: Ctx, call: ServiceCall) -> dict:
    """One set: iam, serco_ahs (ahs is the old name) or generic (the helper's own layout, only when asked)."""
    y = _forms_year(call)
    layout = {"ahs": "serco_ahs"}.get(call.data["layout"], call.data["layout"])
    pool = call.data.get("pool") or (_sets_for(c) or ["serco_ahs"])[0]
    res = await _make_set(c, call, y, layout, pool if layout == "generic" else None)
    if call.data["layout"] == "ahs":
        res["layout_note"] = "layout ahs is now serco_ahs: the official Serco AHS forms."
    res["guide"] = year_end_guide()
    return res


async def year_end_forms(c: Ctx, call: ServiceCall) -> dict:
    """The official sets the profile points to, each made separately. Generic only when asked."""
    y = _forms_year(call)
    sets = call.data.get("sets") or _sets_for(c)
    if not sets:
        return {"year": y, "sets": [], "note": "This profile has no IAM or employer submission. The college's certificate of completion is all that's needed: "
                "use mycpd.statement for the RACGP CPD statement."}
    out = []
    for s in dict.fromkeys(sets):
        out.append(await _make_set(c, call, y, s, call.data.get("pool") or (_sets_for(c) or ["serco_ahs"])[0] if s == "generic" else None))
    return {"year": y, "profile": c.profile(), "sets": out, "guide": year_end_guide(),
            **({"other_employers": f"{c.employer}: no official forms are known yet; ask the user for theirs."} if c.employer in ("bupa", "defence") else {})}


# ---------- evidence uploads ----------

async def evidence_upload_link(c: Ctx, call: ServiceCall) -> dict:
    """One-use link for one file to one entry. Claude's sandbox can PUT the file; the user can open the page on a phone."""
    cur = await c.m.get(call.data["key"])
    if not cur:
        raise HomeAssistantError("No Quick Log entry with that key.")
    if len(cur["attachments"]) >= MAX_ATTACHMENTS:
        return {"made": False, "error": f"This entry already has {len(cur['attachments'])} files; myCPD allows {MAX_ATTACHMENTS}."}
    size = call.data.get("size")
    if size and size > MAX_BYTES:
        return {"made": False, "error": f"That file is {size / 1048576:.1f} MB; myCPD takes at most 15 MB per file."}
    name = re.sub(r"[^\w .()-]", "_", call.data["filename"])[:100]
    lk = links(c.hass)
    base, problem = lk.base_url()
    if not base:
        return {"made": False, "error": problem}
    u = lk.new_upload(c.entry.entry_id, cur["key"], cur["title"], name, size)
    url = f"{base}/api/{DOMAIN}/upload/{u.token}"
    return {"made": True, "upload_id": u.token, "title": cur["title"], "filename": name, "expires": "in 15 minutes", "one_use": True,
            "sandbox": {"put_url": url, "how": f'curl -sS -T "{name}" "{url}"   (prints the size and SHA-256 it received)'},
            "phone": {"page_url": url, "how": "Give the user this link. They open it, choose the file and press Upload, then tell you it's done."},
            **({"note": problem} if problem else {}),
            "if_sandbox_blocked": f"If the sandbox can't reach {base.split('//')[-1]}, the address isn't on its allow-list. Give the user the page link instead, "
                                  "and tell them they can let Claude's code sandbox reach their Home Assistant address in Claude's settings (Capabilities, network "
                                  "access, allowed domains).",
            "then": "Call mycpd.attach_uploads with the key and upload_id."}


async def attach_uploads(c: Ctx, call: ServiceCall) -> dict:
    lk = links(c.hass)
    lk.cleanup()
    u = lk.uploads.get(call.data["upload_id"])
    if not u or u.entry_id != c.entry.entry_id:
        return {"attached": False, "error": "That upload link has expired or doesn't exist. Make a new one with mycpd.evidence_upload_link."}
    if u.key != call.data["key"] and await c.m.resolve_key(call.data["key"]) != u.key:
        return {"attached": False, "error": "That upload was made for a different entry."}
    if not u.received:
        return {"attached": False, "waiting": True, "error": "Nothing has been uploaded to that link yet."}
    data = await c.hass.async_add_executor_job(u.path.read_bytes)
    if call.data.get("sha256") and call.data["sha256"].lower() != u.sha256:
        lk.drop(u.token)
        return {"attached": False, "error": "The file's SHA-256 doesn't match what was sent, so it was discarded. Upload it again."}
    problem = check_file(u.filename, data)
    if problem:
        lk.drop(u.token)
        return {"attached": False, "error": problem}
    try:
        res = await _attach(c, u.key, [(u.filename, TYPES.get(u.filename.rsplit(".", 1)[-1].lower(), "application/octet-stream"), data)])
    finally:  # never kept in Home Assistant once tried; a failed attach needs a fresh upload
        lk.drop(u.token)
    return {**res, "bytes": len(data), "sha256": u.sha256, "removed_from_home_assistant": True}


# ---------- ACAsM ----------

async def acasm_progress(c: Ctx, call: ServiceCall) -> dict:
    y = _year(call)
    tags = await c.tags()
    acts = await c.m.list(y)

    def aero(x: dict) -> bool:
        return has_avmo(x["title"] or "") or x["key"] in tags
    totals, aero_t, mn = _sum(acts), _sum([a for a in acts if aero(a)]), acasm_minimums(c.acasm)
    share = aero_t["total"] / totals["total"] if totals["total"] else 0
    gaps = _short(totals, mn) + ([f"aerospace-specific {_num(aero_t['total'])} of {_num(totals['total'])} h ({round(share * 100)}%, needs 50%)"] if share < mn["specialty_share"] else [])
    try:
        pdp_status = ((await c.m.pdp(y)) or {}).get("pdp_status")
    except Exception:  # noqa: BLE001
        pdp_status = None
    maybe = []
    for x in acts:
        if not aero(x) and x["kind"] != "PDP":
            lk = aviation_likelihood(x["title"] or "")
            if lk["level"] != "unlikely":
                maybe.append({"date": x["date"], "title": x["title"], "key": x["key"], **lk})
    standing = (await c.rules_of("acasm", y)).get("standing")
    return {"year": y, "acasm": c.acasm, "standing": standing, "minimums": mn, "totals": totals, "aerospace_specific": {**aero_t, "share": round(share, 2)},
            "met": not gaps, "short_of": gaps, "pdp_status": pdp_status,
            **({"assumption": ACASM_REGISTRAR_NOTE} if c.acasm == "registrar" else {}),
            "maybe_aviation_unprefixed": maybe,
            "lodge": f"In the ACAsM member portal (CPD, Log your CPD) by 31 March {y + 1}. After 30 April it is non-compliant and needs evidence. Also needs the PDP and a year-end self-evaluation."}


def _casa_kind(title: str) -> str | None:
    """Which CASA designation CPD item an entry looks like (titles only, so the user confirms)."""
    if P["casa_1y"].search(title):
        return "course_1y"
    if P["casa_3y"].search(title) and P["casa_event"].search(title) and not P["casa_regional"].search(title):
        return "major_conference_3y"
    if (P["casa_3y"].search(title) or P["casa_avmed"].search(title)) and P["casa_regional"].search(title):
        return "state_event"
    return None


def _add_years(day: str, n: int) -> str:
    """The same day n years on; 29 February becomes 28 February where that year has none."""
    y = int(day[:4]) + n
    return f"{y}-02-28" if day[4:] == "-02-29" and not calendar.isleap(y) else f"{y}{day[4:]}"


async def casa_progress(c: Ctx, call: ServiceCall) -> dict:
    """CASA DAME designation CPD: what in myCPD would count at the next re-appointment, and the period it would likely give."""
    d = call.data
    st = await c.settings()
    casa = dict(st.get("casa") or {})
    for k in ("renewed", "period_years"):
        if d.get(k) is not None:
            casa[k] = str(d[k]) if k == "renewed" else int(d[k])
    if casa != (st.get("casa") or {}):
        st["casa"] = casa
        await c.save_settings(st)
    r = await c.rules_of("casa", int(today()[:4]))
    if not casa.get("renewed"):
        return {"standing": r.get("standing"), "made": False, "ask": "When was the designation last renewed (YYYY-MM-DD), and for how many years? Pass renewed and period_years; they are saved."}
    ren = casa["renewed"]
    period = casa.get("period_years") or 3
    due = _add_years(ren, period)
    start = _add_years(due, -3)
    since = max(start, ren)
    found = []
    for y in range(int(since[:4]), int(today()[:4]) + 1):
        for a in await c.m.list(y):
            if since < a["date"] <= today():
                k = _casa_kind(a["title"] or "")
                if k:
                    found.append({"date": a["date"], "title": a["title"], "key": a["key"], "counts_as": k})
    state = sorted(x["date"] for x in found if x["counts_as"] == "state_event")
    two_state = any(int(b[:4]) * 12 + int(b[5:7]) - (int(a[:4]) * 12 + int(a[5:7])) <= 24 for a, b in zip(state, state[1:]))
    if any(x["counts_as"] == "major_conference_3y" for x in found) or two_state:
        likely = 3
    elif state:
        likely = 2
    elif any(x["counts_as"] == "course_1y" for x in found):
        likely = 1
    else:
        likely = 0
    return {"standing": r.get("standing"), "source": r.get("source"), "renewed": ren, "period_years": period, "next_reappointment_due": due,
            "counting_from": since, "qualifying_so_far": found, "likely_next_period_years": likely,
            "note": ("Nothing found yet since the last renewal. One ASAM, IAASM or AsMA annual conference before the next application gives 3 years; "
                     "one state-based event gives 2." if not likely else
                     f"On what's logged so far, the next renewal would likely give {likely} year(s). These are matched on titles; confirm each one, "
                     "and keep attendance certificates: CASA asks for evidence at renewal."),
            "options": r.get("options")}


async def acasm_summary(c: Ctx, call: ServiceCall) -> dict:
    d = call.data
    now = today()
    ty, early = int(now[:4]), int(now[5:7]) <= 4
    last = d.get("year") or (ty if d["layout"] == "annual" and not early else ty - 1)
    years = [last - 2, last - 1, last] if d["layout"] == "application" else [last]
    tags = await c.tags()
    codes, notes_by, desc = d.get("codes") or {}, d.get("notes") or {}, d.get("descriptions") or {}
    picked, pdp = [], {}
    for y in years:
        acts = await c.m.list(y)
        try:
            pdp[y] = ((await c.m.pdp(y)) or {}).get("pdp_status")
        except Exception:  # noqa: BLE001
            pdp[y] = None
        for x in sorted(acts, key=lambda a: a["date"]):
            aerospace = has_avmo(x["title"] or "") or x["key"] in tags
            if aerospace or not d.get("aerospace_only"):
                picked.append((y, x, aerospace))
    ask = [x["key"] for _, x, _ in picked if x["key"] not in notes_by and x["kind"] == "QUICK_LOG"]
    det = await c.m.details(ask)  # 20 entries to a request
    unread = sum(1 for k in ask if k not in det)
    rows = [{"year": y, "date": x["date"], "title": without_avmo(x["title"] or ""), "description": desc.get(x["key"]),
             "code": codes.get(x["key"]) or ("CPD Plan" if x["kind"] == "PDP" else None),
             "notes": notes_by.get(x["key"]) or (det.get(x["key"]) or {}).get("description") or None, "aerospace": aerospace,
             "EA": x["types"].get("EA", 0), "RP": x["types"].get("RP", 0), "MO": x["types"].get("MO", 0)} for y, x, aerospace in picked]
    if not rows:
        return {"made": False, "note": f"No entries in {', '.join(map(str, years))}."}
    mn = acasm_minimums(c.acasm)
    status = {"registrar": "Registrar", "associate": "Associate Fellow", "fellow": "Fellow"}.get(c.acasm, "")
    by_year = []
    for y in years:
        r = [x for x in rows if x["year"] == y]
        t = totals_of(r)
        ae = totals_of([x for x in r if x["aerospace"]])["total"]
        by_year.append({"year": y, **t, "aerospace_specific": ae, "share": round(ae / t["total"], 2) if t["total"] else 0, "pdp": pdp.get(y) or "none found"})
    span = f"{years[0]}-{years[-1]}" if len(years) > 1 else str(years[0])
    pdf = await c.write_out(f"ACAsM CPD summary {span}.pdf", acasm_pdf(years, status, d.get("name", ""), rows, mn, pdp, d.get("signed_on", "")))
    csv_ = await c.write_out(f"ACAsM CPD summary {span}.csv", acasm_csv(rows).encode())
    missing = sum(1 for r in rows if not r["code"])
    return {"made": True, "layout": d["layout"], "years": by_year, "minimums": mn, **({"assumption": ACASM_REGISTRAR_NOTE} if c.acasm == "registrar" else {}), "entries": len(rows), **({"without_code": missing} if missing else {}),
            **({"notes_missing": unread} if unread else {}),
            "pdf": pdf, "csv": csv_,
            "note": ("ACAsM's application asks for its own CPD template (a points-based spreadsheet). This summary gives the same activities in hours; ask the secretariat whether it can be attached as is. Each upload must be under 500 KB."
                     if d["layout"] == "application" else "Key these into the ACAsM member portal (CPD, Log your CPD) by 31 March. The name was used for this document only and isn't saved.")}


async def acasm_logbook(c: Ctx, call: ServiceCall) -> dict:
    """The registrar log book: entries sorted by the "ACAsM log:" line in their notes, then a page
    that adds them to the log book on the user's own device. The log book itself never comes to Home Assistant."""
    d = call.data
    y = d.get("year") or int(str(d.get("to") or d.get("from") or today())[:4])
    start, end = d.get("from") or f"{y}-01-01", d.get("to") or f"{y}-12-31"
    if not is_real_date(start) or not is_real_date(end) or start > end or int(end[:4]) - int(start[:4]) > 5:
        raise HomeAssistantError("from and to must be real dates (YYYY-MM-DD), from first, at most 5 years apart.")
    acts = [x for q in range(int(start[:4]), int(end[:4]) + 1) for x in await c.m.list(q) if start <= x["date"] <= end]
    ask = [x["key"] for x in acts if x["kind"] == "QUICK_LOG"]
    det = await c.m.details(ask)
    read = {k: {"notes": str(det[k].get("description") or ""), "files": attachment_names(det[k])} for k in ask if det.get(k)}
    rows, found = sort_log(acts, read, await c.tags(), d.get("lines") or {})
    unread = len(ask) - len(read)
    out = {"from": start, "to": end, **found, **({"notes_missing": unread} if unread else {}), "medicals": ACASM_LOG["medicals"]}
    if d["mode"] != "make":
        return {**out, "made": False}
    if not rows:
        return {**out, "made": False, "note": "Nothing is sorted yet, so there is nothing to add."}
    blank = await c.m.template("acasm_log", 2026) if c.acasm == "registrar" else None  # registrars only; 2026 names the layout
    lk = links(c.hass)
    base, warn = lk.base_url()
    if not base:
        return {**out, "made": False, "error": warn}
    script = await c.hass.async_add_executor_job(page_script, "log", {"name": f"ACAsM log book to {end}.xlsx", "rows": rows})
    token = lk.new_page("log", "ACAsM registrar log book", {"fill_forms.py": script, **({"blank.xlsx": blank} if blank else {})})
    return {**out, "made": True, "rows": len(rows),
            "fill": {"page": f"{base}/api/mycpd/fill/{token}", "how": ACASM_LOG["how"], **({} if blank else {"no_blank": ACASM_LOG["no_blank"]})},
            "links_expire": "in 1 hour", **({"warning": warn} if warn else {})}


async def acasm_form(c: Ctx, call: ServiceCall) -> dict:
    """A registrar form: what the registrar writes on it, then a page that types it into the PDF on their own device."""
    d = call.data
    form, f = d["form"], ACASM_FORMS["forms"][d["form"]]
    x = await c.m.get(d["key"]) if d.get("key") else None
    if d.get("key") and not x:
        raise HomeAssistantError("No Quick Log entry with that key. Only Quick Log entries can be opened this way.")
    try:
        values = form_values(form, d)
    except ValueError as e:
        raise HomeAssistantError(str(e)) from e
    kind = ACASM_FORMS["log"].get(form)
    out = {"form": form, "title": f["title"],
           **({"entry": {"key": x["key"], "date": x["date"], "title": x["title"], "notes": x["notes"], "attachments": attachment_names(x)}} if x else {}),
           "left_for_others": f["left"],
           **({"log_line": f"ACAsM log: {kind}" + (f"; assessor: {values['assessor']}" if values.get("assessor") else "")} if kind else {})}
    if d["mode"] != "make":
        return {**out, "made": False, "fields": f["fields"], "also": [*ACASM_FORMS["people"], "semester", "year"], "how": ACASM_FORMS["draft"]}
    if not values:
        return {**out, "made": False, "note": "Nothing was given to fill in."}
    lk = links(c.hass)
    base, warn = lk.base_url()
    if not base:
        return {**out, "made": False, "error": warn}
    when = f" {x['date']}" if x else f" {d['year']}" + (f" semester {d['semester']}" if d.get("semester") else "") if d.get("year") else ""
    script = await c.hass.async_add_executor_job(page_script, "form", {"form": form, "title": f["title"], "left": f["left"], "name": f"ACAsM {f['title']}{when}.pdf", "values": values})
    blank = await c.m.template(f"acasm_{form}", 2026) if c.acasm == "registrar" else None  # registrars only
    token = lk.new_page("form", f"ACAsM {f['title'].lower()}".replace("mini-cex", "mini-CEX"), {"fill_forms.py": script, **({"blank.pdf": blank} if blank else {})})
    return {**out, "made": True, "given": list(values), "not_given": [k for k in f["fields"] if not values.get(k)],
            "fill": {"page": f"{base}/api/mycpd/fill/{token}", "how": ACASM_FORMS["how"], **({} if blank else {"no_blank": ACASM_FORMS["no_blank"]})},
            "links_expire": "in 1 hour", **({"warning": warn} if warn else {})}


@dataclass
class Mark:
    """A mark on entries: the title's flag, or the helper's own note where the title can't change."""
    name: str
    already: str
    listed: str
    tags: set[str]
    on: Callable[[str], bool]
    add: Callable[[str], str]
    remove: Callable[[str], str]
    likelihood: Callable[[str], dict]
    save: Callable[[set[str]], Awaitable[None]]


async def _avmo_mark(c: Ctx) -> Mark:
    return Mark("AVMO", "already_avmo", "avmo_entries", await c.tags(), has_avmo, with_avmo, without_avmo, aviation_likelihood, c.save_tags)


async def _college_mark(c: Ctx, college: str) -> Mark:
    return Mark(COLLEGE_DATA[college]["flag"], "already_flagged", "flagged_entries", await c.college_tags(college), lambda t: has_college(t, college),
                lambda t: set_college(t, college, True), lambda t: set_college(t, college, False), lambda t: college_likelihood(t, college), lambda tags: c.save_college_tags(college, tags))


async def _tag(c: Ctx, call: ServiceCall, adding: bool, mark: Mark) -> dict:
    y = _year(call)
    acts = await c.m.list(y)
    tags = mark.tags

    def tagged(x: dict) -> bool:
        return mark.on(x["title"] or "") or x["key"] in tags
    if call.data.get("mode", "preview") == "preview":
        if adding:
            order = {"likely": 0, "possible": 1, "unlikely": 2}
            items = [{"date": x["date"], "title": x["title"], "key": x["key"], "kind": x["kind"], **mark.likelihood(x["title"] or ""),
                      "how": "rename" if x["kind"] == "QUICK_LOG" else "local tag"} for x in acts if not tagged(x) and x["kind"] != "PDP"]
            items.sort(key=lambda i: order[i["level"]])
            return {"year": y, "changes_nothing": True, mark.already: sum(1 for x in acts if tagged(x)), "candidates": items}
        return {"year": y, "changes_nothing": True, mark.listed: [
            {"date": x["date"], "title": x["title"], "key": x["key"], "kind": x["kind"],
             "how": ("rename" if x["kind"] == "QUICK_LOG" else "can't rename (title from provider)") if mark.on(x["title"] or "") else "local tag"}
            for x in acts if tagged(x)]}
    keys = call.data.get("keys") or []
    if not keys:
        return {"error": "Give the keys the user confirmed."}
    results = []
    by_key = {x["key"]: x for x in acts}
    for key in keys:
        x = by_key.get(key)
        if not x:
            results.append({"key": key, "result": "skipped", "reason": f"not found in {y}"})
            continue
        if adding and tagged(x):
            results.append({"key": key, "title": x["title"], "result": "skipped", "reason": f"already {mark.name}"})
            continue
        if not adding and not tagged(x):
            results.append({"key": key, "title": x["title"], "result": "skipped", "reason": f"not {mark.name}"})
            continue
        if x["kind"] != "QUICK_LOG" or (not adding and key in tags and not mark.on(x["title"] or "")):
            if not adding and mark.on(x["title"] or "") and x["kind"] != "QUICK_LOG":
                tags.discard(key)
                results.append({"key": key, "title": x["title"], "result": "failed", "reason": "title comes from the provider and can't be changed"})
                continue
            (tags.add if adding else tags.discard)(key)
            results.append({"key": key, "title": x["title"], "result": "done", "how": "tagged locally" if adding else "local tag removed"})
            continue
        try:
            cur = await c.m.get(key)
            if not cur:
                raise RuntimeError("couldn't read the entry")
            f = fields_of(cur)
            f["title"] = mark.add(cur["title"]) if adding else mark.remove(cur["title"])
            await c.m.save(f, key, cur["attachments"], cur["raw_date"])
            back = await _read_back(c, key)
            intact = bool(back) and back["title"] == f["title"] and back["notes"] == cur["notes"] and back["hours"] == cur["hours"] \
                and len(back["attachments"]) == len(cur["attachments"]) and back["program_levels"] == cur["program_levels"]
            results.append({"key": key, "title_before": cur["title"], "title_after": back["title"] if back else None, "result": "done" if intact else "check",
                            **({} if intact else {"reason": "read-back differs; check the entry" if back else NOT_READ_BACK})})
        except SignInError as e:
            results.append({"key": key, "result": "failed", "reason": str(e)})
            break
        except RuntimeError as e:
            results.append({"key": key, "result": "failed", "reason": str(e)})
    await mark.save(tags)
    return {"year": y, "results": results}


async def tag_avmo(c: Ctx, call: ServiceCall) -> dict:
    return await _tag(c, call, True, await _avmo_mark(c))


async def untag_avmo(c: Ctx, call: ServiceCall) -> dict:
    return await _tag(c, call, False, await _avmo_mark(c))


# ---------- other colleges ----------

async def tag_college(c: Ctx, call: ServiceCall) -> dict:
    return await _tag(c, call, not call.data.get("remove"), await _college_mark(c, call.data["college"]))


async def college_cpd(c: Ctx, call: ServiceCall) -> dict:
    college, y = call.data["college"], _forms_year(call)
    info, tags = COLLEGE_DATA[college], await c.college_tags(college)
    acts = [x for x in await c.m.list(y) if x["kind"] != "PDP"]

    def flagged(x: dict) -> bool:
        return has_college(x["title"] or "", college) or x["key"] in tags
    pick = sorted((x for x in acts if flagged(x)), key=lambda x: x["date"])
    totals, least = _sum(pick), info.get("minimum")
    maybe = [{"date": x["date"], "title": x["title"], "key": x["key"], **college_likelihood(x["title"] or "", college)} for x in acts if not flagged(x)]
    out = {"year": y, "college": college, "name": info["bodies"], "totals": totals, **({"minimum": least, "hours_met": totals["total"] >= least} if least else {}), "rule": info["rule"],
           "entries": [{"date": x["date"], "title": x["title"], "key": x["key"], "types": x["types"]} for x in pick],
           "maybe_unflagged": [m for m in maybe if m["level"] != "unlikely"]}
    if not call.data.get("make"):
        return out
    if not pick:
        return {**out, "made": False, "note": f"Nothing is flagged {info['flag']} in {y}. Use tag_college first."}
    rows = [{"date": x["date"], "title": split_flags(x["title"] or "")[2], **{k: x["types"].get(k, 0) for k in ("EA", "RP", "MO")}} for x in pick]
    base = f"{info['flag']} CPD {y}"
    return {**out, "made": True, "pdf": await c.write_out(f"{base}.pdf", college_pdf(y, info["covers"], call.data.get("name", ""), rows)),
            "csv": await c.write_out(f"{base}.csv", college_csv(rows).encode())}


# ---------- registration ----------

KEY = {vol.Required("key"): cv.string}


def _layout_word(v: Any) -> Any:
    """The everyday names of the year-end sets, such as Serco or IAM."""
    words = re.split(r"[^a-z]+", str(v).lower())
    if v in ("iam", "serco_ahs", "generic", "ahs"):
        return v
    return "serco_ahs" if {"serco", "ahs", "bupa"} & set(words) else "iam" if "iam" in words else v


PATHS = {vol.Optional("paths", default=[]): vol.All(cv.ensure_list, [cv.string])}

RETURN = vol.Optional("return_content", default=False)
FORMS_ARGS = {
    YEAR: vol.Coerce(int), vol.Optional("pool"): vol.In(["iam", "serco_ahs"]), vol.Optional("include_pdp"): cv.boolean,
    **{vol.Optional(k): cv.string for k in ("name", "family_name", "given_names", "title", "rank", "role", "employer", "unit", "pmkeys")},
    vol.Optional("signed_on"): vol.Match(r"^\d{4}-\d{2}-\d{2}$"), vol.Optional("use_signature", default=False): cv.boolean,
    vol.Optional("descriptions"): {cv.string: cv.string}, vol.Optional("templates"): {vol.In(["coversheet", "log"]): cv.string}, RETURN: cv.boolean,
}

SERVICES: dict[str, tuple[Callable, dict, bool | str]] = {
    "get_rules": (get_rules, {}, False),
    "set_role": (set_role, {vol.Optional("role"): vol.In(ROLES), vol.Optional("acasm"): vol.In(ACASM), vol.Optional("iam"): cv.boolean,
                            vol.Optional("employer_submission"): vol.In(EMPLOYERS), vol.Optional("submission_email"): cv.string,
                            vol.Optional("colleges"): vol.All(_as_list, [vol.In(COLLEGES)])}, False),
    "set_requirements": (set_requirements, {
        vol.Required("body"): vol.In(bodies.BODIES), vol.Required("year"): vol.Coerce(int), vol.Optional("kind", default="uploaded"): vol.In(["uploaded", "override"]),
        vol.Optional("source"): cv.string, vol.Optional("minimums"): {vol.In(["total", "EA", "RP", "MO", "RP_MO"]): vol.Coerce(float)},
        vol.Optional("include_pdp"): cv.boolean, vol.Optional("due"): vol.Match(r"^\d{2}-\d{2}$"), vol.Optional("submit_to"): cv.string,
        vol.Optional("submit_note"): cv.string, vol.Optional("clear", default=False): cv.boolean}, False),
    "version": (version, {}, False),
    "progress": (progress, {YEAR: vol.Coerce(int)}, False),
    "list_activities": (list_activities, {YEAR: vol.Coerce(int), vol.Optional("title_contains"): cv.string, vol.Optional("since"): vol.Match(r"^\d{4}-\d{2}-\d{2}$"), vol.Optional("limit"): vol.All(vol.Coerce(int), vol.Range(min=1))}, False),
    "get_activity": (get_activity, KEY, False),
    "check_draft": (check_draft_svc, {**DRAFT, vol.Optional("key"): cv.string}, False),
    "email_search_hints": (email_search_hints, {}, False),
    "quick_log_link": (quick_log_link_svc, DRAFT, False),
    "quick_log": (quick_log, {**DRAFT, **DECLARED, **PATHS}, False),
    "update_activity": (update_activity, {
        **KEY, **DECLARED, vol.Optional("title"): cv.string, vol.Optional("date"): cv.string, vol.Optional("activity_type"): cv.string,
        vol.Optional("ea_hours"): HOURS, vol.Optional("rp_hours"): HOURS, vol.Optional("mo_hours"): HOURS,
        vol.Optional("program_levels"): vol.All(_as_list, [vol.All(_plr, vol.In(PLRS))]), vol.Optional("notes"): cv.string,
        vol.Optional("add_program_levels"): vol.All(_as_list, [vol.All(_plr, vol.In(PLRS))]), vol.Optional("append_notes"): cv.string, **PATHS}, False),
    "delete_activity": (delete_activity, {**KEY, vol.Required("title"): cv.string}, False),
    "attach_files": (attach_files, {**KEY, vol.Required("paths"): vol.All(cv.ensure_list, [cv.string])}, False),
    "attach_file": (attach_file, {**KEY, vol.Required("name"): cv.string, vol.Required("base64"): cv.string}, False),
    "attach_text_document": (attach_text_document, {**KEY, vol.Required("title"): cv.string, vol.Required("text"): cv.string,
                                                    vol.Optional("document_type"): vol.In(["reflection", "other"])}, False),
    "evidence_upload_link": (evidence_upload_link, {**KEY, vol.Required("filename"): cv.string, vol.Optional("size"): vol.All(vol.Coerce(int), vol.Range(min=1))}, False),
    "attach_uploads": (attach_uploads, {**KEY, vol.Required("upload_id"): cv.string, vol.Optional("sha256"): vol.Match(r"^[0-9a-fA-F]{64}$")}, False),
    "get_pdp": (get_pdp, {YEAR: vol.Coerce(int)}, False),
    "append_pdp": (append_pdp, {vol.Required("text"): cv.string, YEAR: vol.Coerce(int)}, False),
    "statement": (statement, {YEAR: vol.Coerce(int), RETURN: cv.boolean}, False),
    "backup_all": (backup_all, {vol.Optional("from_year"): vol.Coerce(int), vol.Optional("statements", default=True): cv.boolean, RETURN: cv.boolean}, False),
    "iam_progress": (iam_progress, {YEAR: vol.Coerce(int), vol.Optional("include_pdp"): cv.boolean}, True),
    "iam_flag": (iam_flag, {**KEY, vol.Required("flag"): vol.In(["mo_no_audit", "rp_no_reflection", "vague_title", "notes_may_be_cut"]),
                            vol.Optional("action", default="dismiss"): vol.In(["dismiss", "restore"])}, True),
    "blank_forms": (blank_forms, {YEAR: vol.Coerce(int), vol.Required("layout"): vol.All(_layout_word, vol.In(["iam", "serco_ahs", "ahs"]))}, True),
    "avmo_logbook": (avmo_logbook, {**FORMS_ARGS, vol.Required("layout"): vol.All(_layout_word, vol.In(["iam", "serco_ahs", "generic", "ahs"]))}, True),
    "year_end_forms": (year_end_forms, {**FORMS_ARGS, vol.Optional("sets"): vol.All(_as_list, [vol.All(_layout_word, vol.In(["iam", "serco_ahs", "generic"]))])}, True),
    "casa_progress": (casa_progress, {vol.Optional("renewed"): cv.date, vol.Optional("period_years"): vol.All(vol.Coerce(int), vol.Range(min=1, max=3))}, True),
    "acasm_reference": (acasm_reference, {vol.Required("section"): vol.In(["caps", "codes", "training"])}, "acasm"),
    "acasm_logbook": (acasm_logbook, {
        vol.Optional("mode", default="preview"): vol.In(["preview", "make"]), YEAR: vol.Coerce(int), vol.Optional("from"): cv.string, vol.Optional("to"): cv.string,
        vol.Optional("lines"): {cv.string: cv.string}}, "acasm"),
    "acasm_form": (acasm_form, {
        vol.Required("form"): vol.In(list(ACASM_FORMS["forms"])), vol.Optional("mode", default="preview"): vol.In(["preview", "make"]), vol.Optional("key"): cv.string,
        vol.Optional("fields"): {cv.string: cv.string}, **{vol.Optional(k): cv.string for k in ACASM_FORMS["people"]},
        vol.Optional("semester"): vol.All(vol.Coerce(int), vol.In([1, 2])), YEAR: vol.Coerce(int)}, "acasm"),
    "acasm_progress": (acasm_progress, {YEAR: vol.Coerce(int)}, "acasm"),
    "acasm_summary": (acasm_summary, {
        YEAR: vol.Coerce(int), vol.Required("layout"): vol.In(["annual", "application"]),
        vol.Optional("name"): cv.string, vol.Optional("signed_on"): cv.string, vol.Optional("aerospace_only", default=False): cv.boolean,
        vol.Optional("codes"): {cv.string: cv.string}, vol.Optional("notes"): {cv.string: cv.string}, vol.Optional("descriptions"): {cv.string: cv.string}}, "acasm"),
    "tag_avmo": (tag_avmo, {YEAR: vol.Coerce(int), vol.Optional("mode", default="preview"): vol.In(["preview", "apply"]),
                            vol.Optional("keys"): vol.All(_as_list, [cv.string])}, True),
    "untag_avmo": (untag_avmo, {YEAR: vol.Coerce(int), vol.Optional("mode", default="preview"): vol.In(["preview", "apply"]),
                                vol.Optional("keys"): vol.All(_as_list, [cv.string])}, True),
    "tag_college": (tag_college, {vol.Required("college"): vol.In(COLLEGES), YEAR: vol.Coerce(int), vol.Optional("mode", default="preview"): vol.In(["preview", "apply"]),
                                  vol.Optional("keys"): vol.All(_as_list, [cv.string]), vol.Optional("remove", default=False): cv.boolean}, "college"),
    "college_cpd": (college_cpd, {vol.Required("college"): vol.In(COLLEGES), YEAR: vol.Coerce(int), vol.Optional("make", default=False): cv.boolean, vol.Optional("name"): cv.string}, "college"),
}


@callback
def async_register_services(hass: HomeAssistant) -> None:
    for name, (fn, schema, aviation) in SERVICES.items():
        hass.services.async_register(DOMAIN, name, _guard(fn, aviation), schema=vol.Schema({ENTRY: cv.string, **schema}),
                                     supports_response=SupportsResponse.OPTIONAL)
