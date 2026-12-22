"""sensor.mycpd_progress: the year's myCPD progress, checked once a day.

Same states and attributes as the retired AppDaemon app's sensor ("complete",
"N outstanding" or "error", with outstanding, groups, pdp_status, error and
updated), so the existing December check and error alert keep working.
In November it also reminds the user, once, to check they have the current
official forms and directive for year-end."""
from __future__ import annotations

import datetime as dt
import logging

from homeassistant.components import persistent_notification
from homeassistant.components.sensor import SensorEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.event import async_track_time_change
from homeassistant.util import dt as dt_util

from .auth import SignInError
from .const import BLOCKED, CONF_EMPLOYER, CONF_IAM, CONF_ROLE, DOMAIN
from .rules import is_aviation, is_optional_requirement

_LOG = logging.getLogger(__name__)


async def async_setup_entry(hass: HomeAssistant, entry, async_add_entities: AddEntitiesCallback) -> None:
    s = ProgressSensor(hass, entry)
    async_add_entities([s])


class ProgressSensor(SensorEntity):
    _attr_has_entity_name = False
    _attr_name = "myCPD progress"
    _attr_icon = "mdi:school"
    _attr_should_poll = False
    _unrecorded_attributes = frozenset({"groups"})

    def __init__(self, hass: HomeAssistant, entry) -> None:
        self.hass, self.entry = hass, entry
        self._attr_unique_id = f"{entry.entry_id}_progress"
        self._attr_native_value = None
        self._attr_extra_state_attributes = {}

    async def async_added_to_hass(self) -> None:
        # 05:47 each day, like the old app; and once shortly after start-up.
        self.async_on_remove(async_track_time_change(self.hass, self._tick, hour=5, minute=47, second=0))
        self.hass.async_create_task(self.async_refresh())

    @callback
    def _tick(self, now: dt.datetime) -> None:
        self.hass.async_create_task(self.async_refresh())

    async def async_refresh(self) -> None:
        data = self.entry.runtime_data
        now = dt_util.now()
        attrs: dict = {"updated": now.isoformat(timespec="seconds")}
        if data.cache.get(BLOCKED):
            self._attr_native_value = "error"
            attrs["error"] = data.cache[BLOCKED]
        else:
            try:
                s = await data.client.requirements(now.year)
                groups, gaps = [], []
                for req in s.get("requirements") or []:
                    for g in req.get("category_group_requirements") or []:
                        groups.append({"code": g.get("category_group_code"), "name": g.get("description"), "hours": g.get("hours"),
                                       "minimum": g.get("minimum"), "completed": g.get("completed")})
                        if not g.get("completed") and not is_optional_requirement(g.get("category_group_code"), g.get("description")):
                            gaps.append(g.get("description") or g.get("category_group_code"))
                attrs.update(cycle=s.get("cycle"), outstanding=gaps, groups=groups)
                try:
                    attrs["pdp_status"] = ((await data.client.pdp(now.year)) or {}).get("pdp_status")
                except Exception as e:  # noqa: BLE001
                    attrs["pdp_error"] = str(e)[:200]
                self._attr_native_value = "complete" if not gaps else f"{len(gaps)} outstanding"
            except Exception as e:  # noqa: BLE001
                if isinstance(e, SignInError) and e.rejected:
                    self.entry.async_start_reauth(self.hass)
                self._attr_native_value = "error"
                attrs["error"] = str(e)[:500]
        self._attr_extra_state_attributes = attrs
        if self.hass and self.entity_id:
            self.async_write_ha_state()
        await self._november(now)

    async def _november(self, now: dt.datetime) -> None:
        """Once each November: check the official forms are current before year-end."""
        o = self.entry.options
        if now.month != 11 or not (o.get(CONF_IAM, is_aviation(o.get(CONF_ROLE))) or o.get(CONF_EMPLOYER, "none") != "none"):
            return
        data = self.entry.runtime_data
        st = (await data.settings.async_load()) or {}
        if st.get("forms_reminder") == now.year:
            return
        st["forms_reminder"] = now.year
        await data.settings.async_save(st)
        persistent_notification.async_create(
            self.hass,
            f"Before year-end, check you have the current {now.year} AVMO CPD forms and requirements. IAM emails the AVMO community each "
            "November with the new coversheet, log and directive; Serco posts updates in the MyCred CPD - AVMO milestone. If anything "
            "changed, put the new blank forms in Media, mycpd, templates (or give them to Claude) so the helper can check them before filling.",
            title="myCPD: check your year-end forms", notification_id=f"{DOMAIN}_forms_{now.year}")
