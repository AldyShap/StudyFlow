import asyncio
import logging
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import and_, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker

from models import NotificationPreferenceORM, ProjectORM, TaskORM, UserORM, TelegramAccountORM
from schemas import Status
from notifications_service import create_notification

logger = logging.getLogger(__name__)
DEFAULT_PREFERENCES = {
    "enabled": True, "task_reminders": True, "overdue_task_notifications": True,
    "project_reminders": True, "goal_reminders": False, "daily_summary": False,
    "reminder_intervals": [1440, 60, 15], "daily_summary_time": time(9, 0),
    "timezone_name": "UTC", "telegram_enabled": False,
}


def _preference_map(rows):
    return {row.user_id: {
        "enabled": row.enabled, "task_reminders": row.task_reminders,
        "overdue_task_notifications": row.overdue_task_notifications,
        "project_reminders": row.project_reminders, "goal_reminders": row.goal_reminders,
        "daily_summary": row.daily_summary, "reminder_intervals": row.reminder_intervals,
        "daily_summary_time": row.daily_summary_time, "timezone_name": row.timezone_name,
        "telegram_enabled": row.telegram_enabled,
    } for row in rows}


def _user_local_now(now: datetime, timezone_name: str) -> datetime:
    zone = ZoneInfo(timezone_name)
    # Naive values are retained for compatibility with older callers and represent UTC.
    utc_now = now.replace(tzinfo=timezone.utc) if now.tzinfo is None else now.astimezone(timezone.utc)
    return utc_now.astimezone(zone).replace(tzinfo=None)


async def run_reminder_cycle(session_factory: async_sessionmaker, now: datetime | None = None) -> int:
    """Create in-app notifications using each user's IANA timezone and persisted preferences."""
    now = now or datetime.now(timezone.utc)
    created = 0
    async with session_factory() as session:
        preferences = _preference_map((await session.execute(select(NotificationPreferenceORM))).scalars().all())
        linked_users = set((await session.execute(select(TelegramAccountORM.user_id))).scalars().all())
        tasks = (await session.execute(select(TaskORM).where(and_(
            TaskORM.status == Status.in_progress, TaskORM.deadline.is_not(None),
        )))).scalars().all()
        for task in tasks:
            prefs = {**DEFAULT_PREFERENCES, **preferences.get(task.user_id, {})}
            local_now = _user_local_now(now, prefs["timezone_name"])
            deadline = task.deadline
            if deadline > local_now + timedelta(days=1) or not prefs["enabled"]:
                continue
            send_telegram = prefs["telegram_enabled"] and task.user_id in linked_users
            deadline_key = deadline.isoformat(timespec="seconds")
            if prefs["task_reminders"] and deadline > local_now:
                due = [m for m in prefs["reminder_intervals"] if deadline - timedelta(minutes=m) <= local_now]
                if due:
                    minutes = min(due)
                    remind_at = deadline - timedelta(minutes=minutes)
                    created += await create_notification(
                        session, user_id=task.user_id, title="Приближается срок задачи",
                        message=f"«{task.title}» — срок {deadline.strftime('%d.%m.%Y в %H:%M')}.",
                        notification_type="task_reminder",
                        dedupe_key=f"task:{task.id}:deadline:{deadline_key}:reminder:{minutes}",
                        scheduled_at=remind_at, related_task_id=task.id, now=now,
                        telegram_enabled=send_telegram,
                    )
            elif deadline <= local_now:
                late_by = local_now - deadline
                if late_by <= timedelta(minutes=5):
                    created += await create_notification(
                        session, user_id=task.user_id, title="Срок задачи наступил",
                        message=f"У задачи «{task.title}» наступил срок.", notification_type="task_due",
                        dedupe_key=f"task:{task.id}:deadline:{deadline_key}:due", scheduled_at=deadline,
                        related_task_id=task.id, now=now, telegram_enabled=send_telegram,
                    )
                elif prefs["overdue_task_notifications"]:
                    created += await create_notification(
                        session, user_id=task.user_id, title="Задача просрочена",
                        message=f"Срок задачи «{task.title}» прошёл.", notification_type="task_overdue",
                        dedupe_key=f"task:{task.id}:deadline:{deadline_key}:overdue", scheduled_at=deadline,
                        related_task_id=task.id, now=now, telegram_enabled=send_telegram,
                    )

        projects = (await session.execute(select(ProjectORM).where(and_(
            ProjectORM.status.in_(("planned", "active", "on_hold")), ProjectORM.deadline.is_not(None),
        )))).scalars().all()
        for project in projects:
            prefs = {**DEFAULT_PREFERENCES, **preferences.get(project.user_id, {})}
            local_now = _user_local_now(now, prefs["timezone_name"])
            deadline = project.deadline
            if deadline > local_now + timedelta(days=1) or not prefs["enabled"] or not prefs["project_reminders"]:
                continue
            send_telegram = prefs["telegram_enabled"] and project.user_id in linked_users
            key = deadline.isoformat(timespec="seconds")
            if deadline > local_now:
                due = [m for m in prefs["reminder_intervals"] if deadline - timedelta(minutes=m) <= local_now]
                if due:
                    minutes = min(due)
                    created += await create_notification(
                        session, user_id=project.user_id, title="Приближается срок проекта",
                        message=f"«{project.title}» — срок {deadline.strftime('%d.%m.%Y в %H:%M')}.",
                        notification_type="project_deadline",
                        dedupe_key=f"project:{project.id}:deadline:{key}:reminder:{minutes}",
                        scheduled_at=deadline - timedelta(minutes=minutes), related_project_id=project.id,
                        now=now, telegram_enabled=send_telegram,
                    )
            elif local_now - deadline > timedelta(minutes=5):
                created += await create_notification(
                    session, user_id=project.user_id, title="Срок проекта прошёл",
                    message=f"Срок проекта «{project.title}» уже прошёл.", notification_type="project_deadline",
                    dedupe_key=f"project:{project.id}:deadline:{key}:overdue", scheduled_at=deadline,
                    related_project_id=project.id, now=now, telegram_enabled=send_telegram,
                )
        created += await _create_daily_summaries(session, preferences, linked_users, now)
        await session.commit()
    return created


