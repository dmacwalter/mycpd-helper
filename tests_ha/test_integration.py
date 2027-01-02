"""Integration tests with a fake myCPD client: no RACGP calls are made."""
import io
import zipfile
from pathlib import Path
from unittest.mock import patch

import pytest
from homeassistant import config_entries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.mycpd.auth import SignInError
from custom_components.mycpd.client import today

DOMAIN = "mycpd"
Y = 2026
D = "2026-12-31"  # the fixed day in conftest.py, on myCPD's old form


class FakeMyCpd:
    def __init__(self, http, username, password, cache):
        self.cache = cache
        self.acts = {
            "k1": {"key": "k1", "date": D, "title": "AVMO: Aircrew medical refresher", "hours": 3, "types": {"EA": 2, "RP": 1}, "kind": "QUICK_LOG", "provider": None,
                   "notes": "Reviewed my cases with a peer.", "program_levels": ["EP"], "attachments": [], "raw_date": "RAW1"},
            "k2": {"key": "k2", "date": D, "title": "Hypoxia lecture", "hours": 1, "types": {"EA": 1}, "kind": "QUICK_LOG", "provider": None,
                   "notes": "", "program_levels": [], "attachments": [], "raw_date": "RAW2"},
        }
        self.saved, self.uploaded, self.signins = [], [], 0

    async def session(self):
        self.signins += 1
        if self.cache.get("fail"):
            raise SignInError("Your RACGP username or password wasn't accepted. Check them and try again.", rejected=True)
        return {"access_token": "t", "member_id": "m", "expires_at": 9e9}

    async def list(self, year):
        await self.session()
        return [{k: v for k, v in a.items() if k not in ("notes", "program_levels", "attachments", "raw_date")} for a in self.acts.values()]

    async def get(self, key):
        a = self.acts.get(key)
        return dict(a) if a else None

    async def details(self, keys):
        return {k: {"description": self.acts[k]["notes"], "program_levels": [], "attachments": self.acts[k]["attachments"]} for k in keys if k in self.acts}

    async def template(self, form_id, year):
        return None

    async def resolve_key(self, key):
        return key

    async def requirements(self, year):
        return {"cycle": str(year), "requirements": [{"category_group_requirements": [{"category_group_code": "G", "description": "Total", "hours": 4, "minimum": 50, "completed": False},
                                                                                {"category_group_code": "ALS2", "description": "Advanced Life Support 2", "hours": 0, "minimum": 1, "completed": False}]}]}

    async def pdp(self, year):
        return {"pdp_status": "In progress", "pdp_type": "template", "annual_review_and_reflection": "", "attachments": []}

    async def statement(self, as_at):
        return "s.pdf", b"%PDF-1.4 fake"

    async def upload(self, files):
        self.uploaded += files
        return [{"attachment_name": n, "attachment_type": "x", "retrieval_key": "r"} for n, _, _ in files]

    async def save(self, f, key, attachments, raw_date=None):
        self.saved.append((dict(f), key, list(attachments), raw_date))
        if key:
            a = self.acts[key]
            a.update(title=f["title"], notes=f["notes"], program_levels=f["program_levels"], attachments=list(attachments))
            return {"key": key, "title": f["title"]}
        self.acts["k9"] = {"key": "k9", "date": f["date"], "title": f["title"], "hours": 1, "types": {"EA": f["ea_hours"]}, "kind": "QUICK_LOG",
                           "provider": None, "notes": f["notes"], "program_levels": f["program_levels"], "attachments": attachments, "raw_date": "R9"}
        return {"key": "tmp#self_recorded", "title": f["title"]}

    async def real_key(self, date, title, before):
        return next((k for k, a in self.acts.items() if k not in before and a["title"] == title), None)

    async def remove(self, key):
        self.acts.pop(key)

    async def save_pdp(self, year, details):
        return {"pdp_status": "Complete", "annual_review_and_reflection": details["annual_review_and_reflection"]}


@pytest.fixture
async def entry(hass: HomeAssistant, tmp_path):
    hass.config.media_dirs = {"local": str(tmp_path / "media")}
    e = MockConfigEntry(domain=DOMAIN, data={"username": "u", "password": "p"}, options={"role": "AVMO"}, unique_id="u")
    e.add_to_hass(hass)
    with patch("custom_components.mycpd.MyCpd", FakeMyCpd):
        assert await hass.config_entries.async_setup(e.entry_id)
        await hass.async_block_till_done()
    return e


