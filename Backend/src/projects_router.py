from typing import Literal

from fastapi import APIRouter, Query, status

from sqlalchemy import select, update, delete, and_, func, or_

from schemas import (
    ProjectCreate,
    ProjectStatus,
    ProjectStatusUpdate,
    ProjectUpdate,
    TaskCreate,
    TaskUpdateDeadline,
)
from models import ProjectORM, TaskORM

from depencies import SessionDep, userDep
from exceptions import (
    project_creation_exception,
    project_not_found_exception,
    task_creation_exception,
    project_update_exception,
    task_not_found_exception
)
from notifications_service import invalidate_unread_entity_notifications
from analytics_service import get_project_progress_rows
from deadline_rules import (
    ensure_project_deadline_covers_tasks,
    ensure_task_deadline_within_project,
)



router = APIRouter(prefix="/project", tags=["Projects"])


async def validate_project_deadline(session, project_id: int, user_id: int, deadline):
    project = (await session.execute(
        select(ProjectORM).where(and_(ProjectORM.id == project_id, ProjectORM.user_id == user_id))
    )).scalar_one_or_none()
    if not project:
        raise project_not_found_exception()
    if project.deadline == deadline:
        return project

    latest_task_deadline_stmt = select(func.max(TaskORM.deadline)).where(
        and_(TaskORM.project_id == project_id, TaskORM.user_id == user_id)
    )
    latest_task_deadline = (
        await session.execute(latest_task_deadline_stmt)
    ).scalar_one_or_none()
    ensure_project_deadline_covers_tasks(deadline, latest_task_deadline)
    return project

@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_project(
    session: SessionDep,
    user: userDep,
    project: ProjectCreate
):
    try:
        new_Project = ProjectORM(
            title=project.title,
            description=project.description,
            start_date=project.start_date,
            deadline=project.deadline,
            status=project.status.value,
            user_id=user.id
        )

        session.add(new_Project)
        await session.commit()
        await session.refresh(new_Project)

        return {
            "message": "The Project added successfully!",
            "Project" : new_Project
        }
    except Exception:
        await session.rollback()
        raise project_creation_exception("Database error while creating task")

@router.get("/")
async def get_projects(
    session: SessionDep,
    user: userDep,
    limit: int = Query(10, ge=1, le=100, description="the number of tasks on the page"),
    offset: int = Query(0, ge=0, description="the number of tasks to skip"),
    search: str | None = Query(None, max_length=100),
    project_status: ProjectStatus | None = Query(None, alias="status"),
    sort_by: Literal["deadline", "created_at"] = Query("created_at"),
    sort_order: Literal["asc", "desc"] = Query("desc"),
):
    stmt = select(ProjectORM).where(ProjectORM.user_id == user.id)
    if project_status is not None:
        stmt = stmt.where(ProjectORM.status == project_status.value)
    if search and search.strip():
        term = f"%{search.strip()}%"
        stmt = stmt.where(or_(ProjectORM.title.ilike(term), ProjectORM.description.ilike(term)))

    sort_column = ProjectORM.deadline if sort_by == "deadline" else ProjectORM.created_at
    sort_expression = sort_column.asc() if sort_order == "asc" else sort_column.desc()
    if sort_by == "deadline":
        stmt = stmt.order_by(ProjectORM.deadline.is_(None).asc(), sort_expression, ProjectORM.id.asc())
    else:
        stmt = stmt.order_by(sort_expression, ProjectORM.id.asc())
    stmt = stmt.limit(limit).offset(offset)

    result = await session.execute(stmt)
    projects = result.scalars().all()

    return {
        "limit": limit,
        "offset": offset,
        "projects": projects
    }

@router.put("/{id}")
async def update_project(
    session: SessionDep,
    user: userDep,
    id: int,
    project: ProjectCreate
):
    existing_project = await validate_project_deadline(session, id, user.id, project.deadline)
    update_values = {
        "title": project.title,
        "description": project.description,
        "updated_at": func.now(),
        "deadline": project.deadline,
    }
    if "start_date" in project.model_fields_set:
        update_values["start_date"] = project.start_date
    if "status" in project.model_fields_set:
        update_values["status"] = project.status.value
    if project.deadline != existing_project.deadline or project.status.value in ("completed", "archived"):
        await invalidate_unread_entity_notifications(session, project_id=id)

    stmt = (
            update(ProjectORM)
            .where(and_(ProjectORM.id == id, ProjectORM.user_id == user.id))
            .values(**update_values)
        )

    result = await session.execute(stmt)
    await session.commit()

    if result.rowcount == 0:
        raise project_not_found_exception()
        
    return {"message": "Task updated successfully"}


