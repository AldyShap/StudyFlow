from datetime import date, timedelta

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import and_, func, select

from depencies import SessionDep, userDep
from models import MonthGoalORM, ProjectORM, TaskORM
from schemas import Status, month_period_to_date
from analytics_service import (
    completion_date_series,
    get_completion_activity,
    get_current_task_metrics,
    get_project_progress_rows,
    get_user_timezone,
    local_now,
)

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get("/overview")
async def get_dashboard_overview(
    session: SessionDep,
    user: userDep,
    month_period: str | None = Query(None, description="Month to summarize in YYYY-MM format"),
):
    timezone_info = await get_user_timezone(session, user.id)
    today = local_now(timezone_info).date()
    if month_period is None:
        period = date(today.year, today.month, 1)
        month_key = period.strftime("%Y-%m")
    else:
        try:
            period = month_period_to_date(month_period)
            if period.year < 1900:
                raise ValueError("month_period year must be 1900 or later")
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        month_key = month_period

    current_tasks = await get_current_task_metrics(session, user.id)
    user_now = local_now(timezone_info)
    project_progress = await get_project_progress_rows(session, user.id)
    active_projects = sum(item["status"] in ("planned", "active", "on_hold") for item in project_progress)
    completed_projects = sum(item["status"] == "completed" for item in project_progress)

    week_start = today - timedelta(days=6)
    completion_counts, _hours, _all_dates = await get_completion_activity(
        session, user.id, week_start, today, timezone_info,
    )
    weekly_progress = completion_date_series(week_start, today, completion_counts)

    goal_stats_stmt = select(
        func.count(MonthGoalORM.id),
        func.count(MonthGoalORM.id).filter(MonthGoalORM.status == "active"),
        func.count(MonthGoalORM.id).filter(MonthGoalORM.status == "completed"),
        func.avg(MonthGoalORM.progress),
    ).where(and_(MonthGoalORM.user_id == user.id, MonthGoalORM.month_period == period))
    goal_total, goal_active, goal_completed, goal_average = (await session.execute(goal_stats_stmt)).one()
    goal_items_stmt = select(MonthGoalORM).where(and_(
        MonthGoalORM.user_id == user.id, MonthGoalORM.month_period == period,
    )).order_by(MonthGoalORM.created_at.desc(), MonthGoalORM.id.desc()).limit(4)
    goal_items = (await session.execute(goal_items_stmt)).scalars().all()

    recent_stmt = select(ProjectORM) \
        .where(and_(ProjectORM.user_id == user.id, ProjectORM.status != "archived")) \
        .order_by(ProjectORM.updated_at.desc(), ProjectORM.id.desc()).limit(3)
    recent_projects = (await session.execute(recent_stmt)).scalars().all()
    progress_by_project = {item["project_id"]: item for item in project_progress}

    task_list_stmt = select(TaskORM, ProjectORM.title.label("project_title")) \
        .outerjoin(ProjectORM, and_(ProjectORM.id == TaskORM.project_id, ProjectORM.user_id == user.id)) \
        .where(and_(TaskORM.user_id == user.id, TaskORM.status == Status.in_progress)) \
        .order_by(TaskORM.deadline.is_(None).asc(), TaskORM.deadline.asc(), TaskORM.created_at.desc()) \
        .limit(5)
    task_rows = (await session.execute(task_list_stmt)).all()

    as_iso = lambda value: value.isoformat() if value is not None else None
    return {
        "overview": {
            "total_tasks": current_tasks["total_tasks"],
            "completed_tasks": current_tasks["completed_tasks"],
            "pending_tasks": current_tasks["pending_tasks"],
            "in_progress_tasks": current_tasks["in_progress_tasks"],
            "overdue_tasks": current_tasks["overdue_tasks"],
            "task_completion_rate": current_tasks["completion_rate"],
            "active_projects": active_projects,
            "completed_projects": completed_projects,
        },
        "timezone": timezone_info.key,
        "local_today": today.isoformat(),
        "weekly_progress": weekly_progress,
        "monthly_goals": {
            "month_period": month_key,
            "total": goal_total or 0,
            "active": goal_active or 0,
            "completed": goal_completed or 0,
            "average_progress": round(float(goal_average or 0), 1),
            "items": [{
                "id": goal.id, "title": goal.title, "category": goal.category,
                "status": goal.status, "progress": goal.progress,
            } for goal in goal_items],
        },
        "tasks_in_progress": [{
            "id": task.id, "title": task.title, "description": task.description,
            "deadline": as_iso(task.deadline), "category": task.category,
            "is_overdue": bool(task.deadline and task.deadline < user_now.replace(tzinfo=None)),
            "project_id": task.project_id, "project_title": project_title,
        } for task, project_title in task_rows],
        "recent_projects": [{
            "id": project.id, "title": project.title, "description": project.description,
            "status": project.status, "deadline": as_iso(project.deadline),
            "total_tasks": total or 0, "completed_tasks": completed or 0,
            "progress": round((completed or 0) / total * 100, 1) if total else 0,
        } for project in recent_projects for progress in [progress_by_project[project.id]]
          for total, completed in [(progress["total_tasks"], progress["completed_tasks"])]],
    }
