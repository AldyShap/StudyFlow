import hashlib
from datetime import datetime, timedelta, timezone
import uuid

import pytest
from sqlalchemy import select

from config import settings
from models import (
    NotificationDeliveryORM, NotificationORM, NotificationPreferenceORM,
    TelegramAccountORM, TelegramLinkTokenORM, UserORM,
)
from notifications_scheduler import run_reminder_cycle
from notifications_service import create_notification
from telegram_service import create_link, process_update, run_telegram_delivery_cycle
from telegram_service import process_update as telegram_process_update


async def user_id_for(auth_client, session):
    username = (await auth_client.get("/jwt-auth/users/me")).json()["username"]
    return await session.scalar(select(UserORM.id).where(UserORM.username == username))


def start_update(token, telegram_user=991, chat=991, username="study_user"):
    return {"update_id": 100, "message": {
        "text": f"/start {token}", "chat": {"id": chat},
        "from": {"id": telegram_user, "username": username},
    }}


@pytest.mark.asyncio
async def test_link_token_is_single_use_and_status_does_not_expose_ids(auth_client, session, monkeypatch):
    monkeypatch.setattr(settings, "TELEGRAM_BOT_USERNAME", "studyflow_test_bot")
    monkeypatch.setattr(settings, "TELEGRAM_BOT_TOKEN", "test-token")
    user_id = await user_id_for(auth_client, session)
    link = await create_link(session, user_id)
    token = link["link_url"].split("start=", 1)[1]
    replies = []

    async def send(_method, payload):
        replies.append(payload["text"])

    await process_update(session, start_update(token), send)
    account = await session.scalar(select(TelegramAccountORM).where(TelegramAccountORM.user_id == user_id))
    assert account.telegram_user_id == 991
    assert account.chat_id == 991
    saved_token = await session.scalar(select(TelegramLinkTokenORM).where(
        TelegramLinkTokenORM.token_hash == hashlib.sha256(token.encode()).hexdigest()
    ))
    assert saved_token.consumed_at is not None
    await process_update(session, start_update(token), send)
    assert "недействительна" in replies[-1]
    status = (await auth_client.get("/notifications/telegram/status")).json()
    assert status["connected"] is True
    assert "telegram_user_id" not in status and "chat_id" not in status


@pytest.mark.asyncio
async def test_expired_link_is_rejected(auth_client, session, monkeypatch):
    monkeypatch.setattr(settings, "TELEGRAM_BOT_USERNAME", "studyflow_test_bot")
    monkeypatch.setattr(settings, "TELEGRAM_BOT_TOKEN", "test-token")
    user_id = await user_id_for(auth_client, session)
    link = await create_link(session, user_id)
    token = link["link_url"].split("start=", 1)[1]
    row = await session.scalar(select(TelegramLinkTokenORM).where(
        TelegramLinkTokenORM.token_hash == hashlib.sha256(token.encode()).hexdigest()
    ))
    row.expires_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1)
    await session.commit()
    replies = []

    async def send(_method, payload): replies.append(payload["text"])
    await process_update(session, start_update(token), send)
    assert "истекла" in replies[-1]
    assert await session.scalar(select(TelegramAccountORM.id).where(TelegramAccountORM.user_id == user_id)) is None


@pytest.mark.asyncio
async def test_telegram_account_cannot_link_to_two_studyflow_users(auth_client, session, monkeypatch, client):
    monkeypatch.setattr(settings, "TELEGRAM_BOT_USERNAME", "studyflow_test_bot")
    monkeypatch.setattr(settings, "TELEGRAM_BOT_TOKEN", "test-token")
    first_user = await user_id_for(auth_client, session)
    first = await create_link(session, first_user)
    first_token = first["link_url"].split("start=", 1)[1]
    async def ignore(_method, _payload): pass
    await process_update(session, start_update(first_token), ignore)

    username = f"link_{uuid.uuid4().hex[:8]}"
    response = await client.post("/jwt-auth/register", json={
        "username": username, "password": "TestPassword123!", "email": f"{username}@example.com",
    })
    assert response.status_code == 200
    from httpx import AsyncClient, ASGITransport
    from main import app
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as second_client:
        login = await second_client.post("/jwt-auth/login", data={"username": username, "password": "TestPassword123!"})
        second_client.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
        second_user = await user_id_for(second_client, session)
        second = await create_link(session, second_user)
    second_token = second["link_url"].split("start=", 1)[1]
    replies = []
    async def record(_method, payload): replies.append(payload["text"])
    await process_update(session, start_update(second_token), record)
    assert "уже подключён к другому" in replies[-1]
    assert await session.scalar(select(TelegramAccountORM.user_id).where(TelegramAccountORM.telegram_user_id == 991)) == first_user


@pytest.mark.asyncio
async def test_disconnect_removes_account_and_cancels_pending_delivery(auth_client, session):
    user_id = await user_id_for(auth_client, session)
    session.add(TelegramAccountORM(user_id=user_id, telegram_user_id=1771, chat_id=1771, username="x"))
    prefs = NotificationPreferenceORM(user_id=user_id, telegram_enabled=True)
    session.add(prefs)
    await session.flush()
    await create_notification(session, user_id=user_id, title="Reminder", message="Task", notification_type="task_due", dedupe_key="disconnect:test", telegram_enabled=True)
    await session.commit()
    assert (await auth_client.delete("/notifications/telegram/link")).json()["connected"] is False
    assert await session.scalar(select(TelegramAccountORM.id).where(TelegramAccountORM.user_id == user_id)) is None
    status = await session.scalar(select(NotificationDeliveryORM.status))
    assert status == "cancelled"


