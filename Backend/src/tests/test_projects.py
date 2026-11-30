import pytest
from datetime import datetime, timedelta
from sqlalchemy import text
import uuid


@pytest.mark.asyncio
async def test_sqlite_test_database_enforces_foreign_keys(session):
    result = await session.execute(text("PRAGMA foreign_keys"))

    assert result.scalar_one() == 1

@pytest.mark.asyncio
async def test_project_crud(auth_client):
    # 1. Создание проекта
    create_res = await auth_client.post(
        "/project/",
        json={
            "title": "StudyFlow Core",
            "description": "Building a robust backend",
            "deadline": "2026-12-31T23:59:59"
        }
    )
    assert create_res.status_code == 201, create_res.text
    project_data = create_res.json()["Project"]
    project_id = project_data["id"]
    assert project_data["title"] == "StudyFlow Core"

    # 2. Получение списка проектов
    get_res = await auth_client.get("/project/")
    assert get_res.status_code == 200
    projects = get_res.json()["projects"]
    assert len(projects) >= 1

    # 3. Частичное обновление проекта (PATCH)
    patch_res = await auth_client.patch(
        f"/project/{project_id}",
        json={"title": "StudyFlow Advanced"}
    )
    assert patch_res.status_code == 200, patch_res.text

    # 4. Удаление проекта
    delete_res = await auth_client.delete(f"/project/{project_id}")
    assert delete_res.status_code == 200, delete_res.text


@pytest.mark.asyncio
async def test_deleting_project_sets_task_project_id_to_null(auth_client):
    project_res = await auth_client.post("/project/", json={"title": "FK behavior project"})
    assert project_res.status_code == 201, project_res.text
    project_id = project_res.json()["Project"]["id"]

    task_res = await auth_client.post(
        f"/project/{project_id}/tasks/",
        json={"title": "Task linked to project"},
    )
    assert task_res.status_code == 201, task_res.text
    task_id = task_res.json()["task"]["id"]

    delete_res = await auth_client.delete(f"/project/{project_id}")
    assert delete_res.status_code == 200, delete_res.text

    tasks_res = await auth_client.get("/tasks/")
    assert tasks_res.status_code == 200, tasks_res.text
    matching_task = next(task for task in tasks_res.json()["tasks"] if task["id"] == task_id)
    assert matching_task["project_id"] is None


@pytest.mark.asyncio
async def test_project_progress_calculation(auth_client):
    # Создаем проект
    project_res = await auth_client.post(
        "/project/",
        json={"title": "Progress Test Project", "description": "Testing progress"}
    )
    project_id = project_res.json()["Project"]["id"]

    # Создаем задачу 1 (completed)
    await auth_client.post(
        f"/project/{project_id}/tasks/",
        json={
            "title": "Task 1",
            "goal": "task",
            "status": "completed"
        }
    )

    # Создаем задачу 2 (In Progress)
    await auth_client.post(
        f"/project/{project_id}/tasks/",
        json={
            "title": "Task 2",
            "goal": "task",
            "status": "In Progress"
        }
    )

    # Проверяем прогресс (1 из 2 выполнена = 50.0%)
    progress_res = await auth_client.get(f"/project/{project_id}/progress")
    assert progress_res.status_code == 200, progress_res.text
    data = progress_res.json()

    assert data["total_tasks"] == 2
    assert data["completed_tasks"] == 1
    assert data["task_completed"] == 1
    assert data["remaining_tasks"] == 1
    assert data["progress"] == 50.0


@pytest.mark.asyncio
async def test_project_with_no_tasks_has_zero_progress(auth_client):
    project_res = await auth_client.post("/project/", json={"title": "Empty project"})
    assert project_res.status_code == 201, project_res.text
    project_id = project_res.json()["Project"]["id"]

    progress_res = await auth_client.get(f"/project/{project_id}/progress")
    assert progress_res.status_code == 200, progress_res.text
    assert progress_res.json() == {
        "project_id": project_id,
        "total_tasks": 0,
        "completed_tasks": 0,
        "task_completed": 0,
        "remaining_tasks": 0,
        "progress": 0.0,
    }


@pytest.mark.asyncio
async def test_project_status_transitions_and_archive_filter(auth_client):
    create_res = await auth_client.post("/project/", json={"title": "Lifecycle project"})
    assert create_res.status_code == 201, create_res.text
    project_id = create_res.json()["Project"]["id"]
    assert create_res.json()["Project"]["status"] == "planned"
    task_res = await auth_client.post(f"/project/{project_id}/tasks/", json={"title": "Keep linked"})
    assert task_res.status_code == 201, task_res.text
    task_id = task_res.json()["task"]["id"]

    for project_status in ("active", "on_hold", "completed", "archived"):
        update_res = await auth_client.patch(
            f"/project/{project_id}/status",
            json={"status": project_status},
        )
        assert update_res.status_code == 200, update_res.text
        assert update_res.json()["status"] == project_status

    archived_res = await auth_client.get("/project/?status=archived")
    assert archived_res.status_code == 200, archived_res.text
    assert [item["id"] for item in archived_res.json()["projects"]] == [project_id]
    tasks_res = await auth_client.get(f"/project/{project_id}/tasks/")
    assert tasks_res.status_code == 200, tasks_res.text
    assert tasks_res.json()["tasks"][0]["id"] == task_id


