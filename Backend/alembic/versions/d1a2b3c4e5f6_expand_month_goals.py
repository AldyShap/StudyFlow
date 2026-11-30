"""expand month goals with descriptions and manual progress

Revision ID: d1a2b3c4e5f6
Revises: b487e21c9d01
Create Date: 2026-11-28
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "d1a2b3c4e5f6"
down_revision: Union[str, Sequence[str], None] = "b487e21c9d01"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {column["name"]: column for column in inspector.get_columns("month_goals")}
    if "status" not in columns and "is_done" in columns:
        op.alter_column("month_goals", "is_done", new_column_name="status")
        columns["status"] = columns.pop("is_done")
    elif "status" not in columns:
        op.add_column("month_goals", sa.Column("status", sa.String(20), server_default="active", nullable=False))
        columns["status"] = {"type": sa.String(20)}

    month_type = columns["month_period"]["type"]
    if isinstance(month_type, sa.String):
        if bind.dialect.name == "postgresql":
            invalid_count = bind.execute(sa.text(
                "SELECT count(*) FROM month_goals WHERE month_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'"
            )).scalar_one()
            if invalid_count:
                raise RuntimeError("month_goals contains invalid YYYY-MM values; correct them before migration.")
            op.alter_column(
                "month_goals", "month_period", type_=sa.Date(), existing_type=month_type,
                postgresql_using="to_date(month_period || '-01', 'YYYY-MM-DD')",
            )
        else:
            op.alter_column("month_goals", "month_period", type_=sa.Date(), existing_type=month_type)

    if "description" not in columns:
        op.add_column("month_goals", sa.Column("description", sa.Text(), nullable=True))
    if "category" not in columns:
        op.add_column("month_goals", sa.Column("category", sa.String(50), nullable=True))
    if "progress" not in columns:
        op.add_column("month_goals", sa.Column("progress", sa.Integer(), server_default="0", nullable=False))
    if "updated_at" not in columns:
        op.add_column("month_goals", sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False))

    status_type = columns["status"]["type"]
    if isinstance(status_type, sa.Boolean):
        if bind.dialect.name == "postgresql":
            op.alter_column(
                "month_goals", "status", type_=sa.String(20), existing_type=sa.Boolean(),
                postgresql_using="CASE WHEN status THEN 'completed' ELSE 'active' END",
                server_default="active", nullable=False,
            )
        else:
            op.alter_column("month_goals", "status", type_=sa.String(20), existing_type=sa.Boolean(),
                            server_default="active", nullable=False)
            op.execute("UPDATE month_goals SET status = CASE WHEN status = 1 THEN 'completed' ELSE 'active' END")

    existing_indexes = {index["name"] for index in inspector.get_indexes("month_goals")}
    if "ix_month_goals_user_month" not in existing_indexes:
        op.create_index("ix_month_goals_user_month", "month_goals", ["user_id", "month_period"])
    existing_checks = {constraint["name"] for constraint in inspector.get_check_constraints("month_goals")}
    if "ck_month_goals_progress_range" not in existing_checks:
        op.create_check_constraint("ck_month_goals_progress_range", "month_goals", "progress >= 0 AND progress <= 100")
    if "ck_month_goals_month_period_range" not in existing_checks:
        op.create_check_constraint(
            "ck_month_goals_month_period_range", "month_goals",
            "month_period >= '1900-01-01' AND month_period <= '9999-12-01'",
        )
    if "ck_month_goals_status_values" not in existing_checks:
        op.create_check_constraint(
            "ck_month_goals_status_values", "month_goals",
            "status IN ('active', 'completed', 'cancelled')",
        )


def downgrade() -> None:
    op.drop_constraint("ck_month_goals_month_period_range", "month_goals", type_="check")
    op.drop_constraint("ck_month_goals_progress_range", "month_goals", type_="check")
    op.drop_constraint("ck_month_goals_status_values", "month_goals", type_="check")
    op.drop_index("ix_month_goals_user_month", table_name="month_goals")
    op.drop_column("month_goals", "updated_at")
    op.drop_column("month_goals", "progress")
    op.drop_column("month_goals", "category")
    op.drop_column("month_goals", "description")
    # Keep the string status column on downgrade so historical statuses are not lost.
