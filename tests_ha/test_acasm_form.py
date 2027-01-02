"""ACAsM's registrar forms. The College's PDFs aren't in this public repo: these
run on made-up PDFs with the same kinds of field, and on the real blanks too when
MYCPD_TEMPLATES points at a folder holding them. All text and names are invented."""
import importlib.util
import io
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from homeassistant.exceptions import HomeAssistantError

from .test_forms import act
from .test_integration import D, Y, call, entry  # noqa: F401  (entry is a fixture)

pypdf = pytest.importorskip("pypdf")
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, FloatObject, NameObject, TextStringObject  # noqa: E402

ROOT = Path(__file__).parent.parent
_spec = importlib.util.spec_from_file_location("custom_components.mycpd.acasm_forms", ROOT / "scripts" / "acasm_forms.py")
af = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(af)
FORMS = json.loads((ROOT / "custom_components/mycpd/rules.json").read_text())["acasm_forms"]
REAL = {af.which_form(p.read_bytes()): p.read_bytes() for p in Path(os.environ.get("MYCPD_TEMPLATES") or "/nonexistent").rglob("*.pdf")}
REAL.pop(None, None)
N = NameObject


def made_up(form: str) -> bytes:
    """A blank with this form's field names, plus a signature and a rating nobody may touch."""
    m, w = af.FORM_MAPS[form], pypdf.PdfWriter()
    page = w.add_blank_page(595, 842)
    font = w._add_object(DictionaryObject({N("/Type"): N("/Font"), N("/Subtype"): N("/Type1"), N("/BaseFont"): N("/Helvetica")}))
    refs, tops, y = [], [], 830

    def look():
        s = DecodedStreamObject()
        s.set_data(b"")
        return w._add_object(s)

    def field(name, kind, h=16, x=40, wide=480, **more):
        nonlocal y
        y -= h + 2 if x == 40 else 0
        a = DictionaryObject({N("/Type"): N("/Annot"), N("/Subtype"): N("/Widget"), N("/Rect"): ArrayObject([FloatObject(v) for v in (x, y, x + wide, y + h)]),
                              **({N("/T"): TextStringObject(name)} if name else {}), **({N("/FT"): N(kind)} if kind else {}), **{N("/" + k): v for k, v in more.items()}})
        refs.append(w._add_object(a))
        return refs[-1]
    for ours, theirs in m["text"].items():
        small = ours in FORMS["people"] or ours in ("year", "term", "article")
        tops.append(field(theirs, "/Tx", 16 if small else 22 if form == "learning_needs" else 110 if ours in ("case", "reflection") else 60))
    if "semester" in m:
        group = DictionaryObject({N("/T"): TextStringObject(m["semester"]), N("/FT"): N("/Btn")})
        ref = w._add_object(group)
        kids = [field(None, None, 12, x, 12, Parent=ref, AS=N("/Off"), AP=DictionaryObject({N("/N"): DictionaryObject({N(on): look(), N("/Off"): look()})}))
                for x, on in ((40, "/Choice1"), (90, "/Choice2"))]
        group[N("/Kids")] = ArrayObject(kids)
        tops.append(ref)
    for name, choices in m.get("list", {}).values():
        tops.append(field(name, "/Ch", V=TextStringObject("--"), Opt=ArrayObject([TextStringObject(c) for c in ("--", *(f"Label {c}" for c in choices))])))
    for boxes in m.get("tick", {}).values():
        tops += [field(b, "/Btn", 12, wide=12, AS=N("/Off"), AP=DictionaryObject({N("/N"): DictionaryObject({N("/Yes"): look(), N("/Off"): look()})})) for b in boxes.values()]
    tops += [field("Assessor Signature", "/Tx"), field("Made-up rating", "/Tx")]
    page[N("/Annots")] = ArrayObject(refs)
    w._root_object[N("/AcroForm")] = DictionaryObject({N("/Fields"): ArrayObject(tops), N("/DR"): DictionaryObject({N("/Font"): DictionaryObject({N("/Helv"): font})})})
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


