from sqlalchemy.orm import mapped_column, Mapped, relationship
from sqlalchemy import ForeignKey, func, String, Enum as PgEnum, Text, CheckConstraint, Index, JSON, Time, BigInteger, UniqueConstraint, ForeignKeyConstraint, Computed, Uuid
from uuid import UUID
from database import Base, u_50
from typing import Optional, Annotated
from datetime import date, datetime, time
from schemas import Status, Thing, Priority, TaskAction

primary_id = Annotated[int, mapped_column(primary_key=True, autoincrement=True)]
#func now is the local time, you are living
created_type = Annotated[datetime, mapped_column(server_default=func.now())] # можно text(TIMEZONE('utc', now()))
updated_type = Annotated[datetime, mapped_column(server_default=func.now(), onupdate=func.now())]
completed_at = Annotated[Optional[datetime], mapped_column(default=None, onupdate=func.now())]


class UserORM(Base):
    __tablename__ = "users"
    id: Mapped[primary_id]
    username: Mapped[u_50] = mapped_column(unique=True)
    password: Mapped[bytes]
    email: Mapped[Optional[str]] = mapped_column(unique=True)
    birth_date: Mapped[Optional[date]]


class TaskORM(Base):
    __tablename__ = "tasks"
    id: Mapped[primary_id]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[Optional[str]]
    created_at: Mapped[created_type]
    updated_at: Mapped[updated_type]
    status: Mapped[Status] = mapped_column(PgEnum(Status), default=Status.in_progress)
    goal: Mapped[str] = mapped_column(PgEnum(Thing), default=Thing.task)
    deadline: Mapped[Optional[datetime]] = None
    category: Mapped[Optional[str]] = mapped_column(String(50), default="Study")
    completed_at: Mapped[Optional[datetime]] = mapped_column(default=None)


class ProjectORM(Base):
    __tablename__ = "projects"
    id: Mapped[primary_id]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[Optional[str]]
    created_at: Mapped[created_type]
    updated_at: Mapped[updated_type]
    start_date: Mapped[Optional[date]] = mapped_column(nullable=True)
    deadline: Mapped[Optional[datetime]]
    category: Mapped[Optional[str]] = mapped_column(String(50), default="Project")
    status: Mapped[str] = mapped_column(
        String(20), default="planned", server_default="planned", nullable=False
    )

class MonthGoalORM(Base):
    __tablename__ = "month_goals"

    __table_args__ = (
        CheckConstraint("progress >= 0 AND progress <= 100", name="ck_month_goals_progress_range"),
        CheckConstraint("status IN ('active', 'completed', 'cancelled')", name="ck_month_goals_status_values"),
        CheckConstraint("month_period >= '1900-01-01' AND month_period <= '9999-12-01'", name="ck_month_goals_month_period_range"),
        Index("ix_month_goals_user_month", "user_id", "month_period"),
    )

    id: Mapped[primary_id]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    category: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active", server_default="active")
    month_period: Mapped[date] # For instance, "2026-11-01" for filtration by mounths.
    progress: Mapped[int] = mapped_column(default=0, server_default="0", nullable=False)
    created_at: Mapped[created_type]
    updated_at: Mapped[updated_type]


# Composite unique constraints let the graph table enforce that both endpoints
# belong to its user, even when writes bypass the API service.
class NoteORM(Base):
    __tablename__ = "notes"
    __table_args__ = (UniqueConstraint("user_id", "creation_key", name="uq_notes_user_creation_key"),)

    id: Mapped[primary_id]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(255))
    content: Mapped[Optional[str]]
    creation_key: Mapped[Optional[UUID]] = mapped_column(Uuid(as_uuid=True), nullable=True)
    created_at: Mapped[created_type]
    updated_at: Mapped[updated_type]


for _entity in ("notes", "projects", "tasks", "month_goals"):
    Base.metadata.tables[_entity].append_constraint(
        UniqueConstraint("id", "user_id", name=f"uq_{_entity}_id_user")
    )


