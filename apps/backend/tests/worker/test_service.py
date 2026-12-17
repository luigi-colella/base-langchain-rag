"""The worker runs the ingestion the api starts: an upload ends `indexed` (end to end)."""

import asyncio
import logging
import signal

import httpx
import pytest
from conftest import serve
from fakes import api_settings, upload
from langchain_core.embeddings import DeterministicFakeEmbedding
from pydantic import SecretStr

from base_langchain_rag.api.app import create_app
from base_langchain_rag.db.models import EMBEDDING_DIMENSIONS
from base_langchain_rag.jobs.temporal import Temporal, WorkerNotPollingError
from base_langchain_rag.settings import DatabaseSettings, TemporalSettings, WorkerSettings
from base_langchain_rag.worker.service import run_worker


def _worker_settings(
    database: DatabaseSettings, temporal: TemporalSettings, *, fake_ai_models: bool = False
) -> WorkerSettings:
    return WorkerSettings(
        **database.model_dump(),
        **temporal.model_dump(),
        google_api_key=SecretStr("unused"),
        fake_ai_models=fake_ai_models,
    )


async def _wait_for_status(client: httpx.AsyncClient, document_id: str, status: str) -> None:
    async with asyncio.timeout(30):
        while True:
            response = await client.get(f"/api/documents/{document_id}")
            if response.json()["status"] == status:
                return
            await asyncio.sleep(0.2)


async def test_an_uploaded_document_ends_indexed(
    database: DatabaseSettings, temporal: TemporalSettings
) -> None:
    stop = asyncio.Event()
    worker = asyncio.create_task(
        run_worker(
            _worker_settings(database, temporal),
            embeddings=DeterministicFakeEmbedding(size=EMBEDDING_DIMENSIONS),
            stop=stop,
        )
    )
    app = create_app(api_settings(database, **temporal.model_dump()))
    try:
        async with serve(app) as client:
            uploaded = await upload(client, "guide.md", "# Guide\n\nHow to use it.")
            document_id = uploaded.json()["id"]
            await _wait_for_status(client, document_id, "indexed")
    finally:
        stop.set()
        await asyncio.wait_for(worker, timeout=10)

    assert uploaded.json()["status"] == "pending"


async def test_with_fake_models_a_document_is_indexed_without_gemini(
    database: DatabaseSettings, temporal: TemporalSettings, caplog: pytest.LogCaptureFixture
) -> None:
    stop = asyncio.Event()
    settings = _worker_settings(database, temporal, fake_ai_models=True)
    with caplog.at_level(logging.WARNING):
        worker = asyncio.create_task(run_worker(settings, stop=stop))
        app = create_app(api_settings(database, **temporal.model_dump()))
        try:
            async with serve(app) as client:
                uploaded = await upload(client, "guide.md", "# Guide\n\nHow to use it.")
                await _wait_for_status(client, uploaded.json()["id"], "indexed")
        finally:
            stop.set()
            await asyncio.wait_for(worker, timeout=10)

    assert "FAKE_AI_MODELS is on" in caplog.text


@pytest.mark.usefixtures("restore_signal_handlers")
async def test_the_worker_stops_on_sigterm(
    database: DatabaseSettings, temporal: TemporalSettings
) -> None:
    worker = asyncio.create_task(
        run_worker(
            _worker_settings(database, temporal),
            embeddings=DeterministicFakeEmbedding(size=EMBEDDING_DIMENSIONS),
        )
    )
    connection = Temporal(temporal)
    async with asyncio.timeout(20):  # the stop handlers are installed before the worker polls
        while True:
            try:
                await connection.check_worker()
            except WorkerNotPollingError:
                await asyncio.sleep(0.2)
            else:
                break

    handler = signal.getsignal(signal.SIGTERM)
    assert callable(handler)
    handler(signal.SIGTERM, None)

    await asyncio.wait_for(worker, timeout=10)
    assert worker.done()


async def test_a_fatal_worker_error_ends_the_worker(
    database: DatabaseSettings, temporal_server: str
) -> None:
    """A namespace that does not exist is fatal: the process ends and Docker restarts it."""
    missing = TemporalSettings(temporal_address=temporal_server, temporal_namespace="missing")
    with pytest.raises(RuntimeError):
        await asyncio.wait_for(
            run_worker(
                _worker_settings(database, missing),
                embeddings=DeterministicFakeEmbedding(size=EMBEDDING_DIMENSIONS),
                stop=asyncio.Event(),
            ),
            timeout=30,
        )
