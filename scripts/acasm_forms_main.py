# ---------- run by the fill page (see src/form-filler.ts) ----------

def main() -> int:
    """Types the registrar's parts into the form found in this folder, offline."""
    import json
    from pathlib import Path
    d = json.loads(DATA)  # set by the helper just above this line
    found = [p for p in sorted(Path(".").iterdir()) if p.suffix.lower() == ".pdf" and which_form(p.read_bytes()) == d["form"]]
    if len(found) != 1:
        print("Nothing was filled. " + ("Choose one copy of the form at a time." if found else
              f"That isn't ACAsM's {d['title'].lower()} form, or the College has changed it and the helper needs updating."))
        return 1
    try:
        data, filled, kept, tight = fill_form(found[0].read_bytes(), d["form"], d["values"])
    except FormRefused as e:
        print(e)
        return 1
    dest = Path("filled")
    dest.mkdir(exist_ok=True)
    (dest / d["name"]).write_bytes(data)
    print(f"Made: {dest / d['name']}")
    say = lambda names: ", ".join(n.replace("_", " ") for n in names)  # noqa: E731
    print(f"Filled in: {say(filled) or 'nothing new'}")
    if kept:
        print(f"Already had something in it, so left as it was: {say(kept)}")
    if tight:
        print(f"Too long for the space, so shorten it: {say(tight)}")
    if d["values"] and "semester" not in d["values"] and "term" not in d["values"]:
        print("Check the semester: none was given")
    print(f"Left blank on purpose: {d['left']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
