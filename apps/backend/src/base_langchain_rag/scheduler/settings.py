"""The configuration of the scheduler: every variable it uses, with its default, limits and rules.

How variables are read, and what `WIRING` and `FIXED` mean: `base_langchain_rag.configuration`.
"""

import tempfile
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
from typing import Annotated, override

from pydantic import Field, SecretStr

from base_langchain_rag.configuration import FIXED, WIRING, ServiceSettings, amqp_url
from base_langchain_rag.messaging.queues import Queue


class SchedulerSettings(ServiceSettings):
    """The scheduler service: no database access."""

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

    # Scheduled Jobs (docs/architecture.md#maintenance). The api, the worker and the scheduler must
    # agree on the intervals: the scheduler publishes each Job once per interval.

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
        """Check that a heartbeat does not expire before the next one is due.

        Otherwise the healthcheck reports a working service as unhealthy.
        """
        if self.heartbeat_max_age_seconds <= self.heartbeat_interval_seconds:
            yield "HEARTBEAT_MAX_AGE_SECONDS: must be greater than HEARTBEAT_INTERVAL_SECONDS"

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
    def intervals(self) -> dict[Queue, timedelta]:
        """The interval of every scheduled Job, by queue."""
        return {
            Queue.DOCUMENTS_RECONCILE: timedelta(seconds=self.reconcile_interval_seconds),
            Queue.UPLOADS_PURGE_EXPIRED: timedelta(seconds=self.purge_expired_interval_seconds),
        }
