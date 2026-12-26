"""The configuration of the api: every variable it uses, with its default, limits and rules.

How they are read: `two_step_rag_reference_app.configuration`.
"""

from datetime import timedelta
from typing import Annotated, Self

from limits import parse
from pydantic import AfterValidator, Field, SecretStr, model_validator
from sqlalchemy import URL

from two_step_rag_reference_app.configuration import (
    AppEnv,
    ServiceSettings,
    amqp_url,
    postgres_url,
)
from two_step_rag_reference_app.messaging.queues import Queue

API_HOST = "0.0.0.0"  # noqa: S104 - the api listens on every interface of its container
API_PORT = 8000
"""The port that Caddy, the compose files and the healthcheck expect."""
READINESS_TIMEOUT_SECONDS = 2.0
"""Time each check of `/readyz` may take."""


def _rate_limit(value: str) -> str:
    """Accept only the notation of the `limits` library, such as `30/minute`.

    See docs/non-functional/api.md#rate-limits.
    """
    try:
        parse(value)
    except ValueError as error:
        message = f"not a rate limit such as '30/minute': {value!r}"
        raise ValueError(message) from error
    return value


type RateLimit = Annotated[str, AfterValidator(_rate_limit)]


class ApiSettings(ServiceSettings):
    """The api service."""

    # HTTP server. `compose.yaml` sets the trusted peers.

    forwarded_allow_ips: str = "127.0.0.1"
    """Peers whose `X-Forwarded-For` header gives the client address (uvicorn's setting). Only the
    infrastructure knows whether something else than Caddy can reach the api
    (docs/non-functional/api.md#rate-limits)."""
    rate_limit_api: RateLimit = "600/minute"
    """Requests per client address to any `/api` route."""
    rate_limit_uploads: RateLimit = "30/minute"
    """Requests per client address that upload, confirm, replace or retry Documents."""

    # PostgreSQL. `compose.yaml` sets the host and port.

    postgres_host: str = "localhost"
    postgres_port: int = Field(default=5432, ge=1, le=65535)
    postgres_db: str = "two_step_rag_reference_app"
    """The bundled postgres service creates the database and its user at its first start only."""
    postgres_user: str = "two_step_rag_reference_app"
    postgres_password: SecretStr
    """Required."""

    # RabbitMQ. `compose.yaml` sets the host, port and virtual host.

    rabbitmq_host: str = "localhost"
    rabbitmq_port: int = Field(default=5672, ge=1, le=65535)
    rabbitmq_vhost: str = "/"
    rabbitmq_user: str = "two_step_rag_reference_app"
    """The bundled broker creates this user at every start, and checks its format
    (`infra/rabbitmq/entrypoint.sh`)."""
    rabbitmq_password: SecretStr
    """Required."""
    rabbitmq_timeout_seconds: float = Field(default=10.0, gt=0, le=60)
    """Time to connect to the broker, and for the broker to confirm a published message."""

    # AI models
    # (docs/non-functional/rag-pipeline.md#models, docs/non-functional/rag-pipeline.md#fake-models)

    app_env: AppEnv = AppEnv.PRODUCTION
    """`production` unless set, so that a forgotten setting gets the strict rules. `compose.yaml`
    sets `development`, `compose.production.yaml` sets `production`."""
    google_api_key: SecretStr | None = None
    """The Gemini API, which embeds Chunks and Questions and runs the default chat model. Required
    in production; in development, the fake models are used without it."""
    fake_ai_models: bool = False
    """Embed and answer with deterministic fakes instead of Gemini, also when there is a key:
    answers are not real. For end-to-end tests; refused in production."""

    # Questions (docs/non-functional/rag-pipeline.md#question-flow
    # and docs/non-functional/rag-pipeline.md#retrieval)

    chat_model: str = Field(default="google_genai:gemini-3.5-flash-lite", min_length=1)
    """`<provider>:<model>` for LangChain's `init_chat_model`; the provider's integration package
    must be installed and its credentials set (for `google_genai`, `GOOGLE_API_KEY`). The default is
    a light model, chosen for latency, cost and request quotas; a larger one may cite and abstain
    more reliably (docs/non-functional/observability.md#evaluating-with-langsmith)."""
    retrieval_min_similarity: float = Field(default=0.6, ge=0, le=1)
    """Cosine similarity a Chunk needs to pass the retrieval cutoff, unless it matches the
    Question's words in full-text search (docs/non-functional/rag-pipeline.md#retrieval)."""
    retrieval_top_k: int = Field(default=6, ge=1, le=20)
    """Chunks given to the chat model at most."""
    langsmith_tracing: bool = False
    """Send traces of the RAG graph to LangSmith
    (docs/non-functional/observability.md#observability)."""
    langsmith_api_key: SecretStr | None = None
    """Required when `LANGSMITH_TRACING` is true."""
    langsmith_endpoint: str = Field(
        default="https://eu.api.smith.langchain.com", pattern=r"^https?://"
    )
    """The LangSmith region: the EU one by default."""
    langsmith_project: str = "default"
    """The LangSmith project that gets the traces."""

    # Ingestion

    documents_stuck_after_seconds: float = Field(default=900.0, gt=0)
    """Time in `pending` or `processing` after which a Document can be retried by the user and
    is queued again by reconciliation."""

    # Scheduled Jobs (docs/non-functional/services.md#maintenance). The api, the worker and the
    # scheduler must
    # agree on the intervals: `/readyz` reports a Job that has not run for two.

    reconcile_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.documents.reconcile`."""
    purge_expired_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.uploads.purge-expired`."""

    @model_validator(mode="after")
    def _check_the_rules(self) -> Self:
        """Check the rules between variables.

        * Production runs the real models (FM-65, FM-70).
        * Tracing needs its key: without it LangSmith refuses every trace (FM-71).
        """
        broken: list[str] = []
        if self.app_env is AppEnv.PRODUCTION and self.google_api_key is None:
            broken.append("GOOGLE_API_KEY: required when APP_ENV is production")
        if self.app_env is AppEnv.PRODUCTION and self.fake_ai_models:
            broken.append("FAKE_AI_MODELS: must not be true when APP_ENV is production")
        if self.langsmith_tracing and self.langsmith_api_key is None:
            broken.append("LANGSMITH_API_KEY: required when LANGSMITH_TRACING is true")
        if broken:
            raise ValueError("\n".join(broken))
        return self

    @property
    def database_url(self) -> URL:
        """The database's URL, for SQLAlchemy."""
        return postgres_url(
            self.postgres_host,
            self.postgres_port,
            self.postgres_db,
            self.postgres_user,
            self.postgres_password,
        )

    @property
    def rabbitmq_url(self) -> str:
        """The broker's URL."""
        return amqp_url(
            self.rabbitmq_host,
            self.rabbitmq_port,
            self.rabbitmq_vhost,
            self.rabbitmq_user,
            self.rabbitmq_password,
        )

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

    @property
    def documents_stuck_after(self) -> timedelta:
        """`documents_stuck_after_seconds` as a duration."""
        return timedelta(seconds=self.documents_stuck_after_seconds)

    @property
    def intervals(self) -> dict[Queue, timedelta]:
        """The interval of every scheduled Job, by queue."""
        return {
            Queue.DOCUMENTS_RECONCILE: timedelta(seconds=self.reconcile_interval_seconds),
            Queue.UPLOADS_PURGE_EXPIRED: timedelta(seconds=self.purge_expired_interval_seconds),
        }
