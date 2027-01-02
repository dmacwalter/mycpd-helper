"""Year-end forms, submitter profile, requirements precedence, IAM flags,
reflection detection, evidence upload links and the progress sensor. A fake
myCPD client; no RACGP calls. The official blank forms aren't in this public
repo: the fill tests run when MYCPD_TEMPLATES points at a folder holding them
(the maintainer's toolkit templates/<body>/<year>), and are skipped otherwise."""
import hashlib
import io
import os
import zipfile
from pathlib import Path
from unittest.mock import patch

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.core_config import async_process_ha_core_config
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.mycpd import forms
from custom_components.mycpd.rules import aviation_likelihood

from .test_integration import FakeMyCpd

DOMAIN = "mycpd"
Y = 2026
TEMPLATES = os.environ.get("MYCPD_TEMPLATES")


def act(key, date, title, ea=0, rp=0, mo=0, kind="QUICK_LOG", notes="", files=()):
    types = {k: v for k, v in (("EA", ea), ("RP", rp), ("MO", mo)) if v}
    return {"key": key, "date": date, "title": title, "hours": ea + rp + mo, "types": types, "kind": kind, "provider": None,
            "notes": notes, "program_levels": [], "attachments": [{"attachment_name": f} for f in files], "raw_date": "R"}


class YearFake(FakeMyCpd):
    def __init__(self, *a):
        super().__init__(*a)
        self.acts = {x["key"]: x for x in [
            act("c1", f"{Y}-02-09", "AVMO: Aviation medicine conference", ea=12, mo=6, notes="Attended the conference and the pre-conference case activities."),
            act("c2", f"{Y}-03-01", "AVMO: Case discussion on made-up hypoxia cases", rp=1.5, mo=0.5,
                notes="Audit of my own aircrew cases. Talked through three invented cases"),
            act("c3", f"{Y}-04-01", "AVMO: IAM AVMO CPD webinar - hypoxia", ea=1, rp=1, notes="Reflected on it.", files=["Reflection - IAM AVMO CPD webinar - hypoxia.pdf"]),
            act("c4", f"{Y}-05-01", "AVMO: Import from ACASM diary", ea=1),
            act("p1", f"{Y}-08-13", "Professional Development Plan", rp=2, kind="PDP"),
            act("n1", f"{Y}-06-01", "Made-up supervision session", ea=2),
            act("n2", f"{Y}-07-01", "Planned MEC review of a made-up case", rp=1),
        ]}
        self.acts["c2"]["notes"] = self.acts["c2"]["notes"].ljust(200, "x")[:199] + "s"  # stops mid-word at exactly 200


@pytest.fixture
async def entry(hass: HomeAssistant, tmp_path):
    await async_process_ha_core_config(hass, {"external_url": "https://ha.example.com"})  # resets media_dirs, so first
    hass.config.media_dirs = {"local": str(tmp_path / "media")}
    hass.config.config_dir = str(tmp_path / "config")
    e = MockConfigEntry(domain=DOMAIN, data={"username": "u", "password": "p"}, options={"role": "AVMO", "employer_submission": "serco_ahs"}, unique_id="u")
    e.add_to_hass(hass)
    with patch("custom_components.mycpd.MyCpd", YearFake):
        assert await hass.config_entries.async_setup(e.entry_id)
        await hass.async_block_till_done()
    return e


async def call(hass, svc, **data):
    return await hass.services.async_call(DOMAIN, svc, data, blocking=True, return_response=True)


def test_aviation_words_are_whole_words():
    assert aviation_likelihood("Made-up supervision session")["level"] == "unlikely"
    assert aviation_likelihood("Planned MEC review of a made-up case")["level"] == "unlikely"
    assert aviation_likelihood("Match day sports medicine")["level"] == "unlikely"  # "atc" inside "match"
    assert aviation_likelihood("Hypoxia lecture")["matched"] == ["hypoxia"]
    assert aviation_likelihood("Vision standards")["level"] == "possible"


