"""Checks on the query pack before anything is sent to RACGP with it. The pack
comes from the maintainer's store, so if that store were ever taken over these
stop it sending a user's RACGP token somewhere else, or swapping one request
for another (a delete in place of a read, say). Same checks as src/pack.ts."""
from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

# What each request must be: its kind, and the one RACGP action it calls.
EXPECTED = {
    "saveQuickLog": ("mutation", "saveQuickLogActivity"),
    "deleteQuickLog": ("mutation", "deleteQuickLogActivity"),
    "activityByKey": ("query", "getMemberActivityByKey"),
    "listActivities": ("query", "getMemberActivities"),
    "uploadUrls": ("query", "getGeneratedUrlToUploadMemberAttachments"),
    "requirements": ("query", "getRequirementsSummary"),
    "pdp": ("query", "getPdpDetails"),
    "savePdp": ("mutation", "savePdpDetails"),
    "statement": ("query", "getCpdStatement"),
}


def is_racgp_url(url: Any) -> bool:
    # Plain characters only, so no parser can read the host differently.
    if not isinstance(url, str) or not re.fullmatch(r"https://[a-z0-9.-]+(/[A-Za-z0-9._/-]*)?", url):
        return False
    host = urlsplit(url).hostname or ""
    return host == "racgp.org.au" or host.endswith(".racgp.org.au")


def is_expected_query(text: Any, kind: str, action: str) -> bool:
    """One operation of this kind that calls this action and nothing else.
    Fixed text values, comments, fragments and directives are refused: none of
    the real requests use them."""
    if not isinstance(text, str) or re.search(r'["#@]|\.\.\.', text):
        return False
    head = re.match(r"\s*(query|mutation)\s+\w+\s*(?:\([^(){}]*\)\s*)?\{", text)
    if not head or head.group(1) != kind:
        return False
    depth, i, top = 1, head.end(), ""
    while i < len(text) and depth:
        ch = text[i]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
        elif depth == 1:
            top += ch
        i += 1
    # One closed operation, and only the action (with its arguments) at the top.
    return depth == 0 and not text[i:].strip() and bool(re.fullmatch(rf"\s*{action}\s*(?:\([^()]*\))?\s*", top))


def pack_problem(pack: Any) -> str | None:
    """What's wrong with a pack, or None if it's safe to use."""
    if not isinstance(pack, dict) or not is_racgp_url(pack.get("graphql_url")):
        return "its address isn't RACGP's"
    queries = pack.get("queries") if isinstance(pack.get("queries"), dict) else {}
    for name, (kind, action) in EXPECTED.items():
        if not is_expected_query(queries.get(name), kind, action):
            return f"the {name} request isn't what it should be"
    return None
