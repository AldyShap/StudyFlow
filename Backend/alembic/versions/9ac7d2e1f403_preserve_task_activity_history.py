"""Preserve task activity when its task is deleted."""
from alembic import op
import sqlalchemy as sa

revision = "9ac7d2e1f403"
down_revision = "f85a87f428b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("task_activities_task_id_fkey", "task_activities", type_="foreignkey")
    op.alter_column("task_activities", "task_id", existing_type=sa.Integer(), nullable=True)
    op.create_foreign_key("task_activities_task_id_fkey", "task_activities", "tasks", ["task_id"], ["id"], ondelete="SET NULL")


def downgrade() -> None:
    # Cannot safely restore NOT NULL after deleted-task events have been retained.
    op.drop_constraint("task_activities_task_id_fkey", "task_activities", type_="foreignkey")
    op.execute("DELETE FROM task_activities WHERE task_id IS NULL")
    op.alter_column("task_activities", "task_id", existing_type=sa.Integer(), nullable=False)
    op.create_foreign_key("task_activities_task_id_fkey", "task_activities", "tasks", ["task_id"], ["id"], ondelete="CASCADE")
