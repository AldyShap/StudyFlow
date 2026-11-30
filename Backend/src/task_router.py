from fastapi import APIRouter, status, Query

from schemas import TaskCreate, TaskUpdateDeadline, TaskUpdateStatus, Status, TaskAction
from models import ProjectORM, TaskORM, TaskActivityORM
from deadline_rules import ensure_task_deadline_within_project
from depencies import userDep, SessionDep
from exceptions import task_not_found_exception, task_creation_exception  # Импортируем наши ошибки
from notifications_service import invalidate_unread_entity_notifications

from sqlalchemy import select, update, delete, and_, func, case

router = APIRouter(prefix="/tasks", tags=["Tasks"])


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_task(user: userDep, task: TaskCreate, session: SessionDep):
    if task.project_id is not None:
        project = await session.scalar(select(ProjectORM).where(and_(
            ProjectORM.id == task.project_id,
            ProjectORM.user_id == user.id,
        )))
        if project is None:
            raise task_not_found_exception()
        ensure_task_deadline_within_project(task.deadline, project.deadline)

    try:
        new_task = TaskORM(
            title=task.title,
            description=task.description,
            goal=task.goal,
            status=task.status,
            category=task.category,
            deadline=task.deadline,
            project_id=task.project_id,
            completed_at=func.now() if task.status == Status.completed else None,
            user_id=user.id
        )

        session.add(new_task)
        await session.flush()

        session.add(TaskActivityORM(task_id=new_task.id, user_id=user.id, action=TaskAction.CREATED,
                                    details=new_task.title))
        if task.status == Status.completed:
            session.add(TaskActivityORM(task_id=new_task.id, user_id=user.id, action=TaskAction.COMPLETED,
                                        details=new_task.title))
        await session.commit()
        await session.refresh(new_task)

        return {
            "message": "Task created successfully!",
            "task": new_task
        }
    except Exception:
        await session.rollback()
        raise task_creation_exception("Could not create task")


@router.get("/")
async def get_tasks(
    session: SessionDep, 
    user: userDep,
    limit: int = Query(10, ge=1, le=100, description="the number of tasks to on the page"),
    offset: int = Query(0, ge=0, description="the number of tasks to skip")
):
    stmt = (
        select(TaskORM)
        .where(TaskORM.user_id == user.id)
        .limit(limit)
        .offset(offset)
    )
    result = await session.execute(stmt)
    tasks = result.scalars().all()

    return {
        "limit": limit,
        "offset": offset,
        "tasks": tasks
    }


@router.get("/{id}")
async def get_task_by_id(id: int, session: SessionDep, user: userDep):
    task = await session.scalar(select(TaskORM).where(and_(
        TaskORM.id == id, TaskORM.user_id == user.id
    )))
    if not task:
        raise task_not_found_exception()
    return task


@router.put("/{id}")
async def update_task(user: userDep, id: int, task: TaskCreate, session: SessionDep):
    existing_task = (await session.execute(
        select(TaskORM).where(and_(TaskORM.id == id, TaskORM.user_id == user.id))
    )).scalar_one_or_none()
    if not existing_task:
        raise task_not_found_exception()
    deadline_changed = task.deadline != existing_task.deadline

    project_id = task.project_id if "project_id" in task.model_fields_set else existing_task.project_id
    if project_id is not None:
        project = (await session.execute(
            select(ProjectORM).where(and_(
                ProjectORM.id == project_id,
                ProjectORM.user_id == user.id,
            ))
        )).scalar_one_or_none()
        if project is None:
            raise task_not_found_exception()
        if project_id != existing_task.project_id or task.deadline != existing_task.deadline:
            ensure_task_deadline_within_project(task.deadline, project.deadline)

    if task.status != existing_task.status and task.status == Status.completed:
        session.add(TaskActivityORM(task_id=existing_task.id, user_id=user.id, action=TaskAction.COMPLETED,
                                    details=existing_task.title))

    stmt = (
        update(TaskORM)
        .where(and_(TaskORM.id == id, TaskORM.user_id == user.id))
        .values(
            title=task.title, 
            description=task.description, 
            goal=task.goal, 
            updated_at=func.now(), 
            status=task.status,
            category=task.category,
            deadline=task.deadline,
            **({"project_id": project_id} if "project_id" in task.model_fields_set else {}),
            completed_at=(
                func.now() if task.status == Status.completed and existing_task.status != Status.completed
                else existing_task.completed_at if task.status == Status.completed else None
            )
        )
    )

    result = await session.execute(stmt)
    if deadline_changed or task.status == Status.completed:
        await invalidate_unread_entity_notifications(session, task_id=id)
    await session.commit()

    if result.rowcount == 0:
        raise task_not_found_exception()
        
    return {"message": "Task updated successfully"}


