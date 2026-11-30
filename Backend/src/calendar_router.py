from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Query
from sqlalchemy import and_, or_, select

from depencies import SessionDep, userDep
from models import ProjectORM, TaskORM

router = APIRouter(prefix="/calendar", tags=["Calendar"])


@router.get("/events")
async def get_calendar_events(
    session: SessionDep,
    user: userDep,
    start: date = Query(..., description="First calendar day in YYYY-MM-DD"),
    end: date = Query(..., description="Last calendar day in YYYY-MM-DD"),
    tasks: bool = True,
    projects: bool = True,
    include_archived: bool = False,
):
    """Fetch the authenticated user's deadline and project date events."""
    if end < start:
        start, end = end, start
    # Calendar views are limited to six weeks, keeping the response bounded.
    if (end - start).days > 41:
        end = start + timedelta(days=41)
    start_at = datetime.combine(start, time.min)
    end_at = datetime.combine(end + timedelta(days=1), time.min)

    task_events = []
    if tasks:
        stmt = select(TaskORM.id, TaskORM.title, TaskORM.deadline, TaskORM.status, TaskORM.category).where(and_(
            TaskORM.user_id == user.id,
            TaskORM.deadline.is_not(None),
            TaskORM.deadline >= start_at,
            TaskORM.deadline < end_at,
        )).order_by(TaskORM.deadline, TaskORM.id)
        rows = (await session.execute(stmt)).all()
        task_events = [{
            "id": row.id,
            "title": row.title,
            "deadline": row.deadline.isoformat(),
            "status": row.status.value if hasattr(row.status, "value") else row.status,
            "category": row.category,
        } for row in rows]

    project_events = []
    if projects:
        conditions = [
            ProjectORM.start_date.between(start, end),
            and_(ProjectORM.deadline.is_not(None), ProjectORM.deadline >= start_at, ProjectORM.deadline < end_at),
        ]
        stmt = select(
            ProjectORM.id, ProjectORM.title, ProjectORM.start_date,
            ProjectORM.deadline, ProjectORM.status,
        ).where(and_(
            ProjectORM.user_id == user.id,
            or_(*conditions),
            *([] if include_archived else [ProjectORM.status != "archived"]),
        )).order_by(ProjectORM.start_date, ProjectORM.deadline, ProjectORM.id)
        rows = (await session.execute(stmt)).all()
        project_events = [{
            "id": row.id,
            "title": row.title,
            "start_date": row.start_date.isoformat() if row.start_date else None,
            "deadline": row.deadline.isoformat() if row.deadline else None,
            "status": row.status,
        } for row in rows]

    return {"start": start.isoformat(), "end": end.isoformat(), "tasks": task_events, "projects": project_events}