async def call(hass, svc, **data):
    return await hass.services.async_call(DOMAIN, svc, data, blocking=True, return_response=True)


async def test_config_flow(hass: HomeAssistant):
    with patch("custom_components.mycpd.config_flow.find_client_id", return_value="0oa"), \
         patch("custom_components.mycpd.config_flow.sign_in", side_effect=SignInError("Your RACGP username or password wasn't accepted.")) as si:
        r = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
        r = await hass.config_entries.flow.async_configure(r["flow_id"], {"username": "u", "password": "bad"})
        assert r["errors"] == {"base": "sign_in"} and "wasn't accepted" in r["description_placeholders"]["error"]
        assert si.call_count == 1
    with patch("custom_components.mycpd.config_flow.find_client_id", return_value="0oa"), \
         patch("custom_components.mycpd.config_flow.sign_in", return_value={}), \
         patch("custom_components.mycpd.MyCpd", FakeMyCpd):
        r = await hass.config_entries.flow.async_configure(r["flow_id"], {"username": "u", "password": "good"})
        assert r["step_id"] == "role"
        r = await hass.config_entries.flow.async_configure(r["flow_id"], {"role": "SAVMO"})
        assert r["type"] is FlowResultType.CREATE_ENTRY and r["options"] == {"role": "SAVMO", "acasm": "none", "employer_submission": "none"}
        assert set(r["data"]) == {"username", "password"}


async def test_read_and_rules(hass, entry):
    got = await call(hass, "get_rules")
    assert "AVMO" in got["rules"] and got["today"].endswith("day, Brisbane)")
    p = await call(hass, "progress")
    assert p["state"] == "1 outstanding" and p["pdp_status"] == "In progress"
    assert p["outstanding"] == ["Total"] and p["optional"] == ["Advanced Life Support 2"]
    assert (await call(hass, "list_activities", title_contains="hypoxia"))["count"] == 1
    c = await call(hass, "check_draft", title="Hypoxia lecture", date=D, ea_hours=1)
    assert c["ok"] and any("duplicate" in w for w in c["warnings"])
    assert "logName=" in (await call(hass, "quick_log_link", title="X", date=D, ea_hours=1))["link"]


async def test_write_flow(hass, entry, tmp_path):
    fake = entry.runtime_data.client
    r = await call(hass, "quick_log", title="avmo: New thing", date=D, ea_hours=1)
    assert r["saved"] and r["key"] == "k9" and r["title"] == "AVMO: New thing"
    bad = await call(hass, "quick_log", title="Future", date="2999-01-01", ea_hours=1)
    assert not bad["saved"]
    u = await call(hass, "update_activity", key="k2", append_notes="Discussed with a colleague.")
    assert u["saved"] and "colleague" in u["after"]["notes"] and fake.saved[-1][3] == "RAW2"
    ev = Path(hass.config.media_dirs["local"]) / "cert.pdf"
    ev.parent.mkdir(parents=True, exist_ok=True)
    ev.write_bytes(b"%PDF cert")
    a = await call(hass, "attach_files", key="k2", paths=["cert.pdf"])
    assert a["attached"] and a["attachments_now"] == ["cert.pdf"] and not ev.exists()
    with pytest.raises(HomeAssistantError):
        await call(hass, "attach_files", key="k2", paths=["/etc/passwd"])
    b = await call(hass, "attach_file", key="k2", name="tiny.png", base64="iVBORw0KGgo=")
    assert b["attached"] and len(b["attachments_now"]) == 2
    t = await call(hass, "attach_text_document", key="k2", title="Reflection", text="word " * 260)
    assert t["words"] == 260 and fake.uploaded[-1][2].startswith(b"%PDF")
    d = await call(hass, "delete_activity", key="k2", title="Wrong")
    assert not d["deleted"]
    assert (await call(hass, "delete_activity", key="k2", title="Hypoxia lecture"))["deleted"]
    assert (await call(hass, "append_pdp", text="Reflection text"))["saved"]


