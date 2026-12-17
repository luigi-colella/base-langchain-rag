"""FM-14: Gemini rejects the content permanently: `failed` with a reason, no retry."""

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

from base_langchain_rag.settings import DatabaseSettings


async def test_a_rejected_document_fails_at_once(database: DatabaseSettings) -> None:
    document_id = await insert_document(database)
    indexer = FakeIndexer()
    indexer.error = RuntimeError("Error embedding content")
    indexer.error.__cause__ = ClientError(
        400, {"error": {"code": 400, "message": "Input too long.", "status": "INVALID_ARGUMENT"}}
    )

    async with (
        activities(database, indexer) as work,
        time_skipping_worker(activity_list(work)) as client,
    ):
        outcome = await run_ingestion(client, ingest_request(document_id))

    assert outcome == "failed"
    assert indexer.calls == 1
    assert await document_state(database, document_id) == (
        "failed",
        "The embedding service refused this document: Input too long.",
    )
