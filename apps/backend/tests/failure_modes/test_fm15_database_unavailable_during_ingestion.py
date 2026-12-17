"""FM-15: the database is unavailable during ingestion.

Each try fails and Temporal retries it with backoff. After the last attempt, marking the
Document `failed` is retried until the database answers again, so the failure is always recorded.
"""

import socket
import uuid

from fakes import FakeIndexer, activities, ingest_request, run_ingestion, time_skipping_worker
from pydantic import SecretStr
from temporalio import activity
from temporalio.testing import ActivityEnvironment

from base_langchain_rag.ingestion.failures import EXHAUSTED_REASON
from base_langchain_rag.jobs.activities import IngestRequest
from base_langchain_rag.settings import DatabaseSettings


def _unreachable_database() -> DatabaseSettings:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        port: int = probe.getsockname()[1]
    return DatabaseSettings(
        postgres_host="127.0.0.1", postgres_port=port, postgres_password=SecretStr("unused")
    )


async def test_a_try_fails_with_a_retryable_error() -> None:
    indexer = FakeIndexer()

    async with activities(_unreachable_database(), indexer) as work:
        try:
            await ActivityEnvironment().run(work.ingest_document, ingest_request(uuid.uuid4()))
        except OSError:
            retryable = True
        else:  # pragma: no cover - the database is unreachable
            retryable = False

    assert retryable
    assert indexer.calls == 0


async def test_marking_the_document_failed_is_retried_until_the_database_answers() -> None:
    marks: list[str] = []
    ingest_tries = 0

    @activity.defn(name="find_document")
    async def find_document(_document_id: str) -> None:
        pass

    @activity.defn(name="ingest_document")
    async def ingest_document(_request: IngestRequest) -> str:
        nonlocal ingest_tries
        ingest_tries += 1
        raise OSError

    @activity.defn(name="fail_document")
    async def fail_document(_document_id: str, reason: str) -> None:
        marks.append(reason)
        if len(marks) < 3:  # the database is still down
            raise OSError

    async with time_skipping_worker([find_document, ingest_document, fail_document]) as client:
        outcome = await run_ingestion(client, ingest_request(uuid.uuid4(), max_attempts=2))

    assert outcome == "failed"
    assert ingest_tries == 2
    assert marks == [EXHAUSTED_REASON] * 3
