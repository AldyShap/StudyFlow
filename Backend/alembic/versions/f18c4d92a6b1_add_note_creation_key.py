"""Add a per-user key for retrying note creation safely."""
from alembic import op
import sqlalchemy as sa

revision = "f18c4d92a6b1"
down_revision = "e2a4c6d8f010"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("notes", sa.Column("creation_key", sa.Uuid(), nullable=True))
    op.create_unique_constraint("uq_notes_user_creation_key", "notes", ["user_id", "creation_key"])


def downgrade():
    op.drop_constraint("uq_notes_user_creation_key", "notes", type_="unique")
    op.drop_column("notes", "creation_key")
