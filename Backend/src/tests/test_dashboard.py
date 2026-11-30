from datetime import date

import pytest


@pytest.mark.asyncio
async def test_dashboard_aggregates_authenticated_user_data(auth_client):
    month = date.today().strftime("%Y-%m")
    project = await auth_client.post("/project/", json={"title": "Active project", "status": "active"})
    project_id = project.json()["Project"]["id"]
    archived = await auth_client.post("/project/", json={"title": "Old project", "status": "archived"})
    assert project.status_code == archived.status_code == 201

    task = await auth_client.post(f"/project/{project_id}/tasks/", json={
        "title": "Finish chapter", "description": "Read notes", "category": "Study",
    })
    in_progress = await auth_client.post("/tasks/", json={"title": "Practice", "deadline": None})
    assert task.status_code == in_progress.status_code == 201
    task_id = task.json()["task"]["id"]
    await auth_client.patch(f"/tasks/{task_id}/status", json={"status": "completed"})

    await auth_client.post("/month_goal/", json={
        "title": "Study monthly", "month_period": month, "progress": 40,
    })
    await auth_client.post("/month_goal/", json={
        "title": "Complete reading", "month_period": month, "status": "completed", "progress": 100,
    })

    response = await auth_client.get("/dashboard/overview")
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["overview"] == {
        "total_tasks": 2, "completed_tasks": 1, "in_progress_tasks": 1,
        "pending_tasks": 1, "overdue_tasks": 0,
        "task_completion_rate": 50.0, "active_projects": 1, "completed_projects": 0,
    }
    assert data["timezone"] == "UTC"
    assert data["local_today"] == date.today().isoformat()
    assert len(data["weekly_progress"]) == 7
    today_activity = next(item for item in data["weekly_progress"] if item["date"] == date.today().isoformat())
    assert today_activity["completed_tasks"] == 1
    assert data["monthly_goals"]["average_progress"] == 70.0
    assert data["monthly_goals"]["active"] == 1
    assert data["monthly_goals"]["completed"] == 1
    assert data["tasks_in_progress"][0]["title"] == "Practice"
    recent = next(item for item in data["recent_projects"] if item["id"] == project_id)
    assert (recent["total_tasks"], recent["completed_tasks"], recent["progress"]) == (1, 1, 100.0)
    assert all(item["title"] != "Old project" for item in data["recent_projects"])


@pytest.mark.asyncio
async def test_dashboard_empty_data_and_month_validation(auth_client):
    response = await auth_client.get("/dashboard/overview?month_period=2026-14")
    assert response.status_code == 422
    response = await auth_client.get("/dashboard/overview?month_period=2026-01")
    assert response.status_code == 200
    data = response.json()
    assert data["overview"]["total_tasks"] == 0
    assert data["overview"]["task_completion_rate"] == 0
    assert data["monthly_goals"]["average_progress"] == 0
    assert data["recent_projects"] == []
    assert data["tasks_in_progress"] == []
    assert len(data["weekly_progress"]) == 7


@pytest.mark.asyncio
async def test_dashboard_data_is_scoped_to_authenticated_user(auth_client, client):
    await auth_client.post("/tasks/", json={"title": "Private task"})
    username = "dashboard_other_user"
    await client.post("/jwt-auth/register", json={
        "username": username, "password": "OtherPassword123!", "email": f"{username}@example.com",
    })
    login = await client.post("/jwt-auth/login", data={"username": username, "password": "OtherPassword123!"})
    client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
    data = (await client.get("/dashboard/overview")).json()
    assert data["overview"]["total_tasks"] == 0
    assert data["tasks_in_progress"] == []
