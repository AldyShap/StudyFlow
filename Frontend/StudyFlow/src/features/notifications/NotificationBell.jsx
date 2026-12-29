import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  deleteNotification, formatNotificationTime, getNotificationIcon, getNotificationTarget,
  getNotifications, getUnreadCount, markAllNotificationsRead, markNotificationRead,
} from './notificationsApi'
import './notifications.css'

export default function NotificationBell() {
  const navigate = useNavigate()
  const [count, setCount] = useState(0)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const wrapperRef = useRef(null)
  const bellRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    function handlePointerDown(event) {
      if (!wrapperRef.current?.contains(event.target)) setOpen(false)
    }
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setOpen(false)
        bellRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  useEffect(() => {
    let active = true
    async function refreshCount() {
      try {
        const result = await getUnreadCount()
        if (active) setCount(result.unread_count || 0)
      } catch { /* Keep the rest of the app usable if this endpoint is offline. */ }
    }
    refreshCount()
    const timer = window.setInterval(refreshCount, 60000)
    return () => { active = false; window.clearInterval(timer) }
  }, [reloadKey])

  useEffect(() => {
    if (!open) return undefined
    let active = true
    getNotifications({ limit: 6 }).then((result) => {
      if (active) { setItems(result.notifications); setError('') }
    }).catch((cause) => {
      if (active) setError(cause.message || 'Не удалось загрузить уведомления.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [open, reloadKey])

  async function openNotification(item) {
    try {
      if (!item.is_read) await markNotificationRead(item.id)
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, is_read: true } : entry))
      setCount((value) => Math.max(0, value - Number(!item.is_read)))
    } catch (cause) {
      setError(cause.message || 'Не удалось отметить уведомление.')
    } finally {
      setOpen(false)
      navigate(getNotificationTarget(item))
    }
  }

  async function markAllRead() {
    try {
      await markAllNotificationsRead()
      setItems((current) => current.map((item) => ({ ...item, is_read: true })))
      setCount(0)
    } catch (cause) { setError(cause.message || 'Не удалось обновить уведомления.') }
  }

  async function removeItem(event, item) {
    event.stopPropagation()
    try {
      await deleteNotification(item.id)
      setItems((current) => current.filter((entry) => entry.id !== item.id))
      if (!item.is_read) setCount((value) => Math.max(0, value - 1))
    } catch (cause) { setError(cause.message || 'Не удалось удалить уведомление.') }
  }

  return <div className="notification-bell-wrap" ref={wrapperRef}>
    <button ref={bellRef} type="button" className={'notification-bell' + (open ? ' is-open' : '')} aria-label={count ? 'Уведомления, непрочитанных: ' + count : 'Уведомления'} aria-expanded={open} aria-controls={open ? 'notification-popover' : undefined} onClick={() => { if (!open) setLoading(true); setOpen((value) => !value) }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
      {count > 0 && <span className="notification-badge">{count > 99 ? '99+' : count}</span>}
    </button>
    {open && <div id="notification-popover" className="notification-popover" role="dialog" aria-label="Последние уведомления">
      <div className="notification-popover-heading"><strong>Уведомления</strong>{count > 0 && <button type="button" onClick={markAllRead}>Прочитать все</button>}</div>
      <div className="notification-popover-content">
      {loading && <p className="notification-state">Загружаем…</p>}
      {error && <div className="notification-state notification-error"><span>{error}</span><button type="button" onClick={() => { setLoading(true); setError(''); setReloadKey((value) => value + 1) }}>Повторить</button></div>}
      {!loading && !error && items.length === 0 && <p className="notification-state">Пока уведомлений нет.</p>}
      {!loading && !error && items.map((item) => <div key={item.id} className={'notification-row' + (item.is_read ? '' : ' is-unread')}>
        <button type="button" className="notification-row-open" onClick={() => openNotification(item)}>
          <span className={'notification-icon type-' + item.type}>{getNotificationIcon(item.type)}</span>
          <span className="notification-row-copy"><strong>{item.title}</strong><span>{item.message}</span><small>{formatNotificationTime(item.created_at)}</small></span>
        </button>
        <button type="button" className="notification-delete" aria-label="Удалить уведомление" onClick={(event) => removeItem(event, item)}>×</button>
      </div>)}
      </div>
      <Link className="notification-all-link" to="/notifications" onClick={() => setOpen(false)}>Все уведомления</Link>
    </div>}
  </div>
}