@pytest.fixture(params=["made up", *(["real"] if REAL else [])])
def blanks(request, monkeypatch) -> dict[str, bytes]:
    if request.param == "real":
        assert set(REAL) == set(af.FORM_MAPS)
        return REAL
    monkeypatch.setattr(af, "_mark", lambda name: name)  # the made-up blanks are named by the marks themselves
    out = {}
    for k in af.FORM_MAPS:
        out[k] = made_up(k)
        names = sorted({f"{af._inherit(a, '/T')}|{af._inherit(a, '/FT')}" for a in af._widgets(pypdf.PdfReader(io.BytesIO(out[k])))})
        monkeypatch.setitem(af.FORM_MAPS[k], "mark", af.hashlib.sha256("\n".join(names).encode()).hexdigest()[:16])
    return out


def state(pdf: bytes) -> dict[str, str]:
    """Every field's value; tick boxes in a group are told apart by position."""
    return {f"{af._mark(str(af._inherit(a, '/T')))}@{[round(float(v)) for v in a['/Rect']]}": str(a.get("/AS") or a.get("/V") or "") for a in af._widgets(pypdf.PdfReader(io.BytesIO(pdf)))}


def full(form: str) -> dict[str, str]:
    """As much as the helper lets through, in ordinary words."""
    words = "Reviewed an invented case and weighed operational risk (in brief) against the recovery period. " * 20
    f = FORMS["forms"][form]
    out = {k: (v["choices"][-1] if v.get("choices") else words[:v["max"]].strip()) for k, v in f["fields"].items()} | dict.fromkeys(FORMS["people"], "Dr Made Up")
    return out | ({"term": "Semester 2, 2026"} if f["term"] == "text" else {"semester": "2", "year": "2026"})


@pytest.mark.parametrize("form", list(af.FORM_MAPS))
def test_the_registrars_parts_are_filled_and_nothing_else(blanks, form):
    m, values = af.FORM_MAPS[form], full(form)
    out, filled, kept, tight = af.fill_form(blanks[form], form, values)
    assert sorted(filled) == sorted(values) and not kept and not tight  # the limits in the helper really do fit
    ours = {*m["text"].values(), m.get("semester"), *(v[0] for v in m.get("list", {}).values()), *(b for t in m.get("tick", {}).values() for b in t.values())}
    before, after = state(blanks[form]), state(out)
    changed = {k.rsplit("@", 1)[0] for k in after if after[k] != before[k]}
    assert before.keys() == after.keys() and changed <= ours
    names = {str(af._inherit(a, "/T")) for a in af._widgets(pypdf.PdfReader(io.BytesIO(out)))}
    assert not any(w in n.lower() for n in names if af._mark(n) in ours for w in ("signature", "date signed", "rating"))
    if m.get("semester"):
        on = [k for k, v in after.items() if k.startswith(m["semester"] + "@") and v not in ("/Off", "")]
        assert len(on) == 1 and int(on[0].split("[")[1].split(",")[0]) == max(int(k.split("[")[1].split(",")[0]) for k in after if k.startswith(m["semester"] + "@"))  # the right-hand box
    again = af.fill_form(out, form, {k: v[:3] if k in FORMS["people"] else v for k, v in values.items() if k != "semester"})
    assert not again[1] and state(again[0]) == after  # what's already there is kept


def test_every_field_the_helper_lists_is_on_the_form():
    assert FORMS["forms"].keys() == af.FORM_MAPS.keys()
    for k, f in FORMS["forms"].items():
        m = af.FORM_MAPS[k]
        assert {*f["fields"], *FORMS["people"], *(("term",) if f["term"] == "text" else ("year",))} == {*m["text"], *m.get("list", {}), *m.get("tick", {})}
        for n, d in f["fields"].items():
            if d.get("choices"):
                assert tuple(d["choices"]) == tuple(m["list"][n][1] if n in m.get("list", {}) else m["tick"][n])


