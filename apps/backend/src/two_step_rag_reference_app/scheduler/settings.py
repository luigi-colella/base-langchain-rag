"""The configuration of the scheduler: every variable it uses, with its default and limits.

How they are read: `two_step_rag_reference_app.configuration`.
"""

import tempfile
from datetime import timedelta
from pathlib import Path

from pydantic import Field, SecretStr

from two_step_rag_reference_app.configuration import ServiceSettings, amqp_url
from two_step_rag_reference_app.messaging.queues import Queue

HEARTBEAT_FILE = Path(tempfile.gettempdir()) / "two-step-rag-reference-app.heartbeat"
"""Touched by the service, read by its Docker healthcheck."""
HEARTBEAT_INTERVAL_SECONDS = 10
HEARTBEAT_MAX_AGE_SECONDS = 60
"""Age after which the healthcheck reports the service unhealthy; several intervals long."""


class SchedulerSettings(ServiceSettings):
    """The scheduler service: no database access."""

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

    # Scheduled Jobs (docs/non-functional/services.md#maintenance). The api, the worker and the
    # scheduler must
    # agree on the intervals: the scheduler publishes each Job once per interval.

    reconcile_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.documents.reconcile`."""
    purge_expired_interval_seconds: int = Field(default=900, ge=1)
    """Interval of `scheduler.uploads.purge-expired`."""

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