class GraphRelationshipORM(Base):
    __tablename__ = "graph_relationships"
    __table_args__ = (
        CheckConstraint("(CASE WHEN source_note_id IS NOT NULL THEN 1 ELSE 0 END + CASE WHEN source_project_id IS NOT NULL THEN 1 ELSE 0 END + CASE WHEN source_task_id IS NOT NULL THEN 1 ELSE 0 END + CASE WHEN source_goal_id IS NOT NULL THEN 1 ELSE 0 END) = 1", name="ck_graph_relationship_source_one"),
        CheckConstraint("(CASE WHEN target_note_id IS NOT NULL THEN 1 ELSE 0 END + CASE WHEN target_project_id IS NOT NULL THEN 1 ELSE 0 END + CASE WHEN target_task_id IS NOT NULL THEN 1 ELSE 0 END + CASE WHEN target_goal_id IS NOT NULL THEN 1 ELSE 0 END) = 1", name="ck_graph_relationship_target_one"),
        CheckConstraint("relationship_type IN ('references', 'related_to', 'depends_on', 'blocks')", name="ck_graph_relationship_type"),
        CheckConstraint("origin IN ('user', 'node_link', 'note_content')", name="ck_graph_relationship_origin"),
        CheckConstraint("relationship_type NOT IN ('depends_on', 'blocks') OR (source_task_id IS NOT NULL AND target_task_id IS NOT NULL)", name="ck_graph_dependency_tasks_only"),
        CheckConstraint("relationship_type <> 'related_to' OR source_key < target_key", name="ck_graph_related_canonical"),
        CheckConstraint("source_key <> target_key", name="ck_graph_no_self_reference"),
        UniqueConstraint("user_id", "relationship_type", "source_key", "target_key", name="uq_graph_relationship_endpoints"),
        Index("ix_graph_relationships_user_source", "user_id", "source_key"),
        Index("ix_graph_relationships_user_target", "user_id", "target_key"),
        Index("ix_graph_relationships_user_type", "user_id", "relationship_type"),
        UniqueConstraint("legacy_node_link_source_id", "legacy_node_link_target_id", name="uq_graph_legacy_node_link_pair"),
        ForeignKeyConstraint(["source_note_id", "user_id"], ["notes.id", "notes.user_id"], ondelete="CASCADE", name="fk_graph_source_note_user"),
        ForeignKeyConstraint(["source_project_id", "user_id"], ["projects.id", "projects.user_id"], ondelete="CASCADE", name="fk_graph_source_project_user"),
        ForeignKeyConstraint(["source_task_id", "user_id"], ["tasks.id", "tasks.user_id"], ondelete="CASCADE", name="fk_graph_source_task_user"),
        ForeignKeyConstraint(["source_goal_id", "user_id"], ["month_goals.id", "month_goals.user_id"], ondelete="CASCADE", name="fk_graph_source_goal_user"),
        ForeignKeyConstraint(["target_note_id", "user_id"], ["notes.id", "notes.user_id"], ondelete="CASCADE", name="fk_graph_target_note_user"),
        ForeignKeyConstraint(["target_project_id", "user_id"], ["projects.id", "projects.user_id"], ondelete="CASCADE", name="fk_graph_target_project_user"),
        ForeignKeyConstraint(["target_task_id", "user_id"], ["tasks.id", "tasks.user_id"], ondelete="CASCADE", name="fk_graph_target_task_user"),
        ForeignKeyConstraint(["target_goal_id", "user_id"], ["month_goals.id", "month_goals.user_id"], ondelete="CASCADE", name="fk_graph_target_goal_user"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE", name="fk_graph_relationship_user"), nullable=False)
    source_note_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    source_project_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    source_task_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    source_goal_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    target_note_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    target_project_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    target_task_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    target_goal_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    source_key: Mapped[str] = mapped_column(Computed("coalesce('note:' || source_note_id, 'project:' || source_project_id, 'task:' || source_task_id, 'goal:' || source_goal_id)", persisted=True))
    target_key: Mapped[str] = mapped_column(Computed("coalesce('note:' || target_note_id, 'project:' || target_project_id, 'task:' || target_task_id, 'goal:' || target_goal_id)", persisted=True))
    relationship_type: Mapped[str] = mapped_column(String(24), nullable=False)
    origin: Mapped[str] = mapped_column(String(24), nullable=False, default="user", server_default="user")
    legacy_node_link_source_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    legacy_node_link_target_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL", name="fk_graph_relationship_creator"), nullable=True)
    created_at: Mapped[created_type]

class NodeLinkORM(Base):
    __tablename__ = "node_links"

    source_note_id: Mapped[int] = mapped_column(ForeignKey("notes.id", ondelete="CASCADE"), primary_key=True)
    target_note_id: Mapped[int] = mapped_column(ForeignKey("notes.id", ondelete="CASCADE"), primary_key=True)


class TaskActivityORM(Base):
    __tablename__ = "task_activities"
    __table_args__ = (
        Index("ix_task_activities_user_action_created", "user_id", "action", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    task_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    
    # Используем Enum, чтобы база данных принимала только строго разрешенные статусы
    action: Mapped[TaskAction] = mapped_column(
        PgEnum(
            TaskAction,
            name="task_action_enum",
            values_callable=lambda enum: [member.value for member in enum],
        ),
        nullable=False
    )
    
    # Полезно, если хочется сохранить детали изменения (например, JSON или текст)
    details: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), nullable=False
    )

    # Отношения для удобных выборок через ORM
    task = relationship("TaskORM", backref="activities")
    user = relationship("UserORM", backref="activities")


class NotificationORM(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            "type IN ('task_reminder', 'task_due', 'task_overdue', 'project_deadline', 'goal_reminder', 'daily_summary', 'system')",
            name="ck_notifications_type",
        ),
        Index("ix_notifications_user_created", "user_id", "created_at"),
        Index("ix_notifications_user_unread", "user_id", "is_read"),
    )

    id: Mapped[primary_id]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    related_task_id: Mapped[Optional[int]] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), nullable=True)
    related_project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    type: Mapped[str] = mapped_column(String(32), nullable=False)
    is_read: Mapped[bool] = mapped_column(default=False, server_default="false", nullable=False)
    dedupe_key: Mapped[Optional[str]] = mapped_column(String(255), unique=True, nullable=True)
    scheduled_at: Mapped[Optional[datetime]] = mapped_column(nullable=True)
    sent_at: Mapped[Optional[datetime]] = mapped_column(nullable=True)
    created_at: Mapped[created_type]


