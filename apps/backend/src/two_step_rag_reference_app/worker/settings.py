"""The configuration of the worker: every variable it uses, with its default, limits and rules.

How they are read: `two_step_rag_reference_app.configuration`.
"""

import tempfile
from datetime import timedelta
from pathlib import Path
from typing import Self

from pydantic import Field, SecretStr, model_validator
from sqlalchemy import URL

from two_step_rag_reference_app.configuration import (
    AppEnv,
    ServiceSettings,
    amqp_url,
    postgres_url,
)
from two_step_rag_reference_app.messaging.queues import Queue

INGEST_BACKOFF_BASE = timedelta(seconds=10)
"""Longest delay before the second try of an ingest job; it doubles at every further try."""
INGEST_BACKOFF_MAXIMUM = timedelta(minutes=10)
"""Longest delay between two tries of an ingest job."""


def ingest_backoff(attempt: int) -> timedelta:
    """Return the longest delay between try `attempt` (from 1) of an ingest job and the next."""
    doublings = min(attempt - 1, 10)  # far past the maximum: keeps the power small
    return min(INGEST_BACKOFF_MAXIMUM, INGEST_BACKOFF_BASE * 2**doublings)


HEARTBEAT_FILE = Path(tempfile.gettempdir()) / "two-step-rag-reference-app.heartbeat"
"""Touched by the service, read by its Docker healthcheck."""
HEARTBEAT_INTERVAL_SECONDS = 10
HEARTBEAT_MAX_AGE_SECONDS = 60
"""Age after which the healthcheck reports the service unhealthy; several intervals long."""


class WorkerSettings(ServiceSettings):
    """The worker service."""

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

    # Ingestion

    documents_stuck_after_seconds: float = Field(default=900.0, gt=0)
    """Time in `pending` or `processing` after which a Document can be retried by the user and
    is queued again by reconciliation."""

    ingest_concurrency: int = Field(default=1, ge=1)
    """Ingest jobs the worker runs at the same time (the prefetch of its channel)."""
    ingest_max_attempts: int = Field(default=5, ge=1)
    """Tries of an ingest job that keeps failing transiently, before the Document fails."""
    ingest_timeout_seconds: float = Field(default=300.0, gt=0, le=1700)
    """Time one try may take to split, embed and index a Document. RabbitMQ delivers a job again
    if it is not acked within 30 minutes (https://www.rabbitmq.com/docs/consumers): the limits of
    this variable and of `RABBITMQ_TIMEOUT_SECONDS`, for the follow-up job, add up to less
    (FM-73)."""

    # Scheduled Jobs (docs/non-functional/services.md#maintenance). The api, the worker and the
    # scheduler must
    # agree on the intervals: the worker skips a Job older than one.

    reconcile_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.documents.reconcile`."""
    purge_expired_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.uploads.purge-expired`."""

    @model_validator(mode="after")
    def _check_the_rules(self) -> Self:
        """Check the rules between variables.

        * Production runs the real models (FM-65, FM-70).
        * A Document waiting for its last retry must not count as stuck, or reconciliation queues
          it again and uses up an attempt (FM-72). Its stuck timer starts with a try, so it runs
          for that try and the delay after it.
        """
        broken: list[str] = []
        if self.app_env is AppEnv.PRODUCTION and self.google_api_key is None:
            broken.append("GOOGLE_API_KEY: required when APP_ENV is production")
        if self.app_env is AppEnv.PRODUCTION and self.fake_ai_models:
            broken.append("FAKE_AI_MODELS: must not be true when APP_ENV is production")
        retried = self.ingest_max_attempts > 1
        backoff = ingest_backoff(self.ingest_max_attempts - 1) if retried else timedelta()
        busy_seconds = self.ingest_timeout_seconds + backoff.total_seconds()
        if self.documents_stuck_after_seconds <= busy_seconds:
            broken.append(
                "DOCUMENTS_STUCK_AFTER_SECONDS: must be greater than INGEST_TIMEOUT_SECONDS plus "
                f"the longest retry delay for INGEST_MAX_ATTEMPTS ({busy_seconds:g} in all)"
            )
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
