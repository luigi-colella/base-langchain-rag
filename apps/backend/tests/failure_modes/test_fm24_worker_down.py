"""FM-24: the worker is down; the api's `/readyz` reports degraded."""

import asyncio

import httpx
from conftest import serve
from fakes import api_settings
from langchain_core.embeddings import DeterministicFakeEmbedding
from pydantic import SecretStr

from base_langchain_rag.api.app import create_app
from base_langchain_rag.db.models import EMBEDDING_DIMENSIONS
from base_langchain_rag.settings import DatabaseSettings, TemporalSettings, WorkerSettings
from base_langchain_rag.worker.service import run_worker


async def _checks(client: httpx.AsyncClient) -> tuple[int, dict[str, str]]:
    response = await client.get("/readyz")
    return response.status_code, response.json()["checks"]


async def test_readyz_names_the_worker_while_it_is_down(
    database: DatabaseSettings, temporal: TemporalSettings
) -> None:
    worker_settings = WorkerSettings(
        **database.model_dump(), **temporal.model_dump(), google_api_key=SecretStr("unused")
    )
    async with serve(create_app(api_settings(database, **temporal.model_dump()))) as client:
        down = await _checks(client)
        stop = asyncio.Event()
        worker = asyncio.create_task(
            run_worker(
                worker_settings,
                embeddings=DeterministicFakeEmbedding(size=EMBEDDING_DIMENSIONS),
                stop=stop,
            )
        )
        try:
            async with asyncio.timeout(20):
                while (up := await _checks(client))[0] != 200:  # noqa: ASYNC110 - the worker starts
                    await asyncio.sleep(0.2)
        finally:
            stop.set()
            await asyncio.wait_for(worker, timeout=10)

    assert down == (503, {"database": "ok", "temporal": "ok", "worker": "unavailable"})
    assert up == (200, {"database": "ok", "temporal": "ok", "worker": "ok"})
