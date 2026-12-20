"""Writes custom_components/mycpd/services.yaml, strings.json and translations/en.json.
Run from custom_components/mycpd: python3 ../../scripts/gen-ha-strings.py"""
import json, yaml
T = {"text": {"text": None}, "multi": {"text": {"multiline": True}}, "num": {"number": {"min": 0, "max": 24, "step": 0.5, "mode": "box"}},
     "year": {"number": {"min": 2023, "max": 2100, "mode": "box"}}, "bool": {"boolean": None}, "obj": {"object": None},
     "date": {"text": None}, "plr": {"select": {"options": ["CSP", "HI", "EP"], "multiple": True}},
     "paths": {"text": {"multiple": True}}, "role": {"select": {"options": ["MO", "AVMO", "SAVMO", "RAVMO"]}}, "acasm": {"select": {"options": ["none", "registrar", "associate", "fellow"]}},
     "acasm_layout": {"select": {"options": ["annual", "application"]}}, "acasm_section": {"select": {"options": ["caps", "codes", "training"]}},
     "mode": {"select": {"options": ["preview", "apply"]}}, "layout": {"select": {"options": ["iam", "ahs"]}}, "keys": {"text": {"multiple": True}}, "count": {"number": {"min": 1, "max": 500, "mode": "box"}}}
F = {
 "key": ("Activity key", "The activity's key, from list_activities.", "text", True),
 "year": ("Year", "CPD year; default this year.", "year", False),
 "title": ("Title", "Activity title. Aviation entries start with 'AVMO: '.", "text", True),
 "date": ("Date", "YYYY-MM-DD (Brisbane time).", "date", True),
 "ea_hours": ("EA hours", "Educational activity hours, 0.5 h steps.", "num", False),
 "rp_hours": ("RP hours", "Reviewing performance hours, 0.5 h steps.", "num", False),
 "mo_hours": ("MO hours", "Measuring outcomes hours, 0.5 h steps.", "num", False),
 "program_levels": ("Program level requirements", "CSP, HI and/or EP ticks.", "plr", False),
 "notes": ("Notes", "At most 1000 characters.", "multi", False),
 "paths": ("Evidence files", "File names or paths in Media or the config folder's mycpd/evidence folder (up to 5; .b64 files are decoded).", "paths", False),
}
def f(name, req=None, **over):
    lab, desc, sel, r = F[name]
    d = {"name": lab, "description": desc, "required": r if req is None else req, "selector": T[sel]}
    d.update(over); return d
