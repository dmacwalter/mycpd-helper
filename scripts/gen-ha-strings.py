"""Writes custom_components/mycpd/services.yaml, strings.json and translations/en.json.
Run from custom_components/mycpd: python3 ../../scripts/gen-ha-strings.py"""
import json, yaml
T = {"text": {"text": None}, "period": {"number": {"min": 1, "max": 3, "mode": "box"}}, "multi": {"text": {"multiline": True}}, "num": {"number": {"min": 0, "max": 24, "step": 0.5, "mode": "box"}},
     "year": {"number": {"min": 2023, "max": 2100, "mode": "box"}}, "bool": {"boolean": None}, "obj": {"object": None},
     "date": {"text": None}, "plr": {"select": {"options": ["CSP", "HI", "EP"], "multiple": True}},
     "paths": {"text": {"multiple": True}}, "role": {"select": {"options": ["MO", "AVMO", "SAVMO", "RAVMO"]}}, "acasm": {"select": {"options": ["none", "registrar", "associate", "fellow"]}},
     "acasm_layout": {"select": {"options": ["annual", "application"]}}, "acasm_section": {"select": {"options": ["caps", "codes", "training"]}},
     "acasm_form": {"select": {"options": ["training_plan", "learning_needs", "reflection", "mini_cex", "case_discussion", "critical_appraisal", "supervisor_report"]}}, "college": {"select": {"options": ["legal", "aesthetic", "skin_cancer"]}}, "colleges": {"select": {"options": ["legal", "aesthetic", "skin_cancer"], "multiple": True}}, "semester": {"number": {"min": 1, "max": 2, "mode": "box"}},
     "log_mode": {"select": {"options": ["preview", "make"]}}, "mode": {"select": {"options": ["preview", "apply"]}}, "layout": {"select": {"options": ["iam", "serco_ahs", "generic"]}}, "sets": {"select": {"options": ["iam", "serco_ahs", "generic"], "multiple": True}},
     "pool": {"select": {"options": ["iam", "serco_ahs"]}}, "body": {"select": {"options": ["iam", "serco_ahs", "racgp", "acasm"]}},
     "req_kind": {"select": {"options": ["uploaded", "override"]}}, "employer": {"select": {"options": ["none", "serco_ahs", "bupa", "defence"]}},
     "doc_type": {"select": {"options": ["reflection", "other"]}}, "flag": {"select": {"options": ["mo_no_audit", "rp_no_reflection", "vague_title", "notes_may_be_cut"]}},
     "flag_action": {"select": {"options": ["dismiss", "restore"]}}, "size": {"number": {"min": 1, "max": 15728640, "mode": "box"}}, "keys": {"text": {"multiple": True}}, "count": {"number": {"min": 1, "max": 500, "mode": "box"}}}
F = {
 "key": ("Activity key", "The activity's key, from list_activities.", "text", True),
 "year": ("Year", "CPD year. Always give the year the user names; default this year.", "year", False),
 "forms_year": ("Year", "CPD year. Always give the year the user names; default last year in January to April, otherwise this year.", "year", False),
 "title": ("Title", "Aviation titles start 'AVMO: '.", "text", True),
 "date": ("Date", "YYYY-MM-DD (Brisbane time).", "date", True),
 "activity_type": ("Activity type", "Needed from 2027: kind of activity in a few words, such as Course or Practice meeting.", "text", False),
 "declaration_agreed": ("Declaration agreed", "From 2027: true only after the user said yes to 'Declare and save?'.", "bool", False),
 "ea_hours": ("EA hours", "Educational activity hours, 0.5 h steps.", "num", False),
 "rp_hours": ("RP hours", "Reviewing performance hours, 0.5 h steps.", "num", False),
 "mo_hours": ("MO hours", "Measuring outcomes hours, 0.5 h steps.", "num", False),
 "program_levels": ("Program level requirements", "CSP, HI and/or EP ticks.", "plr", False),
 "notes": ("Notes", "At most 1000 characters.", "multi", False),
 "paths": ("Evidence files", "Up to 5 files in Media or mycpd/evidence.", "paths", False),
}
def f(name, req=None, **over):
    lab, desc, sel, r = F[name]
    d = {"name": lab, "description": desc, "required": r if req is None else req, "selector": T[sel]}
    d.update(over); return d
