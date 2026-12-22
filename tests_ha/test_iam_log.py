"""The filled IAM log, on a made-up form with the real one's field names (the
official blank isn't in this public repo). Made-up entries only."""
import io

import pytest
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DictionaryObject, FloatObject, NameObject, TextStringObject

from custom_components.mycpd import forms

N = NameObject
IDENTITY = {"TextPMKEYS": "PMKeyS", "TextFamily Name": "family", "TextGiven Name": "given", "TextRank or Title": "title", "Text Unit": "unit"}


def blank_log() -> bytes:
    w = PdfWriter()
    page = w.add_blank_page(595, 842)
    fields, annots = ArrayObject(), ArrayObject()

    def widget(name, ft, rect, **more):
        d = DictionaryObject({N("/Type"): N("/Annot"), N("/Subtype"): N("/Widget"), N("/FT"): N(ft), N("/T"): TextStringObject(name),
                              N("/Rect"): ArrayObject([FloatObject(x) for x in rect]), N("/DA"): TextStringObject("/Helv 9 Tf 0 g")})
        for k, v in more.items():
            d[N(f"/{k}")] = v
        ref = w._add_object(d)
        fields.append(ref)
        annots.append(ref)
    for i, n in enumerate(IDENTITY):
        widget(n, "/Tx", (70 + 90 * i, 650, 150 + 90 * i, 668))
    for i, n in enumerate(forms.IAM_LOG_TEXT):
        widget(n, "/Tx", (71, 561 - 43 * i, 503, 583 - 43 * i))
        for j in (1, 2, 3):
            widget(f"Dropdown{3 * i + j}", "/Ch", (200 + 90 * j, 584 - 43 * i, 234 + 90 * j, 604 - 43 * i), V=TextStringObject("0"), DV=TextStringObject("0"),
                   Opt=ArrayObject([TextStringObject(x) for x in ("1", "2")]))
    page[N("/Annots")] = annots
    helv = DictionaryObject({N("/Type"): N("/Font"), N("/Subtype"): N("/Type1"), N("/BaseFont"): N("/Helvetica")})
    w._root_object[N("/AcroForm")] = DictionaryObject({N("/Fields"): fields, N("/DA"): TextStringObject("/Helv 9 Tf 0 g"),
                                                       N("/DR"): DictionaryObject({N("/Font"): DictionaryObject({N("/Helv"): helv})})})
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def rows(n):
    return [{"date": f"2026-03-{i + 1:02d}", "title": f"AVMO: Entry {i + 1}", "EA": 1.5, "RP": 0, "MO": 0.5} for i in range(n)]


def widgets(page):
    for ref in page["/Annots"]:
        a = ref.get_object()
        yield (a.get("/T") or a["/Parent"].get_object()["/T"]), a


def test_identity_fields_are_one_field_across_pages():
    data, pages = forms.fill_iam_log(blank_log(), "AVMO", {"family_name": "Smith"}, rows(14))
    assert pages == 2
    r = PdfReader(io.BytesIO(data))
    top = {f.get_object()["/T"]: f.get_object() for f in r.trailer["/Root"]["/AcroForm"]["/Fields"]}
    for name in IDENTITY:
        assert f"{name} p2" not in top
        kids = [k.get_object() for k in top[name]["/Kids"]]
        assert len(kids) == 2 and not any("/T" in k or "/V" in k for k in kids)
        assert [name in dict(widgets(p)) for p in r.pages] == [True, True]
    assert top["TextFamily Name"]["/V"] == "Smith"
    # Typing in one box reaches both pages; the activity rows stay separate.
    w = PdfWriter(clone_from=r)
    w.update_page_form_field_values(w.pages[0], {"TextPMKEYS": "8000000"}, auto_regenerate=False)
    f = PdfReader(io.BytesIO(_bytes(w))).get_fields()
    assert f["TextPMKEYS"]["/V"] == "8000000"
    assert "Entry 1" in f["TextActivity 1"]["/V"] and "Entry 12" in f["TextActivity 1 p2"]["/V"]


def _bytes(w):
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def test_three_pages_share_too():
    data, pages = forms.fill_iam_log(blank_log(), "AVMO", {}, rows(25))
    top = {f.get_object()["/T"]: f.get_object() for f in PdfReader(io.BytesIO(data)).trailer["/Root"]["/AcroForm"]["/Fields"]}
    assert pages == 3 and len(top["TextPMKEYS"]["/Kids"]) == 3


def test_hours_sit_on_the_labels_line():
    spots = []
    data, _ = forms.fill_iam_log(blank_log(), "AVMO", {}, rows(3))
    PdfReader(io.BytesIO(data)).pages[0].extract_text(visitor_text=lambda t, cm, tm, *_: spots.append((t.strip(), round(tm[5], 1))))
    assert [y for t, y in spots if t == "1.5"] == [598.0, 554.8, 511.6]  # the EA/RP/MO labels' own baselines


def test_unused_rows_show_no_zeros_but_still_work():
    data, _ = forms.fill_iam_log(blank_log(), "AVMO", {}, rows(2))
    left = {n: a for n, a in widgets(PdfReader(io.BytesIO(data)).pages[0]) if n.startswith("Dropdown")}
    assert "Dropdown6" not in left and "Dropdown7" in left and len(left) == 27
    for a in left.values():
        assert not a.get("/V") and a["/Opt"] and b"0" not in a["/AP"]["/N"].get_object().get_data()


@pytest.mark.parametrize("name", ["IAM CPD log 2026 (blank).pdf", "IAM%20CPD%20log%202026%20(blank).pdf", "iam_log_2026.pdf"])
def test_year_is_read_from_plain_and_downloaded_names(name):
    assert forms.year_in_name(name) == 2026
    t = forms.Template("iam_log", b"", "", name)
    forms.check_year(t, 2027)
    assert "2026 template" in t.notes[0]


def test_no_year_in_name():
    assert forms.year_in_name("IAM%20log.pdf") is None and forms.year_in_name("") is None
