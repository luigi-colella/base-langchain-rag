"""The configuration: every variable the backend knows, in one place.

This module is the only reference for the backend's variables (docs/development.md#configuration):
each one is declared once, with its type, default, limits and purpose. A field's variable is its
name in upper case, so `postgres_db` is read from `POSTGRES_DB`; an empty variable counts as unset.

Who may set a variable:

* **the operator**, in `.env` (unmarked fields): what differs between deployments;
* **the infrastructure** (fields marked `WIRING`): where the other services are and how this one is
  reached. `compose.yaml` sets them; an operator has no reason to;
* **nobody** (fields marked `FIXED`): internal values, declared here to be found and explained with
  the others. The environment cannot change them. Never write a secret here: the repository is
  public, so a secret is always an operator's variable without a default.

A field without a default is required. Defaults and requirements that depend on `APP_ENV`, and
rules between variables, are in the `broken_rules` of the class that holds the variables.

Which service reads what: each service has one class, at the end of the module (`migrate` and
Alembic read `DatabaseSettings`), so a service never needs a credential it does not use. A test
keeps the `environment` lists of `compose.yaml` equal to these classes.

A service whose configuration is not valid stops at start: `from_env` raises `ConfigurationError`.
"""

import tempfile
from collections.abc import Iterator
from datetime import timedelta
from enum import StrEnum
from pathlib import Path
from typing import Annotated, Any, Self, override
from urllib.parse import quote

from limits import parse
from pydantic import AfterValidator, Field, SecretStr, ValidationError, model_validator
from pydantic_settings import (
    BaseSettings,
    EnvSettingsSource,
    PydanticBaseSettingsSource,
    SettingsConfigDict,
)
from sqlalchemy import URL

from base_langchain_rag.messaging.queues import Queue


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


