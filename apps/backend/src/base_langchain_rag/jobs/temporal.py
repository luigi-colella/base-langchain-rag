"""The connection to Temporal: starting ingestion, readiness, and setting up the namespace.

See docs/architecture.md#jobs.
"""

import asyncio
import logging
import uuid
from datetime import timedelta

from google.protobuf.duration_pb2 import Duration
from temporalio.api.enums.v1 import TaskQueueType
from temporalio.api.taskqueue.v1 import TaskQueue
from temporalio.api.workflowservice.v1 import (
    DescribeNamespaceRequest,
    DescribeTaskQueueRequest,
    RegisterNamespaceRequest,
)
from temporalio.client import (
    Client,
    Schedule,
    ScheduleActionStartWorkflow,
    ScheduleAlreadyRunningError,
    ScheduleIntervalSpec,
    ScheduleOverlapPolicy,
    SchedulePolicy,
    ScheduleSpec,
    ScheduleUpdate,
    ScheduleUpdateInput,
)
from temporalio.common import WorkflowIDConflictPolicy
from temporalio.service import RPCError, RPCStatusCode

from base_langchain_rag.jobs.activities import IngestRequest
from base_langchain_rag.jobs.publisher import PublishError
from base_langchain_rag.jobs.workflows import (
    TASK_QUEUE,
    IngestDocument,
    PurgeExpiredUploads,
    ingest_workflow_id,
)
from base_langchain_rag.settings import IngestSettings, TemporalSettings

PURGE_SCHEDULE_ID = "purge-expired-uploads"
"""The schedule that starts `PurgeExpiredUploads` (docs/architecture.md#jobs)."""

NAMESPACE_RETENTION = timedelta(days=7)
"""How long Temporal keeps the history of a closed workflow."""

NAMESPACE_WAIT = timedelta(seconds=1)
"""Pause between looks for a namespace that was just registered."""

NAMESPACE_LOOKS = 60
"""Looks for a registered namespace before giving up."""

logger = logging.getLogger(__name__)


class WorkerNotPollingError(Exception):
    """No worker polls the task queue."""


class Temporal:
    """One lazily opened client: the api starts before Temporal can answer."""

    def __init__(self, settings: TemporalSettings) -> None:
        """Connect to `settings.temporal_address` on first use."""
        self._settings = settings
        self._client: Client | None = None
        self._lock = asyncio.Lock()

    @property
    def timeout(self) -> timedelta:
        """Time a call to Temporal may take."""
        return self._settings.temporal_timeout

    async def client(self) -> Client:
        """Return the client, connecting first if needed; raise if Temporal cannot be reached."""
        async with self._lock:
            if self._client is None:
                self._client = await Client.connect(
                    self._settings.temporal_address,
                    namespace=self._settings.temporal_namespace,
                )
            return self._client

    async def check(self) -> None:
        """Readiness check: the Temporal server answers its health check."""
        client = await self.client()
        await client.service_client.check_health(timeout=self.timeout)

    async def check_worker(self) -> None:
        """Readiness check: a worker polls the task queue for workflows and for activities."""
        client = await self.client()
        for task_queue_type in (
            TaskQueueType.TASK_QUEUE_TYPE_WORKFLOW,
            TaskQueueType.TASK_QUEUE_TYPE_ACTIVITY,
        ):
            response = await client.workflow_service.describe_task_queue(
                DescribeTaskQueueRequest(
                    namespace=self._settings.temporal_namespace,
                    task_queue=TaskQueue(name=TASK_QUEUE),
                    task_queue_type=task_queue_type,
                ),
                timeout=self.timeout,
            )
            if not response.pollers:
                message = f"no worker polls {TASK_QUEUE} ({TaskQueueType.Name(task_queue_type)})"
                raise WorkerNotPollingError(message)


class TemporalIngestPublisher:
    """Starts `IngestDocument` workflows, replacing any running one of the same Document."""

    def __init__(self, temporal: Temporal, settings: IngestSettings) -> None:
        """Start workflows through `temporal` with the ingestion limits of `settings`."""
        self._temporal = temporal
        self._settings = settings

    async def publish_ingest(self, document_id: uuid.UUID) -> None:
        """Start the Document's ingestion; raise `PublishError` if Temporal does not record it."""
        request = IngestRequest(
            document_id=str(document_id),
            max_attempts=self._settings.ingest_max_attempts,
            timeout_seconds=self._settings.ingest_timeout_seconds,
        )
        try:
            client = await self._temporal.client()
            await client.start_workflow(
                IngestDocument.run,
                request,
                id=ingest_workflow_id(request.document_id),
                task_queue=TASK_QUEUE,
                id_conflict_policy=WorkflowIDConflictPolicy.TERMINATE_EXISTING,
                rpc_timeout=self._temporal.timeout,
            )
        except Exception as error:  # an unreachable server, a timeout or a refusal
            message = f"ingestion of {document_id} not started"
            raise PublishError(message) from error


async def set_up(client: Client, namespace: str, purge_interval: timedelta) -> None:
    """Register `namespace` and create or update the purge schedule; safe to run again."""
    await register_namespace(client, namespace)
    client = Client(client.service_client, namespace=namespace)
    schedule = Schedule(
        action=ScheduleActionStartWorkflow(
            PurgeExpiredUploads.run, id=PURGE_SCHEDULE_ID, task_queue=TASK_QUEUE
        ),
        spec=ScheduleSpec(intervals=[ScheduleIntervalSpec(every=purge_interval)]),
        policy=SchedulePolicy(overlap=ScheduleOverlapPolicy.SKIP, catchup_window=purge_interval),
    )
    try:
        await client.create_schedule(PURGE_SCHEDULE_ID, schedule)
    except ScheduleAlreadyRunningError:

        def replace(_input: ScheduleUpdateInput) -> ScheduleUpdate:
            return ScheduleUpdate(schedule=schedule)

        await client.get_schedule_handle(PURGE_SCHEDULE_ID).update(replace)
    logger.info("temporal set up", extra={"namespace": namespace})


async def register_namespace(client: Client, namespace: str) -> None:
    """Register the namespace unless it exists, then wait until the server serves it."""
    try:
        await client.workflow_service.register_namespace(
            RegisterNamespaceRequest(
                namespace=namespace,
                workflow_execution_retention_period=Duration(
                    seconds=int(NAMESPACE_RETENTION.total_seconds())
                ),
            )
        )
    except RPCError as error:
        if error.status != RPCStatusCode.ALREADY_EXISTS:
            raise
    for _look in range(NAMESPACE_LOOKS):
        try:
            await client.workflow_service.describe_namespace(
                DescribeNamespaceRequest(namespace=namespace)
            )
        except RPCError as error:
            if error.status != RPCStatusCode.NOT_FOUND:
                raise
            await asyncio.sleep(NAMESPACE_WAIT.total_seconds())
        else:
            return
    message = f"namespace {namespace} not served after registration"
    raise TimeoutError(message)
