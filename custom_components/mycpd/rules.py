"""Rules and draft checks, ported from the Cloudflare helper's rules.ts.
The rules text and aviation word lists come from rules.json, which is made
from rules.ts so both versions say the same thing."""
from __future__ import annotations

import datetime as dt
import json
import math
import re
from pathlib import Path
from urllib.parse import quote

from .client import today
from .const import COLLEGES, DECLARATION_LINE, DECLARATION_NEXT, DECLARE_AND_SAVE, EVIDENCE_NEEDED, NEW_FORM, NEW_FORM_NEXT, TYPE_NEEDED, NOTES_MAX, PLRS, is_new_form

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

ACASM_LOG = _R["acasm_log"]
ACASM_FORMS = _R["acasm_forms"]
AVMO_PATTERNS = {k: _re(src, fl) for k, (src, fl) in _R["avmo_patterns"].items()}


def is_real_date(day: str) -> bool:
    try:
        return bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) and dt.date.fromisoformat(day))
    except ValueError:
        return False


def plr_mentioned(level: str, notes: str) -> bool:
    """The notes engage a PLR: its code (e.g. "EP:"), its full name or the topics it covers."""
    return any(p.search(notes or "") for p in PLR_WORDS.get(level, []))


def ai_tells(notes: str) -> list[str]:
    """Phrases that make CPD notes read as machine-written. Warnings only."""
    return [name for name, p in AI_TELLS if p.search(notes or "")]

HA_NOTES = """Using this helper in Home Assistant
- The tools above are Home Assistant actions in the mycpd domain (mycpd.check_draft and so on). Call them with return_response.
- Evidence the user put in the chat: mycpd.evidence_upload_link (key, filename, size), then curl -T the file from your sandbox to put_url; if the sandbox can't reach it, give the user the page link to open on their phone. Then mycpd.attach_uploads (key, upload_id, sha256 if known). Files already in Home Assistant (Media or mycpd/evidence): mycpd.attach_files. attach_file (base64) only under ~100 KB. Reflections: mycpd.attach_text_document after the user's yes.
- Made files (statements, forms, backups) go to Media, mycpd, with a 1 h download link to fetch from your sandbox or give the user; return_content: true returns the file (up to 2 MB)."""

HA_AVMO_NOTES = """Home Assistant, aviation roles
- Year-end: mycpd.year_end_forms makes the official sets from the profile (mycpd.set_role sets it). Blank official forms come from the user's copy in Media, mycpd, templates, or the maintainer's store; a form the helper doesn't recognise is refused.
- mycpd.blank_forms hands over the blank official forms."""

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


def rules_for(role: str | None, acasm: str | None = None, colleges: list[str] | None = None) -> str:
    return "\n\n".join([_R["racgp"]] + ([_R["avmo"]] if is_aviation(role) else []) + ([_R["acasm"]] if in_acasm(acasm) else []) + ([_R["colleges"]] if colleges else []) + [HA_NOTES] + ([HA_AVMO_NOTES] if is_aviation(role) else []))


# Shown wherever a registrar sees the figures.
ACASM_REGISTRAR_NOTE = "Registrars use the Fellow minimums (50 h) as an assumption: ACAsM's CPD policy covers Fellows and Associate Fellows and gives no registrar figure. Check with the College."


def acasm_minimums(acasm: str | None) -> dict:
    """ACAsM CPD minimums: Fellows (and registrars, as an assumption) 50 h; Associate Fellows 25 h."""
    if acasm in ("fellow", "registrar"):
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


def is_vague_title(t: str) -> bool:
    """A title that doesn't tell an auditor what was done, such as "Import from ..." or one word."""
    t = without_avmo(t)
    return bool(AVMO_PATTERNS["vague_title"].search(t)) or len(t) < 12


# ---------- other colleges (the same as src/colleges.ts) ----------

COLLEGE_DATA = _R["college_data"]


def split_flags(title: str, colleges: list[str] | None = None) -> tuple[bool, list[str], str]:
    """The flags a title starts with (AVMO and the colleges given; default all), and what's left."""
    use = COLLEGES if colleges is None else colleges
    words = "|".join(["AVMO", *(COLLEGE_DATA[c]["flag"] for c in use)]).replace(" ", r"\s+")
    pattern, found, rest = re.compile(rf"\s*({words})\s*:\s*", re.I), set(), title or ""
    while m := pattern.match(rest):
        found.add(re.sub(r"\s+", " ", m.group(1).upper()))
        rest = rest[m.end():]
    return "AVMO" in found, [c for c in COLLEGES if COLLEGE_DATA[c]["flag"] in found], rest.strip()


def join_flags(avmo: bool, colleges: list[str], rest: str) -> str:
    return "".join(f"{f}: " for f in (["AVMO"] if avmo else []) + [COLLEGE_DATA[c]["flag"] for c in COLLEGES if c in colleges]) + rest


def has_college(title: str, college: str) -> bool:
    return college in split_flags(title)[1]


