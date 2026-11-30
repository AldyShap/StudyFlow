from datetime import datetime, timedelta
import uuid

import pytest
from sqlalchemy import select
from httpx import ASGITransport, AsyncClient

from models import UserORM
from main import app
from notifications_scheduler import run_reminder_cycle
from notifications_service import create_notification


@pytest.mark.asyncio
async def test_notification_api_read_all_and_delete_are_user_scoped(auth_client, session):
    me = (await auth_client.get("/jwt-auth/users/me")).json()
    user_id = await session.scalar(select(UserORM.id).where(UserORM.username == me["username"]))
    created = await create_notification(
        session, user_id=user_id, title="Test reminder", message="A task is due soon.",
        notification_type="task_reminder", dedupe_key="test:api:notification",
    )
    assert created is True
    await session.commit()

    listed = await auth_client.get("/notifications")
    assert listed.status_code == 200
    item = listed.json()["notifications"][0]
    assert item["title"] == "Test reminder"
    assert (await auth_client.get("/notifications/unread-count")).json()["unread_count"] == 1

    username = f"other_{uuid.uuid4().hex[:8]}"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as other:
        registered = await other.post("/jwt-auth/register", json={
            "username": username, "password": "TestPassword123!", "email": f"{username}@example.com",
        })
        assert registered.status_code == 200
        login = await other.post("/jwt-auth/login", data={
            "username": username, "password": "TestPassword123!",
        })
        other.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
        assert (await other.get("/notifications")).json()["total"] == 0
        assert (await other.patch(f"/notifications/{item['id']}/read")).status_code == 404

    marked = await auth_client.patch(f"/notifications/{item['id']}/read")
    assert marked.status_code == 200
    assert marked.json()["is_read"] is True
    assert (await auth_client.patch("/notifications/read-all")).json()["updated"] == 0
    assert (await auth_client.get("/notifications/unread-count")).json()["unread_count"] == 0
    assert (await auth_client.delete(f"/notifications/{item['id']}")).status_code == 200
    assert (await auth_client.delete(f"/notifications/{item['id']}")).status_code == 404


@pytest.mark.asyncio
async def test_preferences_roundtrip_normalizes_intervals(auth_client):
    defaults = await auth_client.get("/notifications/preferences")
    assert defaults.status_code == 200
    assert defaults.json()["reminder_intervals"] == [1440, 60, 15]

    saved = await auth_client.put("/notifications/preferences", json={
        "enabled": True, "task_reminders": True, "overdue_task_notifications": False,
        "project_reminders": True, "goal_reminders": False, "daily_summary": True,
        "reminder_intervals": [15, 1440, 15], "daily_summary_time": "08:30",
    })
    assert saved.status_code == 200, saved.text
    assert saved.json()["daily_summary"] is True
    assert saved.json()["reminder_intervals"] == [1440, 15]
    assert saved.json()["daily_summary_time"] == "08:30"


@pytest.mark.asyncio
async def test_scheduler_creates_one_near_deadline_reminder(auth_client, session_factory):
    now = datetime.now().replace(second=0, microsecond=0)
    deadline = now + timedelta(minutes=10)
    task = await auth_client.post("/tasks/", json={
        "title": "Soon", "deadline": deadline.isoformat(timespec="seconds"),
    })
    assert task.status_code == 201, task.text
    task_id = task.json()["task"]["id"]

    first = await run_reminder_cycle(session_factory, now)
    second = await run_reminder_cycle(session_factory, now + timedelta(minutes=1))
    assert first == 1
    assert second == 0
    items = (await auth_client.get("/notifications")).json()["notifications"]
    assert len([item for item in items if item["related_task_id"] == task_id]) == 1
    assert next(item for item in items if item["related_task_id"] == task_id)["type"] == "task_reminder"


