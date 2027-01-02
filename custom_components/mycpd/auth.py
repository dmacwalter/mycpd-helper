"""RACGP sign-in through RACGP's Okta (OpenID Connect with PKCE).

One attempt only: a rejected password is reported, never retried, so the
account can't be locked out. Ported from the Cloudflare helper and mycpd.py.
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import secrets
import time
from urllib.parse import parse_qs, urlencode, urljoin, urlparse

import aiohttp

from .const import ISSUER, OKTA, REDIRECT_URI, SCOPE, UA, WEB_APP

IDX = {
    "Content-Type": "application/ion+json; okta-version=1.0.0",
    "Accept": "application/ion+json; okta-version=1.0.0",
}
LIMITED = "RACGP is limiting sign-ins right now. Wait a few minutes before trying again."
MFA = "Your RACGP account asks for an extra sign-in step (probably MFA), which this helper can't do yet."
STOPPED = {
    "LOCKED_OUT": "RACGP says this account is locked. Unlock it or reset your password on RACGP's own sign-in page, check you can sign in there, then come back.",
    "PASSWORD_EXPIRED": "Your RACGP password has expired. Change it on RACGP's own sign-in page, check you can sign in there, then come back.",
}


class SignInError(Exception):
    """A sign-in problem to show a person. Never retried. rejected: RACGP turned
    these details down, so trying them again could lock the account."""

    def __init__(self, message: str, rejected: bool = False) -> None:
        super().__init__(message)
        self.rejected = rejected


def _not_working(status: int | str) -> SignInError:
    return SignInError(f"RACGP sign-in isn't working right now ({status}). Try again later.")


async def _json(r: aiohttp.ClientResponse) -> dict | None:
    try:
        j = await r.json(content_type=None)
    except ValueError:
        return None
    return j if isinstance(j, dict) else None


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def claims(jwt: str) -> dict:
    try:
        part = jwt.split(".")[1]
        part += "=" * (-len(part) % 4)
        return json.loads(base64.urlsafe_b64decode(part))
    except Exception:  # noqa: BLE001
        return {}


# ---------- RACGP's client ID, read from the myCPD web app's public script ----------

_CID = re.compile(r"\b0oa[0-9A-Za-z]{17}\b")


def pick_client_id(js: str) -> str | None:
    found = list(dict.fromkeys(_CID.findall(js)))
    if len(found) <= 1:
        return found[0] if found else None
    anchors = [i for a in ("implicit/callback", "clientId", "client_id", "oauth2/default") if (i := js.find(a)) >= 0]
    if not anchors:
        return None
    best, best_d = None, None
    for cid in found:
        for m in re.finditer(re.escape(cid), js):
            d = min(abs(a - m.start()) for a in anchors)
            if best_d is None or d < best_d:
                best, best_d = cid, d
    return best


async def find_client_id(session: aiohttp.ClientSession) -> str:
    async with session.get(WEB_APP + "/", headers={"User-Agent": UA}) as r:
        if r.status != 200:
            raise SignInError(f"RACGP's myCPD website isn't answering properly (HTTP {r.status}). Try again later.")
        html = await r.text()
    scripts = [urljoin(WEB_APP, s) for s in re.findall(r'<script[^>]+src="([^"]+\.js)"', html)]
    scripts.sort(key=lambda s: "/assets/index-" not in s)
    for src in scripts[:6]:
        async with session.get(src, headers={"User-Agent": UA}) as r:
            cid = pick_client_id(await r.text()) if r.status == 200 else None
        if cid:
            return cid
    raise SignInError("Couldn't find RACGP's sign-in settings on the myCPD website. RACGP may have changed it.")


# ---------- sign-in ----------

async def sign_in(username: str, password: str, client_id: str) -> dict:
    """Return {"access_token", "member_id", "expires_at"}."""
    verifier = _b64url(secrets.token_bytes(32))
    challenge = _b64url(hashlib.sha256(verifier.encode()).digest())
    state = _b64url(secrets.token_bytes(16))
    headers = {"User-Agent": UA}
    timeout = aiohttp.ClientTimeout(total=60)

    async with aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(), timeout=timeout, headers=headers) as s:

        async def exchange(body: dict) -> dict:
            async with s.post(ISSUER + "/v1/token", data=body, headers={"Accept": "application/json"}) as r:
                j = await r.json(content_type=None) if r.content_length != 0 else {}
                if r.status != 200:
                    raise SignInError(f"RACGP sign-in failed at the last step ({(j or {}).get('error') or r.status}).")
            member = str(claims(j.get("id_token", "")).get("memberid") or "")
            if not member.isdigit():
                raise SignInError("RACGP signed you in but didn't give a member number.")
            return {"access_token": j["access_token"], "member_id": member,
                    "expires_at": time.time() + int(j.get("expires_in") or 3600)}

        async with s.post(OKTA + "/api/v1/authn", json={"username": username, "password": password},
                          headers={"Accept": "application/json"}) as a:
            status = a.status
            body = await _json(a) if status == 200 else None
        if status == 401:
            raise SignInError("Your RACGP username or password wasn't accepted. Check them and try again.", rejected=True)
        if status == 429:
            raise SignInError(LIMITED)
        if status >= 500:  # it may have counted the password, so it isn't sent a second way
            raise _not_working(status)
        if status == 200:
            if body is None:
                raise _not_working("no readable answer")
            if body.get("status") in STOPPED:
                raise SignInError(STOPPED[body["status"]], rejected=True)
            if body.get("status") != "SUCCESS":
                raise SignInError(MFA)
            q = urlencode({
                "client_id": client_id, "response_type": "code", "scope": SCOPE, "redirect_uri": REDIRECT_URI,
                "state": state, "nonce": _b64url(secrets.token_bytes(16)), "code_challenge": challenge,
                "code_challenge_method": "S256", "sessionToken": body["sessionToken"],
                "prompt": "none", "response_mode": "query",
            })
            async with s.get(ISSUER + "/v1/authorize?" + q, allow_redirects=False) as az:
                loc = az.headers.get("Location", "")
            code = parse_qs(urlparse(loc).query).get("code", [None])[0]
            if not code:
                raise SignInError("RACGP didn't complete the sign-in. Try again later.")
            return await exchange({"grant_type": "authorization_code", "client_id": client_id,
                                   "redirect_uri": REDIRECT_URI, "code": code, "code_verifier": verifier})

        # Okta Identity Engine fallback.
        async with s.post(ISSUER + "/v1/interact", data={
            "client_id": client_id, "scope": SCOPE, "redirect_uri": REDIRECT_URI, "state": state,
            "code_challenge": challenge, "code_challenge_method": "S256",
        }, headers={"Accept": "application/json"}) as i:
            if i.status != 200:
                raise SignInError(f"RACGP sign-in isn't working right now ({status}/{i.status}).")
            handle = (await i.json(content_type=None))["interaction_handle"]

        async def post(url: str, payload: dict) -> dict:
            async with s.post(url, data=json.dumps(payload), headers=IDX) as r:
                if r.status == 429:
                    raise SignInError(LIMITED)
                j = await _json(r)  # a refused password is a 4xx with messages, so those are read below
                if j is None or r.status >= 500:
                    raise _not_working(r.status)
                return j

        resp = await post(OKTA + "/idp/idx/introspect", {"interactionHandle": handle})
        used_password = False
        for _ in range(6):
            if "successWithInteractionCode" in resp:
                code = next(f["value"] for f in resp["successWithInteractionCode"]["value"] if f["name"] == "interaction_code")
                return await exchange({"grant_type": "interaction_code", "client_id": client_id,
                                       "interaction_code": code, "code_verifier": verifier})
            # Once the password has been sent, any message counts as a refusal: pausing
            # by mistake costs a new sign-in, trying again by mistake could lock the account.
            if "messages" in resp:
                raise SignInError("RACGP said: " + "; ".join(m.get("message", "") for m in resp["messages"].get("value", [])), rejected=used_password)
            sh = resp.get("stateHandle")
            rem = {x["name"]: x for x in resp.get("remediation", {}).get("value", [])}
            if "identify" in rem:
                payload = {"identifier": username, "stateHandle": sh}
                if any(f["name"] == "credentials" for f in rem["identify"]["value"]):
                    payload["credentials"] = {"passcode": password}
                    used_password = True
                step = rem["identify"]
            elif "challenge-authenticator" in rem and not used_password:
                payload = {"credentials": {"passcode": password}, "stateHandle": sh}
                used_password = True
                step = rem["challenge-authenticator"]
            elif "select-authenticator-authenticate" in rem and not used_password:
                step = rem["select-authenticator-authenticate"]
                opts = next(f for f in step["value"] if f["name"] == "authenticator")["options"]
                pw = next((o for o in opts if "password" in o["label"].lower()), None)
                if not pw:
                    raise SignInError("RACGP didn't offer a password sign-in.")
                aid = next(f["value"] for f in pw["value"]["form"]["value"] if f["name"] == "id")
                payload = {"authenticator": {"id": aid}, "stateHandle": sh}
            else:
                raise SignInError(MFA)
            resp = await post(step["href"], payload)
        raise SignInError("RACGP sign-in didn't finish. Try again later.")