def x(label, desc, sel, req=False): return {"name": label, "description": desc, "required": req, "selector": T[sel]}
RC = {"name": "Return content", "description": "Also return the file itself (base64, up to 2 MB).", "required": False, "selector": {"boolean": None}}
FORM_FIELDS = {
    "year": None, "pool": None, "include_pdp": None,
    **{k: None for k in ("name", "family_name", "given_names", "title", "role", "unit", "pmkeys")},
    "signed_on": None, "use_signature": None, "descriptions": None, "templates": None, "return_content": None}
DRAFT = {k: f(k) for k in ("title", "date", "activity_type", "ea_hours", "rp_hours", "mo_hours", "program_levels", "notes")}
FORM_FIELDS.update(year=f("forms_year"), pool=x("Pool (generic)", "Which body's entries the generic layout uses.", "pool"),
    include_pdp=x("Include PDP", "Default from the body's rules: Serco yes, IAM no.", "bool"),
    name=x("Name", "As printed on the Serco forms; printed only.", "text"), family_name=x("Family name", "Printed only.", "text"),
    given_names=x("Given names", "Printed only.", "text"), title=x("Rank or title", "Printed only.", "text"),
    role=x("Role printed", "AVMO, RAVMO or SAVMO; default the profile's.", "text"),
    unit=x("Unit", "IAM: usually left for the user.", "text"), pmkeys=x("PMKeyS", "IAM: usually left for the user. Never saved.", "text"),
    signed_on=x("Signed on", "YYYY-MM-DD, optional.", "date"), use_signature=x("Use signature", "Only with the user's consent.", "bool"),
    descriptions=x("Descriptions", "Activity key to a short description.", "obj"), templates=x("Templates", "coversheet and/or log: a path to the user's own blank form.", "obj"), return_content=RC)
