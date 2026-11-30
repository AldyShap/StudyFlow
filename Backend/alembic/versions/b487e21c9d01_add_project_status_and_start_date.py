"""add project lifecycle status and start date

Revision ID: b487e21c9d01
Revises: e6b3a9c1d742
Create Date: 2026-11-28

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b487e21c9d01"
down_revision: Union[str, Sequence[str], None] = "e6b3a9c1d742"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("start_date", sa.Date(), nullable=True))
    op.add_column(
        "projects",
        sa.Column(
            "status",
            sa.String(length=20),
            server_default="planned",
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("projects", "status")
    op.drop_column("projects", "start_date")
