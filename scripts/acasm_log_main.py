# ---------- run by the user's Claude or the fill page (see src/form-filler.ts) ----------

def main() -> int:
    """Adds the rows to the log book found in the given files or folders (or this one), offline.
    Prints counts only, never what the workbook holds."""
    import json
    import sys
    from pathlib import Path
    d = json.loads(DATA)  # set by the helper just above this line
    found = []
    for p in [Path(a) for a in sys.argv[1:]] or [Path(".")]:
        found += sorted(p.glob("*.xlsx")) if p.is_dir() else [p]
    logs = [p for p in found if p.is_file() and is_log(p.read_bytes())]
    if len(logs) != 1:
        print("Nothing was filled. " + ("More than one log book was found: use one at a time." if logs else
              "No ACAsM registrar log book with the known sheets and headings was found. If the College has changed it, the helper needs updating first."))
        return 1
    data, added, already = fill_log(logs[0].read_bytes(), d["rows"])
    dest = Path("filled")
    dest.mkdir(exist_ok=True)
    (dest / d["name"]).write_bytes(data)
    print(f"Made: {dest / d['name']}")
    print("Rows added: " + (", ".join(f"{k.replace('_', ' ')} {n}" for k, n in added.items()) or "none"))
    if already:
        print(f"Already in the log, so not added again: {already}")
    print("Left for you to fill in: the pilot medicals sheet, and any blank columns")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
