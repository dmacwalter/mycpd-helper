"""ACAsM's registrar log book (an Excel workbook): adds rows to the user's own copy.

The workbook isn't in this repository and the helper doesn't hand it out:
registrars download it from the College. Each sheet is recognised by a
fingerprint of its name and headings, and one that has changed is refused.
Rows go under whatever is already there, nothing already there is changed, and
rows already in the log aren't added twice. The sheet of applicants' medicals is
never written to, and nothing from it is ever shown."""
from __future__ import annotations

import datetime as dt
import hashlib
import io
import re
import zipfile
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

SS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"

# Our name for each sheet: (fingerprint, the field in each column, the column that names the entry).
LOG_SHEETS: dict[str, tuple[str, tuple[str, ...], int]] = {
    "medicals": ("ff6a50485ded1458", ("",) * 7, 0),
    "scenarios": ("8663adab722c2373", ("date", "scenario", "outcome", "domains"), 1),
    "site_visits": ("e3fc0988909f27ab", ("date", "location", "activity", "supervisor", "notes"), 2),
    "courses": ("84c30b6de7a1698f", ("date", "organisation", "event", "location", "notes"), 2),
    "presentations": ("73719b185ccac7b4", ("date", "organisation", "event", "location", "title", "notes"), 4),
    "assessments": ("e093953ce38e7837", ("date", "type", "details", "assessor", "role", "documentation"), 2),
}
# The assessments sheet comes with a labelled row for each type. Fingerprint: our name for it.
LOG_TYPES = {
    "5c7169cf53828603": "mini_cex",
    "e976eca87b44a4ed": "case_discussion",
    "3747206d1e1991e9": "critical_appraisal",
    "5aa8df32f36ee7bb": "case_report",
    "2aeca15f5bc942be": "literature_review",
    "72777257aa4410e3": "ebm_report",
    "88106c908701bf71": "research_project",
}


class LogRefused(Exception):
    """Not a log book the helper knows, or one it can't safely change."""


def _mark(*parts: str) -> str:
    return hashlib.sha256("|".join(re.sub(r"\s+", " ", p or "").strip().lower() for p in parts).encode()).hexdigest()[:16]


def _serial(iso: str) -> int:
    return (dt.date.fromisoformat(iso) - dt.date(1899, 12, 30)).days


def _text(el) -> str:
    return "".join(t.text or "" for t in el.iter(SS + "t"))


def _column(ref: str) -> int:
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


class _Book:
    def __init__(self, data: bytes):
        try:
            self.zin = zipfile.ZipFile(io.BytesIO(data))
            self.files = {n: self.zin.read(n) for n in self.zin.namelist()}
            book = ET.fromstring(self.files["xl/workbook.xml"])
            rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(self.files["xl/_rels/workbook.xml.rels"])}
            strings = self.files.get("xl/sharedStrings.xml")
            self.strings = [_text(si) for si in ET.fromstring(strings).findall(SS + "si")] if strings else []
            self.sheets: dict[str, str] = {}
            for s in book.iter(SS + "sheet"):
                target = rels[s.get(REL + "id")]
                path = target.lstrip("/") if target.startswith("/") else f"xl/{target}"
                head = self.cells(path).get(1, {})
                for key, (mark, fields, _) in LOG_SHEETS.items():
                    if _mark(s.get("name"), *(head.get(i, "") for i in range(len(fields)))) == mark:
                        self.sheets[key] = path
        except (zipfile.BadZipFile, KeyError, ET.ParseError, AttributeError, IndexError, ValueError) as e:
            raise LogRefused("This isn't an Excel workbook the helper can read.") from e

    def cells(self, path: str) -> dict[int, dict[int, str]]:
        """Row number: {column: value as text}, for cells holding something."""
        out: dict[int, dict[int, str]] = {}
        for c in ET.fromstring(self.files[path]).iter(SS + "c"):
            v, kind = c.find(SS + "v"), c.get("t")
            val = _text(c) if kind == "inlineStr" else "" if v is None or v.text is None else self.strings[int(v.text)] if kind == "s" else v.text
            if val.strip() or c.find(SS + "f") is not None:
                out.setdefault(int(re.search(r"\d+", c.get("r")).group(0)), {})[_column(c.get("r"))] = val
        return out

    def styles(self) -> tuple[int, int]:
        """The workbook's date and wrapped-text cell styles, added if it hasn't got them."""
        raw = self.files["xl/styles.xml"].decode("utf-8")
        xfs = ET.fromstring(raw).find(SS + "cellXfs")
        date = next((i for i, x in enumerate(xfs) if x.get("numFmtId") == "14"), None)
        wrap = next((i for i, x in enumerate(xfs) if x.get("numFmtId") == "0" and x.get("fillId") == "0" and x.find(SS + "alignment") is not None
                     and x.find(SS + "alignment").get("wrapText") in ("1", "true")), None)
        new, n = "", len(xfs)
        if date is None:
            date, n = n, n + 1
            new += '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
        if wrap is None:
            wrap, n = n, n + 1
            new += '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1"/></xf>'
        if new:
            if "</cellXfs>" not in raw:
                raise LogRefused("This workbook's styles aren't laid out the way the helper expects.")
            raw = re.sub(r'(<cellXfs\b[^>]*?count=")\d+', rf"\g<1>{n}", raw).replace("</cellXfs>", new + "</cellXfs>")
            self.files["xl/styles.xml"] = raw.encode("utf-8")
        return date, wrap

    def put(self, path: str, rows: dict[int, dict[int, str]]) -> None:
        """Writes the given cells, leaving every other cell in those rows as it was."""
        raw = self.files[path].decode("utf-8")
        raw = re.sub(r"<sheetData\s*/>", "<sheetData></sheetData>", raw)
        if "</sheetData>" not in raw:
            raise LogRefused("This workbook isn't laid out the way the helper expects. Save it from Excel as .xlsx and try again.")
        start, end = raw.index("<sheetData"), raw.index("</sheetData>")
        body = raw[raw.index(">", start) + 1:end]
        opening = raw[start:raw.index(">", start) + 1]
        have = {int(re.search(r'\br="(\d+)"', m.group(1)).group(1)): m for m in re.finditer(r"<row\b((?:[^>\"]|\"[^\"]*\")*?)(?:/>|>(.*?)</row>)", body, re.S)}
        parts = {n: m.group(0) for n, m in have.items()}
        for n, cells in rows.items():
            old: dict[int, str] = {}
            attrs = f' r="{n}"'
            if n in have:
                attrs = re.sub(r'\s(?:spans|ht|customHeight)="[^"]*"', "", have[n].group(1))
                for m in re.finditer(r"<c\b(?:[^>\"]|\"[^\"]*\")*?(?:/>|>.*?</c>)", have[n].group(2) or "", re.S):
                    old[_column(re.search(r'\br="([A-Z]+\d+)"', m.group(0)).group(1))] = m.group(0)
            old |= cells
            parts[n] = f"<row{attrs.rstrip()}>" + "".join(old[i] for i in sorted(old)) + "</row>"
        out = raw[:start] + opening + "".join(parts[n] for n in sorted(parts)) + raw[end:]
        last = max(parts)
        out = re.sub(r'(<dimension ref="[A-Z]+\d+:[A-Z]+)(\d+)"', lambda m: f'{m.group(1)}{max(last, int(m.group(2)))}"', out)
        self.files[path] = out.encode("utf-8")

    def bytes(self) -> bytes:
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for info in self.zin.infolist():
                z.writestr(info, self.files[info.filename])
        for n in ["xl/styles.xml", *self.sheets.values()]:
            ET.fromstring(self.files[n])  # never hand back a workbook Excel can't open
        return out.getvalue()