class NotificationPreferenceORM(Base):
    __tablename__ = "notification_preferences"

    id: Mapped[primary_id]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    enabled: Mapped[bool] = mapped_column(default=True, server_default="true", nullable=False)
    task_reminders: Mapped[bool] = mapped_column(default=True, server_default="true", nullable=False)
    overdue_task_notifications: Mapped[bool] = mapped_column(default=True, server_default="true", nullable=False)
    project_reminders: Mapped[bool] = mapped_column(default=True, server_default="true", nullable=False)
    goal_reminders: Mapped[bool] = mapped_column(default=False, server_default="false", nullable=False)
    daily_summary: Mapped[bool] = mapped_column(default=False, server_default="false", nullable=False)
    reminder_intervals: Mapped[list[int]] = mapped_column(JSON, default=lambda: [1440, 60, 15], nullable=False)
    daily_summary_time: Mapped[time] = mapped_column(Time(), default=time(9, 0), server_default="09:00:00", nullable=False)
    timezone_name: Mapped[str] = mapped_column(String(64), default="UTC", server_default="UTC", nullable=False)
    telegram_enabled: Mapped[bool] = mapped_column(default=False, server_default="false", nullable=False)


class TelegramAccountORM(Base):
    __tablename__ = "telegram_accounts"
    id: Mapped[primary_id]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    telegram_user_id: Mapped[int] = mapped_column(BigInteger, unique=True, nullable=False)
    chat_id: Mapped[int] = mapped_column(BigInteger, unique=True, nullable=False)
    username: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    linked_at: Mapped[created_type]


class TelegramLinkTokenORM(Base):
    __tablename__ = "telegram_link_tokens"
    id: Mapped[primary_id]
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(nullable=False)
    consumed_at: Mapped[Optional[datetime]] = mapped_column(nullable=True)


class NotificationDeliveryORM(Base):
    __tablename__ = "notification_deliveries"
    __table_args__ = (
        UniqueConstraint("notification_id", "channel", name="uq_notification_delivery_channel"),
        Index("ix_notification_deliveries_due", "status", "next_attempt_at"),
        CheckConstraint("status IN ('pending', 'retrying', 'sent', 'failed', 'cancelled')", name="ck_notification_delivery_status"),
    )
    id: Mapped[primary_id]
    notification_id: Mapped[int] = mapped_column(ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False)
    channel: Mapped[str] = mapped_column(String(24), nullable=False, default="telegram", server_default="telegram")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending", server_default="pending")
    attempts: Mapped[int] = mapped_column(default=0, server_default="0", nullable=False)
    next_attempt_at: Mapped[datetime] = mapped_column(nullable=False)
    last_error: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    sent_at: Mapped[Optional[datetime]] = mapped_column(nullable=True)
