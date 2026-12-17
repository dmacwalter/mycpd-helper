"""Year-end AVMO logbooks and declarations as PDFs (own layout), ported from
logbook.ts. Personal details are passed in for one document and never saved.
Signatures are left blank."""
from __future__ import annotations

from .pdf import Doc
from .rules import iam_minimums

MARK = "OFFICIAL: Sensitive // Personal Privacy"


def _dmy(d: str) -> str:
    return f"{d[8:10]}/{d[5:7]}/{d[0:4]}" if d else ""


def _h(n: float) -> str:
    return f"{n:g}" if n else "0"


def totals_of(rows: list[dict]) -> dict:
    t = {k: sum(r[k] for r in rows) for k in ("EA", "RP", "MO")}
    return {**t, "RP_MO": t["RP"] + t["MO"], "total": t["EA"] + t["RP"] + t["MO"]}


def _log_rows(rows: list[dict], t: dict) -> list[list[str]]:
    out = [[_dmy(r["date"]), f"{r['title']}. {r['description']}" if r.get("description") else r["title"], _h(r["EA"]), _h(r["RP"]), _h(r["MO"])] for r in rows]
    return out + [["Total", "", _h(t["EA"]), _h(t["RP"]), _h(t["MO"])]]


def iam_pdf(year: int, role: str, p: dict, rows: list[dict], signed_on: str = "") -> bytes:
    t, mn = totals_of(rows), iam_minimums(role)
    shown_role = "" if role == "MO" else role
    d = Doc(f"{MARK}. AVMO CPD {year}. From RACGP myCPD via CPD helper.")
    d.para(MARK, 8, True)
    d.heading(f"AVMO Continuing Professional Development Coversheet {year}")
    d.para("Institute of Aviation Medicine (IAM). The same information as the IAM coversheet and log templates.", 9)
    d.fields([("PMKeyS", p.get("pmkeys", "")), ("Rank or Title", p.get("rank", "")), ("Family Name", p.get("family_name", "")),
              ("Given Name(s)", p.get("given_names", "")), ("Unit", p.get("unit", "")), ("AVMO Role", shown_role)])
    d.heading("CPD Requirements", 11)
    d.table(["", "SAVMO", "AVMO / RAVMO"], [2, 3, 3], [
        ["Total", "50 h", "15 h"],
        ["Educational Activities (EA)", "at least 12.5 h", "at least 5 h"],
        ["Reviewing Performance (RP) and Measuring Outcomes (MO)", "at least 25 h combined, at least 5 h in each", "at least 7 h combined, at least 2 h in each"],
    ], size=8.5)
    d.heading("CPD Summary", 11)
    d.table(["Category", "Hours claimed", "Minimum"], [4, 2, 2], [
        ["Educational Activities (EA)", _h(t["EA"]), _h(mn["EA"])],
        ["Reviewing Performance (RP)", _h(t["RP"]), _h(mn["RP"])],
        ["Measuring Outcomes (MO)", _h(t["MO"]), _h(mn["MO"])],
        ["Combined total RP/MO", _h(t["RP_MO"]), _h(mn["RP_MO"])],
        ["Total", _h(t["total"]), _h(mn["total"])],
    ], align=["l", "r", "r"])
    d.heading("Member's declaration", 11)
    d.para("I confirm that I have completed the CPD activities per the attached log, and can provide evidence of the activities upon request.")
    d.signature("Signature")
    d.fields([("Date", _dmy(signed_on))])
    d.para("Attach the log and email to iamavmocpdcompliance@resources.defence.gov.au. Do not send evidence of individual activities.", 9)
    d.new_page()
    d.para(MARK, 8, True)
    d.heading(f"AVMO CPD Log {year}")
    d.fields([("Family Name", p.get("family_name", "")), ("Given Name(s)", p.get("given_names", "")), ("PMKeyS", p.get("pmkeys", "")), ("AVMO Role", shown_role)])
    d.table(["Date", "Activity description", "EA h", "RP h", "MO h"], [1.3, 6, 0.8, 0.8, 0.8], _log_rows(rows, t), align=["l", "l", "r", "r", "r"])
    return d.bytes()


def ahs_pdf(year: int, name: str, rows: list[dict], signed_on: str = "") -> bytes:
    t = totals_of(rows)
    d = Doc(f"AVMO CPD {year}, {name}. From RACGP myCPD via CPD helper.")
    d.heading(f"AVMO CPD Coversheet {year}")
    d.para("Aviation health services (Serco and Bupa) layout.", 9)
    d.fields([("Name", name), ("Date", _dmy(signed_on))])
    d.heading("CPD Summary", 11)
    d.table(["Activity", "Hours claimed"], [5, 2], [
        ["Education Activity (EA)", _h(t["EA"])], ["Reviewing Performance (RP)", _h(t["RP"])],
        ["Measuring Outcomes (MO)", _h(t["MO"])], ["Total hours", _h(t["total"])],
    ], align=["l", "r"])
    d.para("Required each year: 15 h in total. EA at least 5 h; RP at least 2 h; MO at least 2 h; RP and MO together at least 7 h; the remaining 3 h from any category.", 9)
    d.heading("AVMO Declaration", 11)
    d.para("I confirm that I have completed the required AVMO CPD activities documented in the coversheet and log, and that supporting evidence will be made available upon request if required.")
    d.signature("Signature")
    d.fields([("Date", _dmy(signed_on))])
    d.para("Further evidence (certificates, reflection logs) is only needed if you are selected for audit.", 9)
    d.new_page()
    d.heading(f"AVMO CPD Log {year}")
    d.fields([("Name", name), ("CPD period", f"01/{year} to 12/{year}")])
    d.table(["Date", "Activity title & description", "EA hours", "RP hours", "MO hours"], [1.3, 6, 0.9, 0.9, 0.9], _log_rows(rows, t), align=["l", "l", "r", "r", "r"])
    return d.bytes()
