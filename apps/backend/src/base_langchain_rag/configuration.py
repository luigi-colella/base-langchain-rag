"""What the services' configuration modules share: how variables are read, not which exist.

Each service declares every variable it uses in its own `settings` module, and nowhere else
(docs/development.md#configuration):

* api: `base_langchain_rag.api.settings`
* worker: `base_langchain_rag.worker.settings`
* scheduler: `base_langchain_rag.scheduler.settings`
* migrate, and Alembic: `base_langchain_rag.db.settings`

A field's variable is its name in upper case, so `postgres_db` is read from `POSTGRES_DB`; an empty
variable counts as unset, and a field without a default is required. Who may set a variable:

* **the operator**, in `.env` (unmarked fields): what differs between deployments;
* **the infrastructure** (fields marked `WIRING`): where the other services are and how this one is
  reached. `compose.yaml` sets them; an operator has no reason to;
* **nobody** (fields marked `FIXED`): internal values, declared with the others to be found and
  explained. The environment cannot change them. Never write a secret as one: the repository is
  public, so a secret is always an operator's variable without a default.

A variable that several services read is declared by each of them; a test fails when two of the
declarations differ. A service whose configuration is not valid stops at start: `from_env` raises
`ConfigurationError`.
"""

from collections.abc import Iterator
from enum import StrEnum
from typing import Any, Self, override
from urllib.parse import quote

from pydantic import SecretStr, ValidationError, model_validator
from pydantic_settings import (
    BaseSettings,
    EnvSettingsSource,
    PydanticBaseSettingsSource,
    SettingsConfigDict,
)
from sqlalchemy import URL


class SetBy(StrEnum):
    """Who sets a variable, when it is not the operator (see the module's description)."""

    INFRASTRUCTURE = "infrastructure"
    NOBODY = "nobody"


WIRING = SetBy.INFRASTRUCTURE
FIXED = SetBy.NOBODY


class ConfigurationError(SystemExit):
    """The environment does not hold a valid configuration.

    A `SystemExit`, so every entry point (services, healthchecks, Alembic) prints the message to
    stderr without a traceback and exits with status 1. The message names each variable and the
    rule it breaks, never a value.
    """


def _problems(error: ValidationError) -> Iterator[str]:
    for problem in error.errors(include_url=False, include_input=False):
        if not problem["loc"]:  # the broken rules, which name their variables
            yield from problem["msg"].removeprefix("Value error, ").splitlines()
            continue
        reason = "required" if problem["type"] == "missing" else problem["msg"]
        yield f"{str(problem['loc'][0]).upper()}: {reason}"


class _Environment(EnvSettingsSource):
    """The environment variables, without those of `FIXED` fields."""

    @override
    def __call__(self) -> dict[str, Any]:
        fields = self.settings_cls.model_fields
        return {
            name: value
            for name, value in super().__call__().items()
            if FIXED not in fields[name].metadata
        }


class ServiceSettings(BaseSettings):
    """Base of each service's settings; it declares no variable."""

    model_config = SettingsConfigDict(frozen=True, extra="ignore", env_ignore_empty=True)

    @classmethod
    @override
    def settings_customise_sources(
        cls,
        settings_cls: type[BaseSettings],
        init_settings: PydanticBaseSettingsSource,
        env_settings: PydanticBaseSettingsSource,
        dotenv_settings: PydanticBaseSettingsSource,
        file_secret_settings: PydanticBaseSettingsSource,
    ) -> tuple[PydanticBaseSettingsSource, ...]:
        return init_settings, _Environment(settings_cls)

    @classmethod
    def from_env(cls) -> Self:
        """Read the settings from the environment; raise `ConfigurationError` if not valid."""
        try:
            return cls()
        except ValidationError as error:
            lines = "".join(f"\n- {problem}" for problem in _problems(error))
            message = f"The configuration is not valid, the service cannot start:{lines}"
        raise ConfigurationError(message)

    def broken_rules(self) -> Iterator[str]:
        """Yield each broken rule between variables as one line that names them.

        A service with such rules overrides this; all those broken are reported together.
        """
        yield from ()

    @model_validator(mode="after")
    def _follow_the_rules(self) -> Self:
        if broken := list(self.broken_rules()):
            raise ValueError("\n".join(broken))
        return self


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