@pytest.mark.asyncio
async def test_scheduler_skips_completed_and_rescheduled_reminders(auth_client, session_factory):
    now = datetime.now().replace(second=0, microsecond=0)
    deadline = now + timedelta(minutes=10)
    created = await auth_client.post("/tasks/", json={
        "title": "Reschedule", "deadline": deadline.isoformat(timespec="seconds"),
    })
    task_id = created.json()["task"]["id"]
    await run_reminder_cycle(session_factory, now)
    assert (await auth_client.get("/notifications")).json()["total"] == 1

    new_deadline = now + timedelta(days=3)
    updated = await auth_client.patch(f"/tasks/{task_id}/deadline", json={
        "deadline": new_deadline.isoformat(timespec="seconds"),
    })
    assert updated.status_code == 200
    assert (await auth_client.get("/notifications")).json()["total"] == 0

    completed = await auth_client.patch(f"/tasks/{task_id}/status", json={"status": "completed"})
    assert completed.status_code == 200
    assert await run_reminder_cycle(session_factory, new_deadline - timedelta(days=1)) == 0


@pytest.mark.asyncio
async def test_scheduler_notifies_overdue_once(auth_client, session_factory):
    now = datetime.now().replace(second=0, microsecond=0)
    deadline = now - timedelta(minutes=10)
    created = await auth_client.post("/tasks/", json={
        "title": "Late", "deadline": deadline.isoformat(timespec="seconds"),
    })
    task_id = created.json()["task"]["id"]
    assert await run_reminder_cycle(session_factory, now) == 1
    assert await run_reminder_cycle(session_factory, now + timedelta(minutes=1)) == 0
    items = (await auth_client.get("/notifications")).json()["notifications"]
    assert [item["type"] for item in items if item["related_task_id"] == task_id] == ["task_overdue"]


@pytest.mark.asyncio
async def test_scheduler_generates_daily_summary_once(auth_client, session_factory):
    saved = await auth_client.put("/notifications/preferences", json={
        "enabled": True, "task_reminders": False, "overdue_task_notifications": False,
        "project_reminders": False, "goal_reminders": False, "daily_summary": True,
        "reminder_intervals": [], "daily_summary_time": "00:00",
    })
    assert saved.status_code == 200, saved.text
    assert saved.json()["daily_summary"] is True
    assert saved.json()["enabled"] is True
    now = datetime.now().replace(second=0, microsecond=0)
    assert await run_reminder_cycle(session_factory, now) == 1
    assert await run_reminder_cycle(session_factory, now + timedelta(minutes=1)) == 0
    items = (await auth_client.get("/notifications")).json()["notifications"]
    assert [item["type"] for item in items] == ["daily_summary"]


@pytest.mark.asyncio
async def test_project_reminder_is_invalidated_when_project_is_archived(auth_client, session_factory):
    now = datetime.now().replace(second=0, microsecond=0)
    deadline = now + timedelta(minutes=10)
    created = await auth_client.post("/project/", json={
        "title": "Deadline project", "status": "active",
        "deadline": deadline.isoformat(timespec="seconds"),
    })
    assert created.status_code == 201, created.text
    project_id = created.json()["Project"]["id"]
    assert await run_reminder_cycle(session_factory, now) == 1
    items = (await auth_client.get("/notifications")).json()["notifications"]
    assert items[0]["related_project_id"] == project_id
    assert items[0]["type"] == "project_deadline"

    archived = await auth_client.patch(f"/project/{project_id}/status", json={"status": "archived"})
    assert archived.status_code == 200
    assert (await auth_client.get("/notifications")).json()["total"] == 0


@pytest.mark.asyncio
async def test_deleting_task_removes_its_notification(auth_client, session_factory):
    now = datetime.now().replace(second=0, microsecond=0)
    deadline = now + timedelta(minutes=10)
    created = await auth_client.post("/tasks/", json={
        "title": "Delete with reminder", "deadline": deadline.isoformat(timespec="seconds"),
    })
    task_id = created.json()["task"]["id"]
    await run_reminder_cycle(session_factory, now)
    assert (await auth_client.get("/notifications")).json()["total"] == 1
    deleted = await auth_client.delete(f"/tasks/{task_id}")
    assert deleted.status_code == 200
    assert (await auth_client.get("/notifications")).json()["total"] == 0
