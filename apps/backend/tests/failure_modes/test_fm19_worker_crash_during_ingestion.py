"""FM-19: the worker crashes during ingestion.

Temporal gives the try that never completed to the next worker once its timeout passes, and
indexing the Document again writes nothing new: re-indexing is idempotent.
"""

from fakes import (
    FakeIndexer,
    activities,
    activity_list,
    document_state,
    execute,
    ingest_request,
    insert_document,
    run_ingestion,
    time_skipping_worker,
)
from langchain_core.embeddings import DeterministicFakeEmbedding
from sqlalchemy.ext.asyncio import create_async_engine

from base_langchain_rag.db.models import EMBEDDING_DIMENSIONS
from base_langchain_rag.ingestion.indexer import Indexer
from base_langchain_rag.settings import DatabaseSettings

GUIDE = "# Guide\n\nFirst part.\n\n## More\n\nSecond part."


async def test_a_try_that_never_completes_is_retried(database: DatabaseSettings) -> None:
    document_id = await insert_document(database)
    indexer = FakeIndexer()

    async def hang_the_first_try() -> None:
        if indexer.calls == 1:  # the worker dies: the try never reports back
            indexer.duration_seconds = 0
            raise TimeoutError

    indexer.during = hang_the_first_try
    async with (
        activities(database, indexer) as work,
        time_skipping_worker(activity_list(work)) as client,
    ):
        outcome = await run_ingestion(client, ingest_request(document_id, timeout_seconds=0.5))

    assert outcome == "indexed"
    assert indexer.calls == 2


async def test_indexing_again_writes_nothing_new(database: DatabaseSettings) -> None:
    document_id = await insert_document(database, GUIDE)
    engine = create_async_engine(database.database_url)
    try:
        indexer = await Indexer.create(
            engine, DeterministicFakeEmbedding(size=EMBEDDING_DIMENSIONS)
        )
        async with (
            activities(database, indexer) as work,
            time_skipping_worker(activity_list(work)) as client,
        ):
            await run_ingestion(client, ingest_request(document_id))
            chunks = await execute(database, "SELECT langchain_id FROM chunks ORDER BY 1")
            # The crash came after indexing, before the status was saved.
            await execute(
                database,
                "UPDATE documents SET status = 'processing' WHERE id = :id",
                id=document_id,
            )
            await run_ingestion(client, ingest_request(document_id))
    finally:
        await engine.dispose()

    assert len(chunks) == 2
    assert await execute(database, "SELECT langchain_id FROM chunks ORDER BY 1") == chunks
    assert await document_state(database, document_id) == ("indexed", None)
