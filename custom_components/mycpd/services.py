"""Home Assistant actions, mirroring the Cloudflare helper's tools. Every
action can hand its answer back (return_response), which is how an AI
assistant reads the result. Write actions are only to be called after the
user said yes to a draft; the rules text (mycpd.get_rules) says so."""
from __future__ import annotations

import base64
import binascii
import csv
import io
import json
import re
import zipfile
from pathlib import Path
from typing import Any, Awaitable, Callable
from urllib.parse import unquote

import voluptuous as vol
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .auth import SignInError
from .client import StoreError, attachment_names, fields_of, is_provisional_key, today
from .const import ACASM, CONF_ACASM, CONF_ROLE, DOMAIN, FOLDER, MAX_ATTACHMENTS, MAX_BYTES, PLRS, ROLES, VERSION
from .logbook import acasm_csv, acasm_pdf, ahs_pdf, iam_pdf, totals_of
from .pdf import text_pdf, word_count
from .rules import (
    EMAIL_HINTS, OPTIONAL_NOTE, RACGP_MIN, RULE_TEXT, RULES_VERSION, acasm_minimums, aviation_likelihood, in_acasm, check_draft, has_avmo, iam_minimums, is_aviation, is_optional_requirement,
    normalise_title, quick_log_link, rules_for, with_avmo, without_avmo,
)