@router.patch("/{id}/status")
async def update_project_status(
    session: SessionDep,
    user: userDep,
    id: int,
    body: ProjectStatusUpdate,
):
    existing = await session.scalar(select(ProjectORM).where(and_(
        ProjectORM.id == id, ProjectORM.user_id == user.id
    )))
    if not existing:
        raise project_not_found_exception()
    if body.status.value in ("completed", "archived"):
        await invalidate_unread_entity_notifications(session, project_id=id)
    stmt = (
        update(ProjectORM)
        .where(and_(ProjectORM.id == id, ProjectORM.user_id == user.id))
        .values(status=body.status.value, updated_at=func.now())
    )
    result = await session.execute(stmt)
    await session.commit()
    if result.rowcount == 0:
        raise project_not_found_exception()
    return {"message": "Project status updated successfully", "status": body.status.value}

@router.delete("/{id}")
async def delete_project(
    session: SessionDep,
    user: userDep,
    id: int
):
    stmt = delete(ProjectORM).where(and_(ProjectORM.id == id, ProjectORM.user_id == user.id))

    result = await session.execute(stmt)

    await session.commit()

    if result.rowcount == 0:
        raise project_not_found_exception()

    return {
        "message": "Project deleted successfully"
    }

@router.patch("/{id}")
async def patch_project(
    session: SessionDep,
    user: userDep,
    id: int,
    project_update: ProjectUpdate
):
    # Берем только те поля, которые пользователь реально передал в запросе
    update_data = project_update.model_dump(exclude_unset=True)

    if not update_data:
       raise project_update_exception("No fields provided for update")

    if "deadline" in update_data:
        existing_project = await validate_project_deadline(session, id, user.id, update_data["deadline"])
        if update_data["deadline"] != existing_project.deadline:
            await invalidate_unread_entity_notifications(session, project_id=id)
    if "status" in update_data and update_data["status"] is not None:
        if update_data["status"].value in ("completed", "archived"):
            await invalidate_unread_entity_notifications(session, project_id=id)
        update_data["status"] = update_data["status"].value

    # Автоматически обновляем время изменения
    update_data["updated_at"] = func.now()


    stmt = (
        update(ProjectORM)
        .where(and_(ProjectORM.id == id, ProjectORM.user_id == user.id))
        .values(**update_data)
    )

    result = await session.execute(stmt)
    await session.commit()

    if result.rowcount == 0:
        raise project_not_found_exception()
        
    return {"message": "Project updated successfully"}


# 2. СОЗДАТЬ ЗАДАЧУ В КОНКРЕТНОМ ПРОЕКТЕ
@router.post("/{project_id}/tasks/", status_code=status.HTTP_201_CREATED)
async def create_task_in_project(
    project_id: int,
    session: SessionDep,
    user: userDep,
    task_model: TaskCreate
):
    # Проверяем, существует ли проект юзера
    stmt_project = select(ProjectORM).where(and_(ProjectORM.id == project_id, ProjectORM.user_id == user.id))
    project = (await session.execute(stmt_project)).scalar_one_or_none()
    
    if not project:
        raise project_not_found_exception()

    ensure_task_deadline_within_project(task_model.deadline, project.deadline)

    try:
        new_task = TaskORM(
            title=task_model.title,
            description=task_model.description,
            goal=task_model.goal,
            status=task_model.status,
            category=task_model.category,
            deadline=task_model.deadline,
            project_id=project_id, # привязываем к ID из URL
            user_id=user.id
        )

        session.add(new_task)
        await session.commit()
        await session.refresh(new_task)

        return {
            "message": "Task created successfully in project!",
            "task": new_task
        }
    except Exception:
        await session.rollback()
        raise task_creation_exception("Database error while creating task in project")

