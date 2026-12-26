"""FM-70: `FAKE_AI_MODELS` is true in production: the api and the worker refuse to start."""

import pytest

from agent_built_rag_app.api.settings import ApiSettings
from agent_built_rag_app.configuration import ConfigurationError
from agent_built_rag_app.worker.settings import WorkerSettings


@pytest.fixture(autouse=True)
def _required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")


@pytest.mark.parametrize("service", [ApiSettings, WorkerSettings])
def test_production_refuses_the_fake_models(
    monkeypatch: pytest.MonkeyPatch, service: type[ApiSettings | WorkerSettings]
) -> None:
    monkeypatch.setenv("FAKE_AI_MODELS", "true")

    with pytest.raises(ConfigurationError, match="FAKE_AI_MODELS: must not be true"):
        service.from_env()
