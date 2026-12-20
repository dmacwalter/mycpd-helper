"""Rules and draft checks, ported from the Cloudflare helper's rules.ts.
The rules text and aviation word lists come from rules.json, which is made
from rules.ts so both versions say the same thing."""
from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path
from urllib.parse import quote

from .client import today
from .const import NOTES_MAX, PLRS

_R = json.loads((Path(__file__).parent / "rules.json").read_text())
RULES_VERSION = _R["version"]
RULE_TEXT = _R
LIKELY, POSSIBLE = _R["aviation_likely"], _R["aviation_possible"]
EMAIL_HINTS = _R["email_hints"]


def _re(source: str, flags: str) -> re.Pattern:
    return re.compile(source, re.I if "i" in flags else 0)


# Same patterns as rules.ts (exported into rules.json).
PLR_WORDS = {k: [_re(src, fl) for src, fl in v] for k, v in _R["plr_words"].items()}
AI_TELLS = [(name, _re(src, fl)) for name, src, fl in _R["ai_tells"]]


def plr_mentioned(level: str, notes: str) -> bool:
    """The notes engage a PLR: its code (e.g. "EP:"), its full name or the topics it covers."""
    return any(p.search(notes or "") for p in PLR_WORDS.get(level, []))


def ai_tells(notes: str) -> list[str]:
    """Phrases that make CPD notes read as machine-written. Warnings only."""
    return [name for name, p in AI_TELLS if p.search(notes or "")]

HA_NOTES = """Using this helper in Home Assistant
- The tools above are Home Assistant actions in the mycpd domain (mycpd.check_draft, mycpd.quick_log and so on). Call them with return_response. Where the rules name evidence_upload_link or attach_uploads, use mycpd.attach_files instead; attach_file is mycpd.attach_file.
- DAMEs: mycpd.casa_progress shows what since the last designation renewal would count at CASA re-appointment and the likely period. CASA (for DAMEs) and RACGP must be met; IAM, Serco and ACAsM are advisory.
- Evidence from the chat: call mycpd.evidence_upload_link (key, filename, size), then either PUT the file from your code sandbox to its put_url (curl -T) or, if the sandbox can't reach that address, give the user the page link to open on their phone and pick the file. Then call mycpd.attach_uploads (key, upload_id, and the SHA-256 if you have it). mycpd.attach_file (base64) is only for tiny files under about 100 KB. Files the user put in Home Assistant themselves (Media, or the config folder's mycpd/evidence) go through mycpd.attach_files. Evidence is deleted from Home Assistant once it's in myCPD. For a document you wrote with the user (such as a reflection), use mycpd.attach_text_document after their yes; reflections are named "Reflection - <entry title>.pdf".
- Year-end: mycpd.year_end_forms makes the official sets from the profile (mycpd.set_role sets it). Blank official forms come from the user's copy in Media, mycpd, templates, or the maintainer's store; a form the helper doesn't recognise is refused.
- Statements, forms and backups are saved in Home Assistant (Media, My media, the mycpd folder) and each result has a download link valid for an hour: fetch it from your sandbox to show or check the file, or give it to the user. return_content: true returns the file itself (up to 2 MB). Nothing is sent anywhere else."""

# Requirements myCPD may show that GPs don't need: listed as optional, never as
# outstanding. Same pattern as rules.ts.
_OPTIONAL_RE = re.compile(r"advanced\s+life\s+support\s*(2|ii)\b|\bals\s*-?\s*(2|ii)\b", re.I)
OPTIONAL_NOTE = "Optional for GPs: not needed to meet the RACGP requirements, so not counted as outstanding."


def is_optional_requirement(code: str | None, name: str | None) -> bool:
    return bool(_OPTIONAL_RE.search(str(name or "")) or _OPTIONAL_RE.search(str(code or "")))


RACGP_MIN = {"total": 50, "EA": 12.5, "RP": 5, "MO": 5, "RP_MO": 25}


def is_aviation(role: str | None) -> bool:
    return role in ("AVMO", "SAVMO", "RAVMO")