def x(label, desc, sel, req=False): return {"name": label, "description": desc, "required": req, "selector": T[sel]}
DRAFT = {k: f(k) for k in ("title", "date", "ea_hours", "rp_hours", "mo_hours", "program_levels", "notes")}
S = {
 "get_rules": ("Get rules", "The CPD rules and working method for this user. Read before drafting.", {}),
 "set_role": ("Set role", "Saves the role (MO, AVMO, SAVMO, RAVMO) and/or ACAsM standing (none, registrar, associate, fellow). Ask ACAsM only of RAVMOs in training and SAVMOs. Returns only newly added rules.",
    {"role": x("Role", "MO has no aviation credential.", "role"), "acasm": x("ACAsM standing", "Australasian College of Aerospace Medicine: none, registrar (training or applying), associate or fellow.", "acasm")}),
 "version": ("Version", "Helper version, latest release, and whether RACGP sign-in works.", {}),
 "progress": ("Progress", "myCPD progress for a year against the minimums, PDP status and what's outstanding.", {"year": f("year")}),
 "list_activities": ("List activities", "Activities for a year, newest first, with keys, hours and types. Optional title filter, since date and limit.", {"year": f("year"), "title_contains": x("Title contains", "Optional filter.", "text"),
    "since": x("Since", "Optional: only activities on or after this date (YYYY-MM-DD).", "date"),
    "limit": x("Limit", "Optional: only the newest N. The count still covers every match.", "count")}),
 "get_activity": ("Get activity", "One Quick Log entry in full: notes, PLR ticks and attachment names.", {"key": f("key")}),
 "check_draft": ("Check draft", "Checks a draft against the rules and for duplicates. Never saves. Run before showing a draft. Give key to recheck an edit of that entry.",
    {**DRAFT, "key": f("key", False, description="Only when rechecking an edit: the entry's key. It is left out of the duplicate check.")}),
 "email_search_hints": ("Email search hints", "Where CPD turns up in email (senders, search terms) and what to skip. Call before searching the user's mail for unlogged CPD.", {}),
 "quick_log_link": ("Quick Log link", "A prefilled myCPD Quick Log link the user can tap to log it themselves.", DRAFT),
 "quick_log": ("Log CPD (Quick Log)", "Saves a new Quick Log entry. Only after the user said yes to the draft. Optional evidence files.", {**DRAFT, "paths": f("paths")}),
 "update_activity": ("Update activity", "Changes a Quick Log entry after the user said yes. Fields left out keep their values.", {
    "key": f("key"), **{k: f(k, False) for k in ("title", "date", "ea_hours", "rp_hours", "mo_hours", "program_levels", "notes")},
    "add_program_levels": x("Add program levels", "Ticks to add.", "plr"), "append_notes": x("Append notes", "Text added below the notes.", "multi"), "paths": f("paths")}),
 "delete_activity": ("Delete activity", "Deletes a Quick Log entry after the user confirmed. The title must match exactly.", {"key": f("key"), "title": f("title")}),
 "attach_files": ("Attach files", "Attaches files the user put in Home Assistant Media (or config/mycpd/evidence) to a Quick Log entry.", {"key": f("key"), "paths": f("paths", True)}),
 "attach_file": ("Attach small file", "Attaches a small file from the chat, sent as base64 (under about 100 KB).", {"key": f("key"), "name": x("File name", "With extension, e.g. certificate.pdf.", "text", True), "base64": x("Base64", "The file's contents.", "multi", True)}),
 "attach_text_document": ("Attach text as PDF", "Turns approved text (such as a reflection) into a PDF and attaches it.", {"key": f("key"), "title": x("Title", "Heading and file name.", "text", True), "text": x("Text", "The approved text.", "multi", True)}),
 "get_pdp": ("Get PDP", "Reads the PDP for a year.", {"year": f("year")}),
 "append_pdp": ("Add to PDP review", "Adds text to the PDP's annual review and reflection after the user said yes.", {"text": x("Text", "Text to add.", "multi", True), "year": f("year")}),
 "statement": ("CPD statement", "Saves the RACGP CPD statement PDF for a year in Home Assistant Media (mycpd folder).", {"year": f("year")}),
 "backup_all": ("Back up everything", "Saves one ZIP of all myCPD activities, PDPs and statements from from_year to now, in Media (mycpd folder). Read-only.", {
    "from_year": x("From year", "Default 2023.", "year"), "statements": x("Statements", "Include statement PDFs (default yes).", "bool")}),
 "iam_progress": ("IAM AVMO progress", "AVMO CPD totals against the IAM minimums for the user's role. Aviation roles only.", {"year": f("year"), "include_pdp": x("Include PDP", "Count the PDP entry.", "bool")}),
 "avmo_logbook": ("AVMO logbook", "Year-end AVMO coversheet, declaration and log PDF. Ask the details only now; they aren't saved. Aviation roles only.", {
    "year": f("year"), "layout": x("Layout", "iam for Defence (IAM); ahs for Serco or Bupa.", "layout", True),
    **{k: x(l, "For this document only; not saved.", "text") for k, l in (("family_name", "Family name"), ("given_names", "Given names"), ("pmkeys", "PMKeyS"), ("rank", "Rank or title"), ("unit", "Unit"), ("name", "Name (AHS layout)"))},
    "descriptions": x("Descriptions", "Activity key to a short description.", "obj"), "include_pdp": x("Include PDP", "Count the PDP entry.", "bool"),
    "signed_on": x("Signed on", "YYYY-MM-DD, optional.", "date")}),
 "acasm_reference": ("ACAsM reference", "caps: per-activity hour caps; codes: the portal's Activity Codes; training: fellowship training and the RAVMO pathway (registrars only).", {"section": x("Section", "caps, codes or training.", "acasm_section", True)}),
 "acasm_progress": ("ACAsM progress", "ACAsM CPD for a year against the user's ACAsM minimums, the 50% aerospace-specific test, PDP status and the lodging deadline. ACAsM members and registrars only.", {"year": f("year")}),
 "acasm_summary": ("ACAsM CPD summary", "PDF and CSV in the ACAsM portal's field order (annual), or the last 3 years for a Fellowship application. Propose Activity Codes and get the user's OK first. ACAsM members and registrars only.", {
    "year": f("year"), "layout": x("Layout", "annual: one year to key into the portal; application: last 3 years.", "acasm_layout", True),
    "name": x("Name", "For this document only; not saved.", "text"), "aerospace_only": x("Aerospace only", "List only aerospace-specific entries.", "bool"),
    "codes": x("Activity codes", "Activity key to ACAsM portal Activity Code.", "obj"), "notes": x("Notes", "Activity key to Notes for the portal.", "obj"),
    "descriptions": x("Descriptions", "Activity key to a short description.", "obj"), "signed_on": x("Signed on", "YYYY-MM-DD, optional.", "date")}),
 "tag_avmo": ("Mark as AVMO", "Preview, then apply: adds 'AVMO: ' to Quick Log titles or tags other entries locally. Aviation roles only.", {
    "year": f("year"), "mode": x("Mode", "preview changes nothing; apply needs keys the user confirmed.", "mode"), "keys": x("Keys", "Activity keys.", "keys")}),
 "untag_avmo": ("Unmark AVMO", "Preview, then apply: removes the AVMO prefix or local tag. Aviation roles only.", {
    "year": f("year"), "mode": x("Mode", "preview changes nothing; apply needs keys.", "mode"), "keys": x("Keys", "Activity keys.", "keys")}),
}
ENTRY = {"config_entry_id": {"name": "Account", "description": "Only needed if more than one myCPD account is set up.", "required": False, "selector": {"config_entry": {"integration": "mycpd"}}}}
out, tr = {}, {}
for k, (n, d, fields) in S.items():
    flds = {**fields, **ENTRY}
    out[k] = {"name": n, "description": d, "fields": flds}
    tr[k] = {"name": n, "description": d, "fields": {fk: {"name": fv["name"], "description": fv["description"]} for fk, fv in flds.items()}}
