"""The same made-up activities through both versions. This file runs the Home
Assistant actions, test/shared.test.ts the Cloudflare tools, and both must give
exactly the replies written in test/shared-cases.json."""
import json
import re
from pathlib import Path
from unittest.mock import patch

import pytest
import yaml
from homeassistant.exceptions import HomeAssistantError
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.mycpd.client import MyCpd, from_mycpd
from custom_components.mycpd.rules import check_draft

ROOT = Path(__file__).parent.parent
CASES = json.loads((ROOT / "test" / "shared-cases.json").read_text())["cases"]
BY_KEY = ("query activityByKey($memberid: String, $activitykey: String) {\n"
          "  getMemberActivityByKey(memberid: $memberid, activitykey: $activitykey) { activitykey title }\n}")


def client_for(case):
    acts = {a["activitykey"]: a for a in case["activities"]}

    class Fake(MyCpd):
        async def session(self):
            return {"access_token": "t", "member_id": "m", "expires_at": 9e9}

        async def pack(self):
            return {"queries": {"activityByKey": BY_KEY}}

        async def _gql(self, name, v):
            return {"listActivities": {"getMemberActivities": {"items": [a for a in acts.values() if from_mycpd(a["date"])[:4] == v.get("cycleName")], "nextToken": None}},
                    "activityByKey": {"getMemberActivityByKey": acts.get(v.get("activitykey"))},
                    "requirements": {"getRequirementsSummary": case.get("requirements_summary")}, "pdp": {"getPdpDetails": case.get("pdp")}}[name]

        async def _raw(self, query, v):
            return {f"a{k[1:]}": acts.get(x) for k, x in v.items() if re.fullmatch(r"k\d+", k)}
    return Fake


@pytest.mark.parametrize("case", CASES, ids=[f"{c['tool']}: {c['name']}" for c in CASES])
async def test_same_reply_as_cloudflare(hass, case, monkeypatch):
    if case["tool"] == "check_draft":
        got = check_draft(case["args"], case["role"], case.get("existing"), case["today"], case.get("keep_date", False), colleges=case.get("colleges"))
    else:
        e = MockConfigEntry(domain="mycpd", data={"username": "u", "password": "p"}, options=case["profile"], unique_id="u")
        e.add_to_hass(hass)
        with patch("custom_components.mycpd.MyCpd", client_for(case)):
            assert await hass.config_entries.async_setup(e.entry_id)
            await hass.async_block_till_done()
        await e.runtime_data.settings.async_save(case.get("settings") or {})
        await e.runtime_data.tags.async_save(case.get("tags") or [])
        if case.get("today"):
            monkeypatch.setattr("custom_components.mycpd.services.today", lambda: case["today"])
        try:
            got = await hass.services.async_call("mycpd", case["tool"], case["args"], blocking=True, return_response=True)
        except HomeAssistantError as err:
            got = {"error": str(err)}
    assert json.loads(json.dumps(got)) == case["expect"]


def test_cloudflare_requirements_match_the_yaml():
    text = (ROOT / "src" / "bodies-data.ts").read_text()
    data = json.loads(text[text.index(" = {") + 3:].rstrip().rstrip(";"))
    files = {f.parent.name: {} for f in (ROOT / "custom_components/mycpd/bodies").glob("*/*.yaml")}
    for f in (ROOT / "custom_components/mycpd/bodies").glob("*/*.yaml"):
        files[f.parent.name][f.stem] = yaml.safe_load(f.read_text())
    assert data == files
