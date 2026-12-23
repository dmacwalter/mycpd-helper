"""ACAsM's registrar forms (PDFs with fillable fields): types the registrar's own
parts into a blank or part-filled copy.

The forms aren't in this repository. Each is recognised by a fingerprint of its
field names, and one that has changed is refused. Only empty fields are filled,
the form stays fillable, and the fields for ratings, assessors' comments,
signatures and dates aren't in the map below, so they can't be written to."""
from __future__ import annotations

import hashlib
import io
import re

from .pdf import width

_HEAD = {"registrar": "0b949f22", "supervisor": "14f7c397", "assessor": "5d7e017c", "site": "7be59056"}
_TERM = {"year": "c5e1c74d"}
# fingerprint; our name for a field: a mark made from the form's own (_mark), as the College's wording isn't kept here; tick groups: {choice: (field, state)}; drop-downs: {choice: place in the list}
FORM_MAPS: dict[str, dict] = {
    "training_plan": {"mark": "45dbc87cba78241a", "text": {**_HEAD, **_TERM, "content": "a75903b9", "log_tasks": "f35cffa4", "activities": "023041c6"}, "semester": "2f288245"},
    "learning_needs": {"mark": "d2a862bc0f3c6355", "semester": "cbc62e20", "text": {**_HEAD, **_TERM, **{
        f"{k}_{n}": mark for k, marks in {
            "competency": "bbe4e48a 1e64b525 ae81eda9 9363cfdc 9d809b27 5e1f5b64",
            "element": "2b35403f d9d09de5 e170f8ff 5a42f805 60948182 40e057eb",
            "strategies": "f78e70ba 3ff5225e e8f25a05 87bf595b 1831c75b bfc437fe",
            "assessment": "99f0ec3e 84147653 3764a199 fcffaf3b d0a122fd 4a987549",
        }.items() for n, mark in enumerate(marks.split(), 1)}}},
    "reflection": {"mark": "603276e410d4570f", "text": {**_HEAD, **_TERM, "event": "5fa36f04", "why": "eeb91360", "learned": "bfe03db0", "apply": "4e15543e"}, "semester": "9d27b706"},
    "mini_cex": {"mark": "55ec2c97dd05dcd2", "text": {**_HEAD, "term": "c5e1c74d", "scenario": "df24afaa"}},  # its semester boxes can't be ticked
    "case_discussion": {"mark": "cc5fb83b2f933961", "text": {**_HEAD, "year": "ae7bf1de", "case": "902967c3", "reflection": "aff2632c"}, "semester": "ef4487e0",
                        "list": {"nature": ("21677e80", ("aircrew", "passenger", "certification", "retrieval", "other"))}},
    "critical_appraisal": {"mark": "2a85f21e039e42a3", "text": {**_HEAD, "term": "ae7bf1de", "article": "0c1ad712", "reflection": "fc55d5ab"},
                           "tick": {"format": {"written": "307e7d7e", "presentation": "0536d439", "discussion": "62e96b26", "journal_club": "4e6c2157"}}},
    "supervisor_report": {"mark": "320112bbdf110626", "text": {**_HEAD, **_TERM}, "semester": "fb0b144b"},
}
_DEFAULTS = ("", "--", "YEAR")  # what the blank forms show before anyone types


def _mark(name: str) -> str:
    return hashlib.sha256(name.encode()).hexdigest()[:8]


class FormRefused(Exception):
    """Not a form the helper knows, or one it mustn't change."""


def _inherit(a, key: str):
    while a is not None:
        if key in a:
            return a[key]
        a = a["/Parent"].get_object() if "/Parent" in a else None
    return None


def _widgets(pdf) -> list:
    return [a for p in pdf.pages for a in (r.get_object() for r in p.get("/Annots") or []) if a.get("/Subtype") == "/Widget"]


def which_form(data: bytes) -> str | None:
    """Our name for this form, or None."""
    from pypdf import PdfReader
    try:
        names = sorted({f"{_inherit(a, '/T')}|{_inherit(a, '/FT')}" for a in _widgets(PdfReader(io.BytesIO(data)))})
    except Exception:  # noqa: BLE001  (not a PDF that can be read)
        return None
    mark = hashlib.sha256("\n".join(names).encode()).hexdigest()[:16]
    return next((k for k, m in FORM_MAPS.items() if m["mark"] == mark), None)


def _plain(s: str) -> str:
    for a, b in {"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-", "\u2026": "...", "\u00a0": " ", "\r": ""}.items():
        s = s.replace(a, b)
    return s.encode("cp1252", "replace").decode("cp1252").strip()


def _wrap(text: str, size: float, room: float) -> list[str]:
    out = []
    for para in text.split("\n"):
        line = ""
        for word in para.split():
            while width(word, size) > room:  # a link or other long word
                n = next(i for i in range(len(word), 0, -1) if i == 1 or width(word[:i], size) <= room)
                out += [line] if line else []
                line = ""
                out.append(word[:n])
                word = word[n:]
            nxt = f"{line} {word}" if line else word
            if line and width(nxt, size) > room:
                out.append(line)
                line = word
            else:
                line = nxt
        out.append(line)
    return out