@router.delete("/{id}")
async def delete_task(id: int, user: userDep, session: SessionDep):
    existing_task = (await session.execute(
        select(TaskORM).where(and_(TaskORM.id == id, TaskORM.user_id == user.id))
    )).scalar_one_or_none()
    if not existing_task:
        raise task_not_found_exception()
    session.add(TaskActivityORM(task_id=id, user_id=user.id, action=TaskAction.DELETED,
                                details=existing_task.title))
    await session.flush()
    stmt = delete(TaskORM).where(and_(TaskORM.id == id, TaskORM.user_id == user.id))
    
    result = await session.execute(stmt)
    await session.commit()

    if result.rowcount == 0:
        raise task_not_found_exception()

    return {
        "message": "Task deleted successfully"
    }

# Они не обязательны так что можно просто удалить, однако удалять не стойт если у меня есть какая-то бизнес логика с дедлайном или с статусом.
# Например после того как я поставил дедлайн я могу отправлять предупрдительные по поводу времени что дедлайн очень скоро и тд.
@router.patch("/{id}/deadline")
async def update_task_deadline(
    id: int,
    session: SessionDep,
    user: userDep,
    body: TaskUpdateDeadline
):
    existing_task = (await session.execute(
        select(TaskORM).where(and_(TaskORM.id == id, TaskORM.user_id == user.id))
    )).scalar_one_or_none()
    if not existing_task:
        raise task_not_found_exception()
    deadline_changed = body.deadline != existing_task.deadline

    if existing_task.project_id is not None:
        project = (await session.execute(
            select(ProjectORM).where(and_(
                ProjectORM.id == existing_task.project_id,
                ProjectORM.user_id == user.id,
            ))
        )).scalar_one_or_none()
        if project and body.deadline != existing_task.deadline:
            ensure_task_deadline_within_project(body.deadline, project.deadline)

    stmt = (
        update(TaskORM)
        .where(and_(TaskORM.id == id, TaskORM.user_id == user.id))
        .values(
            deadline=body.deadline,
            updated_at=func.now()
        )
    )

    result = await session.execute(stmt)
    if deadline_changed:
        await invalidate_unread_entity_notifications(session, task_id=id)
    await session.commit()

    if result.rowcount == 0:
        raise task_not_found_exception()

    return {
        "message" : "Task deadline updated successfully",
        "new_deadline": body.deadline
    }

@router.patch("/{id}/status")
async def update_task_status(
    id: int,
    session: SessionDep,
    user: userDep,
    body: TaskUpdateStatus
):
    task = (await session.execute(select(TaskORM).where(and_(TaskORM.id == id, TaskORM.user_id == user.id)))).scalar_one_or_none()
    if not task:
        raise task_not_found_exception()
    if task.status != body.status and body.status == Status.completed:
        session.add(TaskActivityORM(task_id=task.id, user_id=user.id, action=TaskAction.COMPLETED,
                                    details=task.title))
        task.completed_at = func.now()
    elif body.status != Status.completed:
        task.completed_at = None
    task.status = body.status
    task.updated_at = func.now()
    if body.status == Status.completed:
        await invalidate_unread_entity_notifications(session, task_id=id)
    await session.commit()

    return {
        "message": "Task status updated successfully"
    }
