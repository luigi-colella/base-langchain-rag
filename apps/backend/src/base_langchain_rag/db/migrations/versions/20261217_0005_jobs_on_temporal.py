"""Jobs run on Temporal: drop the bookkeeping that RabbitMQ needed.

Temporal records each try and each scheduled run, so `job_runs` (idempotency of scheduled Jobs)
and `documents.ingest_attempts` (tries of an ingestion) go (docs/architecture.md#jobs).

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-17 23:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply the revision."""
    op.drop_index("ix_job_runs_queue_completed_at", table_name="job_runs")
    op.drop_table("job_runs")
    op.drop_constraint(
        op.f("ck_documents_ingest_attempts_not_negative"), "documents", type_="check"
    )
    op.drop_column("documents", "ingest_attempts")


def downgrade() -> None:
    """Revert the revision."""
    op.add_column(
        "documents",
        sa.Column("ingest_attempts", sa.Integer(), server_default="0", nullable=False),
    )
    op.create_check_constraint(
        op.f("ck_documents_ingest_attempts_not_negative"), "documents", "ingest_attempts >= 0"
    )
    op.create_table(
        "job_runs",
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        sa.Column("queue", sa.Text(), nullable=False),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "completed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("idempotency_key", name=op.f("pk_job_runs")),
    )
    op.create_index(
        "ix_job_runs_queue_completed_at", "job_runs", ["queue", "completed_at"], unique=False
    )
