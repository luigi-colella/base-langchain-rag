r"""FM-45: a split that would lose or change text is refused, at upload and at ingestion.

No rule foresees every way the splitter can rewrite Markdown, so the Chunks are compared with
the text. Here Docling drops the escape of `1\.`, so the Chunk reads as a list item and the
number is no longer text.
"""

from fakes import (
    FakeJobPublisher,
    document_state,
    execute,
    ingest_body,
    ingest_handler,
    insert_document,
    unsupported_markdown_message,
)
from langchain_core.embeddings import DeterministicFakeEmbedding
from sqlalchemy.ext.asyncio import create_async_engine

from base_langchain_rag.db.models import EMBEDDING_DIMENSIONS
from base_langchain_rag.ingestion.indexer import Indexer
from base_langchain_rag.settings import DatabaseSettings

CONTENT = "# Notes\n\nSome text.\n\n1\\. Not a list item.\n"


async def test_the_upload_is_rejected_naming_the_line(database: DatabaseSettings) -> None:
    message = await unsupported_markdown_message(database, CONTENT)

    assert "text that the splitter cannot read correctly (line 5)" in message


async def test_a_stored_document_fails_at_ingestion_without_retry(
    database: DatabaseSettings,
) -> None:
    # Stored before the rule existed, or by a version of the splitter that read it otherwise.
    document_id = await insert_document(database, CONTENT)
    engine = create_async_engine(database.database_url)
    publisher = FakeJobPublisher()
    try:
        indexer = await Indexer.create(
            engine, DeterministicFakeEmbedding(size=EMBEDDING_DIMENSIONS)
        )
        async with ingest_handler(database, indexer=indexer, publisher=publisher) as handle:
            await handle(ingest_body(document_id))
    finally:
        await engine.dispose()

    assert publisher.published == []
    reason = (
        "This document contains Markdown that is not supported yet: text that the splitter "
        "cannot read correctly (line 5). Delete it, change these parts of the file and upload "
        "it again."
    )
    assert await document_state(database, document_id) == ("failed", reason, 1)
    assert await execute(database, "SELECT count(*) FROM chunks") == [(0,)]