def set_college(title: str, college: str, on: bool) -> str:
    avmo, found, rest = split_flags(title)
    return join_flags(avmo, [*found, college] if on else [c for c in found if c != college], rest)


def college_likelihood(title: str, college: str) -> dict:
    """Whole words in the title only."""
    t = (title or "").lower()
    for level in ("likely", "possible"):
        if hit := [w for w in COLLEGE_DATA[college][level] if _word(w).search(t)]:
            return {"level": level, "matched": hit}
    return {"level": "unlikely", "matched": []}


def normalise_title(t: str, colleges: list[str] | None = None) -> str:
    """As it's saved: flags in capitals and in order. Only the user's own colleges, so others' titles are left alone."""
    avmo, found, rest = split_flags(t, colleges or [])
    return join_flags(avmo, found, rest) if avmo or found else (t or "").strip()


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


def check_draft(d: dict, role: str | None = None, existing: list | None = None, today_: str | None = None, keep_date: bool = False, can_save_new: bool = False, declared: bool = False, colleges: list[str] | None = None) -> dict:
    errors, warnings = [], []
    now = today_ or today()
    title = (d.get("title") or "").strip()
    if not title:
        errors.append("A title is needed.")
    date = d.get("date") or ""
    if not is_real_date(date):
        errors.append("The date must be a real date, YYYY-MM-DD.")
    elif not keep_date:  # an edit that keeps the entry's date isn't re-checked against the logging window
        if date > now:
            errors.append(f"The date is in the future: today is {now} in Brisbane. If the user said today, or gave no date, use {now} and run check_draft again.")
        ty, tm, td = (int(x) for x in now.split("-"))
        y = int(date[:4])
        grace = y == ty - 1 and (tm < 2 or (tm == 2 and td <= 28))
        if y < ty and not grace:
            errors.append(f"{y} is closed for logging (the previous year can be logged until 28 February).")
    hrs = {"EA": d.get("ea_hours") or 0, "RP": d.get("rp_hours") or 0, "MO": d.get("mo_hours") or 0}
    for k, v in hrs.items():
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0 or round(v * 2) != v * 2:
            errors.append(f"{k} hours must be in 0.5 h steps.")
    total = sum(v for v in hrs.values() if isinstance(v, (int, float)))
    if total <= 0:
        errors.append("No hours given.")
    if total > 24:
        warnings.append(f"{total:g} h is a lot for one entry: check it isn't several activities.")
    notes = d.get("notes") or ""
    if len(notes) > NOTES_MAX:
        errors.append(f"Notes are {len(notes)} characters; myCPD allows {NOTES_MAX} ({len(notes) - NOTES_MAX} over).")
    if not keep_date and len(notes.split()) < 10:
        warnings.append("The notes are short for an audit: they say little about what was done, what was learned or what will change. Suggest a fuller version for the user to change, or leave it short if they prefer.")
    new_form = is_new_form(date)
    if new_form and can_save_new and not (d.get("activity_type") or "").strip():
        errors.append(TYPE_NEEDED)
    if new_form and len(notes.strip()) < 3:
        warnings.append(EVIDENCE_NEEDED)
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
    if is_aviation(role) and has_avmo(title) and is_vague_title(title):
        warnings.append("IAM: the log must identify the activity, and this title is vague. Say what it was, who ran it and the topic.")
    for c in colleges or []:
        a = {"level": "unlikely"} if has_college(title, c) else college_likelihood(title, c)
        if a["level"] != "unlikely":
            warnings.append(f'This may be {COLLEGE_DATA[c]["covers"]} ({", ".join(a["matched"])}). If so, start the title "{COLLEGE_DATA[c]["flag"]}: ".')
    for e in existing or []:
        if e.get("date") == date and _similar(e.get("title") or "", title):
            warnings.append(f'Possible duplicate: "{e["title"]}" on {e["date"]}' + (f' ({e["kind"]})' if e.get("kind") else "") + ".")
    ago = 0 if keep_date or not is_real_date(date) else (dt.date.fromisoformat(now) - dt.date.fromisoformat(date)).days
    out = {"ok": not errors, "errors": errors, "warnings": warnings, "today": now,
           **({} if errors or not new_form else {"declaration_next": DECLARE_AND_SAVE} if can_save_new and declared
              else {"declaration": DECLARATION_LINE, "declaration_next": DECLARATION_NEXT} if can_save_new
              else {"how_to_log": f"{NEW_FORM} Use quick_log_link instead. {NEW_FORM_NEXT}"}),
           **({"date_note": f"The draft is dated {ago} day{'' if ago == 1 else 's'} before today. If the user said today, or gave no date, use {now}."} if ago > 0 else {}), "total_hours": total, "notes_length": len(notes), "notes_limit": NOTES_MAX}
    if len(notes) > NOTES_MAX:
        out["notes_over_by"] = len(notes) - NOTES_MAX
    return out


def quick_log_link(d: dict) -> str:
    if is_new_form(d.get("date")):
        p = [("activity_details", d.get("title") or "")] + ([("logName", d["activity_type"])] if d.get("activity_type") else [])
    else:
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


