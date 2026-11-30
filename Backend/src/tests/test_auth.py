import uuid
import pytest

@pytest.mark.asyncio
async def test_register_user(client):
    """Тест успешной регистрации нового пользователя"""
    username = f"user_{uuid.uuid4().hex[:8]}"
    password = "TestPassword123!"
    email = f"{username}@example.com"

    response = await client.post(
        "/jwt-auth/register",
        json={
            "username": username,
            "password": password,
            "email": email
        }
    )
    assert response.status_code == 200, response.text


@pytest.mark.asyncio
async def test_login_user(client):
    """Тест успешного логина и получения access_token"""
    username = f"user_{uuid.uuid4().hex[:8]}"
    password = "TestPassword123!"
    email = f"{username}@example.com"

    # 1. Регистрация
    await client.post(
        "/jwt-auth/register",
        json={"username": username, "password": password, "email": email}
    )

    # 2. Логин (OAuth2PasswordRequestForm принимает данные через form-data / data)
    response = await client.post(
        "/jwt-auth/login",
        data={
            "username": username,
            "password": password
        }
    )
    assert response.status_code == 200, response.text
    data = response.json()
    
    # Проверяем, что токен реально вернулся
    assert "access_token" in data
    assert data["token_type"].lower() == "bearer"


@pytest.mark.asyncio
async def test_login_wrong_password(client):
    """Тест ошибки при попытке входа с неверным паролем"""
    username = f"user_{uuid.uuid4().hex[:8]}"
    password = "TestPassword123!"
    email = f"{username}@example.com"

    await client.post(
        "/jwt-auth/register",
        json={"username": username, "password": password, "email": email}
    )

    # Логин с неправильным паролем
    response = await client.post(
        "/jwt-auth/login",
        data={
            "username": username,
            "password": "WrongPassword999!"
        }
    )
    assert response.status_code >= 400


@pytest.mark.asyncio
async def test_access_protected_route_without_token(client):
    """Тест защиты эндпоинта: без Bearer токена должно возвращаться 401"""
    response = await client.get("/project/")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_destructive_database_setup_route_is_not_exposed(client):
    response = await client.post("/setup_db")
    assert response.status_code == 404
