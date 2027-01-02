"""Setup screen: RACGP username and password (one sign-in attempt, never
retried), then the role. The role can be changed later under Configure."""
from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.const import CONF_PASSWORD, CONF_USERNAME
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import SelectOptionDict, SelectSelector, SelectSelectorConfig, SelectSelectorMode, TextSelector, TextSelectorConfig, TextSelectorType

from .auth import SignInError, find_client_id, sign_in
from .const import ACASM, COLLEGES, CONF_ACASM, CONF_COLLEGES, CONF_EMPLOYER, CONF_IAM, CONF_ROLE, CONF_SUBMIT_EMAIL, DOMAIN, EMPLOYERS, ROLES

ACASM_LABELS = {"none": "Not with ACAsM", "registrar": "ACAsM registrar or applying for Fellowship", "associate": "ACAsM Associate Fellow", "fellow": "ACAsM Fellow"}
IAM_LABELS = {"auto": "Yes if my role is AVMO, RAVMO or SAVMO", "yes": "Yes, I submit to IAM", "no": "No, I don't submit to IAM"}
EMPLOYER_LABELS = {"none": "No employer submission", "serco_ahs": "Serco AHS (official Serco forms)", "bupa": "Bupa (forms not known yet)", "defence": "Defence (forms not known yet)"}
COLLEGE_LABELS = {"legal": "Legal medicine (ACLM)", "aesthetic": "Cosmetic or aesthetic medicine (ACCSM or ACAM)", "skin_cancer": "Skin cancer (SCCA)"}
ROLE_LABELS = {"MO": "MO (medical officer, no aviation credential)", "SAVMO": "SAVMO (senior AVMO)"}
ROLE_SCHEMA = vol.Schema({vol.Required(CONF_ROLE, default="MO"): SelectSelector(SelectSelectorConfig(
    options=[SelectOptionDict(value=r, label=ROLE_LABELS.get(r, r)) for r in ROLES], mode=SelectSelectorMode.LIST)),
    vol.Required(CONF_ACASM, default="none"): SelectSelector(SelectSelectorConfig(
        options=[SelectOptionDict(value=a, label=ACASM_LABELS[a]) for a in ACASM], mode=SelectSelectorMode.LIST)),
    vol.Required(CONF_IAM, default="auto"): SelectSelector(SelectSelectorConfig(
        options=[SelectOptionDict(value=k, label=v) for k, v in IAM_LABELS.items()], mode=SelectSelectorMode.LIST)),
    vol.Required(CONF_EMPLOYER, default="none"): SelectSelector(SelectSelectorConfig(
        options=[SelectOptionDict(value=e, label=EMPLOYER_LABELS[e]) for e in EMPLOYERS], mode=SelectSelectorMode.LIST)),
    vol.Optional(CONF_COLLEGES, default=[]): SelectSelector(SelectSelectorConfig(
        options=[SelectOptionDict(value=k, label=v) for k, v in COLLEGE_LABELS.items()], multiple=True, mode=SelectSelectorMode.LIST)),
    vol.Optional(CONF_SUBMIT_EMAIL): TextSelector(TextSelectorConfig(type=TextSelectorType.EMAIL)),
})


def _opts(user_input: dict[str, Any]) -> dict[str, Any]:
    """Form answers to options. IAM "auto" means: yes for any aviation role."""
    out = {CONF_ROLE: user_input[CONF_ROLE], CONF_ACASM: user_input.get(CONF_ACASM, "none"), CONF_EMPLOYER: user_input.get(CONF_EMPLOYER, "none")}
    if user_input.get(CONF_IAM, "auto") != "auto":
        out[CONF_IAM] = user_input[CONF_IAM] == "yes"
    if (user_input.get(CONF_SUBMIT_EMAIL) or "").strip():
        out[CONF_SUBMIT_EMAIL] = user_input[CONF_SUBMIT_EMAIL].strip()
    if user_input.get(CONF_COLLEGES):
        out[CONF_COLLEGES] = [x for x in COLLEGES if x in user_input[CONF_COLLEGES]]
    return out


def _suggested(o: dict[str, Any]) -> dict[str, Any]:
    return {CONF_ROLE: o.get(CONF_ROLE, "MO"), CONF_ACASM: o.get(CONF_ACASM, "none"), CONF_EMPLOYER: o.get(CONF_EMPLOYER, "none"), CONF_COLLEGES: o.get(CONF_COLLEGES, []),
            CONF_IAM: "auto" if CONF_IAM not in o else ("yes" if o[CONF_IAM] else "no"), **({CONF_SUBMIT_EMAIL: o[CONF_SUBMIT_EMAIL]} if o.get(CONF_SUBMIT_EMAIL) else {})}


async def _try_sign_in(hass, username: str, password: str) -> str | None:
    """One attempt. Returns an error message, or None when it worked."""
    try:
        cid = await find_client_id(async_get_clientsession(hass))
        await sign_in(username, password, cid)
    except SignInError as e:
        return str(e)
    except Exception as e:  # noqa: BLE001
        return f"Couldn't reach RACGP ({type(e).__name__}). Try again later."
    return None


class MyCpdConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    def __init__(self) -> None:
        self._creds: dict[str, str] = {}

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors, placeholders = {}, {"error": ""}
        if user_input is not None:
            username = user_input[CONF_USERNAME].strip()
            await self.async_set_unique_id(username.lower())
            self._abort_if_unique_id_configured()
            problem = await _try_sign_in(self.hass, username, user_input[CONF_PASSWORD])
            if problem is None:
                self._creds = {CONF_USERNAME: username, CONF_PASSWORD: user_input[CONF_PASSWORD]}
                return await self.async_step_role()
            errors["base"] = "sign_in"
            placeholders["error"] = problem
        return self.async_show_form(step_id="user", data_schema=vol.Schema({
            vol.Required(CONF_USERNAME): TextSelector(TextSelectorConfig(type=TextSelectorType.TEXT, autocomplete="username")),
            vol.Required(CONF_PASSWORD): TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD, autocomplete="current-password")),
        }), errors=errors, description_placeholders=placeholders)

    async def async_step_role(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(title=f"myCPD ({self._creds[CONF_USERNAME]})", data=self._creds,
                                           options=_opts(user_input))
        return self.async_show_form(step_id="role", data_schema=ROLE_SCHEMA)

    async def async_step_reauth(self, entry_data: dict[str, Any]) -> ConfigFlowResult:
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        entry = self._get_reauth_entry()
        errors, placeholders = {}, {"error": "", "username": entry.data[CONF_USERNAME]}
        if user_input is not None:
            problem = await _try_sign_in(self.hass, entry.data[CONF_USERNAME], user_input[CONF_PASSWORD])
            if problem is None:
                return self.async_update_reload_and_abort(entry, data_updates={CONF_PASSWORD: user_input[CONF_PASSWORD]})
            errors["base"] = "sign_in"
            placeholders["error"] = problem
        return self.async_show_form(step_id="reauth_confirm", data_schema=vol.Schema({
            vol.Required(CONF_PASSWORD): TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD, autocomplete="current-password")),
        }), errors=errors, description_placeholders=placeholders)

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return MyCpdOptionsFlow()


class MyCpdOptionsFlow(OptionsFlow):
    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(data=_opts(user_input))
        return self.async_show_form(step_id="init", data_schema=self.add_suggested_values_to_schema(
            ROLE_SCHEMA, _suggested(dict(self.config_entry.options))))
