from datetime import date, timedelta

import pytest
from sqlalchemy import select

from models import TaskActivityORM
from schemas import TaskAction


@pytest.mark.asyncio
async def test_completion_events_survive_reopen_and_recompletion(auth_client):
    created = await auth_client.post("/tasks/", json={"title": "Review notes"})
    assert created.status_code == 201, created.text
    task_id = created.json()["task"]["id"]

    for status in ("completed", "In Progress", "completed"):
        response = await auth_client.patch(f"/tasks/{task_id}/status", json={"status": status})
        assert response.status_code == 200, response.text

    analytics = await auth_client.get("/analytics/overview?days=7")
    assert analytics.status_code == 200, analytics.text
    body = analytics.json()
    assert body["overview"]["completed_tasks"] == 2
    assert len(body["activity"]) == 7
    assert sum(day["completed_tasks"] for day in body["activity"]) == 2
    assert body["time_distribution"]["has_data"] is True


@pytest.mark.asyncio
async def test_task_action_enum_uses_database_values(session, auth_client):
    created = await auth_client.post("/tasks/", json={"title": "Enum value"})
    task_id = created.json()["task"]["id"]
    await auth_client.patch(f"/tasks/{task_id}/status", json={"status": "completed"})

    action = (await session.execute(select(TaskActivityORM.action).where(
        TaskActivityORM.task_id == task_id,
        TaskActivityORM.action == TaskAction.COMPLETED,
    ))).scalar_one()
    assert action.value == "completed"


@pytest.mark.asyncio
async def test_deleted_task_does_not_erase_its_completion_event(auth_client):
    created = await auth_client.post("/tasks/", json={"title": "Keep history"})
    task_id = created.json()["task"]["id"]
    await auth_client.patch(f"/tasks/{task_id}/status", json={"status": "completed"})
    deleted = await auth_client.delete(f"/tasks/{task_id}")
    assert deleted.status_code == 200

    analytics = await auth_client.get("/analytics/overview?days=7")
    assert analytics.json()["overview"]["completed_tasks"] == 1


@pytest.mark.asyncio
async def test_full_task_edit_records_a_completion_transition(auth_client):
    created = await auth_client.post("/tasks/", json={"title": "Complete with edit"})
    task = created.json()["task"]
    edited = await auth_client.put(f"/tasks/{task['id']}", json={
        "title": task["title"], "status": "completed", "goal": "task",
        "category": "Study", "deadline": None,
    })
    assert edited.status_code == 200, edited.text
    analytics = await auth_client.get("/analytics/overview?days=7")
    assert analytics.json()["overview"]["completed_tasks"] == 1


@pytest.mark.asyncio
async def test_analytics_empty_and_future_date_clamped(auth_client):
    future = (date.today() + timedelta(days=5)).isoformat()
    response = await auth_client.get(f"/analytics/overview?days=7&end={future}")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["range"]["end"] == date.today().isoformat()
    assert body["overview"]["completed_tasks"] == 0
    assert body["overview"]["current_streak"] == 0
    assert body["activity"][-1]["date"] == date.today().isoformat()
    assert body["overview"]["previous_completed_tasks"] is None
