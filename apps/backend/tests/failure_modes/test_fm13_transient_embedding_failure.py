"""FM-13: Gemini answers 429 or times out during ingestion.

Temporal retries the ingestion with exponential backoff; after the last attempt the Document
becomes `failed` with a reason the user can act on.
"""

from datetime import timedelta

import pytest
from fakes import (
    FakeIndexer,
    activities,
    activity_list,
    document_state,
    ingest_request,
    insert_document,
    run_ingestion,
    time_skipping_worker,
)
from google.genai.errors import ClientError

from base_langchain_rag.ingestion.failures import EXHAUSTED_REASON
from base_langchain_rag.jobs.workflows import INGEST_BACKOFF
from base_langchain_rag.settings import DatabaseSettings

RATE_LIMITED = ClientError(429, {"error": {"code": 429, "message": "quota", "status": "x"}})


@pytest.mark.parametrize("cause", ["rate limit", "timeout"])
async def test_the_document_fails_after_the_last_attempt(
    database: DatabaseSettings, cause: str
) -> None:
    document_id = await insert_document(database)
    indexer = FakeIndexer()
    if cause == "rate limit":
        indexer.error = RuntimeError("Error embedding content")
        indexer.error.__cause__ = RATE_LIMITED
    else:
        indexer.duration_seconds = 1

    async with (
        activities(database, indexer) as work,
        time_skipping_worker(activity_list(work)) as client,
    ):
        outcome = await run_ingestion(
            client, ingest_request(document_id, max_attempts=3, timeout_seconds=0.1)
        )

    assert outcome == "failed"
    assert indexer.calls == 3
    assert await document_state(database, document_id) == ("failed", EXHAUSTED_REASON)


async def test_a_try_that_succeeds_after_a_failure_indexes_the_document(
    database: DatabaseSettings,
) -> None:
    document_id = await insert_document(database)
    indexer = FakeIndexer()

    async def fail_the_first_try() -> None:
        if indexer.calls == 1:
            raise TimeoutError

    indexer.during = fail_the_first_try
    async with (
        activities(database, indexer) as work,
        time_skipping_worker(activity_list(work)) as client,
    ):
        outcome = await run_ingestion(client, ingest_request(document_id))

    assert outcome == "indexed"
    assert indexer.calls == 2
    assert await document_state(database, document_id) == ("indexed", None)


def test_the_backoff_doubles_from_10_seconds_up_to_10_minutes() -> None:
    assert INGEST_BACKOFF.initial_interval == timedelta(seconds=10)
    assert INGEST_BACKOFF.backoff_coefficient == 2
    assert INGEST_BACKOFF.maximum_interval == timedelta(minutes=10)
