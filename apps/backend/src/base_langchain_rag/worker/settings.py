"""The configuration of the worker: every variable it uses, with its default, limits and rules.

How variables are read, and what `WIRING` and `FIXED` mean: `base_langchain_rag.configuration`.
"""

import tempfile
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
from typing import Annotated, override

from pydantic import Field, SecretStr
from sqlalchemy import URL

from base_langchain_rag.configuration import (
    FIXED,
    WIRING,
    AppEnv,
    ServiceSettings,
    amqp_url,
    postgres_url,
)
from base_langchain_rag.messaging.queues import Queue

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


class WorkerSettings(ServiceSettings):
    """The worker service."""

    # PostgreSQL

    postgres_host: Annotated[str, WIRING] = "localhost"
    postgres_port: Annotated[int, WIRING] = Field(default=5432, ge=1, le=65535)
    postgres_db: str = "base_langchain_rag"
    """The bundled postgres service creates the database and its user at its first start only."""
    postgres_user: str = "base_langchain_rag"
    postgres_password: SecretStr
    """Required."""

    # RabbitMQ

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

    # AI models (docs/architecture.md#models, docs/architecture.md#fake-models)

    app_env: Annotated[AppEnv, WIRING] = AppEnv.PRODUCTION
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
    ingest_timeout_seconds: float = Field(default=300.0, gt=0)
    """Time one try may take to split, embed and index a Document."""

    # Scheduled Jobs (docs/architecture.md#maintenance). The api, the worker and the scheduler must
    # agree on the intervals: the worker skips a Job older than one.

    reconcile_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.documents.reconcile`."""
    purge_expired_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.uploads.purge-expired`."""

    # Liveness

    heartbeat_file: Annotated[Path, FIXED] = (
        Path(tempfile.gettempdir()) / "base-langchain-rag.heartbeat"
    )
    """Touched by the service, read by its Docker healthcheck."""
    heartbeat_interval_seconds: Annotated[float, FIXED] = Field(default=10.0, gt=0)
    heartbeat_max_age_seconds: Annotated[float, FIXED] = Field(default=60.0, gt=0)
    """Age after which the healthcheck reports the service unhealthy."""

    @override
    def broken_rules(self) -> Iterator[str]:
        """Check the rules between variables.

        * Production runs the real models (FM-65, FM-70).
        * A heartbeat must not expire before the next one is due, or the healthcheck reports a
          working service as unhealthy.
        * A Document waiting for its last retry must not count as stuck, or reconciliation queues
          it again and uses up an attempt (FM-72). Its stuck timer starts with a try, so it runs
          for that try and the delay after it.
        * A try, and the publishing of its follow-up job, must end before RabbitMQ gives up on the
          ack, or the broker delivers the job again while it is still running (FM-73).
        """
        if self.app_env is AppEnv.PRODUCTION:
            if self.google_api_key is None:
                yield "GOOGLE_API_KEY: required when APP_ENV is production"
            if self.fake_ai_models:
                yield "FAKE_AI_MODELS: must not be true when APP_ENV is production"
        if self.heartbeat_max_age_seconds <= self.heartbeat_interval_seconds:
            yield "HEARTBEAT_MAX_AGE_SECONDS: must be greater than HEARTBEAT_INTERVAL_SECONDS"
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
