from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import and_, delete, func, or_, select, update

from depencies import SessionDep, userDep
from models import MonthGoalORM
from schemas import (
    MonthGoalCreate,
    MonthGoalProgressUpdate,
    MonthGoalStatusUpdate,
    MonthGoalUpdate,
    month_period_to_date,
)

router = APIRouter(prefix="/month_goal", tags=["Month goals"])


def _period(value: str):
    try:
        return month_period_to_date(value)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


def _goal_values(goal: MonthGoalORM):
    return {
        "id": goal.id, "user_id": goal.user_id, "title": goal.title,
        "description": goal.description, "category": goal.category,
        "status": goal.status, "month_period": goal.month_period.strftime("%Y-%m"),
        "progress": goal.progress, "created_at": goal.created_at, "updated_at": goal.updated_at,
    }


@router.post("/")
async def create_month_goal(session: SessionDep, user: userDep, goal: MonthGoalCreate):
    item = MonthGoalORM(
        user_id=user.id, title=goal.title.strip(), description=goal.description,
        category=goal.category, month_period=month_period_to_date(goal.month_period),
        status=goal.status, progress=goal.progress,
    )
    session.add(item)
    await session.commit()
    await session.refresh(item)
    serialized = _goal_values(item)
    # `task` stays as a compatibility alias for the original endpoint response.
    return {"message": "Month goal created successfully", "goal": serialized, "task": serialized}


@router.get("/")
async def get_month_goals(
    session: SessionDep,
    user: userDep,
    month_period: str | None = Query(None, description="Target month in YYYY-MM format"),
    status_filter: Literal["active", "completed", "cancelled"] | None = Query(None, alias="status"),
    category: str | None = Query(None, max_length=50),
    search: str | None = Query(None, max_length=100),
    sort_by: Literal["created_at", "progress"] = Query("created_at"),
    sort_order: Literal["asc", "desc"] = Query("desc"),
    limit: int = Query(100, ge=1, le=100),
    offset: int = Query(0, ge=0),
):
    stmt = select(MonthGoalORM).where(MonthGoalORM.user_id == user.id)
    if month_period:
        stmt = stmt.where(MonthGoalORM.month_period == _period(month_period))
    if status_filter:
        stmt = stmt.where(MonthGoalORM.status == status_filter)
    if category:
        stmt = stmt.where(MonthGoalORM.category == category)
    if search and search.strip():
        term = f"%{search.strip()}%"
        stmt = stmt.where(or_(MonthGoalORM.title.ilike(term), MonthGoalORM.description.ilike(term)))
    sort_column = MonthGoalORM.progress if sort_by == "progress" else MonthGoalORM.created_at
    stmt = stmt.order_by(sort_column.asc() if sort_order == "asc" else sort_column.desc(), MonthGoalORM.id.asc())
    items = (await session.execute(stmt.limit(limit).offset(offset))).scalars().all()
    return {"limit": limit, "offset": offset, "month_goals": [_goal_values(item) for item in items]}


@router.get("/progress")
async def get_month_goals_progress(
    session: SessionDep, user: userDep,
    month_period: str = Query(..., description="Month in YYYY-MM format"),
):
    period = _period(month_period)
    stmt = select(
        func.count(MonthGoalORM.id),
        func.sum(MonthGoalORM.progress),
        func.count(MonthGoalORM.id).filter(MonthGoalORM.status == "completed"),
        func.count(MonthGoalORM.id).filter(MonthGoalORM.status == "active"),
    ).where(and_(MonthGoalORM.user_id == user.id, MonthGoalORM.month_period == period))
    total, progress_sum, completed, active = (await session.execute(stmt)).one()
    total = total or 0
    return {
        "month_period": month_period, "total_goals": total,
        "active_goals": active or 0, "completed_goals": completed or 0,
        "progress": round((progress_sum or 0) / total, 2) if total else 0.0,
    }


@router.get("/{goal_id}")
async def get_month_goal(session: SessionDep, user: userDep, goal_id: int):
    item = (await session.execute(select(MonthGoalORM).where(
        MonthGoalORM.id == goal_id, MonthGoalORM.user_id == user.id
    ))).scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="Month goal not found")
    return {"goal": _goal_values(item)}


async def _update_goal(session, user_id: int, goal_id: int, values: dict):
    if not values:
        raise HTTPException(status_code=422, detail="No fields provided for update")
    if "month_period" in values and values["month_period"] is not None:
        values["month_period"] = month_period_to_date(values["month_period"])
    if "title" in values and values["title"] is not None:
        values["title"] = values["title"].strip()
    values["updated_at"] = func.now()
    result = await session.execute(update(MonthGoalORM).where(
        MonthGoalORM.id == goal_id, MonthGoalORM.user_id == user_id
    ).values(**values))
    await session.commit()
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Month goal not found")
    return {"message": "Month goal updated successfully"}


@router.put("/{goal_id}")
async def replace_month_goal(session: SessionDep, user: userDep, goal_id: int, goal: MonthGoalCreate):
    values = goal.model_dump()
    values["month_period"] = month_period_to_date(values["month_period"])
    return await _update_goal(session, user.id, goal_id, values)


@router.patch("/{goal_id}")
async def update_month_goal(session: SessionDep, user: userDep, goal: MonthGoalUpdate, goal_id: int):
    return await _update_goal(session, user.id, goal_id, goal.model_dump(exclude_unset=True))


@router.patch("/{goal_id}/status")
async def update_month_goal_status(
    session: SessionDep, user: userDep, goal_id: int, body: MonthGoalStatusUpdate
):
    return await _update_goal(session, user.id, goal_id, {"status": body.status})


@router.patch("/{goal_id}/progress")
async def update_month_goal_progress(
    session: SessionDep, user: userDep, goal_id: int, body: MonthGoalProgressUpdate
):
    return await _update_goal(session, user.id, goal_id, {"progress": body.progress})


@router.delete("/{goal_id}")
async def delete_month_goal(session: SessionDep, user: userDep, goal_id: int):
    result = await session.execute(delete(MonthGoalORM).where(
        MonthGoalORM.id == goal_id, MonthGoalORM.user_id == user.id
    ))
    await session.commit()
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Month goal not found")
    return {"message": "Month goal deleted successfully"}
