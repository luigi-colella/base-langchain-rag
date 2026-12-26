"""FM-73: a try of an ingest job may outlast the broker's patience: the worker refuses to start.

RabbitMQ gives a message out again when it is not acked within 30 minutes.
"""

import pytest

from two_step_rag_reference_app.configuration import ConfigurationError
from two_step_rag_reference_app.worker.settings import WorkerSettings


@pytest.fixture(autouse=True)
def _required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")


@pytest.mark.parametrize(
    ("variable", "highest"), [("INGEST_TIMEOUT_SECONDS", 1700), ("RABBITMQ_TIMEOUT_SECONDS", 60)]
)
def test_a_try_and_its_follow_up_end_before_the_broker_gives_up(
    monkeypatch: pytest.MonkeyPatch, variable: str, highest: int
) -> None:
    monkeypatch.setenv("DOCUMENTS_STUCK_AFTER_SECONDS", "3600")
    monkeypatch.setenv(variable, str(highest + 1))

    with pytest.raises(ConfigurationError, match=f"{variable}: .*less than or equal to {highest}"):
        WorkerSettings.from_env()

    monkeypatch.setenv(variable, str(highest))
    assert WorkerSettings.from_env().model_dump()[variable.lower()] == highest


def test_the_two_limits_add_up_to_less_than_30_minutes() -> None:
    schema = WorkerSettings.model_json_schema()["properties"]

    limits = [schema[f"{name}_timeout_seconds"]["maximum"] for name in ("ingest", "rabbitmq")]
    assert sum(limits) < 30 * 60
