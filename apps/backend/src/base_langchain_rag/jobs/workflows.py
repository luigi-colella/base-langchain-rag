"""The workflows: what each job does, and how its steps are retried (docs/architecture.md#jobs).

Workflow code is deterministic: it only orders activities, timers and retries, and Temporal
replays it after a crash. Every effect is in an activity (`base_langchain_rag.jobs.activities`).
"""

from dataclasses import replace
from datetime import timedelta

from temporalio import workflow
from temporalio.common import RetryPolicy
from temporalio.exceptions import ActivityError, ApplicationError

with workflow.unsafe.imports_passed_through():
    from base_langchain_rag.ingestion.failures import EXHAUSTED_REASON
    from base_langchain_rag.jobs.activities import (
        PERMANENT_FAILURE,
        Activities,
        IngestOutcome,
        IngestRequest,
    )

TASK_QUEUE = "base-langchain-rag"
"""The task queue of every workflow and activity: one worker service runs them all."""

LOOKUP_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=2),
    backoff_coefficient=2,
    maximum_attempts=4,
)
"""Looks for a Document that is not visible yet after 2, 4 and 8 seconds (FM-18)."""

DATABASE_TIMEOUT = timedelta(seconds=30)
"""Time an activity that only queries the database may take."""

INGEST_BACKOFF = RetryPolicy(
    initial_interval=timedelta(seconds=10),
    backoff_coefficient=2,
    maximum_interval=timedelta(minutes=10),
    non_retryable_error_types=[PERMANENT_FAILURE],
)
"""Exponential backoff between ingestion tries (FM-13); `maximum_attempts` comes per Document."""

TIMEOUT_MARGIN = timedelta(seconds=30)
"""Time an ingestion try gets beyond its indexing timeout, to record its outcome."""


def ingest_workflow_id(document_id: str) -> str:
    """Return the id of a Document's ingestion: one runs at a time per Document."""
    return f"ingest-{document_id}"


@workflow.defn(name="IngestDocument")
class IngestDocument:
    """Index a Document, then mark it `indexed`, or `failed` with a reason."""

    @workflow.run
    async def run(self, request: IngestRequest) -> str:
        """Return what happened: `indexed`, `skipped`, `failed` or `discarded`."""
        try:
            await workflow.execute_activity_method(
                Activities.find_document,
                request.document_id,
                start_to_close_timeout=DATABASE_TIMEOUT,
                retry_policy=LOOKUP_RETRY,
            )
        except ActivityError:
            workflow.logger.warning("ingestion discarded: the document does not exist")
            return "discarded"
        try:
            outcome: IngestOutcome = await workflow.execute_activity_method(
                Activities.ingest_document,
                request,
                start_to_close_timeout=timedelta(seconds=request.timeout_seconds) + TIMEOUT_MARGIN,
                retry_policy=replace(INGEST_BACKOFF, maximum_attempts=request.max_attempts),
            )
        except ActivityError as error:
            cause = error.cause
            if isinstance(cause, ApplicationError) and cause.type == PERMANENT_FAILURE:
                reason = cause.message
            else:
                reason = EXHAUSTED_REASON
            # Retried until the database answers: a failure is always recorded (FM-15).
            await workflow.execute_activity_method(
                Activities.fail_document,
                args=[request.document_id, reason],
                start_to_close_timeout=DATABASE_TIMEOUT,
            )
            return "failed"
        return outcome.value


@workflow.defn(name="PurgeExpiredUploads")
class PurgeExpiredUploads:
    """Delete expired Pending Uploads: started by the `purge-expired-uploads` schedule."""

    @workflow.run
    async def run(self) -> int:
        """Return how many Pending Uploads were deleted."""
        return await workflow.execute_activity_method(
            Activities.purge_expired_uploads,
            start_to_close_timeout=DATABASE_TIMEOUT,
        )
