"""Each indexed Document records the version of the splitting rules that made its Chunks.

See docs/architecture.md#ingestion.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-24 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply the revision; Documents indexed before it were split by version 1 of the rules."""
    op.add_column("documents", sa.Column("splitter_version", sa.SmallInteger(), nullable=True))
    op.execute("UPDATE documents SET splitter_version = 1 WHERE status = 'indexed'")
    op.create_check_constraint(
        op.f("ck_documents_splitter_version_iff_indexed"),
        "documents",
        "(status = 'indexed') = (splitter_version IS NOT NULL)",
    )


def downgrade() -> None:
    """Revert the revision."""
    op.drop_constraint(
        op.f("ck_documents_splitter_version_iff_indexed"), "documents", type_="check"
    )
    op.drop_column("documents", "splitter_version")
