"""The workflows order the activities and retry them (docs/architecture.md#jobs).

The activities are replaced by fakes with the same names, on the time-skipping test server.
"""

import uuid
from datetime import timedelta

from fakes import ingest_request, run_ingestion, time_skipping_worker
from temporalio import activity
from temporalio.exceptions import ApplicationError

from base_langchain_rag.jobs.activities import PERMANENT_FAILURE, IngestOutcome, IngestRequest
from base_langchain_rag.jobs.workflows import TASK_QUEUE, PurgeExpiredUploads


class FakeActivities:
    """Activities that record their calls; ingestion ends as `outcome` or raises `error`."""

    def __init__(
        self, outcome: IngestOutcome = IngestOutcome.INDEXED, error: Exception | None = None
    ) -> None:
        """Index successfully unless told otherwise."""
        self.outcome = outcome
        self.error = error
        self.ingest_tries = 0
        self.failed: list[tuple[str, str]] = []

    @activity.defn(name="find_document")
    async def find_document(self, _document_id: str) -> None:
        """Find every Document at once."""

    @activity.defn(name="ingest_document")
    async def ingest_document(self, _request: IngestRequest) -> IngestOutcome:
        """Count the try; end as configured."""
        self.ingest_tries += 1
        if self.error is not None:
            raise self.error
        return self.outcome

    @activity.defn(name="fail_document")
    async def fail_document(self, document_id: str, reason: str) -> None:
        """Record the failure."""
        self.failed.append((document_id, reason))

    @activity.defn(name="purge_expired_uploads")
    async def purge_expired_uploads(self) -> int:
        """Purge nothing."""
        return 0

    @property
    def registered(self) -> list[object]:
        """The activities to register on the worker."""
        return [
            self.find_document,
            self.ingest_document,
            self.fail_document,
            self.purge_expired_uploads,
        ]


async def test_an_indexed_document_ends_the_workflow() -> None:
    fake = FakeActivities()

    async with time_skipping_worker(fake.registered) as client:  # pyright: ignore[reportArgumentType] - activities
        outcome = await run_ingestion(client, ingest_request(uuid.uuid4()))

    assert outcome == "indexed"
    assert fake.ingest_tries == 1
    assert fake.failed == []


async def test_a_skipped_document_is_not_failed() -> None:
    fake = FakeActivities(outcome=IngestOutcome.SKIPPED)

    async with time_skipping_worker(fake.registered) as client:  # pyright: ignore[reportArgumentType] - activities
        outcome = await run_ingestion(client, ingest_request(uuid.uuid4()))

    assert outcome == "skipped"
    assert fake.failed == []


async def test_the_purge_workflow_runs_its_activity() -> None:
    fake = FakeActivities()

    async with time_skipping_worker(fake.registered) as client:  # pyright: ignore[reportArgumentType] - activities
        deleted = await client.execute_workflow(
            PurgeExpiredUploads.run,
            id=f"purge-{uuid.uuid4()}",
            task_queue=TASK_QUEUE,
            execution_timeout=timedelta(minutes=1),
        )

    assert deleted == 0


async def test_a_permanent_failure_gives_its_own_reason() -> None:
    fake = FakeActivities(
        error=ApplicationError("Refused.", type=PERMANENT_FAILURE, non_retryable=True)
    )
    document_id = uuid.uuid4()

    async with time_skipping_worker(fake.registered) as client:  # pyright: ignore[reportArgumentType] - activities
        outcome = await run_ingestion(client, ingest_request(document_id))

    assert outcome == "failed"
    assert fake.ingest_tries == 1
    assert fake.failed == [(str(document_id), "Refused.")]
