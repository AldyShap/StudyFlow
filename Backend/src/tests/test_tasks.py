import pytest

@pytest.mark.asyncio
async def test_create_and_patch_task(auth_client):
    # 1. Сначала создаем проект
    project_res = await auth_client.post(
        "/project/",
        json={"title": "Project for Tasks Test", "description": "Testing tasks"}
    )
    assert project_res.status_code == 201
    project_id = project_res.json()["Project"]["id"]

    # 2. Создаем задачу внутри этого проекта
    create_res = await auth_client.post(
        f"/project/{project_id}/tasks/",
        json={
            "title": "Изучить FastAPI",
            "description": "Разобраться с тестами и зависимостями",
            "goal": "task",
            "status": "In Progress"
        }
    )
    assert create_res.status_code == 201, create_res.text
    task_data = create_res.json()["task"]
    task_id = task_data["id"]
    assert task_data["status"] == "In Progress"

    # 3. Получаем список задач проекта
    get_res = await auth_client.get(f"/project/{project_id}/tasks/")
    assert get_res.status_code == 200
    tasks = get_res.json()["tasks"]
    assert len(tasks) == 1
    assert tasks[0]["title"] == "Изучить FastAPI"

    # 4. Удаляем проект (задачи удалятся каскадно)
    delete_res = await auth_client.delete(f"/project/{project_id}")
    assert delete_res.status_code == 200


@pytest.mark.asyncio
async def test_task_api_persists_project_association_on_create_and_update(auth_client):
    first = await auth_client.post("/project/", json={"title": "First project"})
    second = await auth_client.post("/project/", json={"title": "Second project"})
    first_id = first.json()["Project"]["id"]
    second_id = second.json()["Project"]["id"]

    created = await auth_client.post("/tasks/", json={
        "title": "Linked task", "project_id": first_id,
    })
    assert created.status_code == 201, created.text
    task_id = created.json()["task"]["id"]
    assert created.json()["task"]["project_id"] == first_id

    edited = await auth_client.put(f"/tasks/{task_id}", json={
        "title": "Moved task", "project_id": second_id,
    })
    assert edited.status_code == 200, edited.text
    fetched = await auth_client.get(f"/tasks/{task_id}")
    assert fetched.json()["project_id"] == second_id
    assert (await auth_client.get(f"/project/{first_id}/progress")).json()["total_tasks"] == 0
    assert (await auth_client.get(f"/project/{second_id}/progress")).json()["total_tasks"] == 1


@pytest.mark.asyncio
async def test_task_api_rejects_project_owned_by_another_user(auth_client, client):
    project = await auth_client.post("/project/", json={"title": "Private project"})
    project_id = project.json()["Project"]["id"]

    await client.post("/jwt-auth/register", json={
        "username": "task_other_user", "password": "OtherPassword123!",
        "email": "task_other_user@example.com",
    })
    login = await client.post("/jwt-auth/login", data={
        "username": "task_other_user", "password": "OtherPassword123!",
    })
    client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"

    created = await client.post("/tasks/", json={
        "title": "Cross user link", "project_id": project_id,
    })
    assert created.status_code == 404


@pytest.mark.asyncio
async def test_task_status_and_delete_persist(auth_client):
    created = await auth_client.post("/tasks/", json={"title": "Status and deletion"})
    assert created.status_code == 201, created.text
    task_id = created.json()["task"]["id"]

    completed = await auth_client.patch(f"/tasks/{task_id}/status", json={"status": "completed"})
    assert completed.status_code == 200, completed.text
    fetched = await auth_client.get(f"/tasks/{task_id}")
    assert fetched.status_code == 200
    assert fetched.json()["status"] == "completed"

    removed = await auth_client.delete(f"/tasks/{task_id}")
    assert removed.status_code == 200, removed.text
    missing = await auth_client.get(f"/tasks/{task_id}")
    assert missing.status_code == 404