def _write(pdf, a, text: str, many: bool) -> bool:
    """Types text into a field, as large as fits (11 to 6 pt). False if it doesn't fit."""
    from pypdf.generic import DecodedStreamObject, DictionaryObject, FloatObject, ArrayObject, NameObject, NumberObject, TextStringObject
    x0, y0, x1, y1 = (float(v) for v in a["/Rect"])
    w, h = x1 - x0, y1 - y0
    for half in range(22, 11, -1):
        size = half / 2
        lines = _wrap(text, size, w - 6)
        fits = len(lines) * size * 1.16 + 4 <= h if many else len(lines) == 1 and size <= h - 4
        if fits:
            break
    esc = [s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") for s in lines]
    top = h - 2 - size * 0.93 if many else (h - size) / 2 + size * 0.22
    body = f"/Tx BMC q 1 1 {w - 2:.2f} {h - 2:.2f} re W n BT /Helv {size:g} Tf 0 g {size * 1.16:.2f} TL 3 {top:.2f} Td " + " ".join(f"({s}) Tj T*" for s in esc) + " ET Q EMC"
    look = DecodedStreamObject()
    look.set_data(body.encode("cp1252"))
    fonts = pdf._root_object["/AcroForm"]["/DR"]["/Font"]
    look.update({NameObject("/Type"): NameObject("/XObject"), NameObject("/Subtype"): NameObject("/Form"),
                 NameObject("/BBox"): ArrayObject([FloatObject(round(v, 2)) for v in (0, 0, w, h)]),
                 NameObject("/Resources"): DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/Helv"): fonts.raw_get("/Helv")})})})
    a[NameObject("/AP")] = DictionaryObject({NameObject("/N"): pdf._add_object(look)})
    a[NameObject("/DA")] = TextStringObject(f"/Helv {size:g} Tf 0 g")
    a[NameObject("/V")] = TextStringObject(text)
    if many:
        a[NameObject("/Ff")] = NumberObject(int(a.get("/Ff", 0)) | 4096)
    return fits


def fill_form(data: bytes, form: str, values: dict[str, str]) -> tuple[bytes, list[str], list[str], list[str]]:
    """The form with the registrar's parts typed in: (pdf, filled, kept because something was there, too long to fit)."""
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import NameObject, TextStringObject
    if b"/ByteRange" in data:
        raise FormRefused("This copy has been digitally signed, and changing it would break the signature. Nothing was filled.")
    if which_form(data) != form:
        raise FormRefused("This isn't the form the helper knows by that name. If the College has changed it, the helper needs updating first.")
    m, pdf = FORM_MAPS[form], PdfWriter(clone_from=PdfReader(io.BytesIO(data)))
    by: dict[str, list] = {}
    for a in _widgets(pdf):
        by.setdefault(_mark(str(_inherit(a, "/T"))), []).append(a)
    # A signature typed or drawn into the form counts too: what was signed isn't changed.
    if any("signature" in str(_inherit(a, "/T")).lower() and str(_inherit(a, "/V") or "").strip() for a in _widgets(pdf)):
        raise FormRefused("Someone has already signed this copy, so it wasn't changed. Nothing was filled.")
    filled, kept, tight = [], [], []
    for name, value in values.items():
        value = _plain(str(value))
        if not value:
            continue
        if name in m["text"]:
            a = by[m["text"][name]][0]
            if str(a.get("/V") or "").strip() not in _DEFAULTS:
                kept.append(name)
                continue
            h = float(a["/Rect"][3]) - float(a["/Rect"][1])
            if not _write(pdf, a, value, h > 30):
                tight.append(name)
        elif name == "semester":
            if "semester" not in m:
                continue
            boxes = by[m["semester"]]
            group = boxes[0]["/Parent"].get_object() if "/Parent" in boxes[0] else boxes[0]
            on = [next(k for k in b["/AP"]["/N"] if k != "/Off") for b in boxes]
            pick = sorted(range(2), key=lambda i: float(boxes[i]["/Rect"][0]))[int(value) - 1]  # left box is semester 1
            for i, b in enumerate(boxes):
                b[NameObject("/AS")] = NameObject(on[i] if i == pick else "/Off")
            group[NameObject("/V")] = NameObject(on[pick])
        elif name in m.get("list", {}):
            field, choices = m["list"][name]
            a = by[field][0]
            if str(a.get("/V") or "").strip() not in _DEFAULTS:
                kept.append(name)
                continue
            text = str(a["/Opt"][choices.index(value) + 1])  # the list opens with "--"
            _write(pdf, a, text, False)
            a[NameObject("/V")] = TextStringObject(text)
            a.pop(NameObject("/I"), None)
        else:
            boxes = {k: by[v][0] for k, v in m["tick"][name].items()}
            if any(b.get("/AS", "/Off") != "/Off" for b in boxes.values()):
                kept.append(name)
                continue
            on = next(k for k in boxes[value]["/AP"]["/N"] if k != "/Off")
            boxes[value][NameObject("/AS")] = boxes[value][NameObject("/V")] = NameObject(on)
        filled.append(name)
    out = io.BytesIO()
    pdf.write(out)
    return out.getvalue(), filled, kept, tight
