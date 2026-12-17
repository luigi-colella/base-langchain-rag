"""In-memory fakes and helpers for tests of the Library, the api and the worker."""

import asyncio
import uuid
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from conftest import serve
from fastapi import FastAPI
from langchain_core.embeddings import DeterministicFakeEmbedding
from langchain_core.language_models import BaseChatModel, GenericFakeChatModel
from pydantic import SecretStr
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from temporalio.client import Client
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from base_langchain_rag.api.app import create_app
from base_langchain_rag.db.models import EMBEDDING_DIMENSIONS
from base_langchain_rag.jobs.activities import Activities, DocumentIndexer, IngestRequest
from base_langchain_rag.jobs.publisher import PublishError
from base_langchain_rag.jobs.workflows import (
    TASK_QUEUE,
    IngestDocument,
    PurgeExpiredUploads,
    ingest_workflow_id,
)
from base_langchain_rag.settings import ApiSettings, DatabaseSettings


class FakePublisher:
    """Records ingest jobs; can refuse them, or run a hook before confirming them."""

    def __init__(self) -> None:
        """Start accepting jobs, with no hook."""
        self.published: list[uuid.UUID] = []
        self.refuse = False
        self.before_confirm: Callable[[], Awaitable[None]] | None = None

    async def publish_ingest(self, document_id: uuid.UUID) -> None:
        """Run the hook, then refuse the job or record it."""
        if self.before_confirm is not None:
            await self.before_confirm()
        if self.refuse:
            message = "temporal did not record the ingestion"
            raise PublishError(message)
        self.published.append(document_id)


class FakeClock:
    """A clock that moves only when told to."""

    def __init__(self) -> None:
        """Start at the current time."""
        self.now = datetime.now(UTC)

    def __call__(self) -> datetime:
        """Tell the time."""
        return self.now

    def advance(self, delta: timedelta) -> None:
        """Move the time forward."""
        self.now += delta


def api_settings(database: DatabaseSettings, **overrides: Any) -> ApiSettings:  # noqa: ANN401 - any setting
    settings: dict[str, Any] = {
        "google_api_key": SecretStr("unused"),
        **overrides,
    }
    return ApiSettings(**database.model_dump(), **settings)


def api_app(
    database: DatabaseSettings,
    *,
    publisher: "FakePublisher | None" = None,
    clock: "FakeClock | None" = None,
    chat_model: BaseChatModel | None = None,
    **settings: Any,  # noqa: ANN401 - any setting
) -> FastAPI:
    """Build the api on the database, with fakes for Temporal, the clock and the AI models."""
    return create_app(
        api_settings(database, **settings),
        publisher=publisher if publisher is not None else FakePublisher(),
        clock=clock if clock is not None else FakeClock(),
        chat_model=chat_model
        if chat_model is not None
        else GenericFakeChatModel(messages=iter([])),
        embeddings=DeterministicFakeEmbedding(size=EMBEDDING_DIMENSIONS),
    )


@asynccontextmanager
async def library_api(
    database: DatabaseSettings,
    *,
    publisher: FakePublisher | None = None,
    clock: FakeClock | None = None,
    chat_model: BaseChatModel | None = None,
    **settings: Any,  # noqa: ANN401 - any setting
) -> AsyncGenerator[httpx.AsyncClient]:
    """Serve the api on the database, with a fake publisher and clock."""
    app = api_app(database, publisher=publisher, clock=clock, chat_model=chat_model, **settings)
    async with serve(app) as client:
        yield client


async def upload(
    client: httpx.AsyncClient,
    file_name: str,
    content: bytes | str,
    *,
    keep_both: bool = False,
) -> httpx.Response:
    data = content.encode() if isinstance(content, str) else content
    return await client.post(
        "/api/documents",
        files={"file": (file_name, data, "text/markdown")},
        data={"keep_both": "true"} if keep_both else {},
    )


async def replace(
    client: httpx.AsyncClient, document_id: str, file_name: str, content: str
) -> httpx.Response:
    return await client.post(
        f"/api/documents/{document_id}/replace",
        files={"file": (file_name, content.encode(), "text/markdown")},
    )


async def execute(database: DatabaseSettings, sql: str, **parameters: Any) -> list[Any]:  # noqa: ANN401 - any SQL parameter
    """Run one SQL statement in its own transaction; return the rows it returns."""
    engine = create_async_engine(database.database_url)
    try:
        async with engine.begin() as connection:
            result = await connection.execute(text(sql), parameters)
            return list(result.all()) if result.returns_rows else []
    finally:
        await engine.dispose()


async def add_derived_rows(database: DatabaseSettings, document_id: str) -> uuid.UUID:
    """Give a Document a Chunk, a record-manager entry and an Answer citing it.

    Returns the id of the Citation.
    """
    chunk_id, conversation_id, message_id, citation_id = (uuid.uuid4() for _ in range(4))
    await execute(
        database,
        "INSERT INTO chunks (langchain_id, content, embedding, content_tsv, document_id) "
        "VALUES (:chunk, 'text', array_fill(0.1, ARRAY[768])::vector, to_tsvector('text'), "
        ":document)",
        chunk=chunk_id,
        document=uuid.UUID(document_id),
    )
    await execute(
        database,
        "INSERT INTO upsertion_record (uuid, key, namespace, group_id, updated_at) "
        "VALUES (:uuid, 'key', 'chunks', :document, 0)",
        uuid=str(uuid.uuid4()),
        document=document_id,
    )
    await execute(
        database,
        "INSERT INTO conversations (id, title) VALUES (:conversation, 'Conversation')",
        conversation=conversation_id,
    )
    await execute(
        database,
        "INSERT INTO messages (id, conversation_id, kind, content, answer_status) "
        "VALUES (:message, :conversation, 'answer', 'An answer [1]', 'supported')",
        message=message_id,
        conversation=conversation_id,
    )
    await execute(
        database,
        "INSERT INTO citations (id, message_id, marker, document_id, chunk_id, excerpt, "
        "heading_path) VALUES (:citation, :message, 1, :document, :chunk, 'excerpt', 'Heading')",
        citation=citation_id,
        message=message_id,
        document=uuid.UUID(document_id),
        chunk=chunk_id,
    )
    return citation_id