@pytest.mark.asyncio
async def test_delivery_failure_retries_without_removing_in_app_notification(auth_client, session, session_factory, monkeypatch):
    monkeypatch.setattr(settings, "TELEGRAM_BOT_TOKEN", "test-token")
    user_id = await user_id_for(auth_client, session)
    session.add(TelegramAccountORM(user_id=user_id, telegram_user_id=1881, chat_id=1881))
    session.add(NotificationPreferenceORM(user_id=user_id, enabled=True, telegram_enabled=True))
    await session.flush()
    await create_notification(session, user_id=user_id, title="Due", message="A task is due", notification_type="task_due", dedupe_key="delivery:retry", telegram_enabled=True)
    await session.commit()
    calls = []
    async def fails(_method, _payload):
        calls.append(1)
        raise RuntimeError("mocked API outage")
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    assert await run_telegram_delivery_cycle(session_factory, fails, now) == 0
    delivery = await session.scalar(select(NotificationDeliveryORM))
    assert delivery.status == "retrying" and delivery.attempts == 1
    assert (await auth_client.get("/notifications")).json()["total"] == 1
    await session.refresh(delivery)
    async def succeeds(_method, _payload): calls.append(1)
    assert await run_telegram_delivery_cycle(session_factory, succeeds, delivery.next_attempt_at + timedelta(seconds=1)) == 1
    await session.refresh(delivery)
    assert delivery.status == "sent" and delivery.attempts == 1
    assert len(calls) == 2


@pytest.mark.asyncio
async def test_scheduler_uses_user_timezone_for_local_deadline(auth_client, session, session_factory):
    user_id = await user_id_for(auth_client, session)
    session.add(TelegramAccountORM(user_id=user_id, telegram_user_id=9001, chat_id=9001))
    await session.commit()
    response = await auth_client.put("/notifications/preferences", json={
        "enabled": True, "task_reminders": True, "overdue_task_notifications": True,
        "project_reminders": True, "goal_reminders": False, "daily_summary": False,
        "reminder_intervals": [15], "daily_summary_time": "09:00",
        "timezone_name": "Asia/Almaty", "telegram_enabled": True,
    })
    assert response.status_code == 200, response.text
    created = await auth_client.post("/tasks/", json={"title": "Kazakhstan local time", "deadline": "2026-11-29T11:10:00"})
    assert created.status_code == 201
    now_utc = datetime(2026, 11, 29, 6, 0, tzinfo=timezone.utc)
    assert await run_reminder_cycle(session_factory, now_utc) == 1
    assert (await auth_client.get("/notifications")).json()["total"] == 1
    delivery = await session.scalar(select(NotificationDeliveryORM))
    assert delivery.next_attempt_at == datetime(2026, 11, 29, 6, 0)


@pytest.mark.asyncio
async def test_bot_commands_only_include_linked_users_data(auth_client, session, monkeypatch):
    monkeypatch.setattr(settings, "TELEGRAM_BOT_USERNAME", "studyflow_test_bot")
    monkeypatch.setattr(settings, "TELEGRAM_BOT_TOKEN", "test-token")
    user_id = await user_id_for(auth_client, session)
    link = await create_link(session, user_id)
    token = link["link_url"].split("start=", 1)[1]
    async def ignore(_method, _payload): pass
    await telegram_process_update(session, start_update(token), ignore)
    today_utc = datetime.now(timezone.utc).date().isoformat()
    await auth_client.post("/tasks/", json={"title": "My private task", "deadline": f"{today_utc}T23:59:00"})

    username = f"isolated_{uuid.uuid4().hex[:8]}"
    await auth_client.post("/jwt-auth/register", json={
        "username": username, "password": "TestPassword123!", "email": f"{username}@example.com",
    })
    from httpx import AsyncClient, ASGITransport
    from main import app
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as other:
        login = await other.post("/jwt-auth/login", data={"username": username, "password": "TestPassword123!"})
        other.headers["Authorization"] = f"Bearer {login.json()['access_token']}"
        await other.post("/tasks/", json={"title": "Other user's secret", "deadline": f"{today_utc}T23:59:00"})

    replies = []
    async def record(_method, payload): replies.append(payload["text"])
    await telegram_process_update(session, {"message": {"text": "/today", "chat": {"id": 991}, "from": {"id": 991}}}, record)
    assert "My private task" in replies[-1]
    assert "Other user's secret" not in replies[-1]


@pytest.mark.asyncio
async def test_webhook_requires_secret_and_dispatches_valid_updates(client, monkeypatch):
    import notifications_router
    monkeypatch.setattr(settings, "TELEGRAM_WEBHOOK_SECRET", "test-webhook-secret")
    monkeypatch.setattr(settings, "TELEGRAM_BOT_TOKEN", "test-token")
    seen = []
    async def dispatch(_session, payload): seen.append(payload)
    monkeypatch.setattr(notifications_router, "process_update", dispatch)
    payload = {"update_id": 7}
    assert (await client.post("/notifications/telegram/webhook", json=payload)).status_code == 403
    accepted = await client.post("/notifications/telegram/webhook", json=payload, headers={
        "X-Telegram-Bot-Api-Secret-Token": "test-webhook-secret",
    })
    assert accepted.status_code == 200
    assert seen == [payload]
