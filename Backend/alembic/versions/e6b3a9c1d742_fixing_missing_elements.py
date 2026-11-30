"""repair task status column name

Revision ID: e6b3a9c1d742
Revises: c35e67b2401d
Create Date: 2026-11-27

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "e6b3a9c1d742"
down_revision: Union[str, Sequence[str], None] = "c35e67b2401d"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    columns = {column["name"] for column in inspector.get_columns("tasks")}

    if "is_done" in columns and "status" not in columns:
        op.alter_column("tasks", "is_done", new_column_name="status")
    elif "is_done" in columns and "status" in columns:
        raise RuntimeError(
            "Both tasks.is_done and tasks.status exist; resolve the duplicate "
            "columns before applying this migration."
        )
    elif "status" not in columns:
        raise RuntimeError("Neither tasks.is_done nor tasks.status exists.")


def downgrade() -> None:
    # The preceding alignment migration owns the reverse rename.
    pass
