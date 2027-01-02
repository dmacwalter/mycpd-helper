import pytest

pytest_plugins = ["pytest_homeassistant_custom_component"]


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield


@pytest.fixture(autouse=True)
def fixed_day(request, monkeypatch):
    """Tests that name a day D run on that day, so they don't change with the year."""
    if day := getattr(request.module, "D", None):
        for m in ("rules", "services"):
            monkeypatch.setattr(f"custom_components.mycpd.{m}.today", lambda: day)
