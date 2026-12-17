"""Every container command starts the right code with settings read from the environment.

The modules are executed as `python -m` would, with their collaborators replaced, and also
imported normally to prove that importing them starts nothing.
"""

import runpy
import warnings
from datetime import timedelta
from typing import Any

import pytest
import uvicorn
from alembic import command
from fastapi import FastAPI
from temporalio.client import Client

from base_langchain_rag import logs
from base_langchain_rag.db.migrate import DATABASE_URL_ATTRIBUTE
from base_langchain_rag.jobs import temporal
from base_langchain_rag.settings import WorkerSettings
from base_langchain_rag.worker import service


@pytest.fixture(autouse=True)
def service_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "db-secret")
    monkeypatch.setenv("GOOGLE_API_KEY", "gemini-secret")


@pytest.fixture(autouse=True)
def logging_configured(monkeypatch: pytest.MonkeyPatch) -> list[None]:
    """Record the services' logging setup instead of replacing the test run's handlers."""
    calls: list[None] = []
    monkeypatch.setattr(logs, "configure_logging", lambda: calls.append(None))
    return calls


def _run_as_main(module: str) -> None:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # the module may already be imported
        runpy.run_module(module, run_name="__main__")


@pytest.mark.parametrize(
    "module",
    [
        "base_langchain_rag.api.__main__",
        "base_langchain_rag.worker.__main__",
        "base_langchain_rag.db.migrate",
    ],
)
def test_importing_an_entry_point_starts_nothing(module: str) -> None:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        namespace = runpy.run_module(module)

    assert namespace["__name__"] == module


def test_api_serves_the_application_on_port_8000(
    monkeypatch: pytest.MonkeyPatch, logging_configured: list[None]
) -> None:
    calls: list[dict[str, Any]] = []

    def fake_run(app: FastAPI, **options: Any) -> None:  # noqa: ANN401 - uvicorn's options
        calls.append({"app": app, **options})

    monkeypatch.setattr(uvicorn, "run", fake_run)

    _run_as_main("base_langchain_rag.api")

    (call,) = calls
    assert isinstance(call["app"], FastAPI)
    assert (call["host"], call["port"]) == ("0.0.0.0", 8000)  # noqa: S104
    assert call["log_config"] == logs.logging_config()
    assert call["forwarded_allow_ips"] == "127.0.0.1"
    assert call["timeout_graceful_shutdown"] == 5
    assert logging_configured == [None]


def test_api_trusts_forwarded_addresses_from_the_configured_peers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[dict[str, Any]] = []
    monkeypatch.setattr(uvicorn, "run", lambda _app, **options: calls.append(options))  # pyright: ignore[reportUnknownLambdaType, reportUnknownArgumentType]
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "*")

    _run_as_main("base_langchain_rag.api")

    assert calls[0]["forwarded_allow_ips"] == "*"


def test_the_worker_consumes_jobs_with_settings_from_the_environment(
    monkeypatch: pytest.MonkeyPatch, logging_configured: list[None]
) -> None:
    calls: list[WorkerSettings] = []

    async def fake_run_worker(settings: WorkerSettings) -> None:
        calls.append(settings)

    monkeypatch.setattr(service, "run_worker", fake_run_worker)

    _run_as_main("base_langchain_rag.worker")

    (settings,) = calls
    assert type(settings) is WorkerSettings
    assert logging_configured == [None]


def test_migrate_upgrades_the_database_then_sets_up_temporal(
    monkeypatch: pytest.MonkeyPatch, logging_configured: list[None]
) -> None:
    calls: list[tuple[Any, str]] = []
    set_ups: list[tuple[str, str, timedelta]] = []

    def fake_upgrade(config: Any, revision: str) -> None:  # noqa: ANN401 - Alembic's Config
        calls.append((config, revision))

    async def fake_connect(address: str) -> str:
        return address

    async def fake_set_up(client: str, namespace: str, interval: timedelta) -> None:
        set_ups.append((client, namespace, interval))

    monkeypatch.setattr(command, "upgrade", fake_upgrade)
    monkeypatch.setattr(Client, "connect", fake_connect)
    monkeypatch.setattr(temporal, "set_up", fake_set_up)
    monkeypatch.setenv("POSTGRES_HOST", "postgres")
    monkeypatch.setenv("TEMPORAL_ADDRESS", "temporal:7233")

    _run_as_main("base_langchain_rag.db.migrate")

    assert set_ups == [("temporal:7233", "base-langchain-rag", timedelta(minutes=15))]

    ((config, revision),) = calls
    assert revision == "head"
    assert config.attributes[DATABASE_URL_ATTRIBUTE].host == "postgres"
    assert config.get_main_option("script_location") == "base_langchain_rag.db:migrations"
    assert logging_configured == [None]
