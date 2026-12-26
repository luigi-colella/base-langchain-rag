"""FM-71: `LANGSMITH_TRACING` is true without `LANGSMITH_API_KEY`: the api refuses to start."""

import pytest

from two_step_rag_reference_app.api.settings import ApiSettings
from two_step_rag_reference_app.configuration import ConfigurationError


@pytest.fixture(autouse=True)
def _required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")


def test_tracing_needs_its_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LANGSMITH_TRACING", "true")

    with pytest.raises(ConfigurationError, match="LANGSMITH_API_KEY: required when"):
        ApiSettings.from_env()

    monkeypatch.setenv("LANGSMITH_API_KEY", "langsmith-secret")
    assert ApiSettings.from_env().langsmith_tracing is True