class _Settings(BaseSettings):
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

        A class adds its rules to those of its bases (`yield from super().broken_rules()`), so all
        the broken rules of a service are reported together.
        """
        yield from ()

    @model_validator(mode="after")
    def _follow_the_rules(self) -> Self:
        if broken := list(self.broken_rules()):
            raise ValueError("\n".join(broken))
        return self


class DatabaseSettings(_Settings):
    """PostgreSQL connection (`POSTGRES_*`)."""

    postgres_host: Annotated[str, WIRING] = "localhost"
    postgres_port: Annotated[int, WIRING] = Field(default=5432, ge=1, le=65535)
    postgres_db: str = "base_langchain_rag"
    """The bundled postgres service creates the database and its user at its first start only."""
    postgres_user: str = "base_langchain_rag"
    postgres_password: SecretStr
    """Required."""

    @property
    def database_url(self) -> URL:
        """SQLAlchemy URL for the asyncpg driver; SQLAlchemy escapes the credentials."""
        return URL.create(
            "postgresql+asyncpg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        )


class BrokerSettings(_Settings):
    """RabbitMQ connection (`RABBITMQ_*`)."""

    rabbitmq_host: Annotated[str, WIRING] = "localhost"
    rabbitmq_port: Annotated[int, WIRING] = Field(default=5672, ge=1, le=65535)
    rabbitmq_vhost: Annotated[str, WIRING] = "/"
    rabbitmq_user: str = "base_langchain_rag"
    """The bundled broker creates this user at every start, and checks its format
    (`infra/rabbitmq/entrypoint.sh`)."""
    rabbitmq_password: SecretStr
    """Required."""
    rabbitmq_timeout_seconds: float = Field(default=10.0, gt=0)
    """Time to connect to the broker, and for the broker to confirm a published message."""

    @property
    def rabbitmq_url(self) -> str:
        """AMQP URL with every component percent-encoded."""
        user = quote(self.rabbitmq_user, safe="")
        password = quote(self.rabbitmq_password.get_secret_value(), safe="")
        vhost = quote(self.rabbitmq_vhost, safe="")
        return f"amqp://{user}:{password}@{self.rabbitmq_host}:{self.rabbitmq_port}/{vhost}"


class HeartbeatSettings(_Settings):
    """Liveness of the services without an HTTP server: the worker and the scheduler."""

    heartbeat_file: Annotated[Path, FIXED] = (
        Path(tempfile.gettempdir()) / "base-langchain-rag.heartbeat"
    )
    """Touched by the service, read by its Docker healthcheck."""
    heartbeat_interval_seconds: Annotated[float, FIXED] = Field(default=10.0, gt=0)
    heartbeat_max_age_seconds: Annotated[float, FIXED] = Field(default=60.0, gt=0)
    """Age after which the healthcheck reports the service unhealthy."""

    @override
    def broken_rules(self) -> Iterator[str]:
        """Add: a heartbeat must not expire before the next one is due.

        Otherwise the healthcheck reports a working service as unhealthy.
        """
        yield from super().broken_rules()
        if self.heartbeat_max_age_seconds <= self.heartbeat_interval_seconds:
            yield "HEARTBEAT_MAX_AGE_SECONDS: must be greater than HEARTBEAT_INTERVAL_SECONDS"


def _rate_limit(value: str) -> str:
    """Accept only the notation of the `limits` library, such as `30/minute`.

    See docs/architecture.md#rate-limits.
    """
    try:
        parse(value)
    except ValueError as error:
        message = f"not a rate limit such as '30/minute': {value!r}"
        raise ValueError(message) from error
    return value


type RateLimit = Annotated[str, AfterValidator(_rate_limit)]


class ScheduleSettings(_Settings):
    """Intervals of the scheduled Jobs (`*_INTERVAL_SECONDS`, docs/architecture.md#maintenance).

    The scheduler publishes each Job once per interval; the worker skips a Job older than one
    interval; the api's `/readyz` reports degraded when a Job has not run for two intervals.
    """

    reconcile_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.documents.reconcile`."""
    purge_expired_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.uploads.purge-expired`."""

    def interval(self, queue: Queue) -> timedelta:
        """Return the interval of a scheduler queue's Job; `ValueError` for any other queue."""
        match queue:
            case Queue.DOCUMENTS_RECONCILE:
                seconds = self.reconcile_interval_seconds
            case Queue.UPLOADS_PURGE_EXPIRED:
                seconds = self.purge_expired_interval_seconds
            case _:
                message = f"{queue.value} is not a scheduler queue"
                raise ValueError(message)
        return timedelta(seconds=seconds)

    @property
    def intervals(self) -> dict[Queue, timedelta]:
        """The interval of every scheduled Job, by queue."""
        return {queue: self.interval(queue) for queue in Queue if queue.is_scheduled}


class StuckDocumentSettings(_Settings):
    """When a Document in ingestion counts as stuck (`DOCUMENTS_STUCK_AFTER_SECONDS`)."""

    documents_stuck_after_seconds: float = Field(default=900.0, gt=0)
    """Time in `pending` or `processing` after which a Document can be retried by the user and
    is queued again by reconciliation."""

    @property
    def documents_stuck_after(self) -> timedelta:
        """`documents_stuck_after_seconds` as a duration."""
        return timedelta(seconds=self.documents_stuck_after_seconds)


class AppEnv(StrEnum):
    """The kind of deployment: it decides how strict the configuration is."""

    DEVELOPMENT = "development"
    PRODUCTION = "production"


class AiModelSettings(_Settings):
    """The AI models of the api and the worker: Gemini, or deterministic fakes.

    See docs/architecture.md#models and docs/architecture.md#fake-models.
    """

    app_env: Annotated[AppEnv, WIRING] = AppEnv.PRODUCTION
    """`production` unless set, so that a forgotten setting gets the strict rules. `compose.yaml`
    sets `development`, `compose.production.yaml` sets `production`."""
    google_api_key: SecretStr | None = None
    """The Gemini API, which embeds Chunks and Questions and runs the default chat model. Required
    in production; in development, the fake models are used without it."""
    fake_ai_models: bool = False
    """Embed and answer with deterministic fakes instead of Gemini, also when there is a key:
    answers are not real. For end-to-end tests; refused in production."""

    @override
    def broken_rules(self) -> Iterator[str]:
        """Add: production runs the real models (FM-65, FM-70)."""
        yield from super().broken_rules()
        if self.app_env is AppEnv.PRODUCTION:
            if self.google_api_key is None:
                yield "GOOGLE_API_KEY: required when APP_ENV is production"
            if self.fake_ai_models:
                yield "FAKE_AI_MODELS: must not be true when APP_ENV is production"

    @property
    def uses_fake_models(self) -> bool:
        """Whether the fakes replace Gemini: asked for, or no key (in development only)."""
        return self.fake_ai_models or self.google_api_key is None

    @property
    def gemini_api_key(self) -> SecretStr:
        """The Gemini key; `ValueError` when it is not set, as with the fake models."""
        if self.google_api_key is None:
            message = "GOOGLE_API_KEY is not set: the fake models do not use Gemini"
            raise ValueError(message)
        return self.google_api_key


DEFAULT_CHAT_MODEL = "google_genai:gemini-3.5-flash-lite"


class QuestionSettings(_Settings):
    """Answering Questions: the chat model, the retrieval cutoff and tracing.

    See docs/architecture.md#question-flow and docs/architecture.md#retrieval.
    """

    chat_model: str = Field(default=DEFAULT_CHAT_MODEL, min_length=1)
    """`<provider>:<model>` for LangChain's `init_chat_model`; the provider's integration package
    must be installed and its credentials set (for `google_genai`, `GOOGLE_API_KEY`). The default is
    a light model, chosen for latency, cost and request quotas; a larger one may cite and abstain
    more reliably (docs/evals.md)."""
    retrieval_min_similarity: float = Field(default=0.6, ge=0, le=1)
    """Cosine similarity a Chunk needs to pass the retrieval cutoff, unless it matches the
    Question's words in full-text search (docs/architecture.md#retrieval)."""
    retrieval_top_k: int = Field(default=6, ge=1, le=20)
    """Chunks given to the chat model at most."""
    langsmith_tracing: bool = False
    """Send traces of the RAG graph to LangSmith (docs/architecture.md#observability)."""
    langsmith_api_key: SecretStr | None = None
    """Required when `LANGSMITH_TRACING` is true."""
    langsmith_endpoint: str = Field(
        default="https://eu.api.smith.langchain.com", pattern=r"^https?://"
    )
    """The LangSmith region: the EU one by default."""
    langsmith_project: str = "default"
    """The LangSmith project that gets the traces."""

    @override
    def broken_rules(self) -> Iterator[str]:
        """Add: tracing needs its key; without it LangSmith refuses every trace (FM-71)."""
        yield from super().broken_rules()
        if self.langsmith_tracing and self.langsmith_api_key is None:
            yield "LANGSMITH_API_KEY: required when LANGSMITH_TRACING is true"


class ApiSettings(
    DatabaseSettings,
    BrokerSettings,
    StuckDocumentSettings,
    ScheduleSettings,
    AiModelSettings,
    QuestionSettings,
):
    """The api service."""

    api_host: Annotated[str, FIXED] = "0.0.0.0"  # noqa: S104 - the api listens on every interface of its container
    api_port: Annotated[int, FIXED] = Field(default=8000, ge=1, le=65535)
    """The port that Caddy, the compose files and the healthcheck expect."""
    readiness_timeout_seconds: Annotated[float, FIXED] = Field(default=2.0, gt=0)
    """Time each check of `/readyz` may take."""
    forwarded_allow_ips: Annotated[str, WIRING] = "127.0.0.1"
    """Peers whose `X-Forwarded-For` header gives the client address (uvicorn's setting). Only the
    infrastructure knows whether something else than Caddy can reach the api
    (docs/architecture.md#rate-limits)."""
    rate_limit_api: RateLimit = "600/minute"
    """Requests per client address to any `/api` route."""
    rate_limit_uploads: RateLimit = "30/minute"
    """Requests per client address that upload, confirm, replace or retry Documents."""


INGEST_BACKOFF_BASE = timedelta(seconds=10)
"""Longest delay before the second try of an ingest job; it doubles at every further try."""
INGEST_BACKOFF_MAXIMUM = timedelta(minutes=10)
"""Longest delay between two tries of an ingest job."""


def ingest_backoff(attempt: int) -> timedelta:
    """Return the longest delay between try `attempt` (from 1) of an ingest job and the next."""
    doublings = min(attempt - 1, 10)  # far past the maximum: keeps the power small
    return min(INGEST_BACKOFF_MAXIMUM, INGEST_BACKOFF_BASE * 2**doublings)


BROKER_ACK_TIMEOUT_SECONDS = 1800
"""Time a consumer has to ack a message before RabbitMQ gives it out again: the broker's default,
which `infra/rabbitmq/rabbitmq.conf` keeps (https://www.rabbitmq.com/docs/consumers)."""


class WorkerSettings(
    DatabaseSettings,
    BrokerSettings,
    HeartbeatSettings,
    AiModelSettings,
    StuckDocumentSettings,
    ScheduleSettings,
):
    """The worker service."""

    ingest_concurrency: int = Field(default=1, ge=1)
    """Ingest jobs the worker runs at the same time (the prefetch of its channel)."""
    ingest_max_attempts: int = Field(default=5, ge=1)
    """Tries of an ingest job that keeps failing transiently, before the Document fails."""
    ingest_timeout_seconds: float = Field(default=300.0, gt=0)
    """Time one try may take to split, embed and index a Document."""

    @override
    def broken_rules(self) -> Iterator[str]:
        """Add the two limits on the time of one try.

        * A Document waiting for its last retry must not count as stuck, or reconciliation queues
          it again and uses up an attempt (FM-72). Its stuck timer starts with a try, so it runs
          for that try and the delay after it.
        * A try, and the publishing of its follow-up job, must end before RabbitMQ gives up on the
          ack, or the broker delivers the job again while it is still running (FM-73).
        """
        yield from super().broken_rules()
        retried = self.ingest_max_attempts > 1
        backoff = ingest_backoff(self.ingest_max_attempts - 1) if retried else timedelta()
        busy_seconds = self.ingest_timeout_seconds + backoff.total_seconds()
        if self.documents_stuck_after_seconds <= busy_seconds:
            yield (
                "DOCUMENTS_STUCK_AFTER_SECONDS: must be greater than INGEST_TIMEOUT_SECONDS plus "
                f"the longest retry delay for INGEST_MAX_ATTEMPTS ({busy_seconds:g} in all)"
            )
        if (
            self.ingest_timeout_seconds + self.rabbitmq_timeout_seconds
            >= BROKER_ACK_TIMEOUT_SECONDS
        ):
            yield (
                "INGEST_TIMEOUT_SECONDS: together with RABBITMQ_TIMEOUT_SECONDS, must be less than "
                f"{BROKER_ACK_TIMEOUT_SECONDS}, the time RabbitMQ waits for an ack"
            )


class SchedulerSettings(BrokerSettings, HeartbeatSettings, ScheduleSettings):
    """The scheduler service: no database access."""