async def test_pools_pdp_and_sources(hass, entry):
    i = await call(hass, "iam_progress", year=Y)
    assert not i["pdp_included"] and i["totals"] == {"EA": 14, "RP": 2.5, "MO": 6.5, "total": 23}
    assert i["minimums_source"].startswith("default: IAM-2025-002-AG")
    assert all(m["key"] not in ("n1", "n2") for m in i["maybe_aviation_unprefixed"])
    with_pdp = await call(hass, "iam_progress", year=Y, include_pdp=True)
    assert with_pdp["pdp_included"] and with_pdp["totals"]["RP"] == 4.5
    g = await call(hass, "avmo_logbook", year=Y, layout="generic", pool="serco_ahs", name="Dr Jo Smith")
    assert g["made"] and g["pdp_included"] and g["entries"] == 5 and g["totals"]["RP"] == 4.5 and g["printed"] == {"name": "Dr Jo Smith"}
    assert g["send_to"].startswith("MyCred") and g["due"] == f"31/01/{Y + 1}"
    g2 = await call(hass, "avmo_logbook", year=Y, layout="generic", pool="serco_ahs", include_pdp=False)
    assert not g2["pdp_included"] and g2["entries"] == 4


async def test_iam_flags_and_reflections(hass, entry):
    i = await call(hass, "iam_progress", year=Y)
    got = {(f["key"], f["flag"]) for f in i["iam_flags"]}
    assert ("c1", "mo_no_audit") in got and ("c2", "mo_no_audit") not in got  # c2's notes say audit
    assert ("c2", "rp_no_reflection") in got and ("c3", "rp_no_reflection") not in got
    assert ("c4", "vague_title") in got and ("c2", "notes_may_be_cut") in got
    assert [r["key"] for r in i["rp_entries_needing_reflection"]] == ["c2"]
    await call(hass, "iam_flag", key="c1", flag="mo_no_audit")
    i2 = await call(hass, "iam_progress", year=Y)
    assert ("c1", "mo_no_audit") not in {(f["key"], f["flag"]) for f in i2["iam_flags"]}
    assert i2["iam_flags_dismissed"][0]["key"] == "c1"
    entry.runtime_data.client.acts["c5"] = act("c5", f"{Y}-08-20", "AVMO: ASAM made-up conference", ea=6, mo=3)  # ASAM/ACAsM/CASA structured audit counts as MO
    i3 = await call(hass, "iam_progress", year=Y)
    assert ("c5", "mo_no_audit") not in {(f["key"], f["flag"]) for f in i3["iam_flags"]}


async def test_progress_thin_margin(hass, entry):
    p = await call(hass, "progress", year=Y)
    assert all(t["minimum"] <= t["hours"] < t["minimum"] + 1 for t in p.get("no_margin", []))
    for a in entry.runtime_data.client.acts.values():
        a["types"].pop("MO", None)
    entry.runtime_data.client.acts["c6"] = act("c6", f"{Y}-11-01", "Audit of my own records", mo=5)
    p = await call(hass, "progress", year=Y)
    assert {"category": "MO", "hours": 5, "minimum": 5, "margin": 0} in p["no_margin"] and "no_margin_note" in p

    i = await call(hass, "iam_progress", year=Y)  # IAM totals get the same check
    assert p["standing"].startswith("must meet") and i["standing"].startswith("advisory")
    assert all(t["minimum"] <= t["hours"] < t["minimum"] + 1 for t in i.get("no_margin", []))


async def test_requirements_precedence(hass, entry):
    await call(hass, "set_requirements", body="iam", year=Y, kind="override", minimums={"total": 20}, source="my own target")
    r = await call(hass, "iam_progress", year=Y)
    assert r["minimums"]["total"] == 20 and "your override" in r["minimums_source"]
    await call(hass, "set_requirements", body="iam", year=Y, minimums={"total": 18, "EA": 6}, source="IAM-2026-001 email 18 Nov")
    r = await call(hass, "iam_progress", year=Y)
    assert r["minimums"]["total"] == 18 and r["minimums"]["EA"] == 6 and "your upload: IAM-2026-001" in r["minimums_source"]
    await call(hass, "set_requirements", body="iam", year=Y, clear=True)
    assert (await call(hass, "iam_progress", year=Y))["minimums"]["total"] == 20
    nxt = await call(hass, "iam_progress", year=Y + 1)
    assert "2026 defaults" in nxt["notes"][0]


async def test_profile_sets(hass, entry):
    s = await call(hass, "set_role", employer_submission="none")
    assert s["year_end_sets"] == ["iam"] and s["saved"]["iam"] is True
    y = await call(hass, "year_end_forms", year=Y)
    assert [x["set"] for x in y["sets"]] == ["iam"] and not y["sets"][0]["made"]  # no template here
    s = await call(hass, "set_role", role="MO", iam=False)
    assert s["year_end_sets"] == []