yaml.safe_dump(out, open("services.yaml", "w"), sort_keys=False, width=200)
strings = {
 "config": {
  "step": {
   "user": {"title": "Sign in to RACGP myCPD", "description": "Your RACGP username and password. They're kept only in this Home Assistant and used only to sign in to RACGP. One sign-in attempt is made; a wrong password is never retried, so your account can't be locked.",
            "data": {"username": "RACGP username", "password": "RACGP password"}},
   "role": {"title": "Your role", "description": "Which CPD rules apply. Your name and employer aren't asked now; year-end logbooks ask for them then and don't keep them.", "data": {"role": "Role", "acasm": "ACAsM standing"}},
   "reauth_confirm": {"title": "RACGP password", "description": "RACGP didn't accept the saved password for {username}. Enter the current one.", "data": {"password": "RACGP password"}}},
  "error": {"sign_in": "{error}"},
  "abort": {"already_configured": "This RACGP account is already set up.", "reauth_successful": "Password updated."}},
 "options": {"step": {"init": {"title": "Your role", "description": "Which CPD rules apply.", "data": {"role": "Role", "acasm": "ACAsM standing"}}}},

 "services": tr,
}
json.dump(strings, open("strings.json", "w"), indent=2)
import os; os.makedirs("translations", exist_ok=True)
json.dump(strings, open("translations/en.json", "w"), indent=2)
