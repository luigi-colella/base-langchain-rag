"""Starting ingestion, readiness and set-up against a real Temporal server.

See docs/architecture.md#jobs.
"""

import asyncio
import uuid
from datetime import timedelta
from typing import cast

import pytest
from fakes import FakeIndexer, activities, activity_list
from temporalio.api.enums.v1 import WorkflowExecutionStatus
from temporalio.client import Client, ScheduleIntervalSpec
from temporalio.service import RPCError, RPCStatusCode
from temporalio.worker import Worker

from base_langchain_rag.jobs import temporal as temporal_module
from base_langchain_rag.jobs.publisher import PublishError
from base_langchain_rag.jobs.temporal import (
    PURGE_SCHEDULE_ID,
    Temporal,
    TemporalIngestPublisher,
    WorkerNotPollingError,
    register_namespace,
    set_up,
)
from base_langchain_rag.jobs.workflows import (
    TASK_QUEUE,
    IngestDocument,
    PurgeExpiredUploads,
    ingest_workflow_id,
)
from base_langchain_rag.settings import DatabaseSettings, IngestSettings, TemporalSettings

INGEST = IngestSettings(ingest_max_attempts=2, ingest_timeout_seconds=5)


async def _client(settings: TemporalSettings) -> Client:
    return await Client.connect(settings.temporal_address, namespace=settings.temporal_namespace)


async def test_publishing_starts_the_documents_ingestion(temporal: TemporalSettings) -> None:
    document_id = uuid.uuid4()

    await TemporalIngestPublisher(Temporal(temporal), INGEST).publish_ingest(document_id)

    client = await _client(temporal)
    description = await client.get_workflow_handle(ingest_workflow_id(str(document_id))).describe()
    assert description.workflow_type == "IngestDocument"
    assert description.task_queue == TASK_QUEUE


async def test_publishing_again_replaces_a_running_ingestion(temporal: TemporalSettings) -> None:
    """A Retry of a stuck Document ends the ingestion that is still waiting."""
    document_id = uuid.uuid4()
    publisher = TemporalIngestPublisher(Temporal(temporal), INGEST)

    await publisher.publish_ingest(document_id)
    client = await _client(temporal)
    first = await client.get_workflow_handle(ingest_workflow_id(str(document_id))).describe()
    await publisher.publish_ingest(document_id)

    old = await client.get_workflow_handle(
        ingest_workflow_id(str(document_id)), run_id=first.run_id
    ).describe()
    assert old.raw_description.workflow_execution_info.status == (
        WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_TERMINATED
    )


async def test_publishing_fails_when_temporal_is_unreachable() -> None:
    unreachable = Temporal(TemporalSettings(temporal_address="127.0.0.1:1"))

    with pytest.raises(PublishError):
        await TemporalIngestPublisher(unreachable, INGEST).publish_ingest(uuid.uuid4())


async def test_the_worker_check_fails_until_a_worker_polls(
    temporal: TemporalSettings, database: DatabaseSettings
) -> None:
    connection = Temporal(temporal)
    await connection.check()
    with pytest.raises(WorkerNotPollingError):
        await connection.check_worker()

    async with (
        activities(database, FakeIndexer()) as work,
        Worker(
            await connection.client(),
            task_queue=TASK_QUEUE,
            workflows=[IngestDocument, PurgeExpiredUploads],
            activities=activity_list(work),
        ),
    ):
        async with asyncio.timeout(20):
            while True:
                try:
                    await connection.check_worker()
                except WorkerNotPollingError:
                    await asyncio.sleep(0.2)
                else:
                    break


async def test_set_up_writes_the_purge_schedule_and_can_run_again(temporal_server: str) -> None:
    namespace = f"test-{uuid.uuid4().hex}"
    client = await Client.connect(temporal_server)

    await set_up(client, namespace, timedelta(minutes=15))
    scoped = await Client.connect(temporal_server, namespace=namespace)
    handle = scoped.get_schedule_handle(PURGE_SCHEDULE_ID)
    async with asyncio.timeout(20):  # the schedule is served shortly after it is created
        while True:
            try:
                await handle.describe()
            except RPCError:
                await asyncio.sleep(0.2)
            else:
                break
    await set_up(client, namespace, timedelta(minutes=5))

    schedule = await handle.describe()
    assert schedule.schedule.spec.intervals == [ScheduleIntervalSpec(every=timedelta(minutes=5))]


class _FakeWorkflowService:
    """Answers namespace calls with the given errors, in order."""

    def __init__(self, register: RPCError | None, *describe: RPCError | None) -> None:
        self.register = register
        self.describe = list(describe)

    async def register_namespace(self, _request: object) -> None:
        if self.register is not None:
            raise self.register

    async def describe_namespace(self, _request: object) -> None:
        error = self.describe.pop(0)
        if error is not None:
            raise error


class _FakeClient:
    def __init__(self, service: _FakeWorkflowService) -> None:
        self.workflow_service = service


def _error(status: RPCStatusCode) -> RPCError:
    return RPCError("refused", status, b"")


async def test_registering_waits_until_the_namespace_is_served(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(temporal_module, "NAMESPACE_WAIT", timedelta(0))
    service = _FakeWorkflowService(
        _error(RPCStatusCode.ALREADY_EXISTS), _error(RPCStatusCode.NOT_FOUND), None
    )

    await register_namespace(cast("Client", _FakeClient(service)), "namespace")

    assert service.describe == []


@pytest.mark.parametrize(
    ("register", "describe"),
    [
        (_error(RPCStatusCode.PERMISSION_DENIED), []),
        (None, [_error(RPCStatusCode.UNAVAILABLE)]),
    ],
)
async def test_other_errors_stop_the_registration(
    register: RPCError | None, describe: list[RPCError | None]
) -> None:
    service = _FakeWorkflowService(register, *describe)

    with pytest.raises(RPCError):
        await register_namespace(cast("Client", _FakeClient(service)), "namespace")


async def test_a_namespace_never_served_stops_the_registration(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(temporal_module, "NAMESPACE_LOOKS", 0)

    with pytest.raises(TimeoutError):
        await register_namespace(cast("Client", _FakeClient(_FakeWorkflowService(None))), "ns")
