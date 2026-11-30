import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from config import settings
from models import (
    NotificationDeliveryORM, NotificationORM, NotificationPreferenceORM,
    TelegramAccountORM, TelegramLinkTokenORM, TaskORM, ProjectORM,
)
from schemas import Status

logger = logging.getLogger(__name__)
MAX_DELIVERY_ATTEMPTS = 6


def _utc_naive(value: datetime | None = None) -> datetime:
    return (value or datetime.now(timezone.utc)).astimezone(timezone.utc).replace(tzinfo=None) if value and value.tzinfo else (value or datetime.now(timezone.utc)).replace(tzinfo=None)


async def telegram_api(method: str, payload: dict):
    if not settings.TELEGRAM_BOT_TOKEN:
        raise RuntimeError("Telegram bot is not configured")
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(
            f"https://api.telegram.org/bot{settings.TELEGRAM_BOT_TOKEN}/{method}", json=payload,
        )
        response.raise_for_status()
        result = response.json()
        if not result.get("ok"):
            raise RuntimeError("Telegram API rejected request")
        return result.get("result")


async def create_link(session: AsyncSession, user_id: int) -> dict:
    if not settings.TELEGRAM_BOT_TOKEN or not settings.TELEGRAM_BOT_USERNAME:
        raise RuntimeError("Telegram bot is not configured")
    now = _utc_naive()
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    # Expire any previous outstanding links for this user.
    await session.execute(update(TelegramLinkTokenORM).where(
        TelegramLinkTokenORM.user_id == user_id,
        TelegramLinkTokenORM.consumed_at.is_(None),
    ).values(consumed_at=now))
    session.add(TelegramLinkTokenORM(
        user_id=user_id, token_hash=token_hash, expires_at=now + timedelta(minutes=10),
    ))
    await session.commit()
    return {
        "link_url": f"https://t.me/{settings.TELEGRAM_BOT_USERNAME}?start={raw_token}",
        "expires_at": (now + timedelta(minutes=10)).isoformat() + "Z",
    }


async def process_update(session: AsyncSession, update_data: dict, send_message=telegram_api) -> None:
    message = update_data.get("message") or update_data.get("edited_message")
    if not message:
        return
    chat_id = message.get("chat", {}).get("id")
    sender = message.get("from", {})
    telegram_user_id = sender.get("id")
    text = (message.get("text") or "").strip()
    if not chat_id or not telegram_user_id or not text.startswith("/"):
        return
    parts = text.split(maxsplit=1)
    command = parts[0].split("@", 1)[0].lower()
    argument = parts[1].strip().split()[0] if len(parts) > 1 else ""

    if command == "/start":
        if not argument:
            await send_message("sendMessage", {"chat_id": chat_id, "text": "Чтобы подключить аккаунт, откройте ссылку в настройках StudyFlow. Используйте /help для списка команд."})
            return
        token_hash = hashlib.sha256(argument.encode()).hexdigest()
        now = _utc_naive()
        token = await session.scalar(select(TelegramLinkTokenORM).where(
            TelegramLinkTokenORM.token_hash == token_hash,
            TelegramLinkTokenORM.consumed_at.is_(None),
            TelegramLinkTokenORM.expires_at > now,
        ).with_for_update())
        if token is None:
            await send_message("sendMessage", {"chat_id": chat_id, "text": "Ссылка недействительна или истекла. Создайте новую в настройках StudyFlow."})
            return
        existing = await session.scalar(select(TelegramAccountORM).where(
            (TelegramAccountORM.telegram_user_id == telegram_user_id) |
            (TelegramAccountORM.chat_id == chat_id)
        ).with_for_update())
        if existing and existing.user_id != token.user_id:
            await send_message("sendMessage", {"chat_id": chat_id, "text": "Этот Telegram аккаунт уже подключён к другому аккаунту StudyFlow."})
            return
        previous_account = await session.scalar(select(TelegramAccountORM).where(
            TelegramAccountORM.user_id == token.user_id
        ).with_for_update())
        if previous_account:
            await session.delete(previous_account)
        token.consumed_at = now
        session.add(TelegramAccountORM(
            user_id=token.user_id, telegram_user_id=telegram_user_id,
            chat_id=chat_id, username=sender.get("username"), linked_at=now,
        ))
        prefs = await session.scalar(select(NotificationPreferenceORM).where(NotificationPreferenceORM.user_id == token.user_id))
        if prefs is None:
            prefs = NotificationPreferenceORM(user_id=token.user_id)
            session.add(prefs)
        prefs.telegram_enabled = True
        await session.commit()
        await send_message("sendMessage", {"chat_id": chat_id, "text": "Аккаунт StudyFlow подключён. Напоминания будут приходить сюда."})
        return

    account = await session.scalar(select(TelegramAccountORM).where(
        TelegramAccountORM.telegram_user_id == telegram_user_id,
        TelegramAccountORM.chat_id == chat_id,
    ))
    if account is None:
        await send_message("sendMessage", {"chat_id": chat_id, "text": "Сначала подключите Telegram в настройках StudyFlow командой /start по ссылке."})
        return
    prefs = await session.scalar(select(NotificationPreferenceORM).where(NotificationPreferenceORM.user_id == account.user_id))
    if command == "/help":
        answer = "/today — задачи на сегодня\n/upcoming — ближайшие сроки\n/overdue — просроченные\n/summary — сводка\n/settings — настройки уведомлений\n/help — помощь"
    elif command == "/settings":
        answer = f"Уведомления: {'включены' if prefs is None or prefs.enabled else 'выключены'}; Telegram: {'включён' if prefs and prefs.telegram_enabled else 'выключен'}. Изменить настройки можно в StudyFlow."
    else:
        from zoneinfo import ZoneInfo
        zone = ZoneInfo(prefs.timezone_name if prefs else "UTC")
        now_local = datetime.now(timezone.utc).astimezone(zone).replace(tzinfo=None)
        tasks = (await session.execute(select(TaskORM).where(
            TaskORM.user_id == account.user_id, TaskORM.status == Status.in_progress,
            TaskORM.deadline.is_not(None),
        ).order_by(TaskORM.deadline))).scalars().all()
        projects = (await session.execute(select(ProjectORM).where(
            ProjectORM.user_id == account.user_id, ProjectORM.status.in_(("planned", "active", "on_hold")),
            ProjectORM.deadline.is_not(None),
        ).order_by(ProjectORM.deadline))).scalars().all()
        if command == "/today":
            items = [f"• {t.title} — {t.deadline:%H:%M}" for t in tasks if t.deadline.date() == now_local.date()]
            answer = "На сегодня:\n" + ("\n".join(items[:20]) if items else "Задач со сроком сегодня нет.")
        elif command == "/upcoming":
            end = now_local + timedelta(days=7)
            items = [f"• {t.title} — {t.deadline:%d.%m %H:%M}" for t in tasks if now_local < t.deadline <= end]
            items += [f"• Проект: {p.title} — {p.deadline:%d.%m %H:%M}" for p in projects if now_local < p.deadline <= end]
            answer = "Ближайшие 7 дней:\n" + ("\n".join(items[:20]) if items else "Скорых дедлайнов нет.")
        elif command == "/overdue":
            items = [f"• {t.title} — {t.deadline:%d.%m %H:%M}" for t in tasks if t.deadline < now_local]
            answer = "Просроченные задачи:\n" + ("\n".join(items[:20]) if items else "Просроченных задач нет.")
        elif command == "/summary":
            today_tasks = [t for t in tasks if t.deadline.date() == now_local.date()]
            overdue = [t for t in tasks if t.deadline < now_local]
            answer = f"Сводка на сегодня\nЗадач со сроком сегодня: {len(today_tasks)}\nПросрочено: {len(overdue)}\nАктивных проектов: {len(projects)}"
        else:
            answer = "Неизвестная команда. Используйте /help."
    await send_message("sendMessage", {"chat_id": chat_id, "text": answer})


