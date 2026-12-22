"""Official year-end forms: identifying a template before filling it, and
filling it. Two sets so far, always made separately:

- iam: the RAAF Institute of Aviation Medicine coversheet and log (PDF forms).
- serco_ahs: the Serco AHS coversheet (AHS_CG_215) and log (AHS_CG_209) (Word).

A template is only filled when its layout matches a known fill map exactly
(the "fingerprint"). A changed form is refused, never guessed at. Blank
templates come from the user's own copy or the maintainer's private store;
filled forms stay in this Home Assistant."""
from __future__ import annotations

import datetime as dt
import hashlib
import io
import re
import secrets
import struct
import zipfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from urllib.parse import unquote

from .pdf import overlay_pdf, width

# ---------- fill maps ----------

IAM_LOG_TEXT = ["TextActivity 1", "Text1Activity2", "Text1Activity3", "Text1Activity4", "TextActivity5", "TextActivity6",
                "TextActivity7", "TextActivity8", "TextActivity9", "TectActivity9", "TextActivity10"]  # "Tect" is the form's own typo
IAM_LOG_IDENTITY = ("TextPMKEYS", "TextFamily Name", "TextGiven Name", "TextRank or Title", "Text Unit")  # the same on every page
LOG_LABELS_Y, LOG_ROW_HEIGHT = 598.0, 43.2  # baseline of the first row's "EA Hours:" label; the dropdowns sit about 7 pt lower, unevenly
IAM_ROLE_CHOICE = {"AVMO": "/Choice1", "RAVMO": "/Choice2", "SAVMO": "/Choice3"}
_IAM_BOX = {"AVMO": {"total": 15, "EA": 5, "RP": 2, "MO": 2, "RP_MO": 7}, "RAVMO": {"total": 15, "EA": 5, "RP": 2, "MO": 2, "RP_MO": 7},
            "SAVMO": {"total": 50, "EA": 12.5, "RP": 5, "MO": 5, "RP_MO": 25}}
_AHS_BOX = {r: {"total": 15, "EA": 5, "RP": 2, "MO": 2, "RP_MO": 7} for r in ("AVMO", "RAVMO", "SAVMO")}

# Fingerprints are computed by fingerprint() from the 2026 blank templates.
FORMS: dict[str, dict] = {
    "iam_coversheet": {"body": "iam", "kind": "coversheet", "format": "pdf", "fingerprint": "3c0002ce8ca3ab13",
                       "title": "IAM AVMO Continuing Professional Development Coversheet", "known_years": [2026], "printed_minimums": _IAM_BOX},
    "iam_log": {"body": "iam", "kind": "log", "format": "pdf", "fingerprint": "1eea704379edf1de",
                "title": "IAM AVMO CPD Log", "known_years": [2026], "printed_minimums": None, "slots": 11},
    "ahs_coversheet": {"body": "serco_ahs", "kind": "coversheet", "format": "docx", "fingerprint": "4be8520e052a5e58",
                       "form_code": "AVMO CPD Coversheet_FRM_v1.0 AHS_CG_215", "file_stem": "AVMO_CPD_Coversheet_FRM_v1.0_AHS_CG_215",
                       "title": "Serco AHS AVMO CPD Coversheet (AHS_CG_215)", "known_years": [2026], "printed_minimums": _AHS_BOX},
    "ahs_log": {"body": "serco_ahs", "kind": "log", "format": "docx", "fingerprint": "80453d1c63bebeb2",
                "form_code": "AVMO CPD Log _FRM_v1.0 AHS_CG_209", "file_stem": "AVMO_CPD_Log_FRM_v1.0_AHS_CG_209",
                "title": "Serco AHS AVMO CPD Log (AHS_CG_209)", "known_years": [2026], "printed_minimums": _AHS_BOX, "rows": 18},
}
SETS = {"iam": ("iam_coversheet", "iam_log"), "serco_ahs": ("ahs_coversheet", "ahs_log")}


class TemplateRefused(Exception):
    """The template isn't one we have a fill map for."""


