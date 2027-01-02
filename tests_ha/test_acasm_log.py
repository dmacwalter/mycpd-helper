"""ACAsM registrar log book. The College's workbook isn't in this public repo:
these run on a made-up workbook with made-up headings, and once more on the
real blank when MYCPD_TEMPLATES points at a folder holding it. All entries and
applicants are invented."""
import importlib.util
import io
import os
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest


from .test_forms import act
from .test_integration import D, Y, FakeMyCpd, call, entry  # noqa: F401  (entry is a fixture)

_spec = importlib.util.spec_from_file_location("acasm_log", Path(__file__).parent.parent / "scripts" / "acasm_log.py")
al = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(al)
openpyxl = pytest.importorskip("openpyxl")
REAL = [p for p in Path(os.environ.get("MYCPD_TEMPLATES") or "/nonexistent").rglob("*.xlsx") if al.is_log(p.read_bytes())]
SHEETS = {k: [f"{k} heading {i}" for i in range(len(f))] for k, (_, f, _) in al.LOG_SHEETS.items()}
LABELS = {f"Label for {t}": t for t in al.LOG_TYPES.values()}


def made_up() -> bytes:
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for k, heads in SHEETS.items():
        ws = wb.create_sheet(k)
        ws.append(heads)
        if k == "assessments":
            for label in LABELS:
                ws.append([None, label])
        if k == "medicals":
            ws.append([None, "000000", "Madeup", "Pat"])
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


@pytest.fixture(autouse=True)
def known_layout(monkeypatch):
    """Teaches the helper the made-up workbook as well as the real one's place in the code."""
    if not REAL:
        monkeypatch.setattr(al, "LOG_SHEETS", {k: (al._mark(k, *SHEETS[k]), f, m) for k, (_, f, m) in al.LOG_SHEETS.items()})
        monkeypatch.setattr(al, "LOG_TYPES", {al._mark(label): t for label, t in LABELS.items()})


@pytest.fixture
def blank() -> bytes:
    return REAL[0].read_bytes() if REAL else made_up()


ROWS = [
    {"sheet": "courses", "date": "2026-05-02", "event": "Second <course> & \"more\"", "location": "Hobart", "notes": "Line one\nLine two \x07é"},
    {"sheet": "courses", "date": "2026-02-01", "event": "First course", "organisation": "=1+1"},
    {"sheet": "site_visits", "date": "2026-03-03", "activity": "Tower visit"},
    {"sheet": "scenarios", "date": "2026-03-04", "scenario": "Made-up case", "outcome": "Fit", "domains": "1, 5"},
    {"sheet": "presentations", "date": "2026-03-05", "title": "Talk", "event": "Made-up meeting"},
    {"sheet": "assessments", "date": "2026-04-01", "type": "mini_cex", "details": "One", "assessor": "Dr A", "role": "Supervisor"},
    {"sheet": "assessments", "date": "2026-09-01", "type": "mini_cex", "details": "Two"},
    {"sheet": "assessments", "date": "2026-06-01", "type": "critical_appraisal", "details": "Paper"},
]


def table(data, i):
    return [[c for c in r] for r in openpyxl.load_workbook(io.BytesIO(data)).worksheets[i].iter_rows(values_only=True)]


def test_rows_go_in_the_right_columns(blank):
    before, (out, added, already) = [table(blank, i) for i in range(6)], al.fill_log(blank, ROWS)
    assert added == {"scenarios": 1, "site_visits": 1, "courses": 2, "presentations": 1, "assessments": 3} and already == 0
    assert table(out, 0) == before[0]  # medicals untouched
    courses = [r[:5] for r in table(out, 3)]
    assert courses[0] == before[3][0][:5]
    assert [str(r[0])[:10] for r in courses[1:3]] == ["2026-02-01", "2026-05-02"]  # real dates, in order
    assert courses[1][1:] == ["=1+1", "First course", None, None]
    assert courses[2][1:] == [None, 'Second <course> & "more"', "Hobart", "Line one\nLine two é"]
    assert openpyxl.load_workbook(io.BytesIO(out)).worksheets[3]["B2"].data_type != "f"  # text, never a formula
    assert table(out, 1)[1][1:4] == ["Made-up case", "Fit", "1, 5"]
    assert table(out, 2)[1][1:3] == [None, "Tower visit"]
    assert table(out, 4)[1][2:5] == ["Made-up meeting", None, "Talk"]
    a, was = table(out, 5), before[5]
    assert [r[1] for r in a[:8]] == [r[1] for r in was[:8]]  # the form's own labels stay
    assert a[1][2:5] == ["One", "Dr A", "Supervisor"] and a[3][2] == "Paper"
    assert a[8][1] == was[1][1] and a[8][2] == "Two"  # a second of the same type goes underneath with the same label
    changed = {n for n in zipfile.ZipFile(io.BytesIO(blank)).namelist() if zipfile.ZipFile(io.BytesIO(blank)).read(n) != zipfile.ZipFile(io.BytesIO(out)).read(n)}
    assert changed <= {"xl/styles.xml", *(f"xl/worksheets/sheet{i}.xml" for i in range(2, 7))}


