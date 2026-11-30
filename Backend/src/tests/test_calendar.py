from datetime import date, timedelta

import pytest


@pytest.mark.asyncio
async def test_calendar_returns_owned_task_and_project_dates(auth_client):
    day = date.today() + timedelta(days=2)
    deadline = f"{day.isoformat()}T15:30:00"
    task = await auth_client.post("/tasks/", json={"title": "Calendar task", "deadline": deadline})
    assert task.status_code == 201, task.text
    project = await auth_client.post("/project/", json={
        "title": "Calendar project", "start_date": day.isoformat(), "deadline": deadline,
    })
    assert project.status_code == 201, project.text

    response = await auth_client.get(f"/calendar/events?start={day}&end={day}")
    assert response.status_code == 200, response.text
    body = response.json()
    assert [item["title"] for item in body["tasks"]] == ["Calendar task"]
    assert [item["title"] for item in body["projects"]] == ["Calendar project"]
    assert body["tasks"][0]["status"] == "In Progress"


@pytest.mark.asyncio
async def test_calendar_filters_types_and_hides_archived_projects(auth_client):
    day = date.today() + timedelta(days=3)
    deadline = f"{day.isoformat()}T12:00:00"
    await auth_client.post("/tasks/", json={"title": "Task", "deadline": deadline})
    archived = await auth_client.post("/project/", json={
        "title": "Archived", "start_date": day.isoformat(), "status": "archived",
    })
    assert archived.status_code == 201, archived.text

    default = await auth_client.get(f"/calendar/events?start={day}&end={day}")
    assert default.json()["projects"] == []
    tasks_only = await auth_client.get(f"/calendar/events?start={day}&end={day}&projects=false")
    assert len(tasks_only.json()["tasks"]) == 1
    assert tasks_only.json()["projects"] == []
    include_archived = await auth_client.get(
        f"/calendar/events?start={day}&end={day}&include_archived=true"
    )
    assert [project["title"] for project in include_archived.json()["projects"]] == ["Archived"]
