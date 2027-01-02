"""Constants for the myCPD helper."""

DOMAIN = "mycpd"
BLOCKED = "blocked"  # cache flag after a rejected password: no more sign-ins until fixed
VERSION = "0.11.0"

OKTA = "https://okta.racgp.org.au"
ISSUER = OKTA + "/oauth2/default"
SCOPE = "openid mycpd profile email"
REDIRECT_URI = "https://mycpd.racgp.org.au/implicit/callback"
WEB_APP = "https://mycpd.racgp.org.au"
STORE_URL = "https://mycpd-store.dmacwalter.workers.dev"
UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_6 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/152.0.7977.64 "
    "Mobile/15E148 Safari/604.1"
)

CONF_ROLE = "role"
ROLES = ["MO", "AVMO", "SAVMO", "RAVMO"]
CONF_ACASM = "acasm"
ACASM = ["none", "registrar", "associate", "fellow"]
# Submitter profile: which official year-end sets this user makes.
CONF_IAM = "iam"                    # submits to the RAAF Institute of Aviation Medicine (default: any aviation role)
CONF_EMPLOYER = "employer_submission"
EMPLOYERS = ["none", "serco_ahs", "bupa", "defence"]  # only serco_ahs has official forms so far
CONF_SUBMIT_EMAIL = "submission_email"  # where the employer set goes, if the user knows it
CONF_COLLEGES = "colleges"  # other colleges they're a member of, whose CPD gets a title flag
COLLEGES = ["legal", "aesthetic", "skin_cancer"]
CONF_PROGRESS_SENSOR = "progress_sensor"

UPLOAD_TTL = 15 * 60        # evidence upload links
DOWNLOAD_TTL = 60 * 60      # links to generated files
RETURN_CONTENT_MAX = 2 * 1024 * 1024

NOTES_MAX = 1000
MAX_ATTACHMENTS = 5
MAX_BYTES = 15 * 1024 * 1024
PLRS = ["CSP", "HI", "EP"]

# Folder (under the config folder) for evidence and generated files.
FOLDER = "mycpd"

# Activities from 2027 use myCPD's new form: its title box is activity_details, and what was the title is now the activity type.
NEW_FORM = "From 1 January 2027 myCPD also asks for an activity type and a declaration, which the helper can't send yet, so it doesn't save or change these entries."
NEW_FORM_NEXT = "Give the user the link. In myCPD they choose the activity type, check the details, read the declaration and submit it themselves. Never agree to the declaration for them."
# myCPD's own words (its Quick Log page, 2 January 2027). The same as in src/rules.ts.
DECLARATION = "I acknowledge and agree to this declaration. I declare the following:\nI acknowledge that:\n- RACGP may contact me directly to obtain further information relating to this activity for the purposes of undertaking a Quality Assurance Assessment;\n- RACGP may disclose the information contained in this Quick Log form to Ahpra and the Medical Board of Australia;\n- RACGP reserves the right to amend my CPD record if this activity does not meet relevant Quality Assurance Assessment requirements; and\n- RACGP may combine de-identified data contained in this Quick log form with other RACGP CPD data for the purposes of undertaking internal trends analysis.\n- The information I have provided in this Quick Log form is complete, true and accurate.\n- I acknowledge that providing false or misleading information in this Quick Log form may constitute Academic Misconduct within the meaning of the RACGP Academic Misconduct Policy or may contravene the Membership Code of Conduct."
DECLARATION_NEXT = "First entry of the year with a declaration: show this line word for word with the draft, then ask \"Declare and save?\". Only on a clear yes, call the save with declaration_agreed true. Never agree for them. If they ask for the full wording, call the save without declaration_agreed: nothing is saved and it comes back."
DECLARE_AND_SAVE = "They've seen the declaration this year, so don't repeat it. End the draft with \"Declare and save?\" and, only on a clear yes, call the save with declaration_agreed true. Never agree for them. If they ask for the wording, call the save without declaration_agreed: nothing is saved and it comes back."
DECLARATION_LINE = "myCPD needs a declaration with each entry from 2027: that it's complete and true (false information can count as misconduct), and that RACGP may check it, contact you about it, amend your record, share it with Ahpra and the Medical Board, and use it de-identified in its own analysis. You'll see this once a year; after that, each entry just asks \"Declare and save?\"."
DECLARATION_NEEDED = "Each entry from 2027 needs the user's yes to \"Declare and save?\". Ask it with the draft, and call again with declaration_agreed true only if they say yes. If check_draft gave a declaration line, show that too. declaration is the full wording, if they want it. Never agree for them."
TYPE_NEEDED = "myCPD asks for an activity type for 2027 entries: give activity_type in a few words, such as Course, Conference or Practice meeting."
EVIDENCE_NEEDED = "myCPD needs notes or evidence for 2027 entries."


def is_new_form(date: str | None) -> bool:
    return str(date or "") >= "2027-01-01"
