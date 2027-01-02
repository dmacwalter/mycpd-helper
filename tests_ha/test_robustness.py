"""What happens when RACGP or an upload fails part-way, or is given something
odd. Same subjects as test/robustness.test.ts. Everything is made up; no RACGP calls."""
import asyncio
import json
import zipfile
from pathlib import Path

import aiohttp
import pytest
from aiohttp import web
from homeassistant.exceptions import HomeAssistantError

from custom_components.mycpd import auth, client as client_mod, web as web_mod
from custom_components.mycpd.auth import SignInError
from custom_components.mycpd.client import MyCpd
from custom_components.mycpd.rules import check_draft
from custom_components.mycpd.services import _add_years

from .test_forms import Y as FORMS_YEAR, call, entry  # noqa: F401
from .test_integration import D

HOST = "https://ha.example.com"


async def _link(hass, filename="Made-up.pdf"):
    link = await call(hass, "evidence_upload_link", key="c1", filename=filename)
    return link["upload_id"], link["phone"]["page_url"].replace(HOST, "")


def _form(data, filename):
    f = aiohttp.FormData()
    f.add_field("file", data, filename=filename, content_type="application/octet-stream")
    return f


# ---------- uploads ----------

async def test_page_upload_over_15_mb_is_stopped(hass, entry, hass_client_no_auth, monkeypatch):
    monkeypatch.setattr(web_mod, "MAX_BYTES", 200_000)
    c = await hass_client_no_auth()
    _, path = await _link(hass)
    r = await c.post(path, data=_form(b"%PDF-" + b"x" * 400_000, "a.pdf"))
    assert r.status == 413 and "over 15 MB" in await r.text()
    assert (await c.post(path, data=_form(b"%PDF-ok", "a.pdf"))).status == 200  # the link still works


@pytest.mark.parametrize("name", ["a.exe", "a.b/c", "a.", "a.p\\df"])
async def test_a_refused_upload_leaves_the_link_as_it_was(hass, entry, hass_client_no_auth, name):
    c = await hass_client_no_auth()
    token, path = await _link(hass)
    u = web_mod.links(hass).uploads[token]
    before = (u.filename, u.path)
    assert (await c.post(path, data=_form(b"MZ", name))).status == 400
    assert (u.filename, u.path, u.received) == (*before, False)
    assert (await c.put(path, data=b"%PDF-ok")).status == 200


async def test_a_different_kind_of_file_keeps_its_real_type(hass, entry, hass_client_no_auth):
    c = await hass_client_no_auth()
    token, path = await _link(hass)
    assert (await c.post(path, data=_form(b"\xff\xd8\xff photo", "IMG.JPG"))).status == 200
    u = web_mod.links(hass).uploads[token]
    assert (u.filename, u.path.suffix, u.path.read_bytes()) == ("Made-up.jpg", ".jpg", b"\xff\xd8\xff photo")


async def test_two_uploads_at_once_keep_the_first(hass, entry):
    token, _ = await _link(hass)
    lk = web_mod.links(hass)
    u = lk.uploads[token]
    assert await asyncio.gather(lk.store(u, b"one", u.filename), lk.store(u, b"two", u.filename)) == [True, False]
    assert u.path.read_bytes() == b"one"


async def test_csv_link_says_it_is_csv(hass, entry, hass_client_no_auth):
    await call(hass, "set_role", acasm="fellow")
    s = await call(hass, "acasm_summary", layout="annual", year=FORMS_YEAR)
    r = await (await hass_client_no_auth()).get(s["csv"]["download"].replace(HOST, ""))
    assert r.status == 200 and r.headers["Content-Type"].startswith("text/csv")
    assert r.headers["X-Content-Type-Options"] == "nosniff"  # Home Assistant adds this to every answer


# ---------- after a save ----------

async def test_an_entry_that_was_saved_is_never_reported_as_an_error(hass, entry, monkeypatch):
    fake = entry.runtime_data.client

    async def broken(*a):
        raise aiohttp.ClientError("gone")
    monkeypatch.setattr(fake, "real_key", broken)
    fake.remember_pending = lambda *a: None
    r = await call(hass, "quick_log", title="Made-up lecture", date=D, ea_hours=1)
    assert r["saved"] and r["key"] == "tmp#self_recorded" and "Temporary key" in r["key_note"]


