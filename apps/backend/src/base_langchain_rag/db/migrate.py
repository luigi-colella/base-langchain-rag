"""Alembic migrations: configuration and the `migrate` service entry point.

The `migrate` service runs `python -m base_langchain_rag.db.migrate`, applies every pending
migration, sets up the Temporal namespace and schedule (docs/architecture.md#jobs), then exits.
Developers use the Alembic CLI with `apps/backend/alembic.ini`, which points at the same script
location.
"""

import asyncio

from alembic import command
from alembic.config import Config
from sqlalchemy import URL
from temporalio.client import Client

from base_langchain_rag.jobs.temporal import set_up
from base_langchain_rag.logs import configure_logging
from base_langchain_rag.settings import MigrateSettings

SCRIPT_LOCATION = "base_langchain_rag.db:migrations"

DATABASE_URL_ATTRIBUTE = "database_url"
"""`Config.attributes` key holding the URL; without it, `env.py` reads `DatabaseSettings`."""


def alembic_config(database_url: URL | None = None) -> Config:
    """Alembic configuration for the package's migrations, optionally bound to a database."""
    config = Config()
    config.set_main_option("script_location", SCRIPT_LOCATION)
    if database_url is not None:
        config.attributes[DATABASE_URL_ATTRIBUTE] = database_url
    return config


async def set_up_temporal(settings: MigrateSettings) -> None:
    """Register the Temporal namespace and write the purge schedule."""
    client = await Client.connect(settings.temporal_address)
    await set_up(client, settings.temporal_namespace, settings.purge_expired_interval)


def main() -> None:
    """Upgrade the database to the latest revision, then set up Temporal."""
    configure_logging()
    settings = MigrateSettings.from_env()
    command.upgrade(alembic_config(settings.database_url), "head")
    asyncio.run(set_up_temporal(settings))


if __name__ == "__main__":
    main()
