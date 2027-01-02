"""Year-end AVMO logbooks and declarations as PDFs (own layout), ported from
logbook.ts. Personal details are passed in for one document and never saved.
Signatures are left blank."""
from __future__ import annotations

from .pdf import Doc
import csv
import io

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


# ---------- ACAsM ----------
# Same as acasmPdf/acasmCsv in logbook.ts: a summary for the Australasian
# College of Aerospace Medicine, with the portal's Submit Activity field order.

def acasm_csv(rows: list[dict]) -> str:
    out = io.StringIO()
    w = csv.writer(out, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    w.writerow(["Category", "Activity Code", "Date", "Activity Name", "EA", "MO", "RP", "Notes", "Aerospace-specific", "CPD year"])
    for r in rows:
        name = f"{r['title']}. {r['description']}" if r.get("description") else r["title"]
        w.writerow(["Endorsed", r.get("code") or "", _dmy(r["date"]), name, _h(r["EA"]), _h(r["MO"]), _h(r["RP"]), r.get("notes") or "", "Yes" if r["aerospace"] else "No", str(r["year"])])
    return out.getvalue()


def acasm_pdf(years: list[int], status: str, name: str, rows: list[dict], mn: dict, pdp: dict, signed_on: str = "") -> bytes:
    span = f"{years[0]} to {years[-1]}" if len(years) > 1 else str(years[0])
    d = Doc(f"ACAsM CPD summary {span}{', ' + name if name else ''}. From RACGP myCPD via CPD helper.")
    d.heading(f"ACAsM CPD Summary {span}")
    d.para('Australasian College of Aerospace Medicine. Hours from RACGP myCPD; aerospace-specific entries are those titled "AVMO: " or tagged in the helper. Activity codes are the ones the ACAsM portal offers.', 9)
    d.fields([("Name", name), ("ACAsM standing", status), ("Period", f"01/{years[0]} to 12/{years[-1]}"), ("Date", _dmy(signed_on))])
    d.heading("Summary by year", 11)
    summary = []
    for y in years:
        r = [x for x in rows if x["year"] == y]
        t = totals_of(r)
        aero = totals_of([x for x in r if x["aerospace"]])["total"]
        share = round(aero / t["total"] * 100) if t["total"] else 0
        summary.append([str(y), _h(t["EA"]), _h(t["RP"]), _h(t["MO"]), _h(t["total"]), f"{_h(aero)} ({share}%)", "Yes" if pdp.get(y) else "No"])
    d.table(["Year", "EA", "RP", "MO", "Total", "Aerospace-specific", "PDP"], [1, 1, 1, 1, 1, 2, 1], summary, align=["l", "r", "r", "r", "r", "r", "l"])
    d.para(f"Minimum each year: {mn['total']:g} h. EA at least {mn['EA']:g} h; RP and MO together at least {mn['RP_MO']:g} h, with at least {mn['RP']:g} h in each; "
           "at least 50% aerospace-specific; an annual professional development plan and self-evaluation.", 9)
    d.heading("Declaration", 11)
    d.para("I declare that the CPD activities summarised here were undertaken as listed, and that I can provide evidence of the aerospace-relevant activities if selected for audit.")
    d.signature("Signature")
    for y in years:
        r = [x for x in rows if x["year"] == y]
        if not r:
            continue
        t = totals_of(r)
        d.new_page()
        d.heading(f"CPD activities {y}")
        body = [[_dmy(x["date"]), x.get("code") or "", f"{x['title']}. {x['description']}" if x.get("description") else x["title"], _h(x["EA"]), _h(x["MO"]), _h(x["RP"]), "Y" if x["aerospace"] else ""] for x in r]
        d.table(["Date", "Activity Code", "Activity Name", "EA", "MO", "RP", "Aero"], [1.2, 2.4, 4.4, 0.6, 0.6, 0.6, 0.6],
                body + [["Total", "", "", _h(t["EA"]), _h(t["MO"]), _h(t["RP"]), ""]], size=8, align=["l", "l", "l", "r", "r", "r", "l"])
    return d.bytes()


# ---------- other colleges ----------

def college_csv(rows: list[dict]) -> str:
    out, t = io.StringIO(), totals_of(rows)
    w = csv.writer(out, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    w.writerow(["Date", "Activity", "EA", "RP", "MO", "Total hours"])
    for date, title, r in [*((_dmy(r["date"]), r["title"], r) for r in rows), ("", "Total", t)]:
        w.writerow([date, title, _h(r["EA"]), _h(r["RP"]), _h(r["MO"]), _h(r["EA"] + r["RP"] + r["MO"])])
    return out.getvalue()


def college_pdf(year: int, covers: str, name: str, rows: list[dict]) -> bytes:
    t = totals_of(rows)
    d = Doc(f"CPD in {covers} {year}{', ' + name if name else ''}. From RACGP myCPD via CPD helper.")
    d.heading(f"CPD in {covers}, {year}")
    d.para("Taken from RACGP myCPD. EA is educational activities, RP is reviewing performance and MO is measuring outcomes.", 9)
    d.fields([("Name", name), ("Period", f"01/01/{year} to 31/12/{year}")])
    d.table(["Date", "Activity", "EA", "RP", "MO", "Total"], [1.3, 6, 0.7, 0.7, 0.7, 0.8],
            [[_dmy(r["date"]), r["title"], _h(r["EA"]), _h(r["RP"]), _h(r["MO"]), _h(r["EA"] + r["RP"] + r["MO"])] for r in rows]
            + [["Total", "", _h(t["EA"]), _h(t["RP"]), _h(t["MO"]), _h(t["total"])]], align=["l", "l", "r", "r", "r", "r"])
    return d.bytes()