async def test_template_drift_is_refused(hass, entry, tmp_path):
    bad = Path(hass.config.media_dirs["local"]) / "mycpd" / "templates" / "Changed log.pdf"
    bad.parent.mkdir(parents=True, exist_ok=True)
    from custom_components.mycpd.pdf import text_pdf
    bad.write_bytes(text_pdf("Not the form", "x"))
    r = await call(hass, "avmo_logbook", year=Y, layout="iam", templates={"coversheet": "mycpd/templates/Changed log.pdf"})
    assert not r["made"] and any("doesn't match the known layout" in w for w in r["refused"])


async def test_download_and_upload_links(hass, entry, hass_client_no_auth):
    client = await hass_client_no_auth()
    g = await call(hass, "avmo_logbook", year=Y, layout="generic", pool="iam", return_content=True)
    f = g["files"][0]
    assert f["download"].startswith("https://ha.example.com/api/mycpd/file/") and f["content_base64"]
    r = await client.get(f["download"].replace("https://ha.example.com", ""))
    assert r.status == 200 and (await r.read()).startswith(b"%PDF")
    h = await client.head(f["download"].replace("https://ha.example.com", ""))  # same answer without the file, and the link still works
    same = ("Content-Type", "Content-Length", "Content-Disposition", "Cache-Control")
    assert h.status == 200 and await h.read() == b"" and [h.headers[k] for k in same] == [r.headers[k] for k in same]
    assert (await client.get(f["download"].replace("https://ha.example.com", ""))).status == 200
    assert (await client.head("/api/mycpd/file/expired/x.pdf")).status == 410

    link = await call(hass, "evidence_upload_link", key="c2", filename="Made-up CPD hours email.pdf", size=125000)
    path = link["sandbox"]["put_url"].replace("https://ha.example.com", "")
    page = await client.get(path)
    assert page.status == 200 and "made-up hypoxia cases" in await page.text()
    body = b"%PDF-1.7 " + b"x" * 124991
    r = await client.put(path, data=body)
    assert r.status == 200 and (await r.json())["sha256"] == hashlib.sha256(body).hexdigest()
    assert (await client.put(path, data=body)).status == 410  # one use
    a = await call(hass, "attach_uploads", key="c2", upload_id=link["upload_id"], sha256=hashlib.sha256(body).hexdigest())
    assert a["attached"] and "Made-up CPD hours email.pdf" in a["attachments_now"]
    assert not list((Path(hass.config.path("mycpd", "uploads"))).glob("*"))  # nothing kept in Home Assistant

    link = await call(hass, "evidence_upload_link", key="c1", filename="photo.jpg")
    path = link["phone"]["page_url"].replace("https://ha.example.com", "")
    import aiohttp
    form = aiohttp.FormData()
    form.add_field("file", b"not a jpeg", filename="photo.jpg", content_type="image/jpeg")
    r = await client.post(path, data=form)
    assert r.status == 400 and "look like a real .jpg" in await r.text()


async def test_progress_sensor(hass, entry):
    st = hass.states.get("sensor.mycpd_progress")
    assert st.state == "1 outstanding" and st.attributes["outstanding"] == ["Total"] and st.attributes["pdp_status"] == "In progress"


@pytest.mark.skipif(not TEMPLATES, reason="official blank forms not available (set MYCPD_TEMPLATES)")
async def test_official_sets(hass, entry):
    dest = Path(hass.config.media_dirs["local"]) / "mycpd" / "templates"
    dest.mkdir(parents=True, exist_ok=True)
    for f in Path(TEMPLATES).rglob("*"):
        if f.suffix in (".pdf", ".docx"):
            (dest / f.name).write_bytes(f.read_bytes())
    sig = Path(hass.config.path("mycpd", "private"))
    sig.mkdir(parents=True, exist_ok=True)
    (sig / "signature.png").write_bytes(bytes.fromhex("89504e470d0a1a0a0000000d4948445200000002000000010802000000") + b"\0" * 20)
    await call(hass, "set_role", iam=True)
    y = await call(hass, "year_end_forms", year=Y, family_name="Smith", given_names="Jo", title="Dr", name="Dr Jo Smith", use_signature=True, signed_on=f"{Y}-12-21")
    iam, serco = y["sets"]
    assert iam["set"] == "iam" and iam["made"] and iam["entries"] == 4 and iam["totals"]["total"] == 23
    assert serco["set"] == "serco_ahs" and serco["made"] and serco["entries"] == 5 and serco["totals"]["total"] == 25
    names = [Path(f["file"]).name for f in iam["files"] + serco["files"]]
    assert names == [f"AVMO CPD Coversheet {Y} Smith IAM.pdf", f"AVMO CPD Log {Y} Smith IAM.pdf",
                     f"AVMO_CPD_Coversheet_FRM_v1.0_AHS_CG_215_Smith_{Y}.docx", f"AVMO_CPD_Log_FRM_v1.0_AHS_CG_209_Smith_{Y}.docx"]
    from pypdf import PdfReader
    log = PdfReader(Path(iam["files"][1]["file"]))
    assert "Aviation medicine conference" in log.get_fields()["TextActivity 1"]["/V"] and "Dropdown1" not in log.get_fields()
    doc = zipfile.ZipFile(io.BytesIO(Path(serco["files"][1]["file"]).read_bytes())).read("word/document.xml").decode()
    assert "Professional Development Plan" in doc and doc.count("Click or tap") == 0 and "01/2026" in doc
    assert serco["printed"]["signature"] == "image inserted"
    gen = await call(hass, "avmo_logbook", year=Y, layout="generic", pool="serco_ahs")
    assert gen["totals"] == serco["totals"]
    assert forms.identify(Path(iam["files"][0]["file"]).read_bytes(), "x")[0] is None  # a filled form is no longer a blank template


