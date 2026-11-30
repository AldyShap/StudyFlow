"""align task fields and add month goals

Revision ID: c35e67b2401d
Revises: 7c4a91e2f6b0
Create Date: 2026-11-27 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "c35e67b2401d"
down_revision: Union[str, Sequence[str], None] = "7c4a91e2f6b0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    task_columns = {column["name"] for column in inspector.get_columns("tasks")}

    if "is_done" in task_columns and "status" not in task_columns:
        op.alter_column(
            "tasks",
            "is_done",
            new_column_name="status",
            existing_type=postgresql.ENUM("completed", "in_progress", name="status"),
            existing_nullable=False,
        )
    elif "is_done" in task_columns and "status" in task_columns:
        raise RuntimeError("Both tasks.is_done and tasks.status exist; resolve the duplicate columns first.")

    for column in (
        sa.Column("deadline", sa.DateTime(), nullable=True),
        sa.Column("category", sa.String(length=50), nullable=True),
        sa.Column("completed_at", sa.DateTime(), nullable=True),
    ):
        if column.name not in task_columns:
            op.add_column("tasks", column)

    if "month_goals" not in set(inspector.get_table_names()):
        op.create_table(
            "month_goals",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("status", sa.Boolean(), nullable=False),
            sa.Column("month_period", sa.Date(), nullable=False),
            sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )


def downgrade() -> None:
    op.drop_table("month_goals")
    op.drop_column("tasks", "completed_at")
    op.drop_column("tasks", "category")
    op.drop_column("tasks", "deadline")
    op.alter_column(
        "tasks",
        "status",
        new_column_name="is_done",
        existing_type=postgresql.ENUM("completed", "in_progress", name="status"),
        existing_nullable=False,
    )