S = {
 "get_rules": ("Get rules", "The CPD rules for this user and how to work with them. Call once per chat, before any other mycpd action, and follow them.", {}),
 "set_role": ("Set profile", "Saves the profile (role, IAM, employer submission, ACAsM). Returns its year-end sets and any new rules.",
    {"role": x("Role", "MO has no aviation credential.", "role"), "acasm": x("ACAsM standing", "ACAsM standing.", "acasm"),
     "iam": x("Submits to IAM", "Default: yes for AVMO, RAVMO and SAVMO, including contractors.", "bool"),
     "employer_submission": x("Employer submission", "serco_ahs has official forms; bupa and defence not yet.", "employer"),
     "submission_email": x("Employer submission address", "Where the employer set goes, if known.", "text"),
     "colleges": x("Other colleges", "Only those the user says they're a member of; the whole list each time.", "colleges")}),
 "set_requirements": ("Set requirements", "The user's own requirements for a body and year: uploaded (wins) or override (beats defaults). Give source.", {
    "body": x("Body", "iam, serco_ahs, racgp or acasm.", "body", True), "year": f("year", True), "kind": x("Kind", "uploaded (default) or override.", "req_kind"),
    "source": x("Source", "The document and date the values come from.", "text"), "minimums": x("Minimums", "Hours: total, EA, RP, MO, RP_MO.", "obj"),
    "include_pdp": x("Include PDP", "Whether this body counts the PDP.", "bool"), "due": x("Due", "MM-DD of the following year.", "text"),
    "submit_to": x("Submit to", "Address or portal.", "text"), "submit_note": x("Submit note", "How to submit.", "text"), "clear": x("Clear", "Remove this kind for that body and year.", "bool")}),
 "version": ("Version", "Helper version, latest release, and whether RACGP sign-in works.", {}),
 "progress": ("Progress", "How many CPD hours you have for a year against the minimums, PDP status and what's outstanding.", {"year": f("year")}),
 "list_activities": ("List activities", "A year's activities, newest first, with keys, hours and types.", {"year": f("year"), "title_contains": x("Title contains", "Optional filter.", "text"),
    "since": x("Since", "Optional: only activities on or after this date (YYYY-MM-DD).", "date"),
    "limit": x("Limit", "Optional: only the newest N. The count still covers every match.", "count")}),
 "get_activity": ("Get activity", "One Quick Log entry in full: notes, PLR ticks and attachment names.", {"key": f("key")}),
 "check_draft": ("Check draft", "Checks a draft against the rules and for duplicates. Never saves. key rechecks an edit.",
    {**DRAFT, "key": f("key", False, description="Only to recheck an edit.")}),
 "email_search_hints": ("Email search hints", "Senders and search terms for finding unlogged CPD in email, and what to skip.", {}),
 "quick_log_link": ("Quick Log link", "Prefilled myCPD Quick Log link for the user to log it themselves. Only when sign-in or quick_log fails, or quick_log or check_draft says to use it: if check_draft finds an error, fix the draft instead. Saves nothing by itself and has no expiry.", DRAFT),
 "quick_log": ("Log CPD (Quick Log)", "Saves a new Quick Log entry. Only after the user said yes to the draft. Optional evidence files.", {**DRAFT, "declaration_agreed": f("declaration_agreed"), "paths": f("paths")}),
 "update_activity": ("Update activity", "Changes a Quick Log entry after the user said yes. Fields left out keep their values.", {
    "key": f("key"), **{k: f(k, False) for k in ("title", "date", "activity_type", "declaration_agreed", "ea_hours", "rp_hours", "mo_hours", "program_levels", "notes")},
    "add_program_levels": x("Add program levels", "Ticks to add.", "plr"), "append_notes": x("Append notes", "Text added below the notes.", "multi"), "paths": f("paths")}),
 "delete_activity": ("Delete activity", "Deletes a Quick Log entry after the user confirmed. The title must match exactly.", {"key": f("key"), "title": f("title")}),
 "attach_files": ("Attach files", "Attaches files the user put in Home Assistant Media (or config/mycpd/evidence) to a Quick Log entry.", {"key": f("key"), "paths": f("paths", True)}),
 "attach_file": ("Attach small file", "Attaches a small file from the chat, sent as base64 (under about 100 KB).", {"key": f("key"), "name": x("File name", "With extension, e.g. certificate.pdf.", "text", True), "base64": x("Base64", "The file's contents.", "multi", True)}),
 "attach_text_document": ("Attach text as PDF", "Turns approved text (such as a reflection) into a PDF and attaches it.", {"key": f("key"), "title": x("Title", "Heading (and file name for other documents).", "text", True), "text": x("Text", "The approved text.", "multi", True),
    "document_type": x("Document type", "reflection or other; default from the title.", "doc_type")}),
 "evidence_upload_link": ("Evidence upload link", "One-use 15 min upload link for one file: PUT from your sandbox, or the user's phone. Then attach_uploads.", {
    "key": f("key"), "filename": x("File name", "With extension, e.g. certificate.pdf.", "text", True), "size": x("Size", "Bytes, if known.", "size")}),
 "attach_uploads": ("Attach upload", "Checks an uploaded file, attaches it to the entry and deletes the HA copy.", {
    "key": f("key"), "upload_id": x("Upload ID", "From evidence_upload_link.", "text", True), "sha256": x("SHA-256", "What the sandbox sent, if known.", "text")}),
 "get_pdp": ("Get PDP", "Reads the PDP for a year.", {"year": f("year")}),
 "append_pdp": ("Add to PDP review", "Adds text to the PDP's annual review and reflection after the user said yes.", {"text": x("Text", "Text to add.", "multi", True), "year": f("year")}),
 "statement": ("CPD statement", "The year's RACGP CPD statement PDF, with a 1 h download link.", {"year": f("year"), "return_content": RC}),
 "backup_all": ("Back up everything", "One ZIP of all activities, PDPs and statements from from_year. Read-only.", {
    "from_year": x("From year", "Default 2023.", "year"), "statements": x("Statements", "Include statement PDFs (default yes).", "bool"), "return_content": RC}),
 "iam_progress": ("IAM AVMO progress", "AVMO totals against IAM minimums, IAM flags and RP entries with no confirmed reflection. Aviation roles only. Not for RACGP hours: use progress.", {"year": f("year"), "include_pdp": x("Include PDP", "Count the PDP entry (IAM default: no).", "bool")}),
 "iam_flag": ("Confirm or restore an IAM flag", "After the user confirms a flagged entry is fine, dismiss its flag; restore brings it back.", {
    "key": f("key"), "flag": x("Flag", "The flag code from iam_progress.", "flag", True), "action": x("Action", "dismiss (default) or restore.", "flag_action")}),
 "blank_forms": ("Blank year-end forms", "The official blank coversheet and log themselves, with 1 h download links. Aviation roles only.", {
    "year": f("forms_year"), "layout": x("Set", "iam or serco_ahs.", "pool", True)}),
 "avmo_logbook": ("AVMO forms (one set)", "One year-end set: iam, serco_ahs (official forms) or generic (only if asked). Aviation roles only.", {
    "layout": x("Set", "iam, serco_ahs or generic.", "layout", True), **FORM_FIELDS}),
 "year_end_forms": ("Year-end forms", "All official year-end sets the profile needs, as separate files. Aviation roles only.", {
    "sets": x("Sets", "Default: from the profile.", "sets"), **FORM_FIELDS}),
 "acasm_reference": ("ACAsM reference", "ACAsM caps, portal Activity Codes, or training (registrars).", {"section": x("Section", "caps, codes or training.", "acasm_section", True)}),
 "casa_progress": ("CASA DAME progress", "DAMEs: entries since the last renewal that count for CASA re-appointment, and the likely period. Not for RACGP hours: use progress.", {
    "renewed": x("Last renewed", "Date the designation was last renewed (YYYY-MM-DD). Saved.", "date"),
    "period_years": x("Period (years)", "Length of the current designation, 1 to 3. Saved.", "period")}),
 "acasm_progress": ("ACAsM progress", "ACAsM totals, the 50% aerospace test, PDP and lodging deadline. ACAsM members and registrars only. Not for RACGP hours: use progress.", {"year": f("year")}),
 "acasm_summary": ("ACAsM CPD summary", "PDF and CSV in ACAsM portal order (annual, or 3 years for an application). Agree Activity Codes first.", {
    "year": f("year"), "layout": x("Layout", "annual: one year to key into the portal; application: last 3 years.", "acasm_layout", True),
    "name": x("Name", "For this document only; not saved.", "text"), "aerospace_only": x("Aerospace only", "List only aerospace-specific entries.", "bool"),
    "codes": x("Activity codes", "Activity key to ACAsM portal Activity Code.", "obj"), "notes": x("Notes", "Activity key to Notes for the portal.", "obj"),
    "descriptions": x("Descriptions", "Activity key to a short description.", "obj"), "signed_on": x("Signed on", "YYYY-MM-DD, optional.", "date")}),
 "acasm_logbook": ("ACAsM registrar log book", "Sorts entries by the 'ACAsM log:' line in their notes (preview), then gives a page that adds them to the Excel log book on the user's own device (make). Registrars only.", {
    "mode": x("Mode", "preview (default) makes nothing; make gives the page.", "log_mode"), "year": f("year"),
    "from": x("From", "YYYY-MM-DD, for a term instead of a year.", "date"), "to": x("To", "YYYY-MM-DD.", "date"),
    "lines": x("Lines", "Activity key to the line's text, once the user agrees.", "obj")}),
 "acasm_form": ("ACAsM registrar form", "Lists what the registrar writes on a College form (preview), then gives a page that fills the PDF on the user's own device (make). Never ratings, assessors' comments or signatures.", {
    "form": x("Form", "Which form.", "acasm_form", True), "mode": x("Mode", "preview (default) makes nothing; make gives the page.", "log_mode"),
    "key": x("Activity key", "The myCPD entry it's about.", "text"), "fields": x("Fields", "Field to text, as preview lists them, once the user agrees.", "obj"),
    "registrar": x("Registrar", "Name; on this form only, not saved.", "text"), "supervisor": x("Supervisor", "Name.", "text"), "assessor": x("Assessor", "Name.", "text"), "site": x("Training site", "Where.", "text"),
    "semester": x("Semester", "1 or 2.", "semester"), "year": f("year")}),
 "tag_avmo": ("Mark as AVMO", "Preview, then apply: adds 'AVMO: ' to Quick Log titles or tags other entries locally. Aviation roles only.", {
    "year": f("year"), "mode": x("Mode", "preview changes nothing; apply needs keys the user confirmed.", "mode"), "keys": x("Keys", "Activity keys.", "keys")}),
 "untag_avmo": ("Unmark AVMO", "Preview, then apply: removes the AVMO prefix or local tag. Aviation roles only.", {
    "year": f("year"), "mode": x("Mode", "preview changes nothing; apply needs keys.", "mode"), "keys": x("Keys", "Activity keys.", "keys")}),
 "tag_college": ("Flag for another college", "Preview, then apply: starts Quick Log titles with LEGAL, AESTHETIC or SKIN CANCER, or tags other entries locally. Only for members of those colleges.", {
    "college": x("College", "Which one.", "college", True), "year": f("year"), "mode": x("Mode", "preview changes nothing; apply needs keys the user confirmed.", "mode"), "keys": x("Keys", "Activity keys.", "keys"),
    "remove": x("Remove", "Take the flag off instead.", "bool")}),
 "college_cpd": ("CPD for another college", "A year's flagged entries and hours for one college, and entries that may be missing the flag. make also gives a PDF and a spreadsheet. Only for members of those colleges.", {
    "college": x("College", "Which one.", "college", True), "year": f("forms_year"), "make": x("Make files", "Also make the PDF and spreadsheet.", "bool"), "name": x("Name", "Printed on the PDF only; not saved.", "text")}),
}
ENTRY = {"config_entry_id": {"name": "Account", "description": "Only with several accounts.", "required": False, "selector": {"config_entry": {"integration": "mycpd"}}}}
out, tr = {}, {}
for k, (n, d, fields) in S.items():
    flds = {**fields, **ENTRY}
    out[k] = {"name": n, "description": d, "fields": flds}
    tr[k] = {"name": n, "description": d, "fields": {fk: {"name": fv["name"], "description": fv["description"]} for fk, fv in flds.items()}}
