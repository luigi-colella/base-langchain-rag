"""`/healthz` and `/readyz` report liveness and the state of each dependency."""

import asyncio
import json
from typing import Any

import aio_pika
import pytest
from aio_pika.abc import AbstractIncomingMessage
from conftest import serve
from fakes import asgi_request, services
from pydantic import SecretStr

from base_langchain_rag.api.app import create_app
from base_langchain_rag.api.health import healthz, readyz
from base_langchain_rag.api.services import ReadinessCheck
from base_langchain_rag.messaging.queues import Queue
from base_langchain_rag.settings import ApiSettings, BrokerSettings, DatabaseSettings


async def _ok() -> None:
    return None


async def _broken() -> None:
    message = "connection refused"
    raise ConnectionError(message)


async def _hanging() -> None:
    await asyncio.sleep(10)


async def _readyz(
    checks: dict[str, ReadinessCheck], timeout_seconds: float = 1
) -> tuple[int, dict[str, Any]]:
    request = asgi_request(services(checks=checks, readiness_timeout_seconds=timeout_seconds))
    response = await readyz(request)
    return response.status_code, json.loads(response.content)


async def test_healthz_reports_the_process_alive_without_checking_dependencies() -> None:
    response = await healthz(asgi_request(services(checks={"database": _broken})))

    assert response.status_code == 200
    assert json.loads(response.content) == {"status": "ok"}


async def test_readyz_is_ready_when_every_check_passes() -> None:
    assert await _readyz({"database": _ok, "broker": _ok}) == (
        200,
        {"status": "ready", "checks": {"database": "ok", "broker": "ok"}},
    )


async def test_readyz_is_degraded_and_names_the_failing_check(
    caplog: pytest.LogCaptureFixture,
) -> None:
    assert await _readyz({"database": _broken, "broker": _ok}) == (
        503,
        {"status": "degraded", "checks": {"database": "unavailable", "broker": "ok"}},
    )
    assert "readiness check 'database' failed" in caplog.text


async def test_readyz_treats_a_slow_check_as_unavailable() -> None:
    status, body = await _readyz({"database": _hanging}, timeout_seconds=0.01)

    assert status == 503
    assert body["checks"] == {"database": "unavailable"}


def _api_settings(database: DatabaseSettings, broker: BrokerSettings | None = None) -> ApiSettings:
    if broker is None:
        return ApiSettings(
            **database.model_dump(),
            rabbitmq_password=SecretStr("unused"),
            google_api_key=SecretStr("unused"),
        )
    return ApiSettings(
        **database.model_dump(), **broker.model_dump(), google_api_key=SecretStr("unused")
    )


async def _ignore(_message: AbstractIncomingMessage) -> None:
    return None


async def test_readyz_reaches_a_real_database_and_broker(
    migrated_database: DatabaseSettings, rabbitmq: BrokerSettings
) -> None:
    worker = await aio_pika.connect(rabbitmq.rabbitmq_url)  # stands in for the worker
    try:
        channel = await worker.channel()
        for queue in Queue:
            await (await channel.get_queue(queue.value, ensure=True)).consume(_ignore)
        async with serve(create_app(_api_settings(migrated_database, rabbitmq))) as client:
            response = await client.get("/readyz")
    finally:
        await worker.close()

    assert response.status_code == 200
    assert response.json() == {
        "status": "ready",
        "checks": {"database": "ok", "broker": "ok", "consumers": "ok", "scheduled_jobs": "ok"},
    }


async def test_api_documentation_is_served_under_the_api_prefix(
    postgres: DatabaseSettings,
) -> None:
    async with serve(create_app(_api_settings(postgres))) as client:
        schema = await client.get("/api/openapi.json")
        docs = await client.get("/api/docs")

    assert schema.status_code == 200
    assert schema.json()["info"]["title"] == "Base LangChain RAG"
    assert "/healthz" not in schema.json()["paths"]
    assert docs.status_code == 200