class FakeIndexer:
    """Records the Documents it indexes; can fail, take its time, or run a hook meanwhile."""

    def __init__(self) -> None:
        """Start indexing instantly and successfully."""
        self.indexed: list[tuple[uuid.UUID, str]] = []
        self.calls = 0
        self.error: Exception | None = None
        self.duration_seconds = 0.0
        self.during: Callable[[], Awaitable[None]] | None = None

    async def index(self, document_id: uuid.UUID, content: str) -> dict[str, int]:
        """Record the Document, after the configured duration, or raise the configured error."""
        self.calls += 1
        await asyncio.sleep(self.duration_seconds)
        if self.during is not None:
            await self.during()
        if self.error is not None:
            raise self.error
        self.indexed.append((document_id, content))
        return {"num_added": 1}


async def insert_document(
    database: DatabaseSettings,
    content: str = "# Guide\n\nHow to use the guide.",
    *,
    status: str = "pending",
    document_id: uuid.UUID | None = None,
) -> uuid.UUID:
    """Insert a Document directly, as the api commits it; return its id."""
    document_id = document_id if document_id is not None else uuid.uuid4()
    await execute(
        database,
        "INSERT INTO documents (id, file_name, title, content, size_bytes, fingerprint, "
        "fingerprint_version, status, failure_reason) VALUES (:id, 'guide.md', 'Guide', "
        ":content, 100, :fingerprint, 1, :status, :reason)",
        id=document_id,
        content=content,
        fingerprint=uuid.uuid4().hex * 2,
        status=status,
        reason="Earlier failure." if status == "failed" else None,
    )
    return document_id


async def document_state(database: DatabaseSettings, document_id: uuid.UUID) -> tuple[Any, ...]:
    """Return the Document's status and failure reason."""
    (row,) = await execute(
        database, "SELECT status, failure_reason FROM documents WHERE id = :id", id=document_id
    )
    return tuple(row)


@asynccontextmanager
async def activities(
    database: DatabaseSettings, indexer: DocumentIndexer | None = None
) -> AsyncGenerator[Activities]:
    """Yield the activities on the database, with a fake indexer by default."""
    engine = create_async_engine(database.database_url)
    try:
        yield Activities(
            async_sessionmaker(engine, expire_on_commit=False),
            indexer if indexer is not None else FakeIndexer(),
        )
    finally:
        await engine.dispose()


def ingest_request(
    document_id: uuid.UUID, *, max_attempts: int = 3, timeout_seconds: float = 5
) -> IngestRequest:
    """Ask to index the Document."""
    return IngestRequest(
        document_id=str(document_id), max_attempts=max_attempts, timeout_seconds=timeout_seconds
    )


async def unsupported_markdown_message(database: DatabaseSettings, content: str) -> str:
    """Upload `content`, check it is refused as unsupported Markdown and nothing is kept.

    Return the message shown to the user.
    """
    async with library_api(database) as client:
        response = await upload(client, "notes.md", content)
        documents = await client.get("/api/documents")
    pending_uploads = await execute(database, "SELECT count(*) FROM pending_uploads")
    assert response.status_code == 422
    assert response.json()["code"] == "unsupported_markdown"
    assert documents.json() == []
    assert pending_uploads == [(0,)]
    return response.json()["message"]


async def insert_pending_upload(database: DatabaseSettings, *, expires_in: timedelta) -> uuid.UUID:
    """Insert a Pending Upload that expires `expires_in` from now (negative: expired)."""
    upload_id = uuid.uuid4()
    await execute(
        database,
        "INSERT INTO pending_uploads (id, file_name, content, size_bytes, expires_at) "
        "VALUES (:id, 'guide.md', '# Guide', 7, now() + :expires_in)",
        id=upload_id,
        expires_in=expires_in,
    )
    return upload_id


async def make_stuck(database: DatabaseSettings, document_id: uuid.UUID) -> None:
    """Make the Document look in ingestion for an hour."""
    await execute(
        database,
        "UPDATE documents SET status_changed_at = now() - interval '1 hour' WHERE id = :id",
        id=document_id,
    )


def activity_list(work: Activities) -> list[Callable[..., Awaitable[Any]]]:
    """Every activity of `work`, as the worker registers them."""
    return [
        work.find_document,
        work.ingest_document,
        work.fail_document,
        work.purge_expired_uploads,
    ]


@asynccontextmanager
async def time_skipping_worker(
    registered: list[Callable[..., Awaitable[Any]]],
) -> AsyncGenerator[Client]:
    """Run the workflows and `registered` activities on Temporal's time-skipping test server.

    Timers and retry backoffs pass at once, so a test of minutes of retries takes a second.
    """
    async with (
        await WorkflowEnvironment.start_time_skipping() as environment,
        Worker(
            environment.client,
            task_queue=TASK_QUEUE,
            workflows=[IngestDocument, PurgeExpiredUploads],
            activities=registered,
        ),
    ):
        yield environment.client


async def run_ingestion(client: Client, request: IngestRequest) -> str:
    """Run one Document's ingestion to its end; return its outcome."""
    return await client.execute_workflow(
        IngestDocument.run,
        request,
        id=ingest_workflow_id(request.document_id),
        task_queue=TASK_QUEUE,
    )
