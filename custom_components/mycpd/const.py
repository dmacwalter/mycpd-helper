"""Constants for the myCPD helper."""

DOMAIN = "mycpd"
VERSION = "0.4.1"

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

NOTES_MAX = 1000
MAX_ATTACHMENTS = 5
MAX_BYTES = 15 * 1024 * 1024
PLRS = ["CSP", "HI", "EP"]

# Folder (under the config folder) for evidence and generated files.
FOLDER = "mycpd"
