"""myCPD helper for Home Assistant: log and manage RACGP myCPD through
Home Assistant actions, so an AI assistant connected to Home Assistant
(for example through ha-mcp) can use it. Everything runs in this Home
Assistant; the only other places contacted are RACGP, GitHub (for the latest
version number) and the maintainer's store (see client.py for what it's sent)."""
from __future__ import annotations

from dataclasses import dataclass, field

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_PASSWORD, CONF_USERNAME, Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType

from .client import MyCpd
from .const import DOMAIN
from .services import async_register_services
from .web import register as register_views

PLATFORMS = [Platform.SENSOR]

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


@dataclass
class MyCpdData:
    client: MyCpd
    tags: Store
    settings: Store  # profile extras: the user's own requirements, reflections attached, dismissed IAM flags
    cache: dict = field(default_factory=dict)


type MyCpdConfigEntry = ConfigEntry[MyCpdData]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    async_register_services(hass)
    register_views(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: MyCpdConfigEntry) -> bool:
    cache: dict = {}
    client = MyCpd(async_get_clientsession(hass), entry.data[CONF_USERNAME], entry.data[CONF_PASSWORD], cache)
    client.pass_store = Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.forms_pass")
    entry.runtime_data = MyCpdData(client, Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.avmo_tags"), Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.settings"), cache)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: MyCpdConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.avmo_tags").async_remove()
    await Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.settings").async_remove()
    await Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.forms_pass").async_remove()
