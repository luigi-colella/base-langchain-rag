"""The connection to the tests' broker, which each service's settings take as `rabbitmq_*`."""

from pydantic import BaseModel, SecretStr

from two_step_rag_reference_app.configuration import amqp_url


class BrokerSettings(BaseModel, frozen=True):
    """Where the broker is and who connects to it."""

    rabbitmq_host: str
    rabbitmq_port: int
    rabbitmq_user: str
    rabbitmq_password: SecretStr

    @property
    def rabbitmq_url(self) -> str:
        """The broker's URL."""
        return amqp_url(
            self.rabbitmq_host, self.rabbitmq_port, "/", self.rabbitmq_user, self.rabbitmq_password
        )
