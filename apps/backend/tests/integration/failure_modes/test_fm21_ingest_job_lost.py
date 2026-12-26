"""FM-21: an ingest job is lost; reconciliation publishes it again and the Document is indexed."""

import asyncio
import uuid

import pytest
from broker_settings import BrokerSettings
from fakes import document_state, insert_document, make_stuck, scheduled_body
from langchain_core.embeddings import DeterministicFakeEmbedding
from pydantic import SecretStr

from two_step_rag_reference_app.db.models import EMBEDDING_DIMENSIONS
from two_step_rag_reference_app.db.settings import DatabaseSettings
from two_step_rag_reference_app.messaging.queues import Queue
from two_step_rag_reference_app.messaging.rabbitmq import RabbitMQ
from two_step_rag_reference_app.worker.service import run_worker
from two_step_rag_reference_app.worker.settings import WorkerSettings


async def _wait_for_status(database: DatabaseSettings, document_id: uuid.UUID, status: str) -> None:
    async with asyncio.timeout(30):
        while (await document_state(database, document_id))[0] != status:  # noqa: ASYNC110 - polling the database
            await asyncio.sleep(0.2)


@pytest.mark.usefixtures("heartbeat")
async def test_a_document_whose_job_was_lost_is_indexed_after_reconciliation(
    database: DatabaseSettings, broker: BrokerSettings
) -> None:
    document_id = await insert_document(database)  # committed, but its job never arrived
    await make_stuck(database, document_id)
    settings = WorkerSettings(
        **database.model_dump(),
        **broker.model_dump(),
        google_api_key=SecretStr("unused"),
    )
    stop = asyncio.Event()
    worker = asyncio.create_task(
        run_worker(
            settings, embeddings=DeterministicFakeEmbedding(size=EMBEDDING_DIMENSIONS), stop=stop
        )
    )
    scheduler = RabbitMQ(broker.rabbitmq_url)
    try:
        await scheduler.publish(
            Queue.DOCUMENTS_RECONCILE, scheduled_body(Queue.DOCUMENTS_RECONCILE)
        )
        await _wait_for_status(database, document_id, "indexed")
    finally:
        await scheduler.close()
        stop.set()
        await asyncio.wait_for(worker, timeout=10)

    assert await document_state(database, document_id) == ("indexed", None, 1)