async def test_edits_and_attachments_that_cannot_be_read_back_say_saved(hass, entry, monkeypatch):
    fake = entry.runtime_data.client
    real, save, saved = fake.get, fake.save, []

    async def saving(*a, **k):
        saved.append(1)
        return await save(*a, **k)

    async def get(key):
        if saved:
            raise aiohttp.ClientError("gone")
        return await real(key)
    monkeypatch.setattr(fake, "get", get)
    monkeypatch.setattr(fake, "save", saving)
    r = await call(hass, "update_activity", key="c1", notes="New.")
    assert r["saved"] and r["after"]["notes"] == "New." and "Don't save it again" in r["read_back"]
    saved.clear()
    r = await call(hass, "attach_file", key="c1", name="a.pdf", base64="eA==")
    assert r["attached"] and "Don't save it again" in r["read_back"]
    saved.clear()
    r = await call(hass, "untag_avmo", mode="apply", year=FORMS_YEAR, keys=["c1"])
    assert r["results"][0]["result"] == "check"


async def test_bad_date_is_refused_before_racgp_is_asked(hass, entry):
    fake = entry.runtime_data.client
    n = fake.signins
    for date in ("soon", f"{D[:4]}-02-31"):
        assert "real date" in (await call(hass, "quick_log", title="Made-up lecture", date=date, ea_hours=1))["errors"][0]
    assert fake.signins == n


async def test_real_key_retries_a_failed_list_but_never_a_sign_in(monkeypatch):
    monkeypatch.setattr(client_mod, "KEY_WAIT", 0)
    m, tries = MyCpd(None, "u", "p", {}), []

    async def once(year):
        tries.append(1)
        if len(tries) == 1:
            raise aiohttp.ClientError("gone")
        return [{"key": "k", "date": D, "title": "T"}]
    m.list = once
    assert await m.real_key(D, "T", set()) == "k"
    tries.clear()

    async def refused(year):
        tries.append(1)
        raise SignInError("no")
    m.list = refused
    with pytest.raises(SignInError):
        await m.real_key(D, "T", set())
    assert len(tries) == 1


# ---------- details, dates, backup, version ----------

async def test_one_unreadable_entry_does_not_lose_the_others():
    m = MyCpd(None, "u", "p", {})

    async def pack():
        return {"queries": {"activityByKey": "query q { x }"}}  # can't be batched

    async def gql(name, v):
        if v["activitykey"] == "bad":
            raise RuntimeError("myCPD said: not found")
        return {"getMemberActivityByKey": {"description": v["activitykey"]}}
    m.pack, m._gql = pack, gql
    assert await m.details(["a", "bad", "c"]) == {"a": {"description": "a"}, "c": {"description": "c"}}


def test_dates_and_hours_that_cannot_exist():
    assert [_add_years("2024-02-29", 3), _add_years("2024-02-29", 4), _add_years("2025-06-30", 3)] == ["2027-02-28", "2028-02-29", "2028-06-30"]
    for v in (float("inf"), float("nan"), True):
        assert "EA hours must be" in " ".join(check_draft({"title": "x", "date": D, "ea_hours": v})["errors"])


async def test_backup_has_every_setting(hass, entry):
    await call(hass, "casa_progress", renewed="2025-01-01", period_years=2)
    await call(hass, "iam_flag", key="c4", flag="vague_title")
    b = await call(hass, "backup_all", from_year=FORMS_YEAR)
    s = json.loads(zipfile.ZipFile(Path(b["file"])).read("helper-settings.json"))
    assert s["profile"]["employer_submission"] == "serco_ahs" and s["profile"]["iam"] is True
    assert s["casa"] == {"renewed": "2025-01-01", "period_years": 2} and s["iam_flags_dismissed"] == {"c4": ["vague_title"]}


