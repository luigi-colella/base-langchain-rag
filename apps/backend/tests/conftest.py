"""Shared fixtures: real PostgreSQL and Temporal (testcontainers) and clean environments."""

import asyncio
import signal
import uuid
from collections.abc import AsyncGenerator, Iterator
from contextlib import asynccontextmanager

import httpx
import pytest
from alembic import command
from fastapi import FastAPI
from pydantic import SecretStr
from sqlalchemy import URL, text
from sqlalchemy.ext.asyncio import create_async_engine
from temporalio.client import Client
from testcontainers.community.postgres import PostgresContainer
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

from base_langchain_rag.db.migrate import alembic_config
from base_langchain_rag.jobs.temporal import register_namespace
from base_langchain_rag.settings import DatabaseSettings, TemporalSettings

POSTGRES_IMAGE = "pgvector/pgvector:pg17"
"""The image of the compose `postgres` service."""

TEMPORAL_DEV_IMAGE = "temporalio/temporal:1.10.2"
"""The Temporal CLI, whose development server runs Temporal Server 1.32.3, as compose does."""

SETTINGS_VARIABLES = (
    "POSTGRES_HOST",
    "POSTGRES_PORT",
    "POSTGRES_DB",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "TEMPORAL_ADDRESS",
    "TEMPORAL_NAMESPACE",
    "TEMPORAL_TIMEOUT_SECONDS",
    "READINESS_TIMEOUT_SECONDS",
    "FORWARDED_ALLOW_IPS",
    "RATE_LIMIT_API",
    "RATE_LIMIT_UPLOADS",
    "DOCUMENTS_STUCK_AFTER_SECONDS",
    "GOOGLE_API_KEY",
    "INGEST_CONCURRENCY",
    "INGEST_MAX_ATTEMPTS",
    "INGEST_TIMEOUT_SECONDS",
    "PURGE_EXPIRED_INTERVAL_SECONDS",
    "CHAT_MODEL",
    "RETRIEVAL_MIN_SIMILARITY",
    "RETRIEVAL_TOP_K",
    "LANGSMITH_TRACING",
    "LANGCHAIN_TRACING_V2",
    "LANGSMITH_API_KEY",
)

APPLICATION_TABLES = (
    "documents",
    "pending_uploads",
    "chunks",
    "upsertion_record",
    "conversations",
    "messages",
    "citations",
    "stream_runs",
    "stream_events",
)


@pytest.fixture(autouse=True)
def clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """Hide the settings variables of the machine running the tests."""
    for name in SETTINGS_VARIABLES:
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def restore_signal_handlers() -> Iterator[None]:
    """Put back the stop-signal handlers that a test replaces."""
    saved = {sig: signal.getsignal(sig) for sig in (signal.SIGTERM, signal.SIGINT)}
    yield
    for sig, handler in saved.items():
        signal.signal(sig, handler)


@pytest.fixture(scope="session")
def postgres() -> Iterator[DatabaseSettings]:
    """Start PostgreSQL from the image of the compose stack; yield its settings."""
    with PostgresContainer(
        POSTGRES_IMAGE,
        username="test",
        password="test",
        dbname="test",
        driver=None,
    ) as container:
        yield DatabaseSettings(
            postgres_host=container.get_container_host_ip(),
            postgres_port=container.get_exposed_port(5432),
            postgres_db="test",
            postgres_user="test",
            postgres_password=SecretStr("test"),
        )


async def _execute_autocommit(url: URL, statement: str) -> None:
    engine = create_async_engine(url, isolation_level="AUTOCOMMIT")
    try:
        async with engine.connect() as connection:
            await connection.execute(text(statement))
    finally:
        await engine.dispose()


@pytest.fixture
def empty_database(postgres: DatabaseSettings) -> Iterator[DatabaseSettings]:
    """Create an empty database for one test; yield its settings."""
    name = f"test_{uuid.uuid4().hex}"
    asyncio.run(_execute_autocommit(postgres.database_url, f'CREATE DATABASE "{name}"'))
    yield postgres.model_copy(update={"postgres_db": name})
    asyncio.run(_execute_autocommit(postgres.database_url, f'DROP DATABASE "{name}" WITH (FORCE)'))


@pytest.fixture(scope="session")
def migrated_database(postgres: DatabaseSettings) -> Iterator[DatabaseSettings]:
    """Create one database at the latest migration for the whole session; yield its settings."""
    name = f"test_{uuid.uuid4().hex}"
    asyncio.run(_execute_autocommit(postgres.database_url, f'CREATE DATABASE "{name}"'))
    database = postgres.model_copy(update={"postgres_db": name})
    command.upgrade(alembic_config(database.database_url), "head")
    yield database
    asyncio.run(_execute_autocommit(postgres.database_url, f'DROP DATABASE "{name}" WITH (FORCE)'))


@pytest.fixture
async def database(migrated_database: DatabaseSettings) -> DatabaseSettings:
    """Empty every application table of the migrated database; return its settings."""
    engine = create_async_engine(migrated_database.database_url)
    try:
        async with engine.begin() as connection:
            await connection.execute(text(f"TRUNCATE {', '.join(APPLICATION_TABLES)} CASCADE"))
    finally:
        await engine.dispose()
    return migrated_database


@asynccontextmanager
async def serve(app: FastAPI) -> AsyncGenerator[httpx.AsyncClient]:
    """Run the application's lifespan and yield a client that calls it in process."""
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://api") as client,
    ):
        yield client


@pytest.fixture(scope="session")
def temporal_server() -> Iterator[str]:
    """Start Temporal's development server in a container; yield its address."""
    container = (
        DockerContainer(TEMPORAL_DEV_IMAGE)
        .with_command("server start-dev --ip 0.0.0.0 --headless")
        .with_exposed_ports(7233)
        .waiting_for(LogMessageWaitStrategy("Temporal Server:").with_startup_timeout(120))
    )
    with container:
        yield f"{container.get_container_host_ip()}:{container.get_exposed_port(7233)}"


@pytest.fixture
async def temporal(temporal_server: str) -> TemporalSettings:
    """Register a namespace of the test's own on the server; return its settings."""
    settings = TemporalSettings(
        temporal_address=temporal_server, temporal_namespace=f"test-{uuid.uuid4().hex}"
    )
    await register_namespace(await Client.connect(temporal_server), settings.temporal_namespace)
    return settings