# ---------- identifying a template ----------

def _norm_code(s: str) -> str:
    return re.sub(r"\s+", "", s or "").lower()


def _pdf_layout(data: bytes) -> list[str]:
    from pypdf import PdfReader
    r = PdfReader(io.BytesIO(data))
    out = set()
    for p in r.pages:
        for a in p.get("/Annots") or []:
            a = a.get_object()
            if a.get("/Subtype") != "/Widget":
                continue
            par = a.get("/Parent")
            name = a.get("/T") or (par.get_object().get("/T") if par else None)
            ft = a.get("/FT") or (par.get_object().get("/FT") if par else None)
            out.add(f"{name}|{ft}")
    return sorted(out)


def _docx_parts(data: bytes) -> tuple[str, str]:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        doc = z.read("word/document.xml").decode("utf-8")
        foot = " ".join(z.read(n).decode("utf-8") for n in z.namelist() if re.fullmatch(r"word/footer\d+\.xml", n))
    return doc, re.sub(r"<[^>]+>", "", foot)


def _docx_layout(doc: str) -> list[str]:
    kinds = []
    for m in re.finditer(r"<w:sdtPr>(.*?)</w:sdtPr>", doc, re.S):
        pr = m.group(1)
        kinds.append("date" if "<w:date" in pr else "picture" if "<w:picture" in pr else "text")
    return [f"tables={doc.count('<w:tbl>')}", f"rows={doc.count('<w:tr ') + doc.count('<w:tr>')}", *kinds]


def fingerprint(data: bytes) -> tuple[str, str, dict]:
    """(format, fingerprint, details) for a blank or user-supplied template."""
    if data[:5] == b"%PDF-":
        layout = _pdf_layout(data)
        return "pdf", hashlib.sha256("\n".join(layout).encode()).hexdigest()[:16], {"fields": [x.split("|")[0] for x in layout]}
    if data[:2] == b"PK":
        doc, foot = _docx_parts(data)
        layout = _docx_layout(doc)
        return "docx", hashlib.sha256("\n".join(layout).encode()).hexdigest()[:16], {"footer": re.sub(r"\s+", " ", foot).strip()[:300], "controls": len(layout) - 2}
    return "unknown", "", {}


def year_in_name(name: str) -> int | None:
    m = re.search(r"(?<!\d)(20\d\d)(?!\d)", unquote(name or ""))  # curl -O keeps %20, which would run into the year
    return int(m.group(1)) if m else None


@dataclass
class Template:
    form_id: str
    data: bytes
    origin: str  # "your copy: <path>" or "maintainer's copy"
    name: str
    notes: list[str] = field(default_factory=list)


def identify(data: bytes, name: str, want: str | None = None) -> tuple[str | None, list[str]]:
    """Which known form this is, or None with the reasons it isn't one."""
    fmt, fp, info = fingerprint(data)
    if fmt == "unknown":
        return None, [f"{name} isn't a PDF or Word file."]
    hits = [k for k, f in FORMS.items() if f["format"] == fmt and f["fingerprint"] == fp]
    if want and want not in hits:
        f = FORMS[want]
        why = [f"{name} doesn't match the known layout of the {f['title']}."]
        if fmt != f["format"]:
            why.append(f"It's a {fmt.upper()} file; the known form is {f['format'].upper()}.")
        elif fmt == "pdf":
            why.append(f"Its form fields differ ({len(info['fields'])} fields). The fields may have been renamed, added or removed.")
        else:
            if f.get("form_code") and _norm_code(f["form_code"]) not in _norm_code(info["footer"]):
                why.append(f"Its footer doesn't show the form code {f['form_code']} (it shows: {info['footer'][:120] or 'nothing'}).")
            why.append(f"Its content controls or tables differ ({info['controls']} controls).")
        why.append("Nothing was filled. If this is a new version of the form, the helper needs a new fill map before it can be used.")
        return None, why
    if not hits:
        return None, [f"{name} doesn't match any form the helper knows. Nothing was filled."]
    k = hits[0]
    f = FORMS[k]
    if fmt == "docx" and f.get("form_code"):
        _, foot = _docx_parts(data)
        if _norm_code(f["form_code"]) not in _norm_code(foot):
            return None, [f"{name} has the right layout but its footer doesn't show the form code {f['form_code']}. Nothing was filled."]
    return k, []