def in_acasm(acasm: str | None) -> bool:
    return acasm in ("registrar", "associate", "fellow")


def rules_for(role: str | None, acasm: str | None = None) -> str:
    return "\n\n".join([_R["racgp"]] + ([_R["avmo"]] if is_aviation(role) else []) + ([_R["acasm"]] if in_acasm(acasm) else []) + [HA_NOTES])


def acasm_minimums(acasm: str | None) -> dict:
    """ACAsM CPD minimums: Fellows 50 h; Associate Fellows (and registrars, as a working target) 25 h."""
    if acasm == "fellow":
        return {"total": 50, "EA": 12.5, "RP": 5, "MO": 5, "RP_MO": 25, "specialty_share": 0.5}
    return {"total": 25, "EA": 6.25, "RP": 2.5, "MO": 2.5, "RP_MO": 12.5, "specialty_share": 0.5}


def iam_minimums(role: str | None) -> dict:
    if role == "SAVMO":
        return {"total": 50, "EA": 12.5, "RP": 5, "MO": 5, "RP_MO": 25}
    return {"total": 15, "EA": 5, "RP": 2, "MO": 2, "RP_MO": 7}


_PREFIX = re.compile(r"^\s*avmo\s*:\s*", re.I)


def has_avmo(t: str) -> bool:
    return bool(_PREFIX.match(t or ""))


def with_avmo(t: str) -> str:
    return "AVMO: " + _PREFIX.sub("", t or "").strip()


def without_avmo(t: str) -> str:
    return _PREFIX.sub("", t or "").strip()


def normalise_title(t: str) -> str:
    return with_avmo(t) if has_avmo(t) else (t or "").strip()


def _word(w: str) -> re.Pattern:
    return re.compile(rf"(?<![a-z0-9]){re.escape(w)}(?![a-z0-9])")


_LIKELY_RE = [(w, _word(w)) for w in LIKELY]
_POSSIBLE_RE = [(w, _word(w)) for w in POSSIBLE]


def aviation_likelihood(title: str) -> dict:
    """Whole words only, so "supervision" doesn't match "vision"."""
    t = (title or "").lower()
    hit = [w for w, p in _LIKELY_RE if p.search(t)]
    if hit:
        return {"level": "likely", "matched": hit}
    hit = [w for w, p in _POSSIBLE_RE if p.search(t)]
    return {"level": "possible", "matched": hit} if hit else {"level": "unlikely", "matched": []}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", without_avmo(s).lower())).strip()


def _similar(a: str, b: str) -> bool:
    x, y = _norm(a), _norm(b)
    if not x or not y:
        return False
    if x == y or x in y or y in x:
        return True
    wa, wb = set(x.split()), set(y.split())
    common = len([w for w in wa if len(w) > 2 and w in wb])
    return common / max(1, min(len(wa), len(wb))) >= 0.6