async def test_outputs(hass, entry):
    s = await call(hass, "statement")
    assert Path(s["file"]).read_bytes().startswith(b"%PDF") and "Media" in s["find_it"]
    b = await call(hass, "backup_all", from_year=Y)
    z = zipfile.ZipFile(Path(b["file"]))
    assert z.testzip() is None and f"{Y}/activities.csv" in z.namelist()
    lg = await call(hass, "avmo_logbook", layout="generic", pool="iam", family_name="Smith", given_names="Jo")
    assert lg["made"] and lg["totals"]["EA"] == 2 and Path(lg["files"][0]["file"]).read_bytes().startswith(b"%PDF")
    assert lg["printed"]["family_name"] == "Smith" and lg["minimums_source"].startswith("default: IAM-2025-002-AG")
    lg2 = await call(hass, "avmo_logbook", layout="ahs", name="Dr Jo Smith")  # no official template here: refused, generic offered
    assert not lg2["made"] and "No blank" in lg2["refused"][0] and "generic" in lg2["offer"]
    i = await call(hass, "iam_progress")
    assert i["totals"]["total"] == 3 and any(x["key"] == "k2" for x in i["maybe_aviation_unprefixed"])


async def test_tags_and_role(hass, entry):
    pv = await call(hass, "tag_avmo")
    assert pv["changes_nothing"] and pv["candidates"][0]["key"] == "k2"
    ap = await call(hass, "tag_avmo", mode="apply", keys=["k2"])
    assert ap["results"][0]["result"] == "done" and entry.runtime_data.client.acts["k2"]["title"] == "AVMO: Hypoxia lecture"
    await call(hass, "set_role", role="MO")
    assert entry.options["role"] == "MO"
    assert "note" in await call(hass, "iam_progress")


async def test_college_flags(hass, entry):
    acts = entry.runtime_data.client.acts
    assert "colleges" not in (await call(hass, "set_role", role="AVMO"))["saved"]
    assert "set_role with colleges" in (await call(hass, "college_cpd", college="legal"))["note"]
    r = await call(hass, "set_role", colleges="legal, skin_cancer")
    assert r["saved"]["colleges"] == ["legal", "skin_cancer"] and "College flags" in r["rules_added"]
    assert "College flags" in (await call(hass, "get_rules"))["rules"]
    year = int(acts["k2"]["date"][:4])
    done = await call(hass, "tag_college", college="legal", mode="apply", year=year, keys=["k2"])
    assert done["results"][0]["result"] == "done" and acts["k2"]["title"] == "LEGAL: Hypoxia lecture"
    out = await call(hass, "college_cpd", college="legal", year=year, make=True)
    assert out["made"] and [e["key"] for e in out["entries"]] == ["k2"]
    from pathlib import Path
    assert Path(out["pdf"]["file"]).read_bytes()[:5] == b"%PDF-" and '"Hypoxia lecture"' in Path(out["csv"]["file"]).read_text()
    await call(hass, "tag_college", college="legal", mode="apply", year=year, keys=["k2"], remove=True)
    assert acts["k2"]["title"] == "Hypoxia lecture"
    await call(hass, "set_role", colleges=[])
    assert "College flags" not in (await call(hass, "get_rules"))["rules"]


async def test_bad_password_pauses_sign_in(hass, entry):
    fake = entry.runtime_data.client
    fake.cache["fail"] = True
    with pytest.raises(HomeAssistantError):
        await call(hass, "list_activities")
    n = fake.signins
    with pytest.raises(HomeAssistantError, match="paused"):
        await call(hass, "list_activities")
    assert fake.signins == n
    flows = hass.config_entries.flow.async_progress()
    assert any(f["context"]["source"] == "reauth" for f in flows)


async def test_descriptions_and_translations(hass, entry):
    from homeassistant.helpers.service import async_get_all_descriptions
    from homeassistant.helpers.translation import async_get_translations
    desc = (await async_get_all_descriptions(hass))[DOMAIN]
    assert len(desc) == 37 and desc["quick_log"]["fields"]["title"]["required"]
    tr = await async_get_translations(hass, "en", "config", [DOMAIN])
    assert any("Sign in to RACGP" in v for v in tr.values())