def check_year(t: Template, year: int) -> None:
    y = year_in_name(t.name)
    if y and y != year:
        t.notes.append(f"This is the {y} template. Its layout is unchanged, so it was filled, but check whether a {year} version has been issued.")
    elif year not in FORMS[t.form_id]["known_years"] and not y:
        t.notes.append(f"The helper has only seen this form for {', '.join(map(str, FORMS[t.form_id]['known_years']))}. Check it's still the current version.")


def minimums_mismatch(form_id: str, role: str, mins: dict) -> list[str]:
    box = (FORMS[form_id].get("printed_minimums") or {}).get(role)
    if not box:
        return []
    diff = [f"{k} {_h(mins.get(k, 0))} h (form says {_h(v)} h)" for k, v in box.items() if float(mins.get(k, 0)) != float(v)]
    return [f"The minimums in use don't match the requirement box printed on the {FORMS[form_id]['title']}: " + ", ".join(diff) + ". Check which standard applies."] if diff else []


# ---------- helpers ----------

def _h(n: float) -> str:
    return f"{n:g}"


def dmy(d: str) -> str:
    return f"{d[8:10]}/{d[5:7]}/{d[0:4]}" if d else ""


def _short_date(d: str) -> str:
    """d/MM/yyyy, the Word date controls' format."""
    return f"{int(d[8:10])}/{d[5:7]}/{d[0:4]}"


def entry_text(r: dict) -> str:
    t = r["title"]
    return f"{t}. {r['description']}" if r.get("description") else t


# ---------- IAM (PDF forms) ----------

def _fit(text: str, w: float) -> tuple[float, list[str]]:
    """Helvetica 9 down to 6 pt on one line; at 6 pt it wraps onto two."""
    for size in (9, 8.5, 8, 7.5, 7, 6.5, 6):
        if width(text, size) <= w:
            return size, [text]
    words, lines, line = text.split(), [], ""
    for wd in words:
        nxt = f"{line} {wd}".strip()
        if width(nxt, 6) <= w or not line:
            line = nxt
        else:
            lines.append(line)
            line = wd
    lines.append(line)
    return 6, lines


def _drop_fields(writer, page, names: set[str]) -> dict[str, list[float]]:
    """Removes the named fields' widgets from the page and the form; returns their boxes."""
    from pypdf.generic import ArrayObject, NameObject
    rects: dict[str, list[float]] = {}
    keep = ArrayObject()
    for ref in page.get("/Annots") or []:
        a = ref.get_object()
        nm = a.get("/T") or (a["/Parent"].get_object().get("/T") if a.get("/Parent") else None)
        if nm in names:
            rects[nm] = [float(x) for x in a["/Rect"]]
        else:
            keep.append(ref)
    page[NameObject("/Annots")] = keep
    af = writer._root_object["/AcroForm"]
    af[NameObject("/Fields")] = ArrayObject([f for f in af["/Fields"] if f.get_object().get("/T") not in names])
    return rects


def _tick(page, group: str, choice: str | None) -> None:
    from pypdf.generic import NameObject
    for ref in page.get("/Annots") or []:
        a = ref.get_object()
        par = a.get("/Parent")
        if not par or par.get_object().get("/T") != group:
            continue
        on = [k for k in a["/AP"]["/N"].keys() if k != "/Off"]
        a[NameObject("/AS")] = NameObject(on[0] if choice and on and on[0] == choice else "/Off")
        par.get_object()[NameObject("/V")] = NameObject(choice or "/Off")


