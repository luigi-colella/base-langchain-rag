"""FM-65: `GOOGLE_API_KEY` is not set.

In production the api and the worker refuse to start, naming the variable; in development they start
with the fake models (docs/non-functional/rag-pipeline.md#fake-models).
"""

import pytest

from two_step_rag_reference_app.api.settings import ApiSettings
from two_step_rag_reference_app.configuration import ConfigurationError
from two_step_rag_reference_app.worker.settings import WorkerSettings

SERVICES = [ApiSettings, WorkerSettings]


@pytest.fixture(autouse=True)
def _passwords(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")


@pytest.mark.parametrize("service", SERVICES)
@pytest.mark.parametrize("key", [None, ""])
def test_production_needs_the_key(
    monkeypatch: pytest.MonkeyPatch, service: type[ApiSettings | WorkerSettings], key: str | None
) -> None:
    if key is not None:
        monkeypatch.setenv("GOOGLE_API_KEY", key)

    with pytest.raises(ConfigurationError, match="GOOGLE_API_KEY: required"):
        service.from_env()


@pytest.mark.parametrize("service", SERVICES)
def test_development_uses_the_fake_models_without_the_key(
    monkeypatch: pytest.MonkeyPatch, service: type[ApiSettings | WorkerSettings]
) -> None:
    monkeypatch.setenv("APP_ENV", "development")

    settings = service.from_env()

    assert settings.uses_fake_models is True
    assert settings.google_api_key is None
    with pytest.raises(ValueError, match="GOOGLE_API_KEY is not set"):
        _ = settings.gemini_api_key