UPSTREAM = "dmacwalter/mycpd-helper"
BLOCKED = "blocked"  # cache flag after a rejected password: no more sign-ins until fixed
TYPES = {"pdf": "application/pdf", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "heic": "image/heic",
         "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "doc": "application/msword"}

ENTRY = vol.Optional("config_entry_id")
YEAR = vol.Optional("year")
HOURS = vol.All(vol.Coerce(float), vol.Range(min=0, max=100))
DRAFT = {
    vol.Required("title"): cv.string, vol.Required("date"): cv.string,
    vol.Optional("ea_hours", default=0): HOURS, vol.Optional("rp_hours", default=0): HOURS, vol.Optional("mo_hours", default=0): HOURS,
    vol.Optional("program_levels", default=[]): vol.All(cv.ensure_list, [vol.In(PLRS)]),
    vol.Optional("notes", default=""): cv.string,
}


def _year(call: ServiceCall) -> int:
    return int(call.data.get("year") or today()[:4])


def _draft(d: dict) -> dict:
    return {"title": str(d.get("title", "")).strip(), "date": str(d.get("date") or today()),
            "ea_hours": float(d.get("ea_hours") or 0), "rp_hours": float(d.get("rp_hours") or 0), "mo_hours": float(d.get("mo_hours") or 0),
            "program_levels": list(d.get("program_levels") or []), "notes": str(d.get("notes") or "")}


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

    async def tags(self) -> set[str]:
        return set((await self.data.tags.async_load()) or [])

    async def save_tags(self, tags: set[str]) -> None:
        await self.data.tags.async_save(sorted(tags))

    def out_dir(self) -> Path:
        media = self.hass.config.media_dirs.get("local")
        return Path(media) / FOLDER if media else Path(self.hass.config.path(FOLDER, "files"))

    async def write_out(self, name: str, data: bytes) -> dict:
        folder = self.out_dir()
        path = folder / re.sub(r'[\\/:*?"<>|]', "_", name)

        def write() -> None:
            folder.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        await self.hass.async_add_executor_job(write)
        in_media = self.hass.config.media_dirs.get("local") and str(path).startswith(str(self.hass.config.media_dirs["local"]))
        return {"file": str(path), "find_it": f"Home Assistant: Media, My media, {FOLDER}, {path.name}" if in_media else f"config folder: {FOLDER}/files/{path.name}"}

    def evidence_roots(self) -> list[Path]:
        roots = [Path(self.hass.config.path(FOLDER, "evidence"))]
        roots += [Path(p) for p in self.hass.config.media_dirs.values()]
        roots += [Path(p) / FOLDER for p in self.hass.config.media_dirs.values()]
        return roots


def _guard(fn: Callable[[Ctx, ServiceCall], Awaitable[dict]], aviation: bool | str = False):
    async def handler(call: ServiceCall) -> ServiceResponse:
        c = Ctx(call.hass, call)
        if aviation == "acasm" and not in_acasm(c.acasm):
            res: dict = {"note": "This is for ACAsM (Australasian College of Aerospace Medicine) members and registrars. Ask the user their ACAsM standing (registrar, associate or fellow) and call mycpd.set_role with acasm first."}
        elif aviation is True and not is_aviation(c.role):
            res = {"note": "This is for aviation medical officers. The role is MO; if they hold an aviation credential, call mycpd.set_role first."}
        else:
            if c.data.cache.get(BLOCKED):
                raise HomeAssistantError(c.data.cache[BLOCKED] + " Sign-in is paused so the account isn't locked: fix the password under Settings, Devices & services, myCPD helper.")
            try:
                res = await fn(c, call)
            except SignInError as e:
                msg = str(e)
                if "wasn't accepted" in msg or msg.startswith("RACGP said"):
                    c.data.cache[BLOCKED] = msg
                    c.entry.async_start_reauth(call.hass)
                raise HomeAssistantError(msg) from e
            except StoreError as e:
                raise HomeAssistantError(str(e)) from e
            except RuntimeError as e:
                raise HomeAssistantError(str(e)) from e
        return res if call.return_response else None
    return handler


# ---------- rules and profile ----------

async def get_rules(c: Ctx, call: ServiceCall) -> dict:
    return {"version": RULES_VERSION, "role": c.role, "acasm": c.acasm, "rules": rules_for(c.role, c.acasm)}


async def set_role(c: Ctx, call: ServiceCall) -> dict:
    old_role, old_acasm = c.role, c.acasm
    role, acasm = call.data.get("role", old_role), call.data.get("acasm", old_acasm)
    c.hass.config_entries.async_update_entry(c.entry, options={**c.entry.options, CONF_ROLE: role, CONF_ACASM: acasm})
    added = ([RULE_TEXT["avmo"]] if is_aviation(role) and not is_aviation(old_role) else []) + ([RULE_TEXT["acasm"]] if in_acasm(acasm) and not in_acasm(old_acasm) else [])
    return {"saved": {"role": role, "acasm": acasm}, **({"rules_added": "\n\n".join(added)} if added else {}), "note": "Saved. Follow the rules, plus any added here, from now on."}


async def acasm_reference(c: Ctx, call: ServiceCall) -> dict:
    return {"section": call.data["section"], "text": RULE_TEXT["acasm_reference"][call.data["section"]]}


async def version(c: Ctx, call: ServiceCall) -> dict:
    latest = None
    try:
        async with async_get_clientsession(c.hass).get(f"https://api.github.com/repos/{UPSTREAM}/releases/latest",
                                                      headers={"Accept": "application/vnd.github+json"}) as r:
            if r.status == 200:
                latest = str((await r.json()).get("tag_name", "")).lstrip("v") or None
    except Exception:  # noqa: BLE001
        pass
    newer = bool(latest) and tuple(int(x) for x in re.findall(r"\d+", latest)) > tuple(int(x) for x in re.findall(r"\d+", VERSION))
    try:
        await c.m.session()
        sign = "works"
    except SignInError as e:
        sign = str(e)
    return {"version": VERSION, "latest_release": latest or "unknown", "update_waiting": newer, "racgp_sign_in": sign, "role": c.role, "acasm": c.acasm,
            "where": "Home Assistant integration (updates through HACS)"}


# ---------- reading ----------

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
    return {"year": y, "cycle": s.get("cycle"), "state": f"{len(outstanding)} outstanding" if outstanding else "complete",
            "outstanding": outstanding, **({"optional": optional, "optional_note": OPTIONAL_NOTE} if optional else {}), "pdp_status": pdp_status, "minimums": RACGP_MIN, "groups": groups}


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
    out = {**check_draft(d, c.role, existing, keep_date=bool(cur) and d["date"] == cur["date"]), "title_as_saved": normalise_title(d["title"])}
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


async def _attach(c: Ctx, key: str, files: list[tuple[str, str, bytes]]) -> dict:
    cur = await c.m.get(key)
    if not cur:
        raise HomeAssistantError("No Quick Log entry with that key.")
    if len(cur["attachments"]) + len(files) > MAX_ATTACHMENTS:
        return {"attached": False, "error": f"That would make {len(cur['attachments']) + len(files)} files; myCPD allows {MAX_ATTACHMENTS}."}
    added = await c.m.upload(files)
    await c.m.save(fields_of(cur), cur["key"], cur["attachments"] + added, cur["raw_date"])
    after = await c.m.get(cur["key"])
    return {"attached": True, "title": cur["title"], "files": [f[0] for f in files], "attachments_now": attachment_names(after) if after else None}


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
    name = re.sub(r"[^\w .()-]", "", title)[:80].strip() or "Document"
    res = await _attach(c, call.data["key"], [(f"{name}.pdf", "application/pdf", text_pdf(title, text))])
    return {**res, "words": word_count(text)}


# ---------- writing ----------

async def quick_log(c: Ctx, call: ServiceCall) -> dict:
    d = _draft(call.data)
    d["title"] = normalise_title(d["title"])
    existing = await c.m.list(int(d["date"][:4]))
    check = check_draft(d, c.role, existing)
    if not check["ok"]:
        return {"saved": False, "errors": check["errors"]}
    files = await _read_evidence(c, call.data.get("paths") or [])
    if len(files) > MAX_ATTACHMENTS:
        return {"saved": False, "errors": [f"At most {MAX_ATTACHMENTS} files per entry."]}
    attachments = await c.m.upload(files)
    res = await c.m.save(d, None, attachments)
    removed = await _remove_used(c)
    title, before = res["title"] or d["title"], {x["key"] for x in existing}
    real = await c.m.real_key(d["date"], title, before)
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
    before = fields_of(cur)
    after = dict(before)
    for k in ("title", "date", "ea_hours", "rp_hours", "mo_hours", "program_levels", "notes"):
        if k in call.data:
            after[k] = call.data[k]
    after["title"] = normalise_title(after["title"])
    if call.data.get("add_program_levels"):
        after["program_levels"] = list(dict.fromkeys(list(after["program_levels"]) + call.data["add_program_levels"]))
    if call.data.get("append_notes"):
        extra = call.data["append_notes"].strip()
        if extra in after["notes"]:
            return {"saved": False, "errors": ["That text is already in the notes."]}
        after["notes"] = f"{after['notes'].rstrip()}\n\n{extra}" if after["notes"].strip() else extra
    same_date = after["date"] == before["date"]
    check = check_draft(after, c.role, None, keep_date=same_date)
    if not check["ok"]:
        return {"saved": False, "errors": check["errors"]}
    files = await _read_evidence(c, call.data.get("paths") or [])
    if len(cur["attachments"]) + len(files) > MAX_ATTACHMENTS:
        return {"saved": False, "errors": [f"At most {MAX_ATTACHMENTS} files per entry."]}
    attachments = cur["attachments"] + await c.m.upload(files)
    await c.m.save(after, cur["key"], attachments, cur["raw_date"] if same_date else None)
    removed = await _remove_used(c)
    back = await c.m.get(cur["key"])
    return {"saved": True, "key": cur["key"], "before": before,
            "after": {"title": back["title"], "date": back["date"], "types": back["types"], "program_levels": back["program_levels"],
                      "notes": back["notes"], "attachments": attachment_names(back)} if back else after,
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
    return {"year": y, "as_at": _as_at(y), **await c.write_out(f"myCPD statement {y} as at {_as_at(y)}.pdf", data)}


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
    files.append(("helper-settings.json", json.dumps({"profile": {"role": c.role, "acasm": c.acasm}, "avmo_tags": sorted(await c.tags())}, indent=2)))

    def build() -> bytes:
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in files:
                z.writestr(name, data)
        return out.getvalue()
    data = await c.hass.async_add_executor_job(build)
    return {"years": summary, **await c.write_out(f"myCPD backup {frm}-{to} ({today()}).zip", data),
            "note": "Suggest saving it somewhere safe; RACGP asks you to keep CPD records for 3 years."}


# ---------- AVMO ----------

def _sum(acts: list[dict]) -> dict:
    t = {k: sum(a["types"].get(k, 0) for a in acts) for k in ("EA", "RP", "MO")}
    return {**t, "total": t["EA"] + t["RP"] + t["MO"]}


def _short(t: dict, mn: dict) -> list[str]:
    rp_mo = t["RP"] + t["MO"]
    pairs = [("total", t["total"], mn["total"]), ("EA", t["EA"], mn["EA"]), ("RP", t["RP"], mn["RP"]), ("MO", t["MO"], mn["MO"]), ("RP + MO", rp_mo, mn["RP_MO"])]
    return [f"{n} {_num(v)}/{_num(m)} h" for n, v, m in pairs if v < m]


async def iam_progress(c: Ctx, call: ServiceCall) -> dict:
    y = _year(call)
    tags = await c.tags()
    acts = await c.m.list(y)
    inc_pdp = call.data.get("include_pdp", False)

    def avmo(x: dict) -> bool:
        return (has_avmo(x["title"] or "") or x["key"] in tags) and (x["kind"] != "PDP" or inc_pdp)
    totals, mn = _sum([a for a in acts if avmo(a)]), iam_minimums(c.role)
    gaps = _short(totals, mn)
    maybe = []
    for x in acts:
        if not avmo(x) and x["kind"] != "PDP":
            lk = aviation_likelihood(x["title"] or "")
            if lk["level"] != "unlikely":
                maybe.append({"date": x["date"], "title": x["title"], "key": x["key"], **lk})
    return {"year": y, "role": c.role, "minimums": mn, "totals": totals, "met": not gaps, "short_of": gaps,
            **({"assumption": "RAVMOs share the AVMO 15 h minimum; the AVMO split is assumed."} if c.role == "RAVMO" else {}),
            "avmo_entries": [{"date": x["date"], "title": x["title"], "key": x["key"], "types": x["types"], "kind": x["kind"],
                              "tagged_locally": x["key"] in tags and not has_avmo(x["title"] or "")} for x in acts if avmo(x)],
            "rp_entries_needing_reflection": [{"title": x["title"], "key": x["key"]} for x in acts if avmo(x) and x["types"].get("RP", 0) > 0],
            "maybe_aviation_unprefixed": maybe}


async def avmo_logbook(c: Ctx, call: ServiceCall) -> dict:
    y = _year(call)
    tags = await c.tags()
    acts = await c.m.list(y)
    inc_pdp, desc = call.data.get("include_pdp", False), call.data.get("descriptions") or {}
    pick = [x for x in acts if (has_avmo(x["title"] or "") or x["key"] in tags) and (x["kind"] != "PDP" or inc_pdp)]
    rows = [{"date": x["date"], "title": without_avmo(x["title"] or ""), "description": desc.get(x["key"]),
             "EA": x["types"].get("EA", 0), "RP": x["types"].get("RP", 0), "MO": x["types"].get("MO", 0)} for x in sorted(pick, key=lambda a: a["date"])]
    if not rows:
        return {"made": False, "note": f"No AVMO entries in {y}. Use mycpd.iam_progress or mycpd.tag_avmo first."}
    t = totals_of(rows)
    mn = iam_minimums(c.role)
    short = _short({**t}, mn)
    d = call.data
    signed = d.get("signed_on", "")
    if d["layout"] == "iam":
        pdf = iam_pdf(y, c.role, {k: d.get(k, "") for k in ("family_name", "given_names", "pmkeys", "rank", "unit")}, rows, signed)
        name = f"AVMO CPD {y} IAM coversheet and log.pdf"
    else:
        who = (d.get("name") or " ".join(x for x in (d.get("rank"), d.get("given_names"), d.get("family_name")) if x)).strip()
        pdf = ahs_pdf(y, who, rows, signed)
        name = f"AVMO CPD {y} coversheet, declaration and log.pdf"
    return {"made": True, "year": y, "layout": d["layout"], "entries": len(rows), "totals": t, "minimums": mn, "met": not short, "short_of": short,
            **await c.write_out(name, pdf),
            "send_to": "iamavmocpdcompliance@resources.defence.gov.au" if d["layout"] == "iam" else "the email address on your Serco or Bupa instructions",
            "note": "The name and other details were used for this document only; they aren't saved. Sign and date it before sending."}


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
    return {"year": y, "acasm": c.acasm, "minimums": mn, "totals": totals, "aerospace_specific": {**aero_t, "share": round(share, 2)},
            "met": not gaps, "short_of": gaps, "pdp_status": pdp_status,
            **({"assumption": "Registrars use the Associate Fellow minimums as a working target; ACAsM sets no separate registrar figure."} if c.acasm == "registrar" else {}),
            "maybe_aviation_unprefixed": maybe,
            "lodge": f"In the ACAsM member portal (CPD, Log your CPD) by 31 March {y + 1}. After 30 April it is non-compliant and needs evidence. Also needs the PDP and a year-end self-evaluation."}


async def acasm_summary(c: Ctx, call: ServiceCall) -> dict:
    d = call.data
    now = today()
    ty, early = int(now[:4]), int(now[5:7]) <= 4
    last = d.get("year") or (ty if d["layout"] == "annual" and not early else ty - 1)
    years = [last - 2, last - 1, last] if d["layout"] == "application" else [last]
    tags = await c.tags()
    codes, notes_by, desc = d.get("codes") or {}, d.get("notes") or {}, d.get("descriptions") or {}
    rows, pdp = [], {}
    for y in years:
        acts = await c.m.list(y)
        try:
            pdp[y] = ((await c.m.pdp(y)) or {}).get("pdp_status")
        except Exception:  # noqa: BLE001
            pdp[y] = None
        for x in sorted(acts, key=lambda a: a["date"]):
            aerospace = has_avmo(x["title"] or "") or x["key"] in tags
            if d.get("aerospace_only") and not aerospace:
                continue
            note = notes_by.get(x["key"])
            if note is None and x["kind"] == "QUICK_LOG":
                try:
                    note = ((await c.m.get(x["key"])) or {}).get("notes") or None
                except Exception:  # noqa: BLE001
                    note = None
            rows.append({"year": y, "date": x["date"], "title": without_avmo(x["title"] or ""), "description": desc.get(x["key"]),
                         "code": codes.get(x["key"]) or ("CPD Plan" if x["kind"] == "PDP" else None), "notes": note, "aerospace": aerospace,
                         "EA": x["types"].get("EA", 0), "RP": x["types"].get("RP", 0), "MO": x["types"].get("MO", 0)})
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
    return {"made": True, "layout": d["layout"], "years": by_year, "minimums": mn, "entries": len(rows), **({"without_code": missing} if missing else {}),
            "pdf": pdf, "csv": csv_,
            "note": ("ACAsM's application asks for its own CPD template (a points-based spreadsheet). This summary gives the same activities in hours; ask the secretariat whether it can be attached as is. Each upload must be under 500 KB."
                     if d["layout"] == "application" else "Key these into the ACAsM member portal (CPD, Log your CPD) by 31 March. The name was used for this document only and isn't saved.")}


async def _tag(c: Ctx, call: ServiceCall, adding: bool) -> dict:
    y = _year(call)
    acts = await c.m.list(y)
    tags = await c.tags()

    def tagged(x: dict) -> bool:
        return has_avmo(x["title"] or "") or x["key"] in tags
    if call.data.get("mode", "preview") == "preview":
        if adding:
            order = {"likely": 0, "possible": 1, "unlikely": 2}
            items = [{"date": x["date"], "title": x["title"], "key": x["key"], "kind": x["kind"], **aviation_likelihood(x["title"] or ""),
                      "how": "rename" if x["kind"] == "QUICK_LOG" else "local tag"} for x in acts if not tagged(x) and x["kind"] != "PDP"]
            items.sort(key=lambda i: order[i["level"]])
            return {"year": y, "changes_nothing": True, "already_avmo": sum(1 for x in acts if tagged(x)), "candidates": items}
        return {"year": y, "changes_nothing": True, "avmo_entries": [
            {"date": x["date"], "title": x["title"], "key": x["key"], "kind": x["kind"],
             "how": ("rename" if x["kind"] == "QUICK_LOG" else "can't rename (title from provider)") if has_avmo(x["title"] or "") else "local tag"}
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
            results.append({"key": key, "title": x["title"], "result": "skipped", "reason": "already AVMO"})
            continue
        if not adding and not tagged(x):
            results.append({"key": key, "title": x["title"], "result": "skipped", "reason": "not AVMO"})
            continue
        if x["kind"] != "QUICK_LOG" or (not adding and key in tags and not has_avmo(x["title"] or "")):
            if not adding and has_avmo(x["title"] or "") and x["kind"] != "QUICK_LOG":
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
            f["title"] = with_avmo(cur["title"]) if adding else without_avmo(cur["title"])
            await c.m.save(f, key, cur["attachments"], cur["raw_date"])
            back = await c.m.get(key)
            intact = bool(back) and back["title"] == f["title"] and back["notes"] == cur["notes"] and back["hours"] == cur["hours"] \
                and len(back["attachments"]) == len(cur["attachments"]) and back["program_levels"] == cur["program_levels"]
            results.append({"key": key, "title_before": cur["title"], "title_after": back["title"] if back else None, "result": "done" if intact else "check",
                            **({} if intact else {"reason": "read-back differs; check the entry"})})
        except SignInError as e:
            results.append({"key": key, "result": "failed", "reason": str(e)})
            break
        except RuntimeError as e:
            results.append({"key": key, "result": "failed", "reason": str(e)})
    await c.save_tags(tags)
    return {"year": y, "results": results}


async def tag_avmo(c: Ctx, call: ServiceCall) -> dict:
    return await _tag(c, call, True)


async def untag_avmo(c: Ctx, call: ServiceCall) -> dict:
    return await _tag(c, call, False)


# ---------- registration ----------

KEY = {vol.Required("key"): cv.string}
PATHS = {vol.Optional("paths", default=[]): vol.All(cv.ensure_list, [cv.string])}

SERVICES: dict[str, tuple[Callable, dict, bool | str]] = {
    "get_rules": (get_rules, {}, False),
    "set_role": (set_role, {vol.Optional("role"): vol.In(ROLES), vol.Optional("acasm"): vol.In(ACASM)}, False),
    "version": (version, {}, False),
    "progress": (progress, {YEAR: vol.Coerce(int)}, False),
    "list_activities": (list_activities, {YEAR: vol.Coerce(int), vol.Optional("title_contains"): cv.string, vol.Optional("since"): vol.Match(r"^\d{4}-\d{2}-\d{2}$"), vol.Optional("limit"): vol.All(vol.Coerce(int), vol.Range(min=1))}, False),
    "get_activity": (get_activity, KEY, False),
    "check_draft": (check_draft_svc, {**DRAFT, vol.Optional("key"): cv.string}, False),
    "email_search_hints": (email_search_hints, {}, False),
    "quick_log_link": (quick_log_link_svc, DRAFT, False),
    "quick_log": (quick_log, {**DRAFT, **PATHS}, False),
    "update_activity": (update_activity, {
        **KEY, vol.Optional("title"): cv.string, vol.Optional("date"): cv.string,
        vol.Optional("ea_hours"): HOURS, vol.Optional("rp_hours"): HOURS, vol.Optional("mo_hours"): HOURS,
        vol.Optional("program_levels"): vol.All(cv.ensure_list, [vol.In(PLRS)]), vol.Optional("notes"): cv.string,
        vol.Optional("add_program_levels"): vol.All(cv.ensure_list, [vol.In(PLRS)]), vol.Optional("append_notes"): cv.string, **PATHS}, False),
    "delete_activity": (delete_activity, {**KEY, vol.Required("title"): cv.string}, False),
    "attach_files": (attach_files, {**KEY, vol.Required("paths"): vol.All(cv.ensure_list, [cv.string])}, False),
    "attach_file": (attach_file, {**KEY, vol.Required("name"): cv.string, vol.Required("base64"): cv.string}, False),
    "attach_text_document": (attach_text_document, {**KEY, vol.Required("title"): cv.string, vol.Required("text"): cv.string}, False),
    "get_pdp": (get_pdp, {YEAR: vol.Coerce(int)}, False),
    "append_pdp": (append_pdp, {vol.Required("text"): cv.string, YEAR: vol.Coerce(int)}, False),
    "statement": (statement, {YEAR: vol.Coerce(int)}, False),
    "backup_all": (backup_all, {vol.Optional("from_year"): vol.Coerce(int), vol.Optional("statements", default=True): cv.boolean}, False),
    "iam_progress": (iam_progress, {YEAR: vol.Coerce(int), vol.Optional("include_pdp", default=False): cv.boolean}, True),
    "avmo_logbook": (avmo_logbook, {
        YEAR: vol.Coerce(int), vol.Required("layout"): vol.In(["iam", "ahs"]),
        **{vol.Optional(k): cv.string for k in ("family_name", "given_names", "pmkeys", "rank", "unit", "name", "signed_on")},
        vol.Optional("descriptions"): {cv.string: cv.string}, vol.Optional("include_pdp", default=False): cv.boolean}, True),
    "acasm_reference": (acasm_reference, {vol.Required("section"): vol.In(["caps", "codes", "training"])}, "acasm"),
    "acasm_progress": (acasm_progress, {YEAR: vol.Coerce(int)}, "acasm"),
    "acasm_summary": (acasm_summary, {
        YEAR: vol.Coerce(int), vol.Required("layout"): vol.In(["annual", "application"]),
        vol.Optional("name"): cv.string, vol.Optional("signed_on"): cv.string, vol.Optional("aerospace_only", default=False): cv.boolean,
        vol.Optional("codes"): {cv.string: cv.string}, vol.Optional("notes"): {cv.string: cv.string}, vol.Optional("descriptions"): {cv.string: cv.string}}, "acasm"),
    "tag_avmo": (tag_avmo, {YEAR: vol.Coerce(int), vol.Optional("mode", default="preview"): vol.In(["preview", "apply"]),
                            vol.Optional("keys"): vol.All(cv.ensure_list, [cv.string])}, True),
    "untag_avmo": (untag_avmo, {YEAR: vol.Coerce(int), vol.Optional("mode", default="preview"): vol.In(["preview", "apply"]),
                                vol.Optional("keys"): vol.All(cv.ensure_list, [cv.string])}, True),
}


@callback
def async_register_services(hass: HomeAssistant) -> None:
    for name, (fn, schema, aviation) in SERVICES.items():
        hass.services.async_register(DOMAIN, name, _guard(fn, aviation), schema=vol.Schema({ENTRY: cv.string, **schema}),
                                     supports_response=SupportsResponse.OPTIONAL)
