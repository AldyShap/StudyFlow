from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Query
from sqlalchemy import and_, func, select

from analytics_service import (
    completion_date_series,
    get_completion_activity,
    get_current_task_metrics,
    get_project_progress_rows,
    get_user_timezone,
    local_now,
)
from depencies import SessionDep, userDep
from models import MonthGoalORM, ProjectORM, TaskActivityORM, TaskORM
from schemas import TaskAction

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("/overview")
async def analytics_overview(
    session: SessionDep,
    user: userDep,
    days: int = Query(30, ge=7, le=365),
    start: date | None = Query(None),
    end: date | None = Query(None),
):
    """Current task state is separate from recorded completion activity."""
    timezone_info = await get_user_timezone(session, user.id)
    today = local_now(timezone_info).date()
    end_date = min(end or today, today)
    start_date = start or (end_date - timedelta(days=days - 1))
    if start_date > end_date:
        start_date, end_date = end_date, min(start_date, today)
    if (end_date - start_date).days > 364:
        start_date = end_date - timedelta(days=364)

    counts, hour_counts, active_dates = await get_completion_activity(
        session, user.id, start_date, end_date, timezone_info, through=today,
    )
    activity = completion_date_series(start_date, end_date, counts)
    selected_total = sum(item["completed_tasks"] for item in activity)

    longest = current = 0
    previous = None
    for completed_day in active_dates:
        current = current + 1 if previous and completed_day == previous + timedelta(days=1) else 1
        longest = max(longest, current)
        previous = completed_day
    streak = 0
    cursor = today if counts.get(today, 0) else today - timedelta(days=1)
    while counts.get(cursor, 0):
        streak += 1
        cursor -= timedelta(days=1)

    visible_days = (end_date - start_date).days + 1
    previous_start = start_date - timedelta(days=visible_days)
    previous_total = (
        sum(count for day, count in counts.items() if previous_start <= day < start_date)
        if end_date < today else None
    )

    current_tasks = await get_current_task_metrics(session, user.id)
    project_rows = await get_project_progress_rows(session, user.id, include_archived=False)
    project_total = len(project_rows)
    project_active = sum(item["status"] in ("planned", "active", "on_hold") for item in project_rows)
    project_completed = sum(item["status"] == "completed" for item in project_rows)
    project_task_total = sum(item["total_tasks"] for item in project_rows)
    project_task_completed = sum(item["completed_tasks"] for item in project_rows)
    average_project_progress = (
        round(project_task_completed / project_task_total * 100, 1) if project_task_total else 0
    )

    goal_stmt = select(
        func.count(MonthGoalORM.id),
        func.count(MonthGoalORM.id).filter(MonthGoalORM.status == "active"),
        func.count(MonthGoalORM.id).filter(MonthGoalORM.status == "completed"),
        func.avg(MonthGoalORM.progress),
    ).where(MonthGoalORM.user_id == user.id)
    goal_total, goal_active, goal_completed, goal_average = (await session.execute(goal_stmt)).one()
    monthly_stmt = select(
        MonthGoalORM.month_period, func.count(MonthGoalORM.id),
        func.count(MonthGoalORM.id).filter(MonthGoalORM.status == "completed"),
    ).where(MonthGoalORM.user_id == user.id).group_by(
        MonthGoalORM.month_period
    ).order_by(MonthGoalORM.month_period)
    monthly_goals = [{
        "month": month.strftime("%Y-%m"), "total": total, "completed": done,
    } for month, total, done in (await session.execute(monthly_stmt)).all()]

    return {
        "range": {"start": start_date.isoformat(), "end": end_date.isoformat(), "days": visible_days},
        "timezone": timezone_info.key,
        "local_today": today.isoformat(),
        "overview": {
            "completed_tasks": selected_total,
            "daily_average": round(selected_total / visible_days, 1),
            "current_streak": streak,
            "longest_streak": longest,
            "completion_rate": current_tasks["completion_rate"],
            "active_days": sum(bool(item["completed_tasks"]) for item in activity),
            "consistency_rate": round(sum(bool(item["completed_tasks"]) for item in activity) / visible_days * 100, 1),
            "previous_completed_tasks": previous_total,
        },
        "current_tasks": current_tasks,
        "activity": activity,
        "completions": activity,
        "distribution": {
            "completed_on_time": current_tasks["completed_on_time"],
            "completed_late": current_tasks["completed_late"],
            "currently_overdue": current_tasks["overdue_tasks"],
            "without_deadline": current_tasks["without_deadline"],
        },
        "time_distribution": {
            "by_hour": [{"hour": hour, "count": hour_counts.get(hour, 0)} for hour in range(24)],
            "has_data": bool(hour_counts),
        },
        "projects": {
            "total": project_total,
            "active": project_active,
            "completed": project_completed,
            "average_progress": average_project_progress,
            "completed_tasks": project_task_completed,
            "total_tasks": project_task_total,
        },
        "goals": {
            "total": goal_total or 0,
            "active": goal_active or 0,
            "completed": goal_completed or 0,
            "average_progress": round(float(goal_average or 0), 1),
            "completion_rate": round((goal_completed or 0) / goal_total * 100, 1) if goal_total else 0,
            "by_month": monthly_goals,
        },
    }


