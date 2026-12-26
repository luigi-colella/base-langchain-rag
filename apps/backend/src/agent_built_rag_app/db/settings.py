"""The configuration of the migrate service: every variable it uses, with default and limits.

Alembic's command line reads it too.

How they are read: `agent_built_rag_app.configuration`.
"""

from pydantic import Field, SecretStr
from sqlalchemy import URL

from agent_built_rag_app.configuration import ServiceSettings, postgres_url


class DatabaseSettings(ServiceSettings):
    """The migrate service: it needs the database only."""

    # `compose.yaml` sets the host and port.

    postgres_host: str = "localhost"
    postgres_port: int = Field(default=5432, ge=1, le=65535)
    postgres_db: str = "agent_built_rag_app"
    """The bundled postgres service creates the database and its user at its first start only."""
    postgres_user: str = "agent_built_rag_app"
    postgres_password: SecretStr
    """Required."""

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
