"""Constants for the myCPD helper."""

DOMAIN = "mycpd"
BLOCKED = "blocked"  # cache flag after a rejected password: no more sign-ins until fixed
VERSION = "0.10.6"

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


def is_new_form(date: str | None) -> bool:
    return str(date or "") >= "2027-01-01"