def define_this_week(today: date | None = None):
    today = today or date.today()
    start_date = today - timedelta(days=today.weekday())
    return start_date, start_date + timedelta(days=6)


@router.get("/week_progress")
async def get_week_progress(session: SessionDep, user: userDep):
    timezone_info = await get_user_timezone(session, user.id)
    today = local_now(timezone_info).date()
    start_date, _week_end = define_this_week(today)
    week = {
        "Monday": [0, []], "Tuesday": [0, []], "Wednesday": [0, []],
        "Thursday": [0, []], "Friday": [0, []], "Saturday": [0, []], "Sunday": [0, []],
    }
    lower = datetime.combine(start_date, datetime.min.time(), tzinfo=timezone_info).astimezone(timezone.utc).replace(tzinfo=None)
    upper = datetime.combine(today + timedelta(days=1), datetime.min.time(), tzinfo=timezone_info).astimezone(timezone.utc).replace(tzinfo=None)
    events = (await session.execute(select(
        TaskActivityORM.created_at, TaskORM.category,
    ).outerjoin(TaskORM, TaskORM.id == TaskActivityORM.task_id).where(and_(
        TaskActivityORM.user_id == user.id,
        TaskActivityORM.action == TaskAction.COMPLETED,
        TaskActivityORM.created_at >= lower,
        TaskActivityORM.created_at < upper,
    )))).all()
    for created_at, category in events:
        instant = created_at.replace(tzinfo=timezone.utc) if created_at.tzinfo is None else created_at
        day = instant.astimezone(timezone_info).strftime("%A")
        week[day][0] += 1
        if category:
            week[day][1].append(category)
    return {"week_progress": week, "timezone": timezone_info.key, "local_today": today.isoformat()}


@router.get("/overall-information")
async def get_overall_information_of_tasks_and_projects(session: SessionDep, user: userDep):
    metrics = await get_current_task_metrics(session, user.id)
    total_projects = await session.scalar(select(func.count(ProjectORM.id)).where(
        ProjectORM.user_id == user.id
    )) or 0
    completed_projects = await session.scalar(select(func.count(ProjectORM.id)).where(and_(
        ProjectORM.user_id == user.id, ProjectORM.status == "completed",
    ))) or 0
    return {
        "total_tasks": metrics["total_tasks"],
        "total_projects": total_projects,
        "completed_tasks": metrics["completed_tasks"],
        "pending_tasks": metrics["pending_tasks"],
        "overdue_tasks": metrics["overdue_tasks"],
        "completion_rate": metrics["completion_rate"],
        "in_progress_tasks": metrics["in_progress_tasks"],
        "completed_projects": completed_projects,
    }