async def _create_daily_summaries(session, preferences, linked_users, now):
    users = (await session.execute(select(UserORM.id))).scalars().all()
    tasks = (await session.execute(select(TaskORM).where(and_(
        TaskORM.status == Status.in_progress, TaskORM.deadline.is_not(None),
    )))).scalars().all()
    tasks_by_user = {}
    for task in tasks:
        tasks_by_user.setdefault(task.user_id, []).append(task)
    created = 0
    for user_id in users:
        prefs = {**DEFAULT_PREFERENCES, **preferences.get(user_id, {})}
        local_now = _user_local_now(now, prefs["timezone_name"])
        if not prefs["enabled"] or not prefs["daily_summary"] or local_now.time() < prefs["daily_summary_time"]:
            continue
        due_count = sum(task.deadline.date() == local_now.date() for task in tasks_by_user.get(user_id, []))
        created += await create_notification(
            session, user_id=user_id, title="План на сегодня",
            message=f"Сегодня у вас {due_count} задач со сроком.", notification_type="daily_summary",
            dedupe_key=f"daily-summary:{user_id}:{local_now.date().isoformat()}",
            scheduled_at=datetime.combine(local_now.date(), prefs["daily_summary_time"]), now=now,
            telegram_enabled=prefs["telegram_enabled"] and user_id in linked_users,
        )
    return created


async def run_scheduled_jobs(engine, session_factory: async_sessionmaker):
    """Serialize scheduled invocations across Vercel instances using a transaction lock."""
    from telegram_service import run_telegram_delivery_cycle

    async with engine.begin() as connection:
        locked = await connection.scalar(text("SELECT pg_try_advisory_xact_lock(734291806)"))
        if not locked:
            return {"status": "already_running"}
        created = await run_reminder_cycle(session_factory)
        delivered = await run_telegram_delivery_cycle(session_factory)
        return {"status": "completed", "created": created, "delivered": delivered}


async def scheduler_loop(session_factory: async_sessionmaker, interval_seconds: int = 60):
    while True:
        try:
            await run_reminder_cycle(session_factory)
            from telegram_service import run_telegram_delivery_cycle
            await run_telegram_delivery_cycle(session_factory)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Notification scheduler cycle failed; it will retry")
        await asyncio.sleep(interval_seconds)
