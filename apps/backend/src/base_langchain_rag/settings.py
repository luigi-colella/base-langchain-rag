"""Configuration read from environment variables.

Each service reads only the groups it needs, so a service never requires a credential it does
not use (the scheduler has no database access, for example). Every variable is documented in
`.env.example` at the repository root.
"""

import tempfile
from datetime import timedelta
from pathlib import Path
from typing import Annotated, Self
from urllib.parse import quote

from limits import parse
from pydantic import AfterValidator, Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

from base_langchain_rag.messaging.queues import Queue


class _Settings(BaseSettings):
    model_config = SettingsConfigDict(frozen=True, extra="ignore", env_ignore_empty=True)

    @classmethod
    def from_env(cls) -> Self:
        """Read the settings from the environment; a missing required variable raises."""
        return cls()


class DatabaseSettings(_Settings):
    """PostgreSQL connection (`POSTGRES_*`)."""

    postgres_host: str = "localhost"
    postgres_port: int = Field(default=5432, ge=1, le=65535)
    postgres_db: str = "base_langchain_rag"
    postgres_user: str = "base_langchain_rag"
    postgres_password: SecretStr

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

    rabbitmq_host: str = "localhost"
    rabbitmq_port: int = Field(default=5672, ge=1, le=65535)
    rabbitmq_vhost: str = "/"
    rabbitmq_user: str = "base_langchain_rag"
    rabbitmq_password: SecretStr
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
    """Liveness of the services without an HTTP server (`HEARTBEAT_*`)."""

    heartbeat_file: Path = Path(tempfile.gettempdir()) / "base-langchain-rag.heartbeat"
    heartbeat_interval_seconds: float = Field(default=10.0, gt=0)
    heartbeat_max_age_seconds: float = Field(default=60.0, gt=0)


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
    purge_job_runs_interval_seconds: int = Field(default=3600, ge=1)
    """Interval of `scheduler.jobs.purge-runs`."""

    def interval(self, queue: Queue) -> timedelta:
        """Return the interval of a scheduler queue's Job; `ValueError` for any other queue."""
        match queue:
            case Queue.DOCUMENTS_RECONCILE:
                seconds = self.reconcile_interval_seconds
            case Queue.UPLOADS_PURGE_EXPIRED:
                seconds = self.purge_expired_interval_seconds
            case Queue.JOBS_PURGE_RUNS:
                seconds = self.purge_job_runs_interval_seconds
            case _:
                message = f"{queue.value} is not a scheduler queue"
                raise ValueError(message)
        return timedelta(seconds=seconds)

    @property
    def intervals(self) -> dict[Queue, timedelta]:
        """The interval of every scheduled Job, by queue."""
        return {queue: self.interval(queue) for queue in Queue if queue.is_scheduled}


class JobRunRetentionSettings(ScheduleSettings):
    """How long the worker keeps the runs of scheduled Jobs (`JOB_RUNS_RETENTION_SECONDS`).

    `scheduler.jobs.purge-runs` deletes older `job_runs` rows, except the last run of each Job.
    The worker skips a Job older than one interval before claiming its key, so the retention must
    exceed one interval of every Job: a copy of a Job whose key was deleted is then stale.
    """

    job_runs_retention_seconds: int = Field(default=604_800, ge=1)
    """Age after which a run is deleted from `job_runs` (7 days by default)."""

    @model_validator(mode="after")
    def _keep_runs_for_more_than_one_interval(self) -> Self:
        retention = self.job_runs_retention
        short = [queue.value for queue, every in self.intervals.items() if retention <= every]
        if short:
            message = (
                "job_runs_retention_seconds must exceed the interval of every scheduled Job "
                f"(JOB_RUNS_RETENTION_SECONDS): {', '.join(short)}"
            )
            raise ValueError(message)
        return self

    @property
    def job_runs_retention(self) -> timedelta:
        """`job_runs_retention_seconds` as a duration."""
        return timedelta(seconds=self.job_runs_retention_seconds)


