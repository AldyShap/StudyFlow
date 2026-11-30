from datetime import time

import hmac
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query, Header, Request
from sqlalchemy import and_, func, select, update, delete

from depencies import SessionDep, userDep
from models import NotificationORM, NotificationPreferenceORM, NotificationDeliveryORM, TelegramAccountORM, TelegramLinkTokenORM
from schemas import NotificationPreferences
from config import settings
from telegram_service import create_link, process_update

router = APIRouter(prefix="/notifications", tags=["Notifications"])


def _serialize_notification(item: NotificationORM) -> dict:
    return {
        "id": item.id,
        "title": item.title,
        "message": item.message,
        "type": item.type,
        "related_task_id": item.related_task_id,
        "related_project_id": item.related_project_id,
        "is_read": item.is_read,
        "created_at": item.created_at.isoformat() if item.created_at else None,
        "scheduled_at": item.scheduled_at.isoformat() if item.scheduled_at else None,
        "sent_at": item.sent_at.isoformat() if item.sent_at else None,
    }


def _serialize_preferences(values) -> dict:
    return {
        **values,
        "daily_summary_time": values["daily_summary_time"].isoformat(timespec="minutes"),
    }


@router.get("")
async def get_notifications(
    session: SessionDep,
    user: userDep,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    unread_only: bool = False,
):
    filters = [NotificationORM.user_id == user.id]
    if unread_only:
        filters.append(NotificationORM.is_read.is_(False))
    total = await session.scalar(select(func.count(NotificationORM.id)).where(and_(*filters))) or 0
    items = (await session.execute(
        select(NotificationORM).where(and_(*filters))
        .order_by(NotificationORM.created_at.desc(), NotificationORM.id.desc())
        .limit(limit).offset(offset)
    )).scalars().all()
    return {
        "notifications": [_serialize_notification(item) for item in items],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.get("/unread-count")
async def get_unread_count(session: SessionDep, user: userDep):
    count = await session.scalar(select(func.count(NotificationORM.id)).where(and_(
        NotificationORM.user_id == user.id,
        NotificationORM.is_read.is_(False),
    ))) or 0
    return {"unread_count": count}


@router.get("/preferences")
async def get_notification_preferences(session: SessionDep, user: userDep):
    row = await session.scalar(select(NotificationPreferenceORM).where(
        NotificationPreferenceORM.user_id == user.id
    ))
    if row is None:
        return _serialize_preferences({
            "enabled": True,
            "task_reminders": True,
            "overdue_task_notifications": True,
            "project_reminders": True,
            "goal_reminders": False,
            "daily_summary": False,
            "reminder_intervals": [1440, 60, 15],
            "daily_summary_time": time(9, 0),
            "timezone_name": "UTC",
            "telegram_enabled": False,
        })
    return _serialize_preferences({
        "enabled": row.enabled,
        "task_reminders": row.task_reminders,
        "overdue_task_notifications": row.overdue_task_notifications,
        "project_reminders": row.project_reminders,
        "goal_reminders": row.goal_reminders,
        "daily_summary": row.daily_summary,
        "reminder_intervals": row.reminder_intervals,
        "daily_summary_time": row.daily_summary_time,
        "timezone_name": row.timezone_name,
        "telegram_enabled": row.telegram_enabled,
    })


@router.put("/preferences")
async def update_notification_preferences(
    body: NotificationPreferences,
    session: SessionDep,
    user: userDep,
):
    row = await session.scalar(select(NotificationPreferenceORM).where(
        NotificationPreferenceORM.user_id == user.id
    ))
    values = body.model_dump()
    if values["telegram_enabled"] and await session.scalar(select(TelegramAccountORM.id).where(TelegramAccountORM.user_id == user.id)) is None:
        raise HTTPException(status_code=422, detail="Сначала подключите Telegram аккаунт")
    if row is None:
        row = NotificationPreferenceORM(user_id=user.id, **values)
        session.add(row)
    else:
        for key, value in values.items():
            setattr(row, key, value)
    await session.commit()
    if not values["telegram_enabled"] or not values["enabled"]:
        await session.execute(update(NotificationDeliveryORM).where(
            NotificationDeliveryORM.status.in_(("pending", "retrying")),
            NotificationDeliveryORM.notification_id.in_(select(NotificationORM.id).where(NotificationORM.user_id == user.id)),
        ).values(status="cancelled"))
        await session.commit()
    await session.refresh(row)
    return _serialize_preferences({
        "enabled": row.enabled,
        "task_reminders": row.task_reminders,
        "overdue_task_notifications": row.overdue_task_notifications,
        "project_reminders": row.project_reminders,
        "goal_reminders": row.goal_reminders,
        "daily_summary": row.daily_summary,
        "reminder_intervals": row.reminder_intervals,
        "daily_summary_time": row.daily_summary_time,
        "timezone_name": row.timezone_name,
        "telegram_enabled": row.telegram_enabled,
    })


@router.post("/telegram/link")
async def create_telegram_link(session: SessionDep, user: userDep):
    try:
        return await create_link(session, user.id)
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail="Telegram бот пока не настроен на сервере") from error


