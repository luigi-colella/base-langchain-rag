"""FM-73: a try of an ingest job may outlast the broker's patience: the worker refuses to start.

RabbitMQ gives a message out again when it is not acked within 30 minutes.
"""

import pytest

from base_langchain_rag.configuration import ConfigurationError
from base_langchain_rag.worker.settings import WorkerSettings


@pytest.fixture(autouse=True)
def _required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")


def test_a_try_and_its_follow_up_must_end_before_the_broker_gives_up(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("DOCUMENTS_STUCK_AFTER_SECONDS", "3600")
    monkeypatch.setenv("INGEST_TIMEOUT_SECONDS", "1790")  # plus 10 seconds to publish

    with pytest.raises(ConfigurationError, match=r"INGEST_TIMEOUT_SECONDS: .*less than 1800"):
        WorkerSettings.from_env()

    monkeypatch.setenv("INGEST_TIMEOUT_SECONDS", "1789")
    assert WorkerSettings.from_env().ingest_timeout_seconds == 1789
