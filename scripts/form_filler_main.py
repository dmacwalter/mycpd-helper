# ---------- run by the user's Claude (see src/form-filler.ts) ----------

def main() -> int:
    """Fills the blank forms found in the given folders (or this one), offline."""
    import json
    import sys
    from pathlib import Path
    d = json.loads(DATA)  # set by the helper just above this line
    y, role, p, rows, t = d["year"], d["role"], d["person"], d["rows"], d["totals"]
    folders = [Path(a) for a in sys.argv[1:]] or [Path(".")]
    got, checks = {}, []
    if SETS[d["set"]][0].startswith("iam"):
        try:
            import pypdf  # noqa: F401
        except ImportError:
            print("This needs pypdf: pip install pypdf, then run it again.")
            return 1
    for f in sorted(x for q in folders if q.is_dir() for x in q.iterdir() if x.suffix.lower() in (".pdf", ".docx")):
        try:
            data = f.read_bytes()
            k, _ = identify(data, f.name)
        except Exception:  # not a readable form
            continue
        if k in SETS[d["set"]] and k not in got:
            got[k] = Template(k, data, "", f.name)
    missing = [FORMS[k]["title"] for k in SETS[d["set"]] if k not in got]
    if missing:
        print("Nothing was filled. No blank copy that matches the known layout was found for: " + "; ".join(missing))
        return 1
    for k, tp in got.items():
        tp.name = tp.name if year_in_name(tp.name) else f"{k}_{y}" if y in FORMS[k]["known_years"] else tp.name
        check_year(tp, y)
        checks += tp.notes + minimums_mismatch(k, role, d["minimums"])
    surname = p.get("family_name") or ((p.get("name") or "").split() or [""])[-1]
    if d["set"] == "iam":
        log, pages = fill_iam_log(got["iam_log"].data, role, p, rows)
        out = {"iam_coversheet": fill_iam_coversheet(got["iam_coversheet"].data, role, p, t), "iam_log": log}
        print(f"Log pages: {pages}")
    else:
        out = {"ahs_coversheet": fill_ahs_coversheet(got["ahs_coversheet"].data, p.get("name", ""), t, d.get("signed_on") or "", None),
               "ahs_log": fill_ahs_log(got["ahs_log"].data, p.get("name", ""), y, rows)}
        if len(rows) > FORMS["ahs_log"]["rows"]:
            checks.append(f"{len(rows)} entries is more than the form's {FORMS['ahs_log']['rows']} rows, so rows were added. The form says to use a second copy past 18 rows: check this is acceptable.")
    dest = Path("filled")
    dest.mkdir(exist_ok=True)
    for k, data in out.items():
        f = dest / file_name(k, surname, y)
        f.write_bytes(data)
        print(f"Made: {f}")
    for c in checks:
        print(f"Check: {c}")
    print("Left for the user: signature" + ("" if p.get("pmkeys") or d["set"] != "iam" else ", PMKeyS") + ("" if p.get("unit") or d["set"] != "iam" else ", unit"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