@pytest.mark.asyncio
async def test_project_search_sort_and_status_filter(auth_client):
    for title, status in (("Zeta study", "active"), ("Alpha study", "planned")):
        response = await auth_client.post(
            "/project/",
            json={"title": title, "status": status},
        )
        assert response.status_code == 201, response.text

    search_response = await auth_client.get("/project/?search=alpha&status=planned")
    assert search_response.status_code == 200, search_response.text
    assert [item["title"] for item in search_response.json()["projects"]] == ["Alpha study"]

    sorted_response = await auth_client.get("/project/?sort_by=created_at&sort_order=asc")
    assert sorted_response.status_code == 200, sorted_response.text
    assert [item["title"] for item in sorted_response.json()["projects"]] == ["Zeta study", "Alpha study"]


@pytest.mark.asyncio
async def test_task_deadline_in_project_validation(auth_client):
    # Создаем проект с фиксированным дедлайном
    project_res = await auth_client.post(
        "/project/",
        json={
            "title": "Deadline Test Project",
            "deadline": "2026-12-01T00:00:00"
        }
    )
    project_id = project_res.json()["Project"]["id"]

    late_create_res = await auth_client.post(
        f"/project/{project_id}/tasks/",
        json={"title": "Too late at creation", "deadline": "2027-01-01T00:00:00"},
    )
    assert late_create_res.status_code == 400, late_create_res.text

    # Создаем задачу в проекте
    task_res = await auth_client.post(
        f"/project/{project_id}/tasks/",
        json={"title": "Subtask 1", "goal": "task"}
    )
    task_id = task_res.json()["task"]["id"]

    late_update_res = await auth_client.put(
        f"/tasks/{task_id}",
        json={
            "title": "Too late at edit",
            "description": None,
            "goal": "task",
            "status": "In Progress",
            "deadline": "2027-01-01T00:00:00",
        },
    )
    assert late_update_res.status_code == 400, late_update_res.text

    # Пытаемся установить дедлайн задачи ПОЖЕ дедлайна проекта (должна быть ошибка 400 или кастомный код)
    invalid_deadline_res = await auth_client.patch(
        f"/project/{project_id}/{task_id}/deadline",
        json={"deadline": "2027-01-01T00:00:00"}
    )
    assert invalid_deadline_res.status_code >= 400


@pytest.mark.asyncio
async def test_project_deadline_backward_validation(auth_client):
    # 1. Создаем проект с далеким дедлайном
    project_res = await auth_client.post(
        "/project/",
        json={
            "title": "Backward Validation Project",
            "deadline": "2026-12-31T00:00:00"
        }
    )
    project_id = project_res.json()["Project"]["id"]

    # 2. Создаем задачу с дедлайном внутри проекта
    task_res = await auth_client.post(
        f"/project/{project_id}/tasks/",
        json={"title": "Task with deadline", "goal": "task"}
    )
    task_id = task_res.json()["task"]["id"]

    # Ставим дедлайн задачи на 15 ноября 2026
    await auth_client.patch(
        f"/project/{project_id}/{task_id}/deadline",
        json={"deadline": "2026-11-15T00:00:00"}
    )

    # 3. Пытаемся «схлопнуть» дедлайн проекта РАНЬШЕ дедлайна задачи (на 1 ноября 2026)
    # По нашей логике срабатывает обратная валидация и вернется ошибка
    invalid_project_deadline = await auth_client.patch(
        f"/project/{project_id}/deadline",
        json={"deadline": "2026-11-01T00:00:00"}
    )
    assert invalid_project_deadline.status_code >= 400


@pytest.mark.asyncio
async def test_project_deadline_cannot_be_cleared_or_shortened_via_put(auth_client):
    project_res = await auth_client.post(
        "/project/",
        json={"title": "Project deadline minimum", "deadline": "2026-12-31T00:00:00"},
    )
    project_id = project_res.json()["Project"]["id"]
    task_res = await auth_client.post(
        f"/project/{project_id}/tasks/",
        json={"title": "Latest task", "deadline": "2026-12-20T00:00:00"},
    )
    assert task_res.status_code == 201, task_res.text

    for deadline in (None, "2026-12-19T00:00:00"):
        update_res = await auth_client.put(
            f"/project/{project_id}",
            json={"title": "Project deadline minimum", "deadline": deadline},
        )
        assert update_res.status_code == 400, update_res.text


@pytest.mark.asyncio
async def test_projects_and_progress_are_scoped_to_owner(auth_client):
    project_res = await auth_client.post("/project/", json={"title": "Private project"})
    project_id = project_res.json()["Project"]["id"]

    username = f"other_{uuid.uuid4().hex[:8]}"
    register_res = await auth_client.post(
        "/jwt-auth/register",
        json={"username": username, "password": "TestPassword123!", "email": f"{username}@example.com"},
    )
    assert register_res.status_code == 200, register_res.text
    login_res = await auth_client.post(
        "/jwt-auth/login",
        data={"username": username, "password": "TestPassword123!"},
    )
    assert login_res.status_code == 200, login_res.text
    auth_client.headers["Authorization"] = f"Bearer {login_res.json()['access_token']}"

    list_res = await auth_client.get("/project/")
    assert list_res.status_code == 200, list_res.text
    assert all(project["id"] != project_id for project in list_res.json()["projects"])
    progress_res = await auth_client.get(f"/project/{project_id}/progress")
    assert progress_res.status_code == 404
    tasks_res = await auth_client.get(f"/project/{project_id}/tasks/")
    assert tasks_res.status_code == 404
    status_res = await auth_client.patch(
        f"/project/{project_id}/status",
        json={"status": "archived"},
    )
    assert status_res.status_code == 404
