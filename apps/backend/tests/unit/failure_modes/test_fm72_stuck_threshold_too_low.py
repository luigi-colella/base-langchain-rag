"""FM-72: a Document waiting for its last retry would count as stuck: the worker refuses to start.

`DOCUMENTS_STUCK_AFTER_SECONDS` must exceed `INGEST_TIMEOUT_SECONDS` plus the longest retry delay.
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
    ("max_attempts", "limit"),
    [
        ("1", 300),  # never retried
        ("2", 310),
        ("5", 380),
        ("50", 900),  # the delay stops growing at 10 minutes
    ],
)
def test_the_threshold_must_exceed_a_try_and_its_retry_delay(
    monkeypatch: pytest.MonkeyPatch, max_attempts: str, limit: int
) -> None:
    monkeypatch.setenv("INGEST_MAX_ATTEMPTS", max_attempts)
    monkeypatch.setenv("DOCUMENTS_STUCK_AFTER_SECONDS", str(limit))

    with pytest.raises(ConfigurationError, match=rf"DOCUMENTS_STUCK_AFTER_SECONDS: .*\({limit} "):
        WorkerSettings.from_env()

    monkeypatch.setenv("DOCUMENTS_STUCK_AFTER_SECONDS", str(limit + 1))
    assert WorkerSettings.from_env().documents_stuck_after_seconds == limit + 1