def _set_text(writer, page, values: dict[str, str], sizes: dict[str, float] | None = None, multiline: set[str] = frozenset()) -> None:
    from pypdf.generic import NameObject, NumberObject, TextStringObject
    sizes = sizes or {}
    for ref in page.get("/Annots") or []:
        a = ref.get_object()
        nm = a.get("/T")
        if nm in values:
            a[NameObject("/DA")] = TextStringObject(f"/Helv {sizes.get(nm, 9):g} Tf 0 g")  # Helv is in the form's /DR
            if nm in multiline:
                a[NameObject("/Ff")] = NumberObject(int(a.get("/Ff", 0)) | 4096)
    writer.update_page_form_field_values(page, {k: v for k, v in values.items()}, auto_regenerate=True)


def _stamp(page, items: list[tuple[float, float, str, float, bool]]) -> None:
    from pypdf import PdfReader
    if not items:
        return
    box = page.mediabox
    over = PdfReader(io.BytesIO(overlay_pdf(items, (float(box.width), float(box.height))))).pages[0]
    page.merge_page(over)


def _blank_dropdowns(writer, page, names: set[str]) -> None:
    """Clears the form's default 0 from unused rows. The dropdowns still work."""
    from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, FloatObject, NameObject
    for ref in page.get("/Annots") or []:
        a = ref.get_object()
        par = a["/Parent"].get_object() if a.get("/Parent") else a
        if (a.get("/T") or par.get("/T")) not in names:
            continue
        for d in (a, par):
            for k in ("/V", "/DV", "/I"):
                d.pop(NameObject(k), None)
        x0, y0, x1, y1 = (float(v) for v in a["/Rect"])
        empty = DecodedStreamObject()
        empty.set_data(b"")
        empty.update({NameObject("/Type"): NameObject("/XObject"), NameObject("/Subtype"): NameObject("/Form"),
                      NameObject("/BBox"): ArrayObject([FloatObject(v) for v in (0, 0, x1 - x0, y1 - y0)])})
        a[NameObject("/AP")] = DictionaryObject({NameObject("/N"): writer._add_object(empty)})


def _share_fields(writer, names: tuple[str, ...]) -> None:
    """Makes "name", "name p2", ... one field with a box on each page, so typing in one fills them all."""
    from pypdf.generic import ArrayObject, DictionaryObject, NameObject, TextStringObject
    af = writer._root_object["/AcroForm"]
    fields = list(af["/Fields"])
    for name in names:
        same = [f for f in fields if re.fullmatch(re.escape(name) + r"( p\d+)?", str(f.get_object().get("/T") or ""))]
        if len(same) < 2:
            continue
        first = same[0].get_object()
        parent = DictionaryObject({NameObject(k): first[k] for k in ("/FT", "/V", "/DV", "/DA", "/Ff", "/MaxLen", "/Q", "/TU") if k in first})
        parent[NameObject("/T")] = TextStringObject(name)
        ref = writer._add_object(parent)
        for f in same:
            kid = f.get_object()
            for k in ("/T", "/FT", "/V", "/DV", "/Ff", "/MaxLen", "/TU"):
                kid.pop(NameObject(k), None)
            kid[NameObject("/Parent")] = ref
        parent[NameObject("/Kids")] = ArrayObject(same)
        fields[fields.index(same[0])] = ref
        fields = [f for f in fields if f not in same]
    af[NameObject("/Fields")] = ArrayObject(fields)


def _hours_at(rect: list[float], text: str, size: float = 10) -> tuple[float, float, str, float, bool]:
    x0, y0, x1, y1 = rect
    return (x0 + 3, y0 + (y1 - y0 - size) / 2 + 2, text, size, False)


def _person_fields(p: dict, cover: bool) -> dict[str, str]:
    keys = (("pmkeys", "PMKeySRow1", "TextPMKEYS"), ("family_name", "Family NameRow1", "TextFamily Name"), ("given_names", "Given NamesRow1", "TextGiven Name"),
            ("title", "Rank or TitleRow1", "TextRank or Title"), ("unit", "Text7", "Text Unit"))
    return {(c if cover else lg): p[k] for k, c, lg in keys if p.get(k)}


