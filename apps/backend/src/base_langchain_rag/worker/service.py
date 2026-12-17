"""The worker: runs the workflows and activities of the Temporal task queue until SIGTERM.

See docs/architecture.md#jobs.

At most `INGEST_CONCURRENCY` activities run at a time. A worker that cannot reach Temporal keeps
retrying; the api's `/readyz` reports it through the task queue's pollers. A fatal worker error
ends the process, and Docker restarts it.
"""

import asyncio
import logging
import signal
from types import FrameType

from langchain_core.embeddings import Embeddings
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from temporalio.client import Client
from temporalio.worker import Worker

from base_langchain_rag.fake_models import fake_embeddings
from base_langchain_rag.ingestion.embeddings import gemini_embeddings
from base_langchain_rag.ingestion.indexer import Indexer
from base_langchain_rag.jobs.activities import Activities
from base_langchain_rag.jobs.workflows import TASK_QUEUE, IngestDocument, PurgeExpiredUploads
from base_langchain_rag.settings import WorkerSettings

STOP_SIGNALS = (signal.SIGTERM, signal.SIGINT)

logger = logging.getLogger(__name__)


def install_stop_handlers(stop: asyncio.Event) -> None:
    """Set `stop` when the process receives SIGTERM (`docker stop`) or SIGINT (Ctrl+C)."""
    loop = asyncio.get_running_loop()

    def request_stop(_signum: int, _frame: FrameType | None) -> None:
        loop.call_soon_threadsafe(stop.set)

    for stop_signal in STOP_SIGNALS:
        signal.signal(stop_signal, request_stop)


async def run_worker(
    settings: WorkerSettings,
    *,
    embeddings: Embeddings | None = None,
    stop: asyncio.Event | None = None,
) -> None:
    """Run the task queue's workflows and activities until `stop` is set, by default on SIGTERM.

    `embeddings` replaces the Gemini model, for tests. With `FAKE_AI_MODELS` the embeddings are
    deterministic fakes (docs/architecture.md#fake-models).
    """
    if settings.fake_ai_models:
        logger.warning("FAKE_AI_MODELS is on: Documents get fake embeddings, for end-to-end tests")
        embeddings = fake_embeddings()
    if stop is None:
        stop = asyncio.Event()
        install_stop_handlers(stop)
    engine = create_async_engine(settings.database_url, pool_pre_ping=True)
    try:
        indexer = await Indexer.create(
            engine,
            embeddings if embeddings is not None else gemini_embeddings(settings.gemini_api_key),
        )
        activities = Activities(async_sessionmaker(engine, expire_on_commit=False), indexer)
        client = await Client.connect(
            settings.temporal_address, namespace=settings.temporal_namespace
        )
        worker = Worker(
            client,
            task_queue=TASK_QUEUE,
            workflows=[IngestDocument, PurgeExpiredUploads],
            activities=[
                activities.find_document,
                activities.ingest_document,
                activities.fail_document,
                activities.purge_expired_uploads,
            ],
            max_concurrent_activities=settings.ingest_concurrency,
        )
        logger.info("worker started")
        running = asyncio.create_task(worker.run())
        stopping = asyncio.create_task(stop.wait())
        await asyncio.wait((running, stopping), return_when=asyncio.FIRST_COMPLETED)
        stopping.cancel()
        if not running.done():
            await worker.shutdown()
        await running
    finally:
        await engine.dispose()
    logger.info("worker stopped")
