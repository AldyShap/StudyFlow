"""Shared dashboard and analytics calculations.

Task status metrics describe the current, non-deleted task rows. Completion
activity describes recorded completion events, including events for tasks
that were later reopened or deleted. Naive activity timestamps are treated as
UTC for reporting; older rows do not contain enough metadata to infer another
source timezone.
"""

from collections import Counter
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models import (
    NotificationPreferenceORM,
    ProjectORM,
    TaskActivityORM,
    TaskORM,
)
from schemas import Status, TaskAction


async def get_user_timezone(session: AsyncSession, user_id: int) -> ZoneInfo:
    name = await session.scalar(select(NotificationPreferenceORM.timezone_name).where(
        NotificationPreferenceORM.user_id == user_id
    ))
    try:
        return ZoneInfo(name or "UTC")
    except (KeyError, ValueError):
        # Preferences are validated on write. Keep malformed legacy values from
        # making the dashboard unavailable and use the documented default.
        return ZoneInfo("UTC")


def local_now(timezone_info: ZoneInfo, now: datetime | None = None) -> datetime:
    instant = now or datetime.now(timezone.utc)
    if instant.tzinfo is None:
        instant = instant.replace(tzinfo=timezone.utc)
    return instant.astimezone(timezone_info)


def _utc_naive_boundary(local_day: date, timezone_info: ZoneInfo) -> datetime:
    local_midnight = datetime.combine(local_day, time.min, tzinfo=timezone_info)
    return local_midnight.astimezone(timezone.utc).replace(tzinfo=None)


async def get_current_task_metrics(
    session: AsyncSession,
    user_id: int,
    *,
    now: datetime | None = None,
) -> dict:
    timezone_info = await get_user_timezone(session, user_id)
    user_now = local_now(timezone_info, now)
    rows = (await session.execute(select(
        TaskORM.status, TaskORM.deadline, TaskORM.completed_at
    ).where(TaskORM.user_id == user_id))).all()

    total = len(rows)
    completed = sum(row.status == Status.completed for row in rows)
    pending = total - completed
    overdue = sum(
        row.status != Status.completed and row.deadline is not None
        and row.deadline < user_now.replace(tzinfo=None)
        for row in rows
    )
    completed_on_time = 0
    completed_late = 0
    for row in rows:
        if row.status != Status.completed or row.deadline is None or row.completed_at is None:
            continue
        completed_at = row.completed_at
        if completed_at.tzinfo is None:
            completed_at = completed_at.replace(tzinfo=timezone.utc)
        completed_local = completed_at.astimezone(timezone_info).replace(tzinfo=None)
        if completed_local <= row.deadline:
            completed_on_time += 1
        else:
            completed_late += 1

    return {
        "total_tasks": total,
        "completed_tasks": completed,
        "pending_tasks": pending,
        "in_progress_tasks": pending,
        "overdue_tasks": overdue,
        "completion_rate": round(completed / total * 100, 1) if total else 0,
        "completed_on_time": completed_on_time,
        "completed_late": completed_late,
        "without_deadline": sum(
            row.status != Status.completed and row.deadline is None for row in rows
        ),
    }


async def get_completion_activity(
    session: AsyncSession,
    user_id: int,
    start: date,
    end: date,
    timezone_info: ZoneInfo,
    *,
    through: date | None = None,
) -> tuple[dict[date, int], dict[int, int], list[date]]:
    """Return local-day counts, local-hour counts, and all active dates."""
    upper_day = (through or end) + timedelta(days=1)
    upper = _utc_naive_boundary(upper_day, timezone_info)
    current_local = local_now(timezone_info)
    if (through or end) >= current_local.date():
        current_utc = current_local.astimezone(timezone.utc).replace(tzinfo=None)
        upper = min(upper, current_utc)
    result = await session.execute(select(TaskActivityORM.created_at).where(and_(
        TaskActivityORM.user_id == user_id,
        TaskActivityORM.action == TaskAction.COMPLETED,
        TaskActivityORM.created_at < upper,
    )))

    by_day: Counter[date] = Counter()
    by_hour: Counter[int] = Counter()
    for (created_at,) in result:
        # task_activities.created_at is a naive timestamp column. Interpret it
        # as UTC (the application write convention) before applying user dates.
        instant = created_at.replace(tzinfo=timezone.utc) if created_at.tzinfo is None else created_at
        local = instant.astimezone(timezone_info)
        by_day[local.date()] += 1
        if start <= local.date() <= end:
            by_hour[local.hour] += 1

    return dict(by_day), dict(by_hour), sorted(day for day, count in by_day.items() if count)


async def get_project_progress_rows(
    session: AsyncSession,
    user_id: int,
    *,
    include_archived: bool = True,
) -> list[dict]:
    statement = select(
        ProjectORM.id.label("project_id"),
        ProjectORM.status.label("status"),
        func.count(TaskORM.id).label("total_tasks"),
        func.count(TaskORM.id).filter(TaskORM.status == Status.completed).label("completed_tasks"),
    ).outerjoin(TaskORM, and_(
        TaskORM.project_id == ProjectORM.id,
        TaskORM.user_id == user_id,
    )).where(ProjectORM.user_id == user_id)
    if not include_archived:
        statement = statement.where(ProjectORM.status != "archived")
    rows = (await session.execute(statement.group_by(ProjectORM.id, ProjectORM.status))).all()
    return [{
        "project_id": row.project_id,
        "status": row.status,
        "total_tasks": row.total_tasks,
        "completed_tasks": row.completed_tasks,
        "remaining_tasks": row.total_tasks - row.completed_tasks,
        "progress": round(row.completed_tasks / row.total_tasks * 100, 2) if row.total_tasks else 0.0,
    } for row in rows]


def completion_date_series(start: date, end: date, counts: dict[date, int]) -> list[dict]:
    return [
        {"date": (start + timedelta(days=offset)).isoformat(),
         "completed_tasks": counts.get(start + timedelta(days=offset), 0)}
        for offset in range((end - start).days + 1)
    ]