yaml.safe_dump(out, open("services.yaml", "w"), sort_keys=False, width=200)
PROFILE_LABELS = {"role": "Role", "acasm": "ACAsM standing", "iam": "Submit to the RAAF Institute of Aviation Medicine (IAM)",
                  "employer_submission": "Employer submission", "submission_email": "Employer's submission address (optional)", "colleges": "Other colleges you're a member of"}
strings = {
 "config": {
  "step": {
   "user": {"title": "Sign in to RACGP myCPD", "description": "Your RACGP username and password. They're kept only in this Home Assistant and used only to sign in to RACGP. One sign-in attempt is made; a wrong password is never retried, so your account can't be locked.",
            "data": {"username": "RACGP username", "password": "RACGP password"}},
   "role": {"title": "Your role and submissions", "description": "Which CPD rules apply and which official year-end forms you need. Your name isn't asked now; year-end forms ask for it then and don't keep it.", "data": PROFILE_LABELS},
   "reauth_confirm": {"title": "RACGP password", "description": "RACGP didn't accept the saved password for {username}. Enter the current one.", "data": {"password": "RACGP password"}}},
  "error": {"sign_in": "{error}"},
  "abort": {"already_configured": "This RACGP account is already set up.", "reauth_successful": "Password updated."}},
 "options": {"step": {"init": {"title": "Your role and submissions", "description": "Which CPD rules apply and which official year-end forms you need.", "data": PROFILE_LABELS}}},

 "services": tr,
}
json.dump(strings, open("strings.json", "w"), indent=2)
import os; os.makedirs("translations", exist_ok=True)
json.dump(strings, open("translations/en.json", "w"), indent=2)