class StuckDocumentSettings(_Settings):
    """When a Document in ingestion counts as stuck (`DOCUMENTS_STUCK_AFTER_SECONDS`)."""

    documents_stuck_after_seconds: float = Field(default=900.0, gt=0)
    """Time in `pending` or `processing` after which a Document can be retried by the user and
    is queued again by reconciliation."""

    @property
    def documents_stuck_after(self) -> timedelta:
        """`documents_stuck_after_seconds` as a duration."""
        return timedelta(seconds=self.documents_stuck_after_seconds)


class EmbeddingSettings(_Settings):
    """The Gemini API, which embeds Chunks and Questions (`GOOGLE_API_KEY`).

    See docs/architecture.md#models.
    """

    google_api_key: SecretStr | None = None
    """Required unless the fake models are on; see `AiModelSettings`."""


class FakeModelSettings(_Settings):
    """Deterministic fake AI models, for end-to-end tests only (`FAKE_AI_MODELS`).

    See docs/architecture.md#fake-models.
    """

    fake_ai_models: bool = False
    """Embed and answer with deterministic fakes instead of Gemini: answers are not real."""


class AiModelSettings(EmbeddingSettings, FakeModelSettings):
    """The AI models of the api and the worker: Gemini, or the fakes of end-to-end tests.

    The Gemini key is required only when the real models are used: the fakes never call Gemini.
    """

    @model_validator(mode="after")
    def _require_the_gemini_key_for_real_models(self) -> Self:
        if self.google_api_key is None and not self.fake_ai_models:
            message = "google_api_key is required unless fake_ai_models is true (GOOGLE_API_KEY)"
            raise ValueError(message)
        return self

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
    must be installed and its credentials set (for `google_genai`, `GOOGLE_API_KEY`)."""
    retrieval_min_similarity: float = Field(default=0.6, ge=0, le=1)
    """Cosine similarity a Chunk needs to pass the retrieval cutoff, unless it matches the
    Question's words in full-text search (docs/architecture.md#retrieval)."""
    retrieval_top_k: int = Field(default=6, ge=1, le=20)
    """Chunks given to the chat model at most."""
    langsmith_tracing: bool = False
    """Send traces of the RAG graph to LangSmith (docs/architecture.md#observability); the other
    `LANGSMITH_*` variables are read by the LangSmith client."""


class ApiSettings(
    DatabaseSettings,
    BrokerSettings,
    StuckDocumentSettings,
    ScheduleSettings,
    AiModelSettings,
    QuestionSettings,
):
    """The api service (`API_*`, `READINESS_*`, `FORWARDED_ALLOW_IPS`, `RATE_LIMIT_*`, ...)."""

    api_host: str = "0.0.0.0"  # noqa: S104 - the api listens on every interface of its container
    api_port: int = Field(default=8000, ge=1, le=65535)
    readiness_timeout_seconds: float = Field(default=2.0, gt=0)
    forwarded_allow_ips: str = "127.0.0.1"
    """Peers whose `X-Forwarded-For` header gives the client address (uvicorn's setting)."""
    rate_limit_api: RateLimit = "600/minute"
    """Requests per client address to any `/api` route."""
    rate_limit_uploads: RateLimit = "30/minute"
    """Requests per client address that upload, confirm, replace or retry Documents."""


class WorkerSettings(
    DatabaseSettings,
    BrokerSettings,
    HeartbeatSettings,
    AiModelSettings,
    StuckDocumentSettings,
    JobRunRetentionSettings,
):
    """The worker service (`INGEST_*`, `JOB_RUNS_RETENTION_SECONDS`)."""

    ingest_concurrency: int = Field(default=1, ge=1)
    """Ingest jobs the worker runs at the same time (the prefetch of its channel)."""
    ingest_max_attempts: int = Field(default=5, ge=1)
    """Tries of an ingest job that keeps failing transiently, before the Document fails."""
    ingest_timeout_seconds: float = Field(default=300.0, gt=0)
    """Time one try may take to split, embed and index a Document."""


class SchedulerSettings(BrokerSettings, HeartbeatSettings, ScheduleSettings):
    """The scheduler service: no database access."""
