"""myCPD helper for Home Assistant: log and manage RACGP myCPD through
Home Assistant actions, so an AI assistant connected to Home Assistant
(for example through ha-mcp) can use it. Everything runs in this Home
Assistant; the only other place contacted is RACGP itself, plus the
maintainer's query store, which sees only the RACGP access token."""
from __future__ import annotations

from dataclasses import dataclass, field

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_PASSWORD, CONF_USERNAME
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType

from .client import MyCpd
from .const import DOMAIN
from .services import async_register_services

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


@dataclass
class MyCpdData:
    client: MyCpd
    tags: Store
    cache: dict = field(default_factory=dict)


type MyCpdConfigEntry = ConfigEntry[MyCpdData]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    async_register_services(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: MyCpdConfigEntry) -> bool:
    cache: dict = {}
    client = MyCpd(async_get_clientsession(hass), entry.data[CONF_USERNAME], entry.data[CONF_PASSWORD], cache)
    entry.runtime_data = MyCpdData(client, Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.avmo_tags"), cache)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: MyCpdConfigEntry) -> bool:
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.avmo_tags").async_remove()
