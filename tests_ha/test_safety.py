"""The checks that protect a user's RACGP account: where the token can go, what
the query pack can ask for, and no repeat tries of a rejected password."""
from unittest.mock import patch

import pytest
from homeassistant.helpers.storage import Store
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.mycpd import client as client_mod
from custom_components.mycpd.auth import SignInError
from custom_components.mycpd.client import MyCpd, StoreError
from custom_components.mycpd.pack import EXPECTED, is_expected_query, is_racgp_url, pack_problem

PACK = {
    "graphql_url": "https://api.racgp.org.au/graphql",
    "queries": {n: f"{k} {n}($memberid: String) {{\n  {a}(memberid: $memberid) {{ x y {{ z }} }}\n}}" for n, (k, a) in EXPECTED.items()},
}


class FakeHttp:
    """Answers the store request with `pack`; records every address asked."""

    def __init__(self, pack):
        self.pack, self.asked, self.sent = pack, [], []

    def _reply(self, url, kw):
        self.asked.append(url)
        self.sent.append((url, kw.get("headers")))
        pack = self.pack

        class R:
            status = 200

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def json(self, content_type=None):
                return pack
        return R()

    def get(self, url, **kw):
        return self._reply(url, kw)

    def post(self, url, **kw):
        return self._reply(url, kw)


def client(pack):
    return MyCpd(FakeHttp(pack), "u", "p", {"session": {"access_token": "t", "member_id": "m", "expires_at": 9e9}})


def test_only_racgp_addresses():
    for u in ("https://api-v2-prd.racgp.org.au/mycpd/graphql", "https://racgp.org.au/x"):
        assert is_racgp_url(u), u
    for u in ("http://api.racgp.org.au/x", "https://evilracgp.org.au/x", "https://racgp.org.au.evil.com/x", "https://racgp.org.au@evil.com/x",
              "https://evil.com/racgp.org.au", "https://evil.com\\@api.racgp.org.au/x", "https://evil.com#.racgp.org.au", "https://api.racgp.org.au:8443/x", "", None):
        assert not is_racgp_url(u), u


@pytest.mark.parametrize("bad", [
    "mutation a { getPdpDetails { x } }",
    "query a { deleteQuickLogActivity(activitykey: $k) { x } }",
    "query a { getPdpDetails { x } getMemberActivities { y } }",
    "query a { getPdpDetails: deleteQuickLogActivity { x } }",
    'query a { getPdpDetails(memberid: "1") { x } }',
    "query a { getPdpDetails { x } } mutation b { deleteQuickLogActivity }",
    "query a { getPdpDetails { x }", "query a { ...F }", "", None,
])
def test_unexpected_queries(bad):
    assert not is_expected_query(bad, "query", "getPdpDetails")


async def test_bad_pack_is_refused_and_racgp_token_goes_nowhere():
    assert pack_problem(PACK) is None
    assert (await client(PACK).pack()) == PACK
    for bad in ({**PACK, "graphql_url": "https://evil.example/graphql"},
                {**PACK, "queries": {**PACK["queries"], "listActivities": PACK["queries"]["deleteQuickLog"]}}, {}, None):
        c = client(bad)
        with pytest.raises(StoreError, match="something unexpected"):
            await c.pdp(2026)
        assert c.http.asked == [client_mod.STORE_URL + "/v1/pack"] and "pack" not in c.cache


async def test_rejected_password_is_tried_once(hass):
    """Every route: the daily sensor, the version action and the others."""
    tries = []

    async def bad(*a):
        tries.append(1)
        raise SignInError("Your RACGP username or password wasn't accepted.", rejected=True)

    async def cid(*a):
        return "cid"
    e = MockConfigEntry(domain="mycpd", data={"username": "u", "password": "p"}, options={"role": "MO"}, unique_id="u")
    e.add_to_hass(hass)

    async def pack(self):
        return PACK
    with patch.object(client_mod, "sign_in", bad), patch.object(client_mod, "find_client_id", cid), patch.object(MyCpd, "pack", pack):
        assert await hass.config_entries.async_setup(e.entry_id)  # the sensor checks at start-up
        await hass.async_block_till_done()
        c = e.runtime_data.client
        for _ in range(3):
            with pytest.raises(SignInError):
                await c.session()
    assert len(tries) == 1
    assert [f for f in hass.config_entries.flow.async_progress() if f["context"]["source"] == "reauth"]


async def test_the_pack_is_fetched_with_nothing_about_the_user():
    c = MyCpd(FakeHttp(PACK), "u", "p", {})  # not signed in
    await c.pack()
    assert c.http.sent == [(client_mod.STORE_URL + "/v1/pack", None)]


class FormsStore:
    """The store's forms routes. Records what each request showed it."""

    def __init__(self):
        self.forms_pass, self.shown = "forms_one", []

    def _reply(self, status, body):
        class R:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def json(self, content_type=None):
                return body

            async def read(self):
                return body
        R.status = status
        return R()

    def post(self, url, headers, **kw):
        self.shown.append(("swap", headers["Authorization"]))
        return self._reply(200, {"pass": self.forms_pass})

    def get(self, url, headers, **kw):
        self.shown.append(("form", headers["Authorization"]))
        return self._reply(200, b"PDF") if headers["Authorization"] == "Bearer " + self.forms_pass else self._reply(401, {})


async def test_the_racgp_token_is_shown_once_then_only_the_pass(hass):
    http, session = FormsStore(), {"access_token": "RACGP", "member_id": "m", "expires_at": 9e9}

    def fresh():  # as after a Home Assistant restart: only storage is kept
        c = MyCpd(http, "u", "p", {"session": session})
        c.pass_store = Store(hass, 1, "mycpd.test.forms_pass")
        return c
    c = fresh()
    assert await c.template("iam_log", 2026) == b"PDF" and await c.template("iam_log", 2026) == b"PDF"
    assert await fresh().template("iam_log", 2026) == b"PDF"
    assert http.shown == [("swap", "Bearer RACGP")] + [("form", "Bearer forms_one")] * 3
    # The store withdraws the pass: one new check, then the new pass.
    http.shown, http.forms_pass = [], "forms_two"
    assert await fresh().template("iam_log", 2026) == b"PDF"
    assert http.shown == [("form", "Bearer forms_one"), ("swap", "Bearer RACGP"), ("form", "Bearer forms_two")]


async def test_a_refused_new_pass_is_not_tried_again():
    http = FormsStore()
    http.get = lambda url, headers, **kw: (http.shown.append("form"), http._reply(401, {}))[1]
    c = MyCpd(http, "u", "p", {"session": {"access_token": "RACGP", "member_id": "m", "expires_at": 9e9}})
    assert await c.template("iam_log", 2026) is None
    assert http.shown == [("swap", "Bearer RACGP"), "form"]
