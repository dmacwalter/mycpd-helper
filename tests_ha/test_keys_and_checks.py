"""quick_log's temporary key and the check_draft fixes, with a fake myCPD
server behind the real client (only _gql is faked), so the key lookup code
that runs in Home Assistant is the code under test."""
from unittest.mock import patch

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.mycpd import client as client_mod
from custom_components.mycpd.client import MyCpd, to_mycpd, today
from custom_components.mycpd.rules import ai_tells, check_draft, plr_mentioned

DOMAIN = "mycpd"
# The last day on myCPD's old form: the helper doesn't save 2027 entries yet. Back to today once it does (by 28 February 2027, when 2026 closes).
D = "2026-12-31"
RAW = to_mycpd(D)
TEMP = "23-50#completed#00000000-0000-4000-8000-000000000001#self_recorded"
REAL = "23-50#completed#10000001"


class Server:
    """myCPD as seen on 20 Dec 2026: the save answers with a temporary key; the
    list shows that temporary key for a while, then the real one; the temporary
    key can't be opened."""

    def __init__(self):
        self.rows = {"k1": {"activitykey": "k1", "date": RAW, "title": "Hypoxia lecture", "hours": 1, "cpd_types": [{"type": "EA", "hours": 1}],
                            "history_record_type": "QUICK_LOG", "description": "", "program_levels": [], "attachments": []}}
        self.temp_lists = 2  # how many list calls still show the temporary key after a save
        self.pending = None
        self.calls = []

    def answer(self, name, v):
        self.calls.append((name, v))
        if name == "listActivities":
            if self.pending:
                if self.temp_lists > 0:
                    self.temp_lists -= 1
                    items = list(self.rows.values()) + [{**self.pending, "activitykey": TEMP}]
                    return {"getMemberActivities": {"items": items, "nextToken": None}}
                self.rows[REAL] = {**self.pending, "activitykey": REAL}
                self.pending = None
            return {"getMemberActivities": {"items": list(self.rows.values()), "nextToken": None}}
        if name == "activityByKey":
            k = v["activitykey"]
            if k not in self.rows:
                raise RuntimeError(f"myCPD said: Activity {k} is not found")
            return {"getMemberActivityByKey": self.rows[k]}
        if name == "saveQuickLog":
            row = {"date": v["date"], "title": v["title"], "hours": v["hours"], "cpd_types": v["cpd_types"], "history_record_type": "QUICK_LOG",
                   "description": v["description"], "program_levels": v["program_levels"], "attachments": v["attachments"]}
            if v["activitykey"]:
                self.rows[v["activitykey"]].update(row)
                return {"saveQuickLogActivity": {"activitykey": v["activitykey"], "title": v["title"]}}
            self.pending = row
            return {"saveQuickLogActivity": {"activitykey": TEMP, "title": v["title"]}}
        if name == "deleteQuickLog":
            self.rows.pop(v["activitykey"])
            return {}
        raise AssertionError(name)


SERVER: Server


class FakeClient(MyCpd):
    async def session(self):
        return {"access_token": "t", "member_id": "m", "expires_at": 9e9}

    async def _gql(self, name, variables):
        return SERVER.answer(name, variables)

    async def upload(self, files):
        return [{"attachment_name": n, "attachment_type": "x", "retrieval_key": "r"} for n, _, _ in files]


@pytest.fixture
async def entry(hass: HomeAssistant, tmp_path):
    global SERVER
    SERVER = Server()
    hass.config.media_dirs = {"local": str(tmp_path / "media")}
    e = MockConfigEntry(domain=DOMAIN, data={"username": "u", "password": "p"}, options={"role": "MO"}, unique_id="u")
    e.add_to_hass(hass)
    with patch("custom_components.mycpd.MyCpd", FakeClient), patch.object(client_mod, "KEY_WAIT", 0):
        assert await hass.config_entries.async_setup(e.entry_id)
        await hass.async_block_till_done()
        yield e


async def call(hass, svc, **data):
    return await hass.services.async_call(DOMAIN, svc, data, blocking=True, return_response=True)


async def test_quick_log_returns_the_real_key_not_the_temporary_one(hass, entry):
    r = await call(hass, "quick_log", title="Prescribing governance webinar", date=D, ea_hours=1)
    assert r["saved"] and r["key"] == REAL and "key_note" not in r
    u = await call(hass, "update_activity", key=r["key"], notes="Reworded.")
    assert u["saved"] and u["key"] == REAL and u["after"]["notes"] == "Reworded."


async def test_temporary_key_works_in_every_action_once_the_real_one_shows(hass, entry):
    SERVER.temp_lists = 6  # quick_log gives up before the real key shows
    r = await call(hass, "quick_log", title="Prescribing governance webinar", date=D, ea_hours=1)
    assert r["key"] == TEMP and "Temporary key" in r["key_note"]
    u = await call(hass, "update_activity", key=TEMP, notes="Reworded.")
    assert u["saved"] and u["key"] == REAL
    g = await call(hass, "get_activity", key=TEMP)
    assert g["key"] == REAL and g["notes"] == "Reworded."
    c = await call(hass, "check_draft", key=TEMP, title="Prescribing governance webinar", date=D, ea_hours=1, notes="Reworded again.")
    assert c["checked_as"] == "edit" and not any("duplicate" in w for w in c["warnings"])
    a = await call(hass, "attach_text_document", key=TEMP, title="Reflection", text="Short reflection.")
    assert a["attached"] and a["attachments_now"] == ["Reflection - Prescribing governance webinar.pdf"]
    d = await call(hass, "delete_activity", key=TEMP, title="Prescribing governance webinar")
    assert d["deleted"] and REAL not in SERVER.rows