def fill_iam_coversheet(tpl: bytes, role: str, person: dict, totals: dict) -> bytes:
    from pypdf import PdfReader, PdfWriter
    w = PdfWriter(clone_from=PdfReader(io.BytesIO(tpl)))
    page = w.pages[0]
    vals = _person_fields(person, True)
    if vals:
        _set_text(w, page, vals)
    _tick(page, "Group1", IAM_ROLE_CHOICE.get(role))
    rects = _drop_fields(w, page, {"A", "B", "C", "D"})
    hours = {"A": totals["EA"], "B": totals["RP"], "C": totals["MO"], "D": totals["RP"] + totals["MO"]}
    _stamp(page, [_hours_at(rects[k], _h(v)) for k, v in hours.items() if k in rects])
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def _iam_log_page(tpl: bytes, role: str, person: dict, rows: list[dict], suffix: str) -> bytes:
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import NameObject, TextStringObject
    w = PdfWriter(clone_from=PdfReader(io.BytesIO(tpl)))
    page = w.pages[0]
    vals, sizes, multi = _person_fields(person, False), {}, set()
    for i, r in enumerate(rows):
        fld = IAM_LOG_TEXT[i]
        size, lines = _fit(f"{dmy(r['date'])}  {entry_text(r)}", 432 - 6)
        vals[fld], sizes[fld] = "\n".join(lines), size
        if len(lines) > 1:
            multi.add(fld)
    if vals:
        _set_text(w, page, vals, sizes, multi)
    _tick(page, "Group7", IAM_ROLE_CHOICE.get(role))
    drop = {f"Dropdown{3 * i + j}" for i in range(len(rows)) for j in (1, 2, 3)}
    rects = _drop_fields(w, page, drop)
    stamps = []
    for i, r in enumerate(rows):
        for j, k in enumerate(("EA", "RP", "MO")):
            rc = rects.get(f"Dropdown{3 * i + j + 1}")
            if rc:
                x, y, *rest = _hours_at(rc, _h(r[k]), 9)
                label = LOG_LABELS_Y - LOG_ROW_HEIGHT * i
                stamps.append((x, label if abs(label - y - 7) < 4 else y + 7, *rest))  # y + 7 if the rows ever move
    _stamp(page, stamps)
    _blank_dropdowns(w, page, {f"Dropdown{n}" for n in range(3 * len(rows) + 1, 3 * FORMS["iam_log"]["slots"] + 1)})
    if suffix:  # a second page's rows mustn't share values with the first's (fill_iam_log joins the name boxes again)
        for f in w._root_object["/AcroForm"]["/Fields"]:
            f = f.get_object()
            if f.get("/T"):
                f[NameObject("/T")] = TextStringObject(f"{f['/T']}{suffix}")
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def fill_iam_log(tpl: bytes, role: str, person: dict, rows: list[dict]) -> tuple[bytes, int]:
    from pypdf import PdfReader, PdfWriter
    n = FORMS["iam_log"]["slots"]
    chunks = [rows[i:i + n] for i in range(0, len(rows), n)] or [[]]
    if len(chunks) == 1:
        return _iam_log_page(tpl, role, person, chunks[0], ""), 1
    w = PdfWriter()
    for i, ch in enumerate(chunks):
        w.append(PdfReader(io.BytesIO(_iam_log_page(tpl, role, person, ch, f" p{i + 1}" if i else ""))))
    _share_fields(w, IAM_LOG_IDENTITY)
    out = io.BytesIO()
    w.write(out)
    return out.getvalue(), len(chunks)


# ---------- Serco AHS (Word content controls) ----------

NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
      "w14": "http://schemas.microsoft.com/office/word/2010/wordml",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
      "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"}
W = "{%s}" % NS["w"]


