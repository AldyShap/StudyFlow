import logging
from datetime import datetime, timezone

from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from models import NotificationORM, NotificationDeliveryORM

logger = logging.getLogger(__name__)


async def create_notification(
    session: AsyncSession,
    *,
    user_id: int,
    title: str,
    message: str,
    notification_type: str,
    dedupe_key: str,
    scheduled_at: datetime | None = None,
    related_task_id: int | None = None,
    related_project_id: int | None = None,
    now: datetime | None = None,
    telegram_enabled: bool = False,
) -> bool:
    """Persist an in-app notification once. The unique key is the cross-worker lock."""
    try:
        created_at = now or datetime.now(timezone.utc)
        created_at = created_at.replace(tzinfo=None)
        async with session.begin_nested():
            notification = NotificationORM(
                user_id=user_id,
                related_task_id=related_task_id,
                related_project_id=related_project_id,
                title=title,
                message=message,
                type=notification_type,
                dedupe_key=dedupe_key,
                scheduled_at=scheduled_at,
                sent_at=created_at,
            )
            session.add(notification)
            await session.flush()
            if telegram_enabled:
                session.add(NotificationDeliveryORM(
                    notification_id=notification.id,
                    channel="telegram",
                    status="pending",
                    attempts=0,
                    next_attempt_at=created_at,
                ))
                await session.flush()
        logger.info("Created %s notification for user_id=%s", notification_type, user_id)
        return True
    except IntegrityError:
        # A second scheduler worker can win the unique-key insert first.
        logger.debug("Skipped duplicate notification dedupe_key=%s", dedupe_key)
        return False


async def invalidate_unread_entity_notifications(
    session: AsyncSession,
    *,
    task_id: int | None = None,
    project_id: int | None = None,
) -> int:
    """Remove unread alerts made stale by a deadline, status, or entity change."""
    if task_id is None and project_id is None:
        return 0
    stmt = delete(NotificationORM).where(
        NotificationORM.is_read.is_(False),
        NotificationORM.type.in_(("task_reminder", "task_due", "task_overdue", "project_deadline")),
    )
    if task_id is not None:
        stmt = stmt.where(NotificationORM.related_task_id == task_id)
    if project_id is not None:
        stmt = stmt.where(NotificationORM.related_project_id == project_id)
    result = await session.execute(stmt)
    return result.rowcount or 0