def test_too_much_text_is_reported(blanks):
    assert af.fill_form(blanks["reflection"], "reflection", {"event": "word " * 2000})[3] == ["event"]


def test_signed_changed_or_wrong_forms_are_left_alone(blanks):
    good = blanks["mini_cex"]
    for bad, form in ((good, "reflection"), (b"%PDF-1.4 no", "mini_cex"), (good + b"/ByteRange", "mini_cex")):
        with pytest.raises(af.FormRefused):
            af.fill_form(bad, form, {"scenario": "x"})
    w = pypdf.PdfWriter(clone_from=pypdf.PdfReader(io.BytesIO(good)))
    signature = next(a for a in af._widgets(w) if "signature" in str(af._inherit(a, "/T")).lower())
    signature[N("/V")] = TextStringObject("Dr Example")
    out = io.BytesIO()
    w.write(out)
    with pytest.raises(af.FormRefused, match="already signed"):
        af.fill_form(out.getvalue(), "mini_cex", {"scenario": "x"})


async def test_the_action_gives_a_page_and_never_sees_the_form(hass, entry, hass_client_no_auth, tmp_path):  # noqa: F811
    fake, asked = entry.runtime_data.client, []
    fake.acts = {"c1": act("c1", f"{Y}-08-09", "AVMO: Made-up mini-CEX", rp=1, notes="Invented.")}
    blank = REAL.get("mini_cex") or made_up("mini_cex")

    async def template(form, year):
        asked.append((form, year))
        return blank
    fake.template = template
    args = {"form": "mini_cex", "mode": "make", "key": "c1", "assessor": "Dr Example", "semester": 2, "year": Y, "fields": {"scenario": "An invented <case> & \"more\""}}
    assert "note" in await call(hass, "acasm_form", form="mini_cex")  # no ACAsM standing yet
    await call(hass, "set_role", acasm="fellow")
    r = await call(hass, "acasm_form", **args)
    assert r["made"] and "no_blank" in r["fill"] and not asked  # blanks are for registrars
    await call(hass, "set_role", acasm="registrar")
    assert (await call(hass, "acasm_form", form="mini_cex"))["made"] is False and not asked
    with pytest.raises(HomeAssistantError, match="isn't a field the registrar fills in"):
        await call(hass, "acasm_form", form="mini_cex", mode="make", fields={"overall_competence": "Good"})
    r = await call(hass, "acasm_form", **args)
    assert r["given"] == ["assessor", "scenario", "term"] and r["log_line"] == "ACAsM log: mini-CEX; assessor: Dr Example" and asked == [("acasm_mini_cex", 2026)]

    web, path = await hass_client_no_auth(), "/api/" + r["fill"]["page"].split("/api/")[1]
    page = await (await web.get(path)).text()
    assert "<h1>ACAsM mini-CEX</h1>" in page and "Use a blank form" in page and "blank.pdf" in page and "invented" not in page
    assert not any(x in page for x in ("@NONCE@", "@DATA@", "@TITLE@"))
    assert await (await web.get(path + "/blank.pdf")).read() == blank
    assert (await web.post(path, data=b"x")).status == 405  # nothing can be sent to it

    (tmp_path / "fill_forms.py").write_bytes(await (await web.get(path + "/fill_forms.py")).read())
    (tmp_path / "Mine.PDF").write_bytes(blank)
    ran = subprocess.run([sys.executable, "fill_forms.py"], cwd=tmp_path, capture_output=True, text=True)
    if not REAL:  # the script knows only the College's own forms
        assert ran.returncode == 1 and "Nothing was filled" in ran.stdout, ran.stderr
        return
    assert ran.returncode == 0 and "Left blank on purpose" in ran.stdout, ran.stderr
    out = tmp_path / "filled" / f"ACAsM Mini-CEX {Y}-08-09.pdf"
    assert any(v == 'An invented <case> & "more"' for v in state(out.read_bytes()).values())
