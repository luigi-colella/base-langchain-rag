"""FM-65: `GOOGLE_API_KEY` is not set.

With the real models the api and the worker refuse to start, naming the variable; with the fake
models of end-to-end tests (`FAKE_AI_MODELS`, docs/architecture.md#fake-models) they start without
it.
"""

import pytest
from pydantic import ValidationError

from base_langchain_rag.settings import ApiSettings, WorkerSettings

SERVICES = [ApiSettings, WorkerSettings]


@pytest.fixture(autouse=True)
def _passwords(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")


@pytest.mark.parametrize("service", SERVICES)
@pytest.mark.parametrize("key", [None, ""])
def test_the_real_models_need_the_key(
    monkeypatch: pytest.MonkeyPatch, service: type[ApiSettings | WorkerSettings], key: str | None
) -> None:
    if key is not None:
        monkeypatch.setenv("GOOGLE_API_KEY", key)

    with pytest.raises(ValidationError, match="GOOGLE_API_KEY"):
        service.from_env()


@pytest.mark.parametrize("service", SERVICES)
def test_the_fake_models_do_not_need_the_key(
    monkeypatch: pytest.MonkeyPatch, service: type[ApiSettings | WorkerSettings]
) -> None:
    monkeypatch.setenv("FAKE_AI_MODELS", "true")

    settings = service.from_env()

    assert settings.fake_ai_models is True
    assert settings.google_api_key is None
    with pytest.raises(ValueError, match="GOOGLE_API_KEY is not set"):
        _ = settings.gemini_api_key
