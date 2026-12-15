"""FM-66: `JOB_RUNS_RETENTION_SECONDS` does not exceed the interval of every scheduled Job.

`scheduler.jobs.purge-runs` could delete the key of a Job whose copy is not stale yet, so the copy
would run again (FM-22): the worker refuses to start, naming the variable and the Jobs whose
interval is too long.
"""

import re

import pytest
from pydantic import ValidationError

from base_langchain_rag.settings import WorkerSettings


@pytest.fixture(autouse=True)
def _required(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "mq-secret")
    monkeypatch.setenv("FAKE_AI_MODELS", "true")
    monkeypatch.setenv("RECONCILE_INTERVAL_SECONDS", "600")
    monkeypatch.setenv("PURGE_EXPIRED_INTERVAL_SECONDS", "900")
    monkeypatch.setenv("PURGE_JOB_RUNS_INTERVAL_SECONDS", "1200")


@pytest.mark.parametrize(
    ("retention", "short"),
    [
        ("900", "scheduler.uploads.purge-expired, scheduler.jobs.purge-runs"),
        ("1200", "scheduler.jobs.purge-runs"),
    ],
)
def test_the_worker_refuses_a_retention_of_one_interval_or_less(
    monkeypatch: pytest.MonkeyPatch, retention: str, short: str
) -> None:
    monkeypatch.setenv("JOB_RUNS_RETENTION_SECONDS", retention)

    expected = rf"JOB_RUNS_RETENTION_SECONDS\): {re.escape(short)} \["
    with pytest.raises(ValidationError, match=expected):
        WorkerSettings.from_env()


def test_the_worker_accepts_a_retention_longer_than_every_interval(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("JOB_RUNS_RETENTION_SECONDS", "1201")

    assert WorkerSettings.from_env().job_runs_retention_seconds == 1201