def test_thin_margins_from_totals():
    from custom_components.mycpd.services import _thin_margins
    got = _thin_margins({"EA": 20, "RP": 9, "MO": 2.5, "RP_MO": 11.5, "total": 31.5}, {"total": 15, "EA": 5, "RP": 2, "MO": 2, "RP_MO": 7})
    assert got == [{"category": "MO", "hours": 2.5, "minimum": 2, "margin": 0.5}]


def test_casa_kinds():
    from custom_components.mycpd.services import _casa_kind
    assert _casa_kind("AVMO: ASAM made-up conference") == "major_conference_3y"
    assert _casa_kind("AsMA annual scientific meeting") == "major_conference_3y"
    assert _casa_kind("AVMO: ASAM regional meeting Brisbane") == "state_event"
    assert _casa_kind("AMSVIC seminar") == "state_event"
    assert _casa_kind("CASA eLearning - Class 2 medical certification") == "course_1y"
    assert _casa_kind("AVMO: CASA Grand Rounds - made-up topic") is None


async def test_casa_progress(hass, entry):
    ask = await call(hass, "casa_progress")
    assert not ask["made"] and ask["standing"].startswith("must meet")
    entry.runtime_data.client.acts["k1"] = act("k1", f"{Y}-03-01", "AVMO: ASAM regional meeting", ea=2)
    p = await call(hass, "casa_progress", renewed=f"{Y}-01-15", period_years=3)
    assert p["next_reappointment_due"] == f"{Y + 3}-01-15" and p["likely_next_period_years"] in (2, 3)
    assert any(x["key"] == "k1" and x["counts_as"] == "state_event" for x in p["qualifying_so_far"])
    again = await call(hass, "casa_progress")  # saved
    assert again["renewed"] == f"{Y}-01-15" and len(again["options"]) == 5


async def test_year_end_sets_take_everyday_names(hass, entry):
    from custom_components.mycpd.services import _as_list, _last_year_note, _layout_word
    for v in ("serco_ahs", "Serco", "Serco AVMO summary", "['serco_ahs']", ["serco_ahs"]):
        assert [_layout_word(x) for x in _as_list(v)] == ["serco_ahs"]
    assert [_layout_word(x) for x in _as_list("IAM, Serco")] == ["iam", "serco_ahs"]
    assert _layout_word("navy") == "navy"
    with patch("custom_components.mycpd.services.today", return_value="2027-01-02"):
        assert "try year 2026" in _last_year_note(2027)
        assert _last_year_note(2026) == ""
    y = await call(hass, "year_end_forms", year=Y, sets="Serco")
    assert [s["set"] for s in y["sets"]] == ["serco_ahs"]
    ok = await call(hass, "check_draft", title="Made-up talk", date=f"{Y}-01-02", ea_hours="1", program_levels="csp, HI", notes="x")
    assert not any("Unknown program level" in e for e in ok["errors"])


def test_forms_left_without_a_year_are_for_last_year_early_on():
    from types import SimpleNamespace as NS
    from custom_components.mycpd.services import _forms_year
    for now, given, want in (("2027-01-02", {}, 2026), ("2027-05-01", {}, 2027), ("2027-01-02", {"year": 2027}, 2027)):
        with patch("custom_components.mycpd.services.today", return_value=now):
            assert _forms_year(NS(data=given)) == want
