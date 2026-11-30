from datetime import datetime, timezone

import pytest
from sqlalchemy import select

import analytics_router
import analytics_service
import dashboard_router
from models import (
    NotificationPreferenceORM,
    TaskActivityORM,
    TaskORM,
    UserORM,
)
from schemas import Status, TaskAction


FIXED_NOW = datetime(2026, 3, 10, 4, 0, tzinfo=timezone.utc)


def freeze_analytics_clock(monkeypatch):
    def frozen_local_now(timezone_info, now=None):
        return FIXED_NOW.astimezone(timezone_info)

    monkeypatch.setattr(analytics_service, "local_now", frozen_local_now)
    monkeypatch.setattr(analytics_router, "local_now", frozen_local_now)
    monkeypatch.setattr(dashboard_router, "local_now", frozen_local_now)


async def get_user_id(auth_client, session):
    username = (await auth_client.get("/jwt-auth/users/me")).json()["username"]
    return await session.scalar(select(UserORM.id).where(UserORM.username == username))


async def set_timezone(session, user_id, name="Asia/Almaty"):
    row = await session.scalar(select(NotificationPreferenceORM).where(
        NotificationPreferenceORM.user_id == user_id
    ))
    if row is None:
        row = NotificationPreferenceORM(user_id=user_id, timezone_name=name)
        session.add(row)
    else:
        row.timezone_name = name
    await session.commit()


async def add_task(session, user_id, title, *, status=Status.in_progress, deadline=None, project_id=None):
    task = TaskORM(
        user_id=user_id, title=title, status=status, deadline=deadline,
        project_id=project_id, completed_at=FIXED_NOW.replace(tzinfo=None) if status == Status.completed else None,
    )
    session.add(task)
    await session.flush()
    return task


async def add_completion(session, user_id, task_id, created_at):
    session.add(TaskActivityORM(
        user_id=user_id, task_id=task_id, action=TaskAction.COMPLETED,
        details="completion history", created_at=created_at,
    ))
    await session.flush()


@pytest.mark.asyncio
async def test_dashboard_and_analytics_share_current_metrics_and_local_completion_events(
    auth_client, session, monkeypatch,
):
    freeze_analytics_clock(monkeypatch)
    user_id = await get_user_id(auth_client, session)
    await set_timezone(session, user_id)

    active_project = (await auth_client.post("/project/", json={
        "title": "Active project", "status": "active",
    })).json()["Project"]
    archived_project = (await auth_client.post("/project/", json={
        "title": "Archived project", "status": "archived",
    })).json()["Project"]

    completed = await add_task(session, user_id, "Completed now", status=Status.completed,
                               project_id=active_project["id"])
    await add_task(session, user_id, "Overdue", deadline=datetime(2026, 3, 10, 8, 59),
                   project_id=active_project["id"])
    await add_task(session, user_id, "Due at boundary", deadline=datetime(2026, 3, 10, 9, 0),
                   project_id=active_project["id"])
    await add_task(session, user_id, "Archived completion", status=Status.completed,
                   project_id=archived_project["id"])
    deleted = await add_task(session, user_id, "Deleted completion")

    await add_completion(session, user_id, completed.id, datetime(2026, 3, 8, 18, 30))
    await add_completion(session, user_id, completed.id, datetime(2026, 3, 9, 18, 30))
    await add_completion(session, user_id, completed.id, datetime(2026, 3, 9, 19, 30))
    await add_completion(session, user_id, deleted.id, datetime(2026, 3, 9, 18, 45))
    await session.commit()

    assert (await auth_client.delete(f"/tasks/{deleted.id}")).status_code == 200
    orphaned_history = await session.scalar(select(TaskActivityORM).where(
        TaskActivityORM.task_id.is_(None), TaskActivityORM.details == "completion history",
    ))
    assert orphaned_history is not None

    dashboard = (await auth_client.get("/dashboard/overview")).json()
    analytics = (await auth_client.get(
        "/analytics/overview?start=2026-03-09&end=2026-03-10"
    )).json()

    assert dashboard["timezone"] == analytics["timezone"] == "Asia/Almaty"
    assert dashboard["local_today"] == analytics["local_today"] == "2026-03-10"
    assert dashboard["monthly_goals"]["month_period"] == "2026-03"
    for key in ("total_tasks", "completed_tasks", "pending_tasks", "overdue_tasks", "completion_rate"):
        dashboard_key = "task_completion_rate" if key == "completion_rate" else key
        assert dashboard["overview"][dashboard_key] == analytics["current_tasks"][key]
    assert dashboard["overview"]["total_tasks"] == 4
    assert dashboard["overview"]["completed_tasks"] == 2
    assert dashboard["overview"]["pending_tasks"] == 2
    assert dashboard["overview"]["overdue_tasks"] == 1
    assert dashboard["overview"]["task_completion_rate"] == 50.0

    assert analytics["overview"]["completed_tasks"] == 3
    assert [(item["date"], item["completed_tasks"]) for item in analytics["activity"]] == [
        ("2026-03-09", 2), ("2026-03-10", 1),
    ]
    assert [(item["date"], item["completed_tasks"]) for item in dashboard["weekly_progress"] if item["completed_tasks"]] == [
        ("2026-03-08", 1), ("2026-03-09", 2), ("2026-03-10", 1),
    ]
    assert analytics["time_distribution"]["by_hour"][0]["count"] == 1
    assert analytics["time_distribution"]["by_hour"][23]["count"] == 2

    assert analytics["projects"] == {
        "total": 1, "active": 1, "completed": 0, "average_progress": 33.3,
        "completed_tasks": 1, "total_tasks": 3,
    }
    active_summary = next(item for item in dashboard["recent_projects"] if item["id"] == active_project["id"])
    assert active_summary["progress"] == analytics["projects"]["average_progress"]
    archived_progress = (await auth_client.get(f"/project/{archived_project['id']}/progress")).json()
    assert archived_progress["progress"] == 100.0
    assert analytics["projects"]["total"] == 1

    one_day = (await auth_client.get("/analytics/overview?start=2026-03-10&end=2026-03-10")).json()
    assert one_day["overview"]["completed_tasks"] == 1
    assert one_day["range"] == {"start": "2026-03-10", "end": "2026-03-10", "days": 1}


@pytest.mark.asyncio
async def test_empty_dashboard_and_analytics_have_matching_zero_state(auth_client, monkeypatch):
    freeze_analytics_clock(monkeypatch)
    dashboard = (await auth_client.get("/dashboard/overview")).json()
    analytics = (await auth_client.get("/analytics/overview?start=2026-03-10&end=2026-03-10")).json()

    assert dashboard["overview"]["total_tasks"] == analytics["current_tasks"]["total_tasks"] == 0
    assert dashboard["overview"]["completed_tasks"] == analytics["current_tasks"]["completed_tasks"] == 0
    assert dashboard["overview"]["pending_tasks"] == analytics["current_tasks"]["pending_tasks"] == 0
    assert dashboard["overview"]["overdue_tasks"] == analytics["current_tasks"]["overdue_tasks"] == 0
    assert dashboard["overview"]["task_completion_rate"] == analytics["current_tasks"]["completion_rate"] == 0
    assert analytics["overview"]["completed_tasks"] == 0
    assert analytics["projects"]["average_progress"] == 0
    assert len(dashboard["weekly_progress"]) == 7