class _Docx:
    """document.xml edited with ElementTree, keeping every namespace Word declared."""

    def __init__(self, data: bytes):
        self.zin = zipfile.ZipFile(io.BytesIO(data))
        self.files = {n: self.zin.read(n) for n in self.zin.namelist()}
        raw = self.files["word/document.xml"].decode("utf-8")
        self.root_tag = re.search(r"<w:document\b[^>]*>", raw).group(0)
        for p, uri in re.findall(r'xmlns:(\w+)="([^"]+)"', self.root_tag):
            ET.register_namespace(p, uri)
        self.root = ET.fromstring(raw)
        self.parent = {c: p for p in self.root.iter() for c in p}
        self.used_ids = {int(e.get(W + "val")) for e in self.root.iter(W + "id") if re.fullmatch(r"-?\d+", e.get(W + "val") or "")}

    def sdts(self, within=None) -> list[ET.Element]:
        return list((within if within is not None else self.root).iter(W + "sdt"))

    def _runs(self, sdt):
        content = sdt.find(W + "sdtContent")
        return [r for r in content.iter(W + "r") if r.find(W + "t") is not None]

    def set_text(self, sdt, text: str) -> None:
        pr = sdt.find(W + "sdtPr")
        for e in pr.findall(W + "showingPlcHdr"):
            pr.remove(e)
        runs = self._runs(sdt)
        first = runs[0]
        rpr = first.find(W + "rPr")
        if rpr is not None:
            for e in rpr.findall(W + "rStyle"):
                if e.get(W + "val") == "PlaceholderText":
                    rpr.remove(e)
        t = first.find(W + "t")
        t.text = text
        t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        for r in runs[1:]:
            self.parent[r].remove(r)

    def set_date(self, sdt, iso: str) -> None:
        d = sdt.find(W + "sdtPr").find(W + "date")
        if d is not None:
            d.set(W + "fullDate", f"{iso}T00:00:00Z")
        self.set_text(sdt, _short_date(iso))

    def set_picture(self, sdt, img: bytes, height_emu: int = 304800) -> None:
        pr = sdt.find(W + "sdtPr")
        for e in pr.findall(W + "showingPlcHdr"):
            pr.remove(e)
        ext, (pw, ph) = _image_info(img)
        name = f"media/signature_{secrets.token_hex(4)}.{ext}"
        rels = self.files["word/_rels/document.xml.rels"].decode("utf-8")
        rid = "rIdSig" + secrets.token_hex(3)
        rels = rels.replace("</Relationships>", f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="{name}"/></Relationships>')
        self.files["word/_rels/document.xml.rels"] = rels.encode("utf-8")
        self.files[f"word/{name}"] = img
        ct = self.files["[Content_Types].xml"].decode("utf-8")
        if f'Extension="{ext}"' not in ct:
            mime = "image/png" if ext == "png" else "image/jpeg"
            ct = ct.replace("<Types ", "<Types ", 1).replace("</Types>", f'<Default Extension="{ext}" ContentType="{mime}"/></Types>')
            self.files["[Content_Types].xml"] = ct.encode("utf-8")
        cx = int(height_emu * pw / ph) if ph else height_emu * 4
        for blip in sdt.iter("{%s}blip" % NS["a"]):
            blip.set("{%s}embed" % NS["r"], rid)
        for tag in ("{%s}extent" % NS["wp"], "{%s}ext" % NS["a"]):
            for e in sdt.iter(tag):
                if e.get("cx"):
                    e.set("cx", str(cx))
                    e.set("cy", str(height_emu))

    def new_ids(self, el) -> None:
        """Fresh w:id and w14:paraId/textId values for a cloned row."""
        for e in el.iter(W + "id"):
            n = secrets.randbelow(2**31 - 2) - 2**30
            while n in self.used_ids:
                n += 1
            self.used_ids.add(n)
            e.set(W + "val", str(n))
        for e in el.iter():
            for a in ("{%s}paraId" % NS["w14"], "{%s}textId" % NS["w14"]):
                if e.get(a):
                    e.set(a, f"{secrets.randbelow(0x7FFFFFFE) + 1:08X}")

    def bytes(self) -> bytes:
        body = ET.tostring(self.root, encoding="unicode")
        new_root = re.match(r"<w:document\b[^>]*>", body).group(0)
        tag = self.root_tag
        for p, uri in re.findall(r'xmlns:(\w+)="([^"]+)"', new_root):
            if f"xmlns:{p}=" not in tag:
                tag = tag[:-1] + f' xmlns:{p}="{uri}">'
        body = tag + body[len(new_root):]
        self.files["word/document.xml"] = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' + body).encode("utf-8")
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for info in self.zin.infolist():
                z.writestr(info, self.files[info.filename])
            for n, d in self.files.items():
                if n not in self.zin.namelist():
                    z.writestr(n, d)
        data = out.getvalue()
        validate_docx(data)
        return data


def validate_docx(data: bytes) -> None:
    """Every part parses, and no filled control is still showing its placeholder."""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        if z.testzip():
            raise ValueError("The Word file came out damaged.")
        for n in z.namelist():
            if n.endswith(".xml") or n.endswith(".rels"):
                ET.fromstring(z.read(n))


def _image_info(img: bytes) -> tuple[str, tuple[int, int]]:
    if img[:8] == b"\x89PNG\r\n\x1a\n":
        return "png", struct.unpack(">II", img[16:24])
    if img[:2] == b"\xff\xd8":
        i = 2
        while i < len(img) - 9:
            if img[i] != 0xFF:
                i += 1
                continue
            m, ln = img[i + 1], struct.unpack(">H", img[i + 2:i + 4])[0]
            if m in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack(">HH", img[i + 5:i + 9])
                return "jpeg", (w, h)
            i += 2 + ln
        return "jpeg", (4, 1)
    raise ValueError("The signature must be a PNG or JPEG image.")


def fill_ahs_coversheet(tpl: bytes, name: str, totals: dict, dated: str, signature: bytes | None) -> bytes:
    d = _Docx(tpl)
    s = d.sdts()  # date, name, EA, RP, MO, total, signature picture, signature date
    if dated:
        d.set_date(s[0], dated)
    if name:
        d.set_text(s[1], name)
    for sdt, k in zip(s[2:6], ("EA", "RP", "MO", "total")):
        d.set_text(sdt, _h(totals[k]))
    if signature:
        d.set_picture(s[6], signature)
    if dated:
        d.set_date(s[7], dated)
    return d.bytes()


def fill_ahs_log(tpl: bytes, name: str, year: int, rows: list[dict]) -> bytes:
    d = _Docx(tpl)
    head = d.sdts()[:3]
    if name:
        d.set_text(head[0], name)
    d.set_text(head[1], f"01/{year}")
    d.set_text(head[2], f"12/{year}")
    data_rows = [tr for tr in d.root.iter(W + "tr") if len(d.sdts(tr)) == 5]
    table = d.parent[data_rows[0]]
    import copy
    while len(data_rows) < len(rows):  # more entries than the form's 18 rows: clone a row
        new = copy.deepcopy(data_rows[-1])
        d.new_ids(new)
        table.insert(list(table).index(data_rows[-1]) + 1, new)
        d.parent.update({c: p for p in new.iter() for c in p})
        d.parent[new] = table
        data_rows.append(new)
    for tr, r in zip(data_rows, rows):
        s = d.sdts(tr)
        d.set_date(s[0], r["date"])
        d.set_text(s[1], entry_text(r))
        for sdt, k in zip(s[2:], ("EA", "RP", "MO")):
            d.set_text(sdt, _h(r[k]) if r[k] else "-")
    for tr in data_rows[len(rows):]:
        table.remove(tr)
    return d.bytes()


def file_name(form_id: str, surname: str, year: int) -> str:
    who = re.sub(r"[^\w-]", "", surname or "") or "AVMO"
    if form_id == "iam_coversheet":
        return f"AVMO CPD Coversheet {year} {who} IAM.pdf"
    if form_id == "iam_log":
        return f"AVMO CPD Log {year} {who} IAM.pdf"
    return f"{FORMS[form_id]['file_stem']}_{who}_{year}.docx"


def today_iso() -> str:
    return dt.date.today().isoformat()