async def test_unknown_temporary_key_gets_a_clear_error(hass, entry):
    with pytest.raises(HomeAssistantError, match="temporary key"):
        await call(hass, "update_activity", key="23-50#completed#deadbeef#self_recorded", notes="x")


async def test_check_draft_with_key_is_an_edit_not_a_duplicate(hass, entry):
    plain = await call(hass, "check_draft", title="Hypoxia lecture", date=D, ea_hours=1)
    assert any("duplicate" in w for w in plain["warnings"])
    edit = await call(hass, "check_draft", key="k1", title="Hypoxia lecture", date=D, ea_hours=1, notes="Reworded.")
    assert edit["ok"] and edit["checked_as"] == "edit" and not any("duplicate" in w for w in edit["warnings"])


async def test_check_draft_reports_notes_length(hass, entry):
    ok = await call(hass, "check_draft", title="X", date=D, ea_hours=1, notes="a" * 1000)
    assert ok["ok"] and ok["notes_length"] == 1000 and ok["notes_limit"] == 1000 and "notes_over_by" not in ok
    long = await call(hass, "check_draft", title="X", date=D, ea_hours=1, notes="a" * 1049)
    assert not long["ok"] and long["notes_length"] == 1049 and long["notes_over_by"] == 49


async def test_email_search_hints(hass, entry):
    h = await call(hass, "email_search_hints")
    senders = " ".join(s["from"] for s in h["search_senders"])
    assert all(x in senders for x in ("racgp.org.au", "acrrm.org.au", "thinkgp.com.au", "avant.org.au", "gpsa.org.au")) and "casa.gov.au" not in senders  # MO: no aviation senders
    assert any("mailer@racgp.org.au" in x["from"] for x in h["never_quick_log"]) and "attended" in h["evidence"]
    await call(hass, "set_role", role="AVMO")
    senders = " ".join(s["from"] for s in (await call(hass, "email_search_hints"))["search_senders"])
    assert all(x in senders for x in ("casa.gov.au", "asam.org.au", "acasm.org.au")) and "clinicaldevelopment@serco-ap.com" in senders


@pytest.mark.parametrize("notes", [
    "EP: prescribing governance, scope of practice, supervision obligations.",
    "Professionalism and ethical practice: what I can sign off.",
    "Talked through consent for minors.",
])
def test_ep_mentions(notes):
    assert plr_mentioned("EP", notes)
    d = {"title": "X", "date": D, "ea_hours": 1, "program_levels": ["EP"], "notes": notes}
    assert not any("EP is ticked" in w for w in check_draft(d, "MO", [])["warnings"])


def test_plr_codes_and_full_names():
    assert plr_mentioned("CSP", "CSP: working with Aboriginal health workers")
    assert plr_mentioned("CSP", "Culturally safe practice in my clinic")
    assert plr_mentioned("HI", "HI: cost barriers for my patients")
    assert plr_mentioned("HI", "Health inequities in remote towns")
    assert not plr_mentioned("EP", "Asthma inhaler technique update.")
    assert not plr_mentioned("HI", "this was a hit")  # the code only counts as a word, in capitals


def test_ai_tells():
    assert ai_tells("This webinar provided invaluable insights \u2014 it deepened my understanding of governance.") == ["em dash", "invaluable", "enhanced my understanding"]
    assert ai_tells("Webinar on prescribing governance. Checked my scope with the practice manager after.") == []
    d = {"title": "X", "date": D, "ea_hours": 1, "notes": "Furthermore, a crucial update."}
    assert any("AI-written" in w for w in check_draft(d, "MO", [])["warnings"])


async def test_a_wrong_key_gets_a_plain_answer_without_the_member_number(hass, entry):
    def missing(name, v):
        raise RuntimeError(f"myCPD said: Activity for  (12345 with key {v['activitykey']}) is not found")
    SERVER.answer = missing
    for svc, extra in (("get_activity", {}), ("update_activity", {"notes": "x"}), ("delete_activity", {"title": "x"})):
        with pytest.raises(HomeAssistantError, match="^No Quick Log entry with that key") as e:
            await call(hass, svc, key="wrong", **extra)
        assert "12345" not in str(e.value)


async def test_2027_entries_go_to_mycpds_own_form():
    from custom_components.mycpd.client import MyCpd
    from custom_components.mycpd.rules import check_draft, quick_log_link
    d = {"title": "Made-up course", "date": "2027-01-02", "ea_hours": 1, "rp_hours": 0, "mo_hours": 0, "program_levels": [], "notes": ""}
    link = quick_log_link(d)
    assert "activity_details=Made-up%20course" in link and "logName" not in link and "agreedToDeclaration" not in link
    assert "logName=Made-up%20course" in quick_log_link({**d, "date": "2026-12-31"})
    assert "quick_log_link" in check_draft(d, today_="2027-01-02")["how_to_log"]
    with pytest.raises(RuntimeError, match="declaration"):
        await MyCpd.save(None, d, None, [])