@router.get("/telegram/status")
async def telegram_status(session: SessionDep, user: userDep):
    account = await session.scalar(select(TelegramAccountORM).where(TelegramAccountORM.user_id == user.id))
    return {
        "connected": account is not None,
        "username": account.username if account else None,
        "linked_at": account.linked_at.isoformat() if account else None,
    }


@router.delete("/telegram/link")
async def disconnect_telegram(session: SessionDep, user: userDep):
    account = await session.scalar(select(TelegramAccountORM).where(TelegramAccountORM.user_id == user.id))
    if account:
        await session.delete(account)
    await session.execute(update(TelegramLinkTokenORM).where(
        TelegramLinkTokenORM.user_id == user.id,
        TelegramLinkTokenORM.consumed_at.is_(None),
    ).values(consumed_at=datetime.now(timezone.utc).replace(tzinfo=None)))
    prefs = await session.scalar(select(NotificationPreferenceORM).where(NotificationPreferenceORM.user_id == user.id))
    if prefs:
        prefs.telegram_enabled = False
    ids = select(NotificationORM.id).where(NotificationORM.user_id == user.id)
    await session.execute(update(NotificationDeliveryORM).where(
        NotificationDeliveryORM.notification_id.in_(ids),
        NotificationDeliveryORM.status.in_(("pending", "retrying")),
    ).values(status="cancelled"))
    await session.commit()
    return {"connected": False}


@router.post("/telegram/webhook")
async def telegram_webhook(
    request: Request,
    session: SessionDep,
    secret_header: str | None = Header(default=None, alias="X-Telegram-Bot-Api-Secret-Token"),
):
    if not settings.TELEGRAM_BOT_TOKEN:
        raise HTTPException(status_code=503, detail="Telegram бот пока не настроен на сервере")
    expected = settings.TELEGRAM_WEBHOOK_SECRET
    if not expected or not secret_header or not hmac.compare_digest(secret_header, expected):
        raise HTTPException(status_code=403, detail="Invalid webhook secret")
    try:
        update_data = await request.json()
    except Exception as error:
        raise HTTPException(status_code=400, detail="Invalid Telegram update") from error
    if not isinstance(update_data, dict):
        raise HTTPException(status_code=400, detail="Invalid Telegram update")
    await process_update(session, update_data)
    return {"ok": True}


@router.patch("/read-all")
async def mark_all_notifications_read(session: SessionDep, user: userDep):
    result = await session.execute(update(NotificationORM).where(and_(
        NotificationORM.user_id == user.id,
        NotificationORM.is_read.is_(False),
    )).values(is_read=True))
    await session.commit()
    return {"updated": result.rowcount or 0}


@router.patch("/{notification_id}/read")
async def mark_notification_read(notification_id: int, session: SessionDep, user: userDep):
    item = await session.scalar(select(NotificationORM).where(and_(
        NotificationORM.id == notification_id,
        NotificationORM.user_id == user.id,
    )))
    if item is None:
        raise HTTPException(status_code=404, detail="Уведомление не найдено")
    item.is_read = True
    await session.commit()
    return _serialize_notification(item)


@router.delete("/{notification_id}")
async def delete_notification(notification_id: int, session: SessionDep, user: userDep):
    result = await session.execute(delete(NotificationORM).where(and_(
        NotificationORM.id == notification_id,
        NotificationORM.user_id == user.id,
    )))
    await session.commit()
    if not result.rowcount:
        raise HTTPException(status_code=404, detail="Уведомление не найдено")
    return {"message": "Уведомление удалено"}