def check_draft(d: dict, role: str | None = None, existing: list | None = None, today_: str | None = None, keep_date: bool = False) -> dict:
    errors, warnings = [], []
    now = today_ or today()
    title = (d.get("title") or "").strip()
    if not title:
        errors.append("A title is needed.")
    date = d.get("date") or ""
    try:
        dt.date.fromisoformat(date)
        ok_date = bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", date))
    except ValueError:
        ok_date = False
    if not ok_date:
        errors.append("The date must be a real date, YYYY-MM-DD.")
    elif not keep_date:  # an edit that keeps the entry's date isn't re-checked against the logging window
        if date > now:
            errors.append("The date is in the future.")
        ty, tm, td = (int(x) for x in now.split("-"))
        y = int(date[:4])
        grace = y == ty - 1 and (tm < 2 or (tm == 2 and td <= 28))
        if y < ty and not grace:
            errors.append(f"{y} is closed for logging (the previous year can be logged until 28 February).")
    hrs = {"EA": d.get("ea_hours") or 0, "RP": d.get("rp_hours") or 0, "MO": d.get("mo_hours") or 0}
    for k, v in hrs.items():
        if not isinstance(v, (int, float)) or v < 0 or round(v * 2) != v * 2:
            errors.append(f"{k} hours must be in 0.5 h steps.")
    total = sum(v for v in hrs.values() if isinstance(v, (int, float)))
    if total <= 0:
        errors.append("No hours given.")
    if total > 24:
        warnings.append(f"{total} h is a lot for one entry: check it isn't several activities.")
    notes = d.get("notes") or ""
    if len(notes) > NOTES_MAX:
        errors.append(f"Notes are {len(notes)} characters; myCPD allows {NOTES_MAX} ({len(notes) - NOTES_MAX} over).")
    levels = d.get("program_levels") or []
    bad = [x for x in levels if x not in PLRS]
    if bad:
        errors.append(f"Unknown program level {', '.join(bad)} (use CSP, HI or EP).")
    if hrs["MO"] > 0 and not re.search(r"\b(audit|data|records?|chart|notes review|reviewed (my|our)|pdsa|qi\b|quality improvement|outcome|results)", notes, re.I):
        warnings.append("MO is claimed but the notes don't say how patient or work data was used.")
    if hrs["RP"] > 0 and not re.search(r"\b(feedback|reflect|review|discuss|peer|supervis|mentor)", notes, re.I):
        warnings.append("RP is claimed but the notes don't say what feedback or review of own practice happened.")
    for lv in levels:
        if lv in PLRS and not plr_mentioned(lv, notes):
            warnings.append(f"{lv} is ticked but the notes don't say how the activity engaged it.")
    tells = ai_tells(notes)
    if tells:
        warnings.append(f"The notes may read as AI-written ({', '.join(tells)}). Reword in the user's own words.")
    if re.search(r"\bpdp\b|professional development plan", title, re.I):
        warnings.append("This looks like the PDP. Don't Quick Log the PDP: it's completed in myCPD and has its own entry.")
    if re.search(r"\bracgp\b|gplearning|check program", title, re.I):
        warnings.append("RACGP and accredited-provider activities usually arrive in myCPD by themselves. Check it isn't already there.")
    if is_aviation(role) and not has_avmo(title):
        a = aviation_likelihood(title)
        if a["level"] != "unlikely":
            warnings.append(f'This may be aviation-related ({", ".join(a["matched"])}). If so, start the title "AVMO: ".')
    if has_avmo(title) and not re.match(r"^AVMO: \S", title):
        warnings.append(f'Write the prefix exactly as "AVMO: " (it will be saved as "{with_avmo(title)}").')
    if is_aviation(role) and has_avmo(title) and hrs["RP"] > 0:
        warnings.append("IAM: RP needs a written reflection attached as evidence (250 words is a guide; a short specific one is fine, a few words isn't).")
    if is_aviation(role) and has_avmo(title) and hrs["MO"] > 0 and not re.search(r"\b(asam|acasm|casa)\b", f"{title} {notes}", re.I):
        warnings.append("IAM: MO needs a genuine audit, QA or data element with evidence; a conference or case discussion is EA.")
    for e in existing or []:
        if e.get("date") == date and _similar(e.get("title") or "", title):
            warnings.append(f'Possible duplicate: "{e["title"]}" on {e["date"]}' + (f' ({e["kind"]})' if e.get("kind") else "") + ".")
    out = {"ok": not errors, "errors": errors, "warnings": warnings, "total_hours": total, "notes_length": len(notes), "notes_limit": NOTES_MAX}
    if len(notes) > NOTES_MAX:
        out["notes_over_by"] = len(notes) - NOTES_MAX
    return out


def quick_log_link(d: dict) -> str:
    p = [("logName", d.get("title") or "")]
    for k in ("ea_hours", "rp_hours", "mo_hours"):
        if d.get(k):
            p.append((k, str(d[k])))
    p.append(("date", f"{d.get('date')}T12:00:00"))
    if d.get("program_levels"):
        p.append(("program_levels", "|".join(d["program_levels"])))
    if d.get("notes"):
        p.append(("notes", d["notes"]))
    return "https://mycpd.racgp.org.au/log?" + "&".join(f"{k}={quote(v, safe='')}" for k, v in p)
