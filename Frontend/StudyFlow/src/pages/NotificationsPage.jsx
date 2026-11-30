import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  deleteNotification, formatNotificationTime, getNotificationIcon, getNotificationTarget,
  getNotifications, markAllNotificationsRead, markNotificationRead,
} from '../features/notifications/notificationsApi'
import '../features/notifications/notifications.css'

export default function NotificationsPage() {
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [busyId, setBusyId] = useState(null)

  useEffect(() => {
    let active = true
    getNotifications({ limit: 30 }).then((result) => {
      if (active) { setItems(result.notifications); setTotal(result.total); setError(''); setLoading(false) }
    }).catch((cause) => {
      if (active) { setError(cause.message || 'Не удалось загрузить уведомления.'); setLoading(false) }
    })
    return () => { active = false }
  }, [reloadKey])

  async function openItem(item) {
    setBusyId(item.id)
    try {
      if (!item.is_read) await markNotificationRead(item.id)
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, is_read: true } : entry))
    } catch (cause) {
      setError(cause.message || 'Не удалось обновить уведомление.')
      setBusyId(null)
      return
    }
    navigate(getNotificationTarget(item))
  }

  async function markAll() {
    try {
      await markAllNotificationsRead()
      setItems((current) => current.map((item) => ({ ...item, is_read: true })))
    } catch (cause) { setError(cause.message || 'Не удалось обновить уведомления.') }
  }

  async function remove(item) {
    try {
      await deleteNotification(item.id)
      setItems((current) => current.filter((entry) => entry.id !== item.id))
      setTotal((value) => Math.max(0, value - 1))
    } catch (cause) { setError(cause.message || 'Не удалось удалить уведомление.') }
  }

  async function loadMore() {
    setLoading(true)
    try {
      const result = await getNotifications({ limit: 30, offset: items.length })
      setItems((current) => [...current, ...result.notifications])
      setLoading(false)
    } catch (cause) { setError(cause.message || 'Не удалось загрузить уведомления.'); setLoading(false) }
  }

  return <section className="notifications-page">
    <header className="notifications-page-header"><div><p className="eyebrow">StudyFlow</p><h1>Уведомления</h1><p className="muted">Напоминания о сроках и ежедневная сводка.</p></div>{items.some((item) => !item.is_read) && <button className="secondary-button" type="button" onClick={markAll}>Прочитать все</button>}</header>
    {error && <div className="notification-page-error" role="alert"><span>{error}</span><button type="button" onClick={() => { setLoading(true); setReloadKey((value) => value + 1) }}>Повторить</button></div>}
    {loading && items.length === 0 && <div className="notification-center-state" role="status">Загружаем уведомления…</div>}
    {!loading && !error && items.length === 0 && <div className="notification-center-state"><span className="notification-empty-icon">✓</span><h2>Пока уведомлений нет</h2><p>Здесь появятся напоминания о задачах и проектах.</p></div>}
    <div className="notification-center-list">{items.map((item) => <article key={item.id} className={'notification-center-item' + (item.is_read ? '' : ' is-unread')}>
      <span className={'notification-icon type-' + item.type}>{getNotificationIcon(item.type)}</span>
      <button className="notification-center-open" type="button" disabled={busyId === item.id} onClick={() => openItem(item)}><strong>{item.title}</strong><span>{item.message}</span><small>{formatNotificationTime(item.created_at)}</small></button>
      {!item.is_read && <span className="notification-unread-dot" aria-label="Непрочитано" />}
      <button className="notification-delete" type="button" aria-label="Удалить уведомление" onClick={() => remove(item)}>Удалить</button>
    </article>)}</div>
    {items.length < total && <button className="secondary-button notifications-load-more" type="button" disabled={loading} onClick={loadMore}>{loading ? 'Загружаем…' : 'Загрузить ещё'}</button>}
  </section>
}
