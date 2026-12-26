"""FM-69: `APP_ENV` is neither `development` nor `production`.

The api and the worker refuse to start. The message names the variable and the values it may have.
"""

import pytest

from two_step_rag_reference_app.api.settings import ApiSettings
from two_step_rag_reference_app.configuration import ConfigurationError
from two_step_rag_reference_app.worker.settings import WorkerSettings


@pytest.fixture(autouse=True)
def _required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")


@pytest.mark.parametrize("service", [ApiSettings, WorkerSettings])
def test_an_unknown_environment_type_is_refused(
    monkeypatch: pytest.MonkeyPatch, service: type[ApiSettings | WorkerSettings]
) -> None:
    monkeypatch.setenv("APP_ENV", "staging")

    with pytest.raises(ConfigurationError, match=r"APP_ENV: .*'development' or 'production'"):
        service.from_env()