# 1. ПОЛУЧИТЬ ВСЕ ЗАДАЧИ КОНКРЕТНОГО ПРОЕКТА
@router.get("/{project_id}/tasks/")
async def get_tasks_by_project(
    project_id: int,
    session: SessionDep,
    user: userDep,
    limit: int = Query(10, ge=1, le=100),
    offset: int = Query(0, ge=0)
):
    # Сначала проверяем, существует ли проект и принадлежит ли он юзеру
    stmt_project = select(ProjectORM).where(and_(ProjectORM.id == project_id, ProjectORM.user_id == user.id))
    project = (await session.execute(stmt_project)).scalar_one_or_none()
    
    if not project:
        raise project_not_found_exception()

    # Затем достаем задачи, привязанные к этому проекту
    stmt_tasks = (
        select(TaskORM)
        .where(and_(TaskORM.project_id == project_id, TaskORM.user_id == user.id))
        .limit(limit)
        .offset(offset)
    )
    tasks = (await session.execute(stmt_tasks)).scalars().all()

    return {
        "project_id": project_id,
        "tasks": tasks
    }


@router.patch("/{project_id}/{task_id}/deadline")
async def set_task_deadline_in_project(
    session: SessionDep,
    user: userDep,
    project_id: int,
    task_id: int,
    task: TaskUpdateDeadline
):
    stmt_project = select(ProjectORM).where(and_(ProjectORM.id == project_id, ProjectORM.user_id == user.id))
    project = (await session.execute(stmt_project)).scalar_one_or_none()

    if not project:
        raise project_not_found_exception()

    existing_task = (await session.execute(
        select(TaskORM).where(and_(
            TaskORM.id == task_id,
            TaskORM.project_id == project_id,
            TaskORM.user_id == user.id,
        ))
    )).scalar_one_or_none()
    if not existing_task:
        raise task_not_found_exception()
    if task.deadline != existing_task.deadline:
        ensure_task_deadline_within_project(task.deadline, project.deadline)
        await invalidate_unread_entity_notifications(session, task_id=task_id)

    stmt_task = (
        update(TaskORM)
        .where(
            and_(
            TaskORM.project_id == project_id,  
            TaskORM.user_id == user.id,
            TaskORM.id == task_id
        ))
        .values(
            deadline=task.deadline,
            updated_at=func.now() # Полезно также обновлять время изменения!
        )
    )

    result = await session.execute(stmt_task)
    await session.commit()

    if result.rowcount == 0:
        raise task_not_found_exception()

    return {
        "message": "Task deadline updated successfully",
        "deadline": task.deadline
    }

@router.patch("/{id}/deadline")
async def patch_project_deadline(
    session: SessionDep,
    user: userDep,
    id: int,
    project_update: ProjectUpdate
):
    update_data = project_update.model_dump(exclude_unset=True)

    if not update_data:
        raise project_update_exception("No fields provided for update")

    if "deadline" in update_data:
        existing_project = await validate_project_deadline(session, id, user.id, update_data["deadline"])
        if update_data["deadline"] != existing_project.deadline:
            await invalidate_unread_entity_notifications(session, project_id=id)
    if "status" in update_data and update_data["status"] is not None:
        if update_data["status"].value in ("completed", "archived"):
            await invalidate_unread_entity_notifications(session, project_id=id)
        update_data["status"] = update_data["status"].value

    # Автоматически обновляем время изменения
    update_data["updated_at"] = func.now()

    stmt = (
        update(ProjectORM)
        .where(and_(ProjectORM.id == id, ProjectORM.user_id == user.id))
        .values(**update_data)
    )

    result = await session.execute(stmt)
    await session.commit()

    if result.rowcount == 0:
        raise project_not_found_exception()
        
    return {"message": "Project updated successfully"}

# Расчет прогресса проекта
@router.get("/{project_id}/progress")
async def get_project_progress(
    session: SessionDep,
    user: userDep,
    project_id: int
):
    project = (await session.execute(
        select(ProjectORM).where(and_(ProjectORM.id == project_id, ProjectORM.user_id == user.id))
    )).scalar_one_or_none()
    if not project:
        raise project_not_found_exception()

    stats = next(item for item in await get_project_progress_rows(session, user.id)
                 if item["project_id"] == project_id)

    return {
        "project_id": project_id,
        "total_tasks": stats["total_tasks"],
        "completed_tasks": stats["completed_tasks"],
        "task_completed": stats["completed_tasks"],
        "remaining_tasks": stats["remaining_tasks"],
        "progress": stats["progress"],
    }
