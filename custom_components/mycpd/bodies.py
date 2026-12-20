"""Requirements of each body (IAM, Serco AHS, RACGP, ACAsM) by CPD year.

Defaults ship as bodies/<body>/<year>.yaml (the same files as rules/ in the
maintainer's private toolkit repo). For a given year the user's own values win,
in this order: (1) requirements the user uploaded for that year, (2) the user's
own overrides, (3) the shipped defaults. Every minimum carries its source."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import yaml

HERE = Path(__file__).parent / "bodies"
BODIES = ("iam", "serco_ahs", "racgp", "acasm")
FIELDS = ("standing", "options", "include_pdp", "due", "submit_to", "submit_note")


@lru_cache(maxsize=32)
def _load(body: str, year: int) -> dict | None:
    f = HERE / body / f"{year}.yaml"
    return yaml.safe_load(f.read_text()) if f.is_file() else None


def years(body: str) -> list[int]:
    return sorted(int(p.stem) for p in (HERE / body).glob("*.yaml") if p.stem.isdigit())


def defaults(body: str, year: int) -> tuple[dict, int]:
    """The shipped file for that year, or the latest earlier one."""
    have = [y for y in years(body) if y <= year] or years(body)
    used = have[-1] if [y for y in years(body) if y <= year] else have[0]
    return _load(body, used) or {}, used


def role_key(body: str, role: str, acasm: str) -> str:
    if body in ("iam", "serco_ahs"):
        return role if role in ("AVMO", "RAVMO", "SAVMO") else "AVMO"
    if body == "acasm":
        return acasm if acasm in ("fellow", "associate", "registrar") else "associate"
    return "all"


def resolve(body: str, year: int, role: str, acasm: str, user: dict | None = None) -> dict:
    """Minimums and settings in use, with where each came from."""
    base, used = defaults(body, year)
    key = role_key(body, role, acasm)
    mins = dict((base.get("minimums") or {}).get(key) or next(iter((base.get("minimums") or {"x": {}}).values())))
    label = f"default: {base.get('source', body)}" + (f" ({used} rules)" if used != year else "")
    src = {k: label for k in mins}
    out = {"body": body, "year": year, "name": base.get("name", body), **{k: base.get(k) for k in FIELDS if k in base}}
    fsrc = {k: label for k in FIELDS if k in base}
    notes = [] if used == year else [f"No {body} rules for {year} shipped yet; the {used} defaults were used. Check for new requirements and upload them if they changed."]
    mine = (user or {}).get(f"{body}/{year}") or {}
    for layer in ("override", "uploaded"):  # uploaded is applied last, so it wins
        val = mine.get(layer)
        if not val:
            continue
        tag = f"{'your upload' if layer == 'uploaded' else 'your override'}: {val.get('source') or 'no source given'}"
        for k, v in ((val.get("minimums") or {}).get(key) or val.get("minimums_all") or {}).items():
            mins[k], src[k] = v, tag
        for k in FIELDS:
            if k in val:
                out[k], fsrc[k] = val[k], tag
        if layer == "uploaded" and notes:
            notes = []
    if "RP_MO" not in mins and "RP" in mins and "MO" in mins:
        mins["RP_MO"], src["RP_MO"] = mins["RP"] + mins["MO"], src["RP"]
    srcs = sorted(set(src.values()))
    out.update(minimums=mins, minimum_sources=src, settings_sources=fsrc, source=srcs[0] if len(srcs) == 1 else ("; ".join(srcs) or label),
               **({"specialty_share": base["specialty_share"]} if "specialty_share" in base else {}), **({"notes": notes} if notes else {}))
    return out
