"""The port through which the api starts ingestion (docs/architecture.md#jobs).

The api starts a Document's ingestion inside the database transaction that creates or resets the
Document, after the row is written and before the commit: if starting fails, the transaction
rolls back.
"""

import uuid
from typing import Protocol


class PublishError(Exception):
    """Temporal did not accept the ingestion."""


class IngestPublisher(Protocol):
    """Starts a Document's ingestion and returns once Temporal has recorded it."""

    async def publish_ingest(self, document_id: uuid.UUID) -> None:
        """Ask the worker to index the Document; raise `PublishError` if it is not recorded."""
        ...