async def run_telegram_delivery_cycle(session_factory: async_sessionmaker, sender=telegram_api, now: datetime | None = None) -> int:
    """Deliver due outbox rows, keeping channel state independent of notification read state."""
    if not settings.TELEGRAM_BOT_TOKEN:
        return 0
    now = _utc_naive(now)
    delivered = 0
    async with session_factory() as session:
        rows = (await session.execute(select(NotificationDeliveryORM, NotificationORM, TelegramAccountORM, NotificationPreferenceORM)
            .join(NotificationORM, NotificationORM.id == NotificationDeliveryORM.notification_id)
            .join(TelegramAccountORM, TelegramAccountORM.user_id == NotificationORM.user_id)
            .join(NotificationPreferenceORM, NotificationPreferenceORM.user_id == NotificationORM.user_id)
            .where(NotificationDeliveryORM.channel == "telegram", NotificationDeliveryORM.status.in_(("pending", "retrying")),
                   NotificationDeliveryORM.next_attempt_at <= now, NotificationPreferenceORM.enabled.is_(True),
                   NotificationPreferenceORM.telegram_enabled.is_(True))
            .order_by(NotificationDeliveryORM.next_attempt_at).limit(50).with_for_update(skip_locked=True))).all()
        for delivery, notification, account, _prefs in rows:
            try:
                await sender("sendMessage", {"chat_id": account.chat_id, "text": f"{notification.title}\n\n{notification.message}"})
                delivery.status = "sent"
                delivery.sent_at = now
                delivery.last_error = None
                delivered += 1
            except Exception as error:
                delivery.attempts += 1
                delivery.last_error = "Telegram delivery failed"
                if delivery.attempts >= MAX_DELIVERY_ATTEMPTS:
                    delivery.status = "failed"
                else:
                    delivery.status = "retrying"
                    delivery.next_attempt_at = now + timedelta(minutes=min(2 ** delivery.attempts, 60))
                logger.warning("Telegram delivery failed for delivery_id=%s (attempt %s)", delivery.id, delivery.attempts)
        await session.commit()
    return delivered
