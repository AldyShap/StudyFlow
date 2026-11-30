"""Index task completion history for user-scoped reporting."""
from alembic import op

revision = "4b0d9a2e7c61"
down_revision = "9f31c0d2a745"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_task_activities_user_action_created",
        "task_activities",
        ["user_id", "action", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_task_activities_user_action_created", table_name="task_activities")