def is_log(data: bytes) -> bool:
    try:
        return set(_Book(data).sheets) == set(LOG_SHEETS)
    except LogRefused:
        return False


def _cell(col: int, row: int, field: str, value: str, date_style: int, wrap_style: int) -> str:
    ref = f"{chr(65 + col)}{row}"
    if field == "date":
        return f'<c r="{ref}" s="{date_style}"><v>{_serial(value)}</v></c>'
    clean = re.sub("[^\t\n\r\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]", "", value)
    return f'<c r="{ref}" s="{wrap_style}" t="inlineStr"><is><t xml:space="preserve">{escape(clean)}</t></is></c>'


def fill_log(data: bytes, rows: list[dict]) -> tuple[bytes, dict[str, int], int]:
    """Adds rows ({"sheet", "date", the sheet's fields}) to a log book.
    Returns the new workbook, how many went on each sheet, and how many were already there."""
    book = _Book(data)
    if set(book.sheets) != set(LOG_SHEETS):
        raise LogRefused("This doesn't match the ACAsM registrar log book the helper knows: a sheet or heading has been renamed, moved or removed. Nothing was filled.")
    date_style, wrap_style = book.styles()
    added: dict[str, int] = {}
    already = 0
    for key in ("scenarios", "site_visits", "courses", "presentations", "assessments"):
        _, fields, main = LOG_SHEETS[key]
        have = book.cells(book.sheets[key])
        labels: dict[str, tuple[str, int | None]] = {}  # type: its label, and its empty row if there is one
        if key == "assessments":
            for n in sorted(have):
                t = LOG_TYPES.get(_mark(have[n].get(1, "")))
                if t and (t not in labels or labels[t][1] is None):
                    labels[t] = (have[n][1], n if set(have[n]) == {1} else None)
        seen = {(v.get(0, "").split(".")[0], " ".join(v.get(main, "").split()).lower()) for v in have.values()}
        write: dict[int, dict[int, str]] = {}
        nxt = max(have, default=1) + 1
        for r in sorted((r for r in rows if r["sheet"] == key), key=lambda r: r["date"]):
            name = " ".join(str(r.get(fields[main]) or "").split()).lower()
            if {(str(_serial(r["date"])), name), (f"{r['date'][8:]}/{r['date'][5:7]}/{r['date'][:4]}", name)} & seen:
                already += 1
                continue
            vals, n = dict(r), None
            if key == "assessments":
                label, n = labels.get(r["type"], (r["type"].replace("_", " ").capitalize(), None))
                labels[r["type"]] = (label, None)
                vals["type"] = label
            if n is None:
                n, nxt = nxt, nxt + 1
            write[n] = {i: _cell(i, n, f, str(vals[f]), date_style, wrap_style) for i, f in enumerate(fields)
                        if vals.get(f) and not (f == "type" and n in have)}
            added[key] = added.get(key, 0) + 1
        if write:
            book.put(book.sheets[key], write)
    return book.bytes(), added, already
