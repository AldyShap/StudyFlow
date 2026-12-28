from unittest.mock import AsyncMock, MagicMock

import pytest
from pydantic import SecretStr
from sqlalchemy.engine import make_url

import main
from config import Settings
from auth import utils as auth_utils
import notifications_scheduler


def test_database_url_encodes_password_and_enables_neon_tls(monkeypatch):
    monkeypatch.setenv("AUTH_JWT__PRIVATE_KEY", "example\\nkey")
    settings = Settings(
        _env_file=None, DB_HOST="ep-example.neon.tech", DB_PORT=5432,
        DB_USER="owner", DB_PASSWORD="p@ss:/%", DB_NAME="studyflow",
    )
    assert make_url(settings.ASYNC_DATABASE_URL).password == "p@ss:/%"
    assert settings.database_ssl_enabled
    assert settings.auth_jwt.private_key.get_secret_value() == "example\\nkey"


def test_jwt_keys_from_environment_values(monkeypatch):
    monkeypatch.setattr(auth_utils.settings.auth_jwt, "private_key", SecretStr("private\\nkey"))
    monkeypatch.setattr(auth_utils.settings.auth_jwt, "public_key", "public\\nkey")
    assert auth_utils._jwt_key("private") == "private\nkey"
    assert auth_utils._jwt_key("public") == "public\nkey"


@pytest.mark.asyncio
async def test_vercel_lifespan_does_not_start_local_scheduler(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    scheduler = MagicMock()
    monkeypatch.setattr(main, "scheduler_loop", scheduler)
    async with main.lifespan(main.app):
        scheduler.assert_not_called()


@pytest.mark.asyncio
async def test_scheduled_jobs_skip_when_another_worker_holds_lock(monkeypatch):
    connection = AsyncMock()
    connection.scalar.return_value = False
    engine = MagicMock()
    engine.begin.return_value.__aenter__.return_value = connection
    reminders = AsyncMock()
    monkeypatch.setattr(notifications_scheduler, "run_reminder_cycle", reminders)
    assert await notifications_scheduler.run_scheduled_jobs(engine, None) == {"status": "already_running"}
    reminders.assert_not_awaited()


@pytest.mark.asyncio
async def test_scheduled_endpoint_requires_secret(client, monkeypatch):
    monkeypatch.setattr(main.settings, "CRON_SECRET", SecretStr("test-secret"))
    job = AsyncMock(return_value={"status": "completed"})
    monkeypatch.setattr(main, "run_scheduled_jobs", job)
    assert (await client.get("/internal/scheduled-jobs")).status_code == 401
    assert (await client.get("/internal/scheduled-jobs", headers={"Authorization": "Bearer wrong"})).status_code == 401
    response = await client.get("/internal/scheduled-jobs", headers={"Authorization": "Bearer test-secret"})
    assert response.json() == {"status": "completed"}
    job.assert_awaited_once()
    monkeypatch.setattr(main.settings, "CRON_SECRET", None)
    assert (await client.get("/internal/scheduled-jobs")).status_code == 503


@pytest.mark.asyncio
async def test_local_cors_preflight(client):
    response = await client.options("/health", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


@pytest.mark.asyncio
async def test_note_creation_cors_allows_idempotency_key(client):
    response = await client.options("/notes/", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,idempotency-key",
    })
    assert response.status_code == 200
    assert "idempotency-key" in response.headers["access-control-allow-headers"].lower()
