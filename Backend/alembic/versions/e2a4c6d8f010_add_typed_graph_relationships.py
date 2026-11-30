"""Add typed graph relationships and migrate note links.

Revision ID: e2a4c6d8f010
Revises: 4b0d9a2e7c61
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "e2a4c6d8f010"
down_revision: Union[str, Sequence[str], None] = "4b0d9a2e7c61"
branch_labels = None
depends_on = None

ENTITIES = ("notes", "projects", "tasks", "month_goals")
ENDPOINTS = ("note", "project", "task", "goal")


def _key_expr(prefix: str) -> str:
    return "coalesce(" + ", ".join(
        f"'{entity}:' || {prefix}_{entity}_id" for entity in ENDPOINTS
    ) + ")"


def migrate_node_links(bind) -> int:
    """Validate and copy legacy directed links; retained separately for migration tests."""
    invalid = bind.execute(sa.text("""
        SELECT l.source_note_id, l.target_note_id
        FROM node_links l
        LEFT JOIN notes s ON s.id = l.source_note_id
        LEFT JOIN notes t ON t.id = l.target_note_id
        WHERE s.id IS NULL OR t.id IS NULL OR s.user_id <> t.user_id
           OR l.source_note_id = l.target_note_id
        LIMIT 1
    """)).first()
    if invalid:
        raise RuntimeError(
            "Cannot migrate node_links: missing endpoint, cross-user link, or self-link "
            f"({invalid.source_note_id}, {invalid.target_note_id}). Repair node_links and retry."
        )
    rows = bind.execute(sa.text("""
        SELECT l.source_note_id, l.target_note_id, s.user_id
        FROM node_links l JOIN notes s ON s.id = l.source_note_id
        ORDER BY l.source_note_id, l.target_note_id
    """)).mappings().all()
    inserted = 0
    for row in rows:
        result = bind.execute(sa.text("""
            INSERT INTO graph_relationships
                (user_id, source_note_id, target_note_id, relationship_type, origin,
                 legacy_node_link_source_id, legacy_node_link_target_id)
            VALUES (:user_id, :source_id, :target_id, 'references', 'node_link', :source_id, :target_id)
            ON CONFLICT (user_id, relationship_type, source_key, target_key) DO NOTHING
        """), {"user_id": row["user_id"], "source_id": row["source_note_id"], "target_id": row["target_note_id"]})
        inserted += result.rowcount
    return inserted


def delete_migrated_node_links(bind) -> None:
    bind.execute(sa.text("DELETE FROM graph_relationships WHERE origin = 'node_link' AND legacy_node_link_source_id IS NOT NULL AND legacy_node_link_target_id IS NOT NULL"))


def upgrade() -> None:
    for table in ENTITIES:
        op.create_unique_constraint(f"uq_{table}_id_user", table, ["id", "user_id"])

    cols = [
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer(), nullable=False),
    ]
    for side in ("source", "target"):
        for entity in ENDPOINTS:
            cols.append(sa.Column(f"{side}_{entity}_id", sa.Integer(), nullable=True))
    cols.extend([
        sa.Column("source_key", sa.String(), sa.Computed(_key_expr("source"), persisted=True), nullable=False),
        sa.Column("target_key", sa.String(), sa.Computed(_key_expr("target"), persisted=True), nullable=False),
        sa.Column("relationship_type", sa.String(24), nullable=False),
        sa.Column("origin", sa.String(24), server_default="user", nullable=False),
        sa.Column("legacy_node_link_source_id", sa.Integer(), nullable=True),
        sa.Column("legacy_node_link_target_id", sa.Integer(), nullable=True),
        sa.Column("created_by", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE", name="fk_graph_relationship_user"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL", name="fk_graph_relationship_creator"),
    ])

    for side in ("source", "target"):
        present = " + ".join(f"CASE WHEN {side}_{entity}_id IS NOT NULL THEN 1 ELSE 0 END" for entity in ENDPOINTS)
        cols.append(sa.CheckConstraint(f"({present}) = 1", name=f"ck_graph_relationship_{side}_one"))
        for entity, table in zip(ENDPOINTS, ENTITIES):
            cols.append(sa.ForeignKeyConstraint(
                [f"{side}_{entity}_id", "user_id"], [f"{table}.id", f"{table}.user_id"],
                ondelete="CASCADE", name=f"fk_graph_{side}_{entity}_user",
            ))
    cols.extend([
        sa.CheckConstraint("relationship_type IN ('references', 'related_to', 'depends_on', 'blocks')", name="ck_graph_relationship_type"),
        sa.CheckConstraint("origin IN ('user', 'node_link', 'note_content')", name="ck_graph_relationship_origin"),
        sa.CheckConstraint("relationship_type NOT IN ('depends_on', 'blocks') OR (source_task_id IS NOT NULL AND target_task_id IS NOT NULL)", name="ck_graph_dependency_tasks_only"),
        sa.CheckConstraint("relationship_type <> 'related_to' OR source_key < target_key", name="ck_graph_related_canonical"),
        sa.CheckConstraint("source_key <> target_key", name="ck_graph_no_self_reference"),
        sa.UniqueConstraint("user_id", "relationship_type", "source_key", "target_key", name="uq_graph_relationship_endpoints"),
        sa.UniqueConstraint("legacy_node_link_source_id", "legacy_node_link_target_id", name="uq_graph_legacy_node_link_pair"),
    ])
    op.create_table("graph_relationships", *cols)
    op.create_index("ix_graph_relationships_user_source", "graph_relationships", ["user_id", "source_key"])
    op.create_index("ix_graph_relationships_user_target", "graph_relationships", ["user_id", "target_key"])
    op.create_index("ix_graph_relationships_user_type", "graph_relationships", ["user_id", "relationship_type"])

    migrate_node_links(op.get_bind())


def downgrade() -> None:
    # Old rows are retained in node_links. Remove only graph rows bearing their
    # migration identity; user-created relationships are never selected here.
    delete_migrated_node_links(op.get_bind())
    op.drop_table("graph_relationships")
    for table in reversed(ENTITIES):
        op.drop_constraint(f"uq_{table}_id_user", table, type_="unique")
