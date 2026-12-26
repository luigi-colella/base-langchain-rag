"""The ingest handler moves a Document through its statuses.

See docs/functional/documents.md#document-lifecycle and docs/non-functional/services.md#queues.
"""

from datetime import timedelta

import pytest
from fakes import (
    FakeIndexer,
    FakeJobPublisher,
    document_state,
    execute,
    ingest_body,
    ingest_handler,
    insert_document,
)

from two_step_rag_reference_app.db.settings import DatabaseSettings
from two_step_rag_reference_app.messaging.jobs import MalformedJobError
from two_step_rag_reference_app.worker.ingest import retry_delay


async def test_a_pending_document_is_indexed(
    database: DatabaseSettings, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    content = "# Guide\n\nHow to use the guide."
    document_id = await insert_document(database, content)
    indexer, publisher = FakeIndexer(), FakeJobPublisher()

    async with ingest_handler(database, indexer=indexer, publisher=publisher) as handle:
        await handle(ingest_body(document_id))

    assert indexer.indexed == [(document_id, content)]
    assert await document_state(database, document_id) == ("indexed", None, 1)
    assert publisher.published == []
    assert "document indexed" in caplog.text


@pytest.mark.parametrize("status", ["indexed", "failed"])
async def test_a_job_for_a_document_out_of_ingestion_is_skipped(
    database: DatabaseSettings, status: str, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    document_id = await insert_document(database, status=status)
    indexer, publisher = FakeIndexer(), FakeJobPublisher()

    async with ingest_handler(database, indexer=indexer, publisher=publisher) as handle:
        await handle(ingest_body(document_id))

    assert indexer.indexed == []
    assert publisher.published == []
    assert (await document_state(database, document_id))[0] == status
    assert f"job skipped: the document is {status}" in caplog.text


async def test_a_document_retried_while_it_was_processing_stays_pending(
    database: DatabaseSettings,
) -> None:
    """Retry reset the Document during indexing: its own job will index it again."""
    document_id = await insert_document(database)
    indexer = FakeIndexer()

    async def retry_meanwhile() -> None:
        await execute(
            database, "UPDATE documents SET status = 'pending' WHERE id = :id", id=document_id
        )

    indexer.during = retry_meanwhile
    async with ingest_handler(database, indexer=indexer) as handle:
        await handle(ingest_body(document_id))

    assert (await document_state(database, document_id))[0] == "pending"


async def test_a_malformed_body_is_refused(database: DatabaseSettings) -> None:
    async with ingest_handler(database) as handle:
        with pytest.raises(MalformedJobError):
            await handle(b"{}")


def test_the_retry_delay_doubles_up_to_its_maximum_with_jitter() -> None:
    assert retry_delay(1, jitter=0) == timedelta(seconds=5)
    assert retry_delay(1, jitter=0.5) == timedelta(seconds=7.5)
    assert retry_delay(2, jitter=0) == timedelta(seconds=10)
    assert retry_delay(3, jitter=0.999) < timedelta(seconds=40)
    assert retry_delay(10, jitter=0) == timedelta(minutes=5)
    assert retry_delay(10_000, jitter=0) == timedelta(minutes=5)
