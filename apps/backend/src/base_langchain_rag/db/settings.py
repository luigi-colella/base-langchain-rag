"""The configuration of the migrate service: every variable it uses, with default and limits.

Alembic's command line reads it too.

How variables are read, and what `WIRING` and `FIXED` mean: `base_langchain_rag.configuration`.
"""

from typing import Annotated

from pydantic import Field, SecretStr
from sqlalchemy import URL

from base_langchain_rag.configuration import WIRING, ServiceSettings, postgres_url


class DatabaseSettings(ServiceSettings):
    """The migrate service: it needs the database only."""

    postgres_host: Annotated[str, WIRING] = "localhost"
    postgres_port: Annotated[int, WIRING] = Field(default=5432, ge=1, le=65535)
    postgres_db: str = "base_langchain_rag"
    """The bundled postgres service creates the database and its user at its first start only."""
    postgres_user: str = "base_langchain_rag"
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
