"""The activities move a Document through its statuses, one try at a time.

See docs/architecture.md#document-lifecycle and docs/architecture.md#jobs.
"""

import uuid
from datetime import timedelta

import pytest
from fakes import (
    FakeIndexer,
    activities,
    document_state,
    execute,
    ingest_request,
    insert_document,
    insert_pending_upload,
)
from temporalio.exceptions import ApplicationError
from temporalio.testing import ActivityEnvironment

from base_langchain_rag.jobs.activities import DOCUMENT_NOT_VISIBLE, IngestOutcome
from base_langchain_rag.settings import DatabaseSettings


async def test_a_pending_document_is_indexed(
    database: DatabaseSettings, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    content = "# Guide\n\nHow to use the guide."
    document_id = await insert_document(database, content)
    indexer = FakeIndexer()

    async with activities(database, indexer) as work:
        outcome = await ActivityEnvironment().run(work.ingest_document, ingest_request(document_id))

    assert outcome is IngestOutcome.INDEXED
    assert indexer.indexed == [(document_id, content)]
    assert await document_state(database, document_id) == ("indexed", None)
    assert "document indexed" in caplog.text


@pytest.mark.parametrize("status", ["indexed", "failed"])
async def test_a_document_out_of_ingestion_is_skipped(
    database: DatabaseSettings, status: str, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    document_id = await insert_document(database, status=status)
    indexer = FakeIndexer()

    async with activities(database, indexer) as work:
        outcome = await ActivityEnvironment().run(work.ingest_document, ingest_request(document_id))

    assert outcome is IngestOutcome.SKIPPED
    assert indexer.indexed == []
    assert (await document_state(database, document_id))[0] == status
    assert "ingestion skipped: the document left ingestion" in caplog.text


async def test_a_document_retried_while_it_was_processing_stays_pending(
    database: DatabaseSettings,
) -> None:
    """Retry reset the Document during indexing: its own ingestion will index it again."""
    document_id = await insert_document(database)
    indexer = FakeIndexer()

    async def retry_meanwhile() -> None:
        await execute(
            database, "UPDATE documents SET status = 'pending' WHERE id = :id", id=document_id
        )

    indexer.during = retry_meanwhile
    async with activities(database, indexer) as work:
        await ActivityEnvironment().run(work.ingest_document, ingest_request(document_id))

    assert (await document_state(database, document_id))[0] == "pending"


async def test_find_document_completes_for_a_visible_document(
    database: DatabaseSettings,
) -> None:
    document_id = await insert_document(database)

    async with activities(database) as work:
        await ActivityEnvironment().run(work.find_document, str(document_id))


async def test_find_document_raises_while_the_document_is_not_visible(
    database: DatabaseSettings,
) -> None:
    async with activities(database) as work:
        with pytest.raises(ApplicationError) as raised:
            await ActivityEnvironment().run(work.find_document, str(uuid.uuid4()))

    assert raised.value.type == DOCUMENT_NOT_VISIBLE
    assert not raised.value.non_retryable


@pytest.mark.parametrize(("status", "expected"), [("processing", "failed"), ("indexed", "indexed")])
async def test_fail_document_fails_only_a_document_in_ingestion(
    database: DatabaseSettings, status: str, expected: str
) -> None:
    document_id = await insert_document(database, status=status)

    async with activities(database) as work:
        await ActivityEnvironment().run(work.fail_document, str(document_id), "Reason.")

    assert (await document_state(database, document_id))[0] == expected


async def test_expired_pending_uploads_are_purged(database: DatabaseSettings) -> None:
    expired = await insert_pending_upload(database, expires_in=timedelta(minutes=-1))
    valid = await insert_pending_upload(database, expires_in=timedelta(minutes=30))

    async with activities(database) as work:
        deleted = await ActivityEnvironment().run(work.purge_expired_uploads)

    remaining = await execute(database, "SELECT id FROM pending_uploads")
    assert deleted == 1
    assert [row[0] for row in remaining] == [valid]
    assert expired not in [row[0] for row in remaining]
