import pytest

@pytest.mark.asyncio
async def test_month_goal_crud_and_progress(auth_client):
    # 1. Создаем цель на 2026-11
    create_res = await auth_client.post(
        "/month_goal/",
        json={"title": "Read 2 books", "month_period": "2026-11"}
    )
    assert create_res.status_code == 200, create_res.text
    goal_id = create_res.json()["task"]["id"]

    # 2. Создаем вторую цель
    await auth_client.post(
        "/month_goal/",
        json={"title": "Sports every day", "month_period": "2026-11"}
    )

    month_goals_res = await auth_client.get("/month_goal/?month_period=2026-11")
    assert month_goals_res.status_code == 200, month_goals_res.text
    assert len(month_goals_res.json()["month_goals"]) == 2

    # 3. Меняем статус и вручную выставляем прогресс первой цели
    patch_res = await auth_client.patch(
        f"/month_goal/{goal_id}",
        json={"status": True}
    )
    assert patch_res.status_code == 200
    progress_update = await auth_client.patch(
        f"/month_goal/{goal_id}/progress", json={"progress": 100}
    )
    assert progress_update.status_code == 200

    # 4. Средний ручной прогресс двух целей составляет 50%
    progress_res = await auth_client.get("/month_goal/progress?month_period=2026-11")
    assert progress_res.status_code == 200
    progress_data = progress_res.json()
    
    assert progress_data["total_goals"] == 2
    assert progress_data["completed_goals"] == 1
    assert progress_data["progress"] == 50.0

    # 5. Удаляем цель
    del_res = await auth_client.delete(f"/month_goal/{goal_id}")
    assert del_res.status_code == 200


@pytest.mark.asyncio
async def test_month_goal_rejects_invalid_month_period(auth_client):
    response = await auth_client.post(
        "/month_goal/",
        json={"title": "Invalid month", "month_period": "2026-13"},
    )

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_month_goal_filters_pagination_and_progress_boundaries(auth_client):
    first = await auth_client.post("/month_goal/", json={
        "title": "Read history", "month_period": "2026-12", "category": "Learning", "progress": 0,
    })
    second = await auth_client.post("/month_goal/", json={
        "title": "Learn Spanish", "description": "Daily practice", "month_period": "2026-12",
        "category": "Learning", "progress": 100,
    })
    assert first.status_code == second.status_code == 200
    first_id = first.json()["goal"]["id"]

    response = await auth_client.get("/month_goal/?month_period=2026-12&category=Learning&search=Spanish&limit=1")
    assert response.status_code == 200
    assert [goal["title"] for goal in response.json()["month_goals"]] == ["Learn Spanish"]

    invalid_low = await auth_client.patch(f"/month_goal/{first_id}/progress", json={"progress": -1})
    invalid_high = await auth_client.patch(f"/month_goal/{first_id}/progress", json={"progress": 101})
    assert invalid_low.status_code == invalid_high.status_code == 422

    updated = await auth_client.patch(f"/month_goal/{first_id}", json={"description": "Books", "progress": 100})
    assert updated.status_code == 200
    goal = await auth_client.get(f"/month_goal/{first_id}")
    assert goal.json()["goal"]["description"] == "Books"
    assert goal.json()["goal"]["progress"] == 100


@pytest.mark.asyncio
async def test_month_goal_is_scoped_to_authenticated_user(auth_client, client):
    created = await auth_client.post("/month_goal/", json={"title": "Private goal", "month_period": "2026-12"})
    goal_id = created.json()["goal"]["id"]

    username = "other_month_goal_user"
    registered = await client.post("/jwt-auth/register", json={
        "username": username, "password": "OtherPassword123!", "email": f"{username}@example.com",
    })
    assert registered.status_code == 200
    login = await client.post("/jwt-auth/login", data={"username": username, "password": "OtherPassword123!"})
    assert login.status_code == 200
    client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"

    assert (await client.get(f"/month_goal/{goal_id}")).status_code == 404
    assert (await client.delete(f"/month_goal/{goal_id}")).status_code == 404
