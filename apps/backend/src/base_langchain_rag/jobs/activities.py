"""The activities: the work of the jobs, run by the worker (docs/architecture.md#jobs).

Each activity is one try; Temporal retries it with the policy its workflow gives
(`base_langchain_rag.jobs.workflows`). Activities are idempotent: a try may run again after a
crash, and indexing again writes nothing new (docs/architecture.md#ingestion).
"""

import asyncio
import logging
import uuid
from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from temporalio import activity
from temporalio.exceptions import ApplicationError

from base_langchain_rag.db.models import Document, DocumentStatus, PendingUpload
from base_langchain_rag.ingestion.failures import permanent_failure_reason

PERMANENT_FAILURE = "PermanentIngestionFailure"
"""Error type of an ingestion that retrying cannot fix; its message is the failure reason."""

DOCUMENT_NOT_VISIBLE = "DocumentNotVisible"
"""Error type raised while the api's transaction that created a Document is not visible yet."""

_IN_INGESTION = (DocumentStatus.PENDING, DocumentStatus.PROCESSING)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class IngestRequest:
    """Index one Document, trying at most `max_attempts` times for `timeout_seconds` each."""

    document_id: str
    max_attempts: int
    timeout_seconds: float


class IngestOutcome(StrEnum):
    """How an ingestion try ended without an error."""

    INDEXED = "indexed"
    SKIPPED = "skipped"


class DocumentIndexer(Protocol):
    """Splits, embeds and stores a Document's Chunks, idempotently."""

    async def index(self, document_id: uuid.UUID, content: str) -> object:
        """Index the Document's text."""
        ...


class Activities:
    """The activities, sharing the worker's database sessions and indexer."""

    def __init__(
        self, sessions: async_sessionmaker[AsyncSession], indexer: DocumentIndexer
    ) -> None:
        """Work on the database behind `sessions`, indexing with `indexer`."""
        self._sessions = sessions
        self._indexer = indexer

    @activity.defn(name="find_document")
    async def find_document(self, document_id: str) -> None:
        """Complete once the Document is visible; raise while it is not (FM-17, FM-18)."""
        async with self._sessions() as session:
            found = await session.scalar(
                select(Document.id).where(Document.id == uuid.UUID(document_id))
            )
        if found is None:
            message = f"document {document_id} is not visible"
            raise ApplicationError(message, type=DOCUMENT_NOT_VISIBLE)

    @activity.defn(name="ingest_document")
    async def ingest_document(self, request: IngestRequest) -> IngestOutcome:
        """Index a Document in ingestion; skip one that left ingestion.

        Raise a non-retryable `ApplicationError` when retrying cannot help (FM-14) and let any
        other error through, for Temporal to retry (FM-13).
        """
        log = {"document_id": request.document_id, "attempt": activity.info().attempt}
        key = uuid.UUID(request.document_id)
        content = await self._start(key)
        if content is None:
            logger.info("ingestion skipped: the document left ingestion", extra=log)
            return IngestOutcome.SKIPPED
        try:
            async with asyncio.timeout(request.timeout_seconds):
                result = await self._indexer.index(key, content)
        except Exception as error:
            logger.warning("ingestion failed", exc_info=True, extra=log)
            reason = permanent_failure_reason(error)
            if reason is not None:
                raise ApplicationError(
                    reason, type=PERMANENT_FAILURE, non_retryable=True
                ) from error
            raise
        await self._set_status(key, DocumentStatus.INDEXED, (DocumentStatus.PROCESSING,))
        logger.info("document indexed", extra={**log, "result": result})
        return IngestOutcome.INDEXED

    @activity.defn(name="fail_document")
    async def fail_document(self, document_id: str, reason: str) -> None:
        """Mark a Document still in ingestion `failed` with `reason`."""
        logger.warning("document failed: %s", reason, extra={"document_id": document_id})
        await self._set_status(uuid.UUID(document_id), DocumentStatus.FAILED, _IN_INGESTION, reason)

    @activity.defn(name="purge_expired_uploads")
    async def purge_expired_uploads(self) -> int:
        """Delete expired Pending Uploads; return how many."""
        async with self._sessions.begin() as session:
            deleted = await session.scalars(
                delete(PendingUpload)
                .where(PendingUpload.expires_at <= func.now())
                .returning(PendingUpload.id)
            )
            count = len(deleted.all())
        logger.info("expired pending uploads deleted", extra={"count": count})
        return count

    async def _start(self, document_id: uuid.UUID) -> str | None:
        """Mark the Document `processing` and return its text; `None` if it is not in ingestion."""
        async with self._sessions.begin() as session:
            return await session.scalar(
                update(Document)
                .where(Document.id == document_id, Document.status.in_(_IN_INGESTION))
                .values(status=DocumentStatus.PROCESSING, status_changed_at=func.now())
                .returning(Document.content)
            )

    async def _set_status(
        self,
        document_id: uuid.UUID,
        status: DocumentStatus,
        expected: tuple[DocumentStatus, ...],
        failure_reason: str | None = None,
    ) -> None:
        async with self._sessions.begin() as session:
            await session.execute(
                update(Document)
                .where(Document.id == document_id, Document.status.in_(expected))
                .values(status=status, failure_reason=failure_reason, status_changed_at=func.now())
            )
