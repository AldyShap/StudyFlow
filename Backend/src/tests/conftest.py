import uuid
import os
import tempfile
from pathlib import Path
import pytest
import pytest_asyncio
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from httpx import AsyncClient, ASGITransport
from collections.abc import AsyncGenerator
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.pool import StaticPool  # <--- Импортируем StaticPool вместо NullPool
from sqlalchemy import event

# Tests use an isolated temporary key pair instead of the application's local
# signing key or any production secret.
test_key_dir = Path(tempfile.gettempdir()) / "studyflow-test-jwt-keys"
test_key_dir.mkdir(parents=True, exist_ok=True)
test_private_key = test_key_dir / "jwt-private.pem"
test_public_key = test_key_dir / "jwt-public.pem"
if not test_private_key.exists() or not test_public_key.exists():
    test_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    test_private_key.write_bytes(test_key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ))
    test_public_key.write_bytes(test_key.public_key().public_bytes(
        serialization.Encoding.PEM,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    ))
os.environ["AUTH_JWT__PRIVATE_KEY_PATH"] = str(test_private_key)
os.environ["AUTH_JWT__PUBLIC_KEY_PATH"] = str(test_public_key)

from main import app
from database import Base
from depencies import get_db

TEST_DATABASE_URL = "sqlite+aiosqlite:///:memory:"

# Используем StaticPool, чтобы база в памяти сохранялась между подключениями
engine_test = create_async_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)


@event.listens_for(engine_test.sync_engine, "connect")
def enable_sqlite_foreign_keys(dbapi_connection, _connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


async_session_maker = async_sessionmaker(engine_test, class_=AsyncSession, expire_on_commit=False)

async def override_get_db() -> AsyncGenerator[AsyncSession]:
    async with async_session_maker() as session:
        yield session

app.dependency_overrides[get_db] = override_get_db

@pytest_asyncio.fixture(autouse=True)
async def prepare_database():
    """Создаёт таблицы перед каждым тестом и удаляет после"""
    async with engine_test.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield
    async with engine_test.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)

# (Дальше фикстуры client и auth_client остаются без изменений)


@pytest_asyncio.fixture
async def client():
    """Базовый клиент для неавторизованных запросов"""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


@pytest_asyncio.fixture
async def auth_client(client: AsyncClient):
    """Автоматически регистрирует уникального юзера, логинит его и дает готовый клиент с токеном"""
    username = f"testuser_{uuid.uuid4().hex[:8]}"
    password = "TestPassword123!"
    email = f"{username}@example.com"

    # Регистрация
    reg_response = await client.post(
        "/jwt-auth/register",
        json={"username": username, "password": password, "email": email}
    )
    assert reg_response.status_code == 200, reg_response.text

    # Логин
    login_response = await client.post(
        "/jwt-auth/login",
        data={"username": username, "password": password}
    )
    assert login_response.status_code == 200, login_response.text

    token = login_response.json()["access_token"]
    client.headers.update({"Authorization": f"Bearer {token}"})

    yield client


@pytest_asyncio.fixture
async def session() -> AsyncGenerator[AsyncSession, None]:
    """Фикстура для прямого доступа к сессии базы данных в те тестах"""
    async with async_session_maker() as session:
        yield session


@pytest.fixture
def session_factory():
    """Expose the isolated test database session maker for background-job tests."""
    return async_session_maker