def test_running_again_adds_only_what_is_new(blank):
    once = al.fill_log(blank, ROWS)[0]
    again, added, already = al.fill_log(once, [*ROWS, {"sheet": "courses", "date": "2026-11-01", "event": "Third"}])
    assert added == {"courses": 1} and already == len(ROWS)
    assert table(again, 3)[:3] == table(once, 3)[:3] and table(again, 3)[3][2] == "Third"
    assert table(again, 5) == table(once, 5)


def test_what_the_registrar_typed_is_kept(blank):
    wb = openpyxl.load_workbook(io.BytesIO(blank))
    wb.worksheets[0]["C3"], wb.worksheets[3]["C2"], wb.worksheets[3]["C9"] = "Madeup", "Typed by hand", "Also typed"
    wb.worksheets[5]["C2"] = "My own mini-CEX note"
    buf = io.BytesIO()
    wb.save(buf)
    out = al.fill_log(buf.getvalue(), ROWS)[0]
    assert table(out, 0)[2][2] == "Madeup"
    assert [table(out, 3)[i][2] for i in (1, 8, 9, 10)] == ["Typed by hand", "Also typed", "First course", 'Second <course> & "more"']
    assert table(out, 5)[1][2] == "My own mini-CEX note" and [r[2] for r in table(out, 5)[8:]] == ["One", "Two"]


def test_a_changed_or_unrelated_workbook_is_refused(blank):
    wb = openpyxl.load_workbook(io.BytesIO(blank))
    wb.worksheets[2]["C1"] = "Renamed"
    buf = io.BytesIO()
    wb.save(buf)
    for bad in (buf.getvalue(), b"PK not a zip", b"%PDF-1.4"):
        assert not al.is_log(bad)
        with pytest.raises(al.LogRefused):
            al.fill_log(bad, ROWS)


async def test_the_action_gives_a_page_and_never_sees_the_log_book(hass, entry, blank, hass_client_no_auth, tmp_path):  # noqa: F811
    fake = entry.runtime_data.client
    fake.acts = {x["key"]: x for x in [
        act("c1", f"{Y}-02-09", "AVMO: Made-up hypoxia <course>", ea=2, notes="Learned things.\n\nACAsM log: course; organisation: Example Society"),
        act("c2", f"{Y}-03-09", "AVMO: Made-up mini-CEX", rp=1, notes="ACAsM log: mini-CEX; assessor: Dr Example; role: Supervisor", files=("signed%20form.pdf",))]}
    asked = []

    async def template(form, year):
        asked.append((form, year))
        return blank
    fake.template = template
    assert "note" in await call(hass, "acasm_logbook")  # no ACAsM standing yet
    await call(hass, "set_role", acasm="fellow")
    r = await call(hass, "acasm_logbook", mode="make")
    assert r["made"] and "no_blank" in r["fill"] and not asked  # the blank is for registrars
    await call(hass, "set_role", acasm="registrar")
    assert (await call(hass, "acasm_logbook"))["made"] is False and not asked
    r = await call(hass, "acasm_logbook", mode="make")
    assert r["rows"] == 2 and "no_blank" not in r["fill"] and asked == [("acasm_log", 2026)]

    web, path = await hass_client_no_auth(), "/api/" + r["fill"]["page"].split("/api/")[1]
    page = await (await web.get(path)).text()
    assert "Start a new log book" in page and "blank.xlsx" in page and "hypoxia" not in page
    assert "@NONCE@" not in page and "@DATA@" not in page
    assert await (await web.get(path + "/blank.xlsx")).read() == blank
    for gone in (path + "x", path + "/other"):
        assert (await web.get(gone)).status == 410
    assert (await web.post(path, data=b"x")).status == 405  # nothing can be sent to it
    assert (await web.get("/api/mycpd/fill-lib/other.js")).status == 404

    if not REAL:
        return  # the script in the page knows only the real log book
    (tmp_path / "fill_forms.py").write_bytes(await (await web.get(path + "/fill_forms.py")).read())
    wb = openpyxl.load_workbook(io.BytesIO(blank))
    wb.worksheets[0].append([None, "000000", "Madeup", "Pat"])
    wb.save(tmp_path / "mine.xlsx")
    ran = subprocess.run([sys.executable, "fill_forms.py"], cwd=tmp_path, capture_output=True, text=True)
    assert ran.returncode == 0 and "Madeup" not in ran.stdout, ran.stderr
    out = next((tmp_path / "filled").iterdir()).read_bytes()
    assert table(out, 3)[1][1:3] == ["Example Society", "Made-up hypoxia <course>"] and table(out, 3)[1][4] == "Learned things."
    assert table(out, 5)[1][3:6] == ["Dr Example", "Supervisor", "signed form.pdf"]
    assert any("Madeup" in map(str, row) for row in table(out, 0))
