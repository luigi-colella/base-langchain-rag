"""What the services' configuration modules share: how variables are read, not which exist.

Each service declares every variable it uses in its own `settings` module, and nowhere else
(docs/development/configuration.md#configuration):

* api: `two_step_rag_reference_app.api.settings`
* worker: `two_step_rag_reference_app.worker.settings`
* scheduler: `two_step_rag_reference_app.scheduler.settings`
* migrate, and Alembic: `two_step_rag_reference_app.db.settings`

A field is an environment variable: `postgres_db` is read from `POSTGRES_DB`. An empty variable
counts as unset, and a field without a default is required. An operator sets it in `.env`, except
where a comment says that `compose.yaml` does. A value that no deployment changes is a constant of
the same module. A secret never gets a default value: the repository is public.

A variable that several services read is declared by each of them; a test fails when two of the
declarations differ. A service whose configuration is not valid stops at start: `from_env` raises
`ConfigurationError`.
"""

from collections.abc import Iterator
from enum import StrEnum
from typing import Self
from urllib.parse import quote

from pydantic import SecretStr, ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL


class ConfigurationError(SystemExit):
    """The environment does not hold a valid configuration.

    A `SystemExit`, so every entry point (services, healthchecks, Alembic) prints the message to
    stderr without a traceback and exits with status 1. The message names each variable and the
    rule it breaks, never a value.
    """


def _problems(error: ValidationError) -> Iterator[str]:
    for problem in error.errors(include_url=False, include_input=False):
        if not problem["loc"]:  # rules between variables, which name them
            yield from problem["msg"].removeprefix("Value error, ").splitlines()
            continue
        reason = "required" if problem["type"] == "missing" else problem["msg"]
        yield f"{str(problem['loc'][0]).upper()}: {reason}"


class ServiceSettings(BaseSettings):
    """Base of each service's settings; it declares no variable."""

    model_config = SettingsConfigDict(frozen=True, extra="ignore", env_ignore_empty=True)

    @classmethod
    def from_env(cls) -> Self:
        """Read the settings from the environment; raise `ConfigurationError` if not valid."""
        try:
            return cls()
        except ValidationError as error:
            lines = "".join(f"\n- {problem}" for problem in _problems(error))
            message = f"The configuration is not valid, the service cannot start:{lines}"
        raise ConfigurationError(message)


class AppEnv(StrEnum):
    """The kind of deployment: it decides how strict the configuration is."""

    DEVELOPMENT = "development"
    PRODUCTION = "production"


def postgres_url(host: str, port: int, database: str, user: str, password: SecretStr) -> URL:
    """SQLAlchemy URL for the asyncpg driver; SQLAlchemy escapes the credentials."""
    return URL.create(
        "postgresql+asyncpg",
        username=user,
        password=password.get_secret_value(),
        host=host,
        port=port,
        database=database,
    )


def amqp_url(host: str, port: int, vhost: str, user: str, password: SecretStr) -> str:
    """AMQP URL with every component percent-encoded."""
    credentials = f"{quote(user, safe='')}:{quote(password.get_secret_value(), safe='')}"
    return f"amqp://{credentials}@{host}:{port}/{quote(vhost, safe='')}"