async def test_list_activities_shorter_but_same(hass, entry):
    full = await call(hass, "list_activities")
    assert full["count"] == 2 and "more" not in full
    # Same activities and values as before; only the empty provider field is left out.
    fake = entry.runtime_data.client
    raw = {a["key"]: {k: v for k, v in a.items() if k not in ("notes", "program_levels", "attachments", "raw_date")} for a in fake.acts.values()}
    assert len(full["activities"]) == len(raw)
    for a in full["activities"]:
        assert "provider" not in a and {**a, "provider": None} == raw[a["key"]]
    lim = await call(hass, "list_activities", limit=1)
    assert len(lim["activities"]) == 1 and lim["count"] == 2 and lim["more"] == 1
    assert (await call(hass, "list_activities", since="2000-01-01"))["count"] == 2
    assert (await call(hass, "list_activities", since="2999-01-01"))["count"] == 0


async def test_what_goes_to_racgp_is_unchanged(hass, entry):
    fake = entry.runtime_data.client
    await call(hass, "list_activities", limit=1, since="2000-01-01")
    r = await call(hass, "quick_log", title="Diabetes audit", date=D, rp_hours=1.5, mo_hours=2, program_levels=["HI"], notes="Audited 40 records. “Quotes”, émigré.")
    assert r["saved"]
    assert fake.saved[-1] == ({"title": "Diabetes audit", "date": D, "ea_hours": 0.0, "rp_hours": 1.5, "mo_hours": 2.0, "program_levels": ["HI"],
                               "notes": "Audited 40 records. “Quotes”, émigré."}, None, [], None)


async def test_acasm(hass, entry):
    assert "note" in await call(hass, "acasm_progress")  # no ACAsM standing yet
    assert "ACAsM add-on" not in (await call(hass, "get_rules"))["rules"]
    r = await call(hass, "set_role", acasm="associate")
    assert "ACAsM add-on" in r["rules_added"] and "RACGP myCPD rules" not in r["rules_added"]
    assert entry.options == {**entry.options, "role": "AVMO", "acasm": "associate"}
    assert "ACAsM add-on" in (await call(hass, "get_rules"))["rules"]
    assert "Journal Club" in (await call(hass, "acasm_reference", section="codes"))["text"]
    training = (await call(hass, "acasm_reference", section="training"))["text"]
    assert "RAVMO" in training and "Eight domains" in training and "advanced standing" in training
    p = await call(hass, "acasm_progress")
    assert p["minimums"]["total"] == 25 and p["totals"]["total"] == 4 and p["aerospace_specific"]["total"] == 3
    assert p["aerospace_specific"]["share"] == 0.75 and "31 March" in p["lodge"]
    s = await call(hass, "acasm_summary", layout="annual", year=Y, codes={"k1": "Aerospace Medicine Course"})
    assert s["made"] and s["without_code"] == 1 and Path(s["pdf"]["file"]).read_bytes().startswith(b"%PDF")
    csv_text = Path(s["csv"]["file"]).read_text()
    assert csv_text.startswith('"Category","Activity Code","Date","Activity Name","EA","MO","RP","Notes"')
    assert '"Aerospace Medicine Course"' in csv_text and "Reviewed my cases with a peer." in csv_text
    a = await call(hass, "acasm_summary", layout="application", year=Y)
    assert [y["year"] for y in a["years"]] == [Y - 2, Y - 1, Y]


async def test_failed_release_lookup_is_not_up_to_date(hass, entry, monkeypatch):
    class GitHub:
        def __init__(self, status, tag=None):
            self.status, self.tag = status, tag

        def get(self, url, headers):
            assert url == "https://api.github.com/repos/dmacwalter/mycpd-helper/releases/latest"
            return self

        async def __aenter__(self):
            if not self.status:
                raise TimeoutError
            return self

        async def __aexit__(self, *a):
            return False

        async def json(self):
            return {"tag_name": self.tag}

    async def version(*a):
        monkeypatch.setattr("custom_components.mycpd.services.async_get_clientsession", lambda hass: GitHub(*a))
        return await call(hass, "version")
    v = await version(403)
    assert v["latest_release"] == "unknown" and v["update_waiting"] is None and "HTTP 403" in v["update_check"]
    assert "couldn't be reached" in (await version(None))["update_check"]
    for tag, waiting in (("v99.0.0", True), ("v0.0.1", False)):
        v = await version(200, tag)
        assert v["update_waiting"] is waiting and "update_check" not in v