def year_end_guide() -> str:
    return _R.get("year_end_guide", "")


# ---------- ACAsM registrar log book (same as acasm-log.ts, from the same lists) ----------

def _log_line(line: str) -> tuple[str, dict[str, str]]:
    parts = [s.strip() for s in line.split(";") if s.strip()]
    first = parts[0] if parts else ""
    kinds = ACASM_LOG["kinds"]
    kind = next((k for k in kinds if k.lower() == first.lower()), None)
    if not kind:
        raise ValueError(f'"{first}" isn\'t one of: {", ".join(kinds)} (or none).')
    allowed, given = ACASM_LOG["fields"][kinds[kind][0]], {}
    for part in parts[1:]:
        m = re.match(r"(\w+)\s*:\s*(.+)$", part)
        if not m or m.group(1).lower() not in allowed:
            raise ValueError(f'Can\'t use "{part}": a {kind} takes {", ".join(allowed)}, written as "field: value" with ; between them.')
        given[m.group(1).lower()] = m.group(2)
    return kind, given


def form_values(form: str, a: dict) -> dict[str, str]:
    """The values for one of ACAsM's registrar forms, checked; raises with everything that's wrong."""
    f, out, bad = ACASM_FORMS["forms"][form], {}, []
    for k, top in ACASM_FORMS["people"].items():
        v = str(a.get(k) or "").strip()
        if len(v) > top:
            bad.append(f"{k} is {len(v)} characters; the form holds {top}.")
        if v:
            out[k] = v
    for k, raw in (a.get("fields") or {}).items():
        d, v = f["fields"].get(k), str(raw or "").strip()
        if not d:
            bad.append(f"{k} isn't a field the registrar fills in on this form.")
            continue
        if not v:
            continue
        if d.get("choices") and v not in d["choices"]:
            bad.append(f"{k} must be one of: {', '.join(d['choices'])}.")
        elif len(v) > d["max"]:
            bad.append(f"{k} is {len(v)} characters; the form holds about {d['max']}.")
        out[k] = v
    if re.search(ACASM_FORMS["identifier"], "\n".join(out.values()), re.I):
        bad.append("Something here looks like a person's reference number or date of birth. Take it out first.")
    if bad:
        raise ValueError(" ".join(bad))
    semester, year = a.get("semester"), a.get("year")
    if f["term"] == "text":
        if semester or year:
            out["term"] = ", ".join(s for s in (f"Semester {semester}" if semester else "", str(year or "")) if s)
    else:
        out |= {k: str(v) for k, v in (("semester", semester), ("year", year)) if v}
    return out


def sort_log(acts: list[dict], details: dict[str, dict], tags: set[str], lines: dict[str, str]) -> tuple[list[dict], dict]:
    """Rows ready for the log, and the entries sorted, unsorted and with problems."""
    rows, ready, unsorted, problems = [], [], [], []
    own, identifier = re.compile(ACASM_LOG["line"], re.I | re.M), re.compile(ACASM_LOG["identifier"], re.I)
    for x in sorted((a for a in acts if a["kind"] != "PDP"), key=lambda a: a["date"] + a["key"]):
        at = {"key": x["key"], "date": x["date"], "title": x["title"]}
        d, title = details.get(x["key"]) or {"notes": "", "files": []}, without_avmo(x["title"] or "")
        given = lines.get(x["key"])
        found = own.findall(d["notes"]) if given is None else given.split("\n")
        todo = [s for s in (re.sub(r"^\s*ACAsM log:", "", f, flags=re.I).strip() for f in found) if s]
        if not todo:
            if has_avmo(x["title"] or "") or x["key"] in tags:
                unsorted.append({**at, "suggested": next((k for k, p in ACASM_LOG["guesses"] if re.search(p, title, re.I)), None)})
            continue
        for line in todo:
            if line.lower() == "none":  # looked at, and doesn't belong in the log
                continue
            try:
                kind, g = _log_line(line)
                sheet, *kind_type = ACASM_LOG["kinds"][kind]
                names = ACASM_LOG["fields"][sheet]
                cols = {names[0]: title}
                if "notes" in names:
                    cols["notes"] = own.sub("", d["notes"]).strip()
                if "documentation" in names:
                    cols["documentation"] = "; ".join(d["files"])
                cols = {k: v for k, v in {**cols, **g}.items() if v}
                if identifier.search("\n".join(cols.values())):
                    raise ValueError("This looks like it has someone's aviation reference number in it. Take it out of the myCPD entry first.")
            except ValueError as e:
                problems.append({**at, "problem": str(e)})
                continue
            rows.append({"sheet": sheet, "date": x["date"], **({"type": kind_type[0]} if kind_type else {}), **cols})
            ready.append({**at, "goes_under": kind, "columns": cols, "blank": [n for n in names if n != "notes" and n not in cols],
                          **({"line_to_save": f"ACAsM log: {line}"} if given is not None else {})})
    return rows, {"ready": ready, "unsorted": unsorted, "problems": problems}