async def test_version_still_answers_while_sign_in_is_paused(hass, entry):
    entry.runtime_data.client.cache["fail"] = True
    with pytest.raises(HomeAssistantError):
        await call(hass, "list_activities")
    v = await call(hass, "version")
    assert v["version"] and "wasn't accepted" in v["racgp_sign_in"] and "paused" in v["racgp_sign_in"]


# ---------- sign-in, against a made-up RACGP on this machine ----------

def said(text):
    return {"messages": {"value": [{"message": text}]}}


@pytest.mark.parametrize(("introspect", "identify", "message", "rejected"), [
    ((401, said("The session has expired.")), None, "session has expired", False),  # the password was never sent
    (None, (401, said("Unable to sign in")), "Unable to sign in", True),
    (None, (200, said("Something new")), "Something new", True),  # unsure, so on the safe side
    (None, (429, {}), "limiting sign-ins", False),
    (None, (500, said("Internal error")), "isn't working right now", False),
    ((200, None), None, "isn't working right now", False),
])
async def test_sign_in_pauses_only_for_a_refusal(aiohttp_server, socket_enabled, monkeypatch, introspect, identify, message, rejected):
    base = []

    def answer(a):
        async def h(request):
            status, body = a() if callable(a) else a
            return web.Response(text="<html>", status=status) if body is None else web.json_response(body, status=status)
        return h
    app = web.Application()
    step = lambda: (200, {"stateHandle": "s", "remediation": {"value": [{"name": "identify", "href": base[0] + "/identify", "value": [{"name": "credentials"}]}]}})  # noqa: E731
    app.router.add_post("/api/v1/authn", answer((403, {})))
    app.router.add_post("/v1/interact", answer((200, {"interaction_handle": "h"})))
    app.router.add_post("/idp/idx/introspect", answer(introspect or step))
    app.router.add_post("/identify", answer(identify or (500, {})))
    server = await aiohttp_server(app)
    base.append(str(server.make_url("")).rstrip("/"))
    monkeypatch.setattr(auth, "OKTA", base[0])
    monkeypatch.setattr(auth, "ISSUER", base[0])
    with pytest.raises(SignInError, match=message) as e:
        await auth.sign_in("u", "p", "c")
    assert e.value.rejected is rejected


@pytest.mark.parametrize(("authn", "message", "rejected"), [
    ((200, {"status": "LOCKED_OUT"}), "locked", True), ((200, {"status": "PASSWORD_EXPIRED"}), "expired", True),
    ((200, {"status": "MFA_REQUIRED"}), "MFA", False),
    ((502, {}), r"isn't working right now \(502\)", False),  # not sent a second way: /v1/interact isn't there to ask
])
async def test_a_stopped_account_is_named(aiohttp_server, socket_enabled, monkeypatch, authn, message, rejected):
    async def h(_request):
        return web.json_response(authn[1], status=authn[0])
    app = web.Application()
    app.router.add_post("/api/v1/authn", h)
    server = await aiohttp_server(app)
    monkeypatch.setattr(auth, "OKTA", str(server.make_url("")).rstrip("/"))
    monkeypatch.setattr(auth, "ISSUER", auth.OKTA)
    with pytest.raises(SignInError, match=message) as e:
        await auth.sign_in("u", "p", "c")
    assert e.value.rejected is rejected


def test_signs_and_accents_survive_the_pdf():
    from custom_components.mycpd.pdf import text_pdf
    pdf = text_pdf("Caf\u00e9", "SpO\u2082 \u2265 94% at 37\u00b0C\n\u2022\tGiven 5 \u03bcg, then \u2264 2 \u6f22").decode("latin-1")
    for t in ("Caf\u00e9", "SpO2 >= 94% at 37\u00b0C", "- Given 5 \u00b5g, then <= 2 ?"):
        assert f"({t}) Tj" in pdf, t


async def test_progress_says_when_the_year_was_a_guess_in_january(hass, entry, monkeypatch):
    for day, noted in (("2027-01-02", True), ("2027-06-02", False)):
        monkeypatch.setattr("custom_components.mycpd.services.today", lambda d=day: d)
        assert ("year_note" in await call(hass, "progress")) is noted
        assert "year_note" not in await call(hass, "progress", year=2027)
