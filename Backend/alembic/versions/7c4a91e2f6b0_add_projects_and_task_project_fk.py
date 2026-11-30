"""add projects and task project foreign key

Revision ID: 7c4a91e2f6b0
Revises: f85a87f428b4
Create Date: 2026-11-27 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "7c4a91e2f6b0"
down_revision: Union[str, Sequence[str], None] = "f85a87f428b4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "projects" not in tables:
        op.create_table(
            "projects",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("description", sa.String(), nullable=True),
            sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
            sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
            sa.Column("deadline", sa.DateTime(), nullable=True),
            sa.Column("category", sa.String(length=50), nullable=True),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="projects_user_id_fkey", ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id", name="projects_pkey"),
        )

    task_columns = {column["name"] for column in inspector.get_columns("tasks")}
    if "project_id" not in task_columns:
        op.add_column("tasks", sa.Column("project_id", sa.Integer(), nullable=True))

    foreign_keys = inspector.get_foreign_keys("tasks")
    project_fk_exists = any(
        fk.get("constrained_columns") == ["project_id"]
        and fk.get("referred_table") == "projects"
        for fk in foreign_keys
    )
    if not project_fk_exists:
        op.create_foreign_key(
            "tasks_project_id_fkey",
            "tasks",
            "projects",
            ["project_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    op.drop_constraint("tasks_project_id_fkey", "tasks", type_="foreignkey")
    op.drop_column("tasks", "project_id")
    op.drop_table("projects")
