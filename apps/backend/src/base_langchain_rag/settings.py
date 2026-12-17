"""Configuration read from environment variables.

Each service reads only the groups it needs, so a service never requires a credential it does
not use (the worker has no rate limits, for example). Every variable is documented in
`.env.example` at the repository root.
"""

from datetime import timedelta
from typing import Annotated, Self

from limits import parse
from pydantic import AfterValidator, Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL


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


class TemporalSettings(_Settings):
    """The Temporal server that runs the jobs (`TEMPORAL_*`, docs/architecture.md#jobs)."""

    temporal_address: str = "localhost:7233"
    temporal_namespace: str = Field(default="base-langchain-rag", min_length=1)
    temporal_timeout_seconds: float = Field(default=10.0, gt=0)
    """Time a call to Temporal may take, such as starting an ingestion."""

    @property
    def temporal_timeout(self) -> timedelta:
        """`temporal_timeout_seconds` as a duration."""
        return timedelta(seconds=self.temporal_timeout_seconds)


class IngestSettings(_Settings):
    """Limits of one Document's ingestion (`INGEST_MAX_ATTEMPTS`, `INGEST_TIMEOUT_SECONDS`).

    The api gives them to each ingestion it starts (docs/architecture.md#jobs).
    """

    ingest_max_attempts: int = Field(default=5, ge=1)
    """Tries of an ingestion that keeps failing transiently, before the Document fails."""
    ingest_timeout_seconds: float = Field(default=300.0, gt=0)
    """Time one try may take to split, embed and index a Document."""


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
    """Interval of the purge of expired Pending Uploads (`PURGE_EXPIRED_INTERVAL_SECONDS`).

    The `migrate` service writes it into the Temporal schedule (docs/architecture.md#jobs).
    """

    purge_expired_interval_seconds: int = Field(default=900, ge=10)
    """Interval of the `purge-expired-uploads` schedule; Temporal needs at least 10 seconds."""

    @property
    def purge_expired_interval(self) -> timedelta:
        """`purge_expired_interval_seconds` as a duration."""
        return timedelta(seconds=self.purge_expired_interval_seconds)


class StuckDocumentSettings(_Settings):
    """When a Document in ingestion counts as stuck (`DOCUMENTS_STUCK_AFTER_SECONDS`)."""

    documents_stuck_after_seconds: float = Field(default=900.0, gt=0)
    """Time in `pending` or `processing` after which a Document can be retried by the user."""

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
    TemporalSettings,
    IngestSettings,
    StuckDocumentSettings,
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


class WorkerSettings(DatabaseSettings, TemporalSettings, AiModelSettings):
    """The worker service (`INGEST_CONCURRENCY`)."""

    ingest_concurrency: int = Field(default=1, ge=1)
    """Activities the worker runs at the same time."""


class MigrateSettings(DatabaseSettings, TemporalSettings, ScheduleSettings):
    """The `migrate` service: the database schema, the Temporal namespace and its schedule."""
