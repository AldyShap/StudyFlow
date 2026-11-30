import { useEffect, useState } from 'react'
import { getNotificationPreferences, saveNotificationPreferences, getTelegramStatus, createTelegramLink, disconnectTelegram } from '../features/notifications/notificationsApi'
import '../features/notifications/notifications.css'

const DEFAULTS = {
  enabled: true,
  task_reminders: true,
  overdue_task_notifications: true,
  project_reminders: true,
  goal_reminders: false,
  daily_summary: false,
  reminder_intervals: [1440, 60, 15],
  daily_summary_time: '09:00',
  timezone_name: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  telegram_enabled: false,
}
const INTERVALS = [[1440, 'За день'], [60, 'За час'], [15, 'За 15 минут']]

function PreferenceSwitch({ checked, onChange, title, description, disabled = false }) {
  return <label className={'preference-switch' + (disabled ? ' is-disabled' : '')}>
    <span><strong>{title}</strong><small>{description}</small></span>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    <i aria-hidden="true" />
  </label>
}

export default function SettingsPage() {
  const [preferences, setPreferences] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [telegram, setTelegram] = useState({ connected: false })
  const [telegramLink, setTelegramLink] = useState('')
  const [telegramBusy, setTelegramBusy] = useState(false)

  useEffect(() => {
    let active = true
    getNotificationPreferences().then((result) => {
      if (active) { setPreferences(result || DEFAULTS); setLoading(false); setError('') }
    }).catch((cause) => {
      if (active) { setError(cause.message || 'Не удалось загрузить настройки.'); setLoading(false) }
    })
    return () => { active = false }
  }, [reloadKey])

  useEffect(() => {
    getTelegramStatus().then(setTelegram).catch(() => setTelegram({ connected: false }))
  }, [])

  async function connectTelegram() {
    setTelegramBusy(true); setError(''); setTelegramLink('')
    try { const result = await createTelegramLink(); setTelegramLink(result.link_url) }
    catch (cause) { setError(cause.message || 'Не удалось создать ссылку Telegram.') }
    finally { setTelegramBusy(false) }
  }

  async function disconnectTelegramAccount() {
    setTelegramBusy(true); setError('')
    try {
      await disconnectTelegram()
      setTelegram({ connected: false }); setTelegramLink('')
      setPreferences((current) => ({ ...current, telegram_enabled: false }))
    } catch (cause) { setError(cause.message || 'Не удалось отключить Telegram.') }
    finally { setTelegramBusy(false) }
  }

  async function refreshTelegramStatus() {
    try { setTelegram(await getTelegramStatus()); setTelegramLink('') }
    catch (cause) { setError(cause.message || 'Не удалось проверить Telegram.') }
  }

  function update(field, value) {
    setSaved(false)
    setPreferences((current) => ({ ...current, [field]: value }))
  }

  function toggleInterval(minutes, checked) {
    const selected = new Set(preferences.reminder_intervals)
    if (checked) selected.add(minutes)
    else selected.delete(minutes)
    update('reminder_intervals', [...selected].sort((a, b) => b - a))
  }

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    setSaved(false)
    setError('')
    try {
      const result = await saveNotificationPreferences(preferences)
      setPreferences(result)
      setSaved(true)
    } catch (cause) {
      setError(cause.message || 'Не удалось сохранить настройки.')
    } finally { setSaving(false) }
  }

  if (loading) return <section className="settings-notifications"><p className="eyebrow">StudyFlow</p><h1>Настройки</h1><div className="notification-center-state">Загружаем настройки…</div></section>
  if (error && !preferences) return <section className="settings-notifications"><p className="eyebrow">StudyFlow</p><h1>Настройки</h1><div className="notification-page-error"><span>{error}</span><button type="button" onClick={() => { setLoading(true); setReloadKey((value) => value + 1) }}>Повторить</button></div></section>

  return <section className="settings-notifications">
    <header><p className="eyebrow">StudyFlow</p><h1>Настройки</h1><p className="muted">Настройте напоминания о сроках и сводку.</p></header>
    <form className="notification-preferences" onSubmit={save}>
      <div className="preferences-group-heading"><h2>Уведомления</h2><p>Напоминания сохраняются в вашем центре уведомлений.</p></div>
      <PreferenceSwitch checked={preferences.enabled} onChange={(value) => update('enabled', value)} title="Включить уведомления" description="Общий переключатель для всех напоминаний." />
      <div className="preferences-divider" />
      <PreferenceSwitch checked={preferences.task_reminders} onChange={(value) => update('task_reminders', value)} title="Сроки задач" description="Предупреждать о приближении срока." disabled={!preferences.enabled} />
      <div className="preferences-intervals" aria-label="Когда напоминать о задачах">{INTERVALS.map(([minutes, label]) => <label key={minutes}><input type="checkbox" checked={preferences.reminder_intervals.includes(minutes)} disabled={!preferences.enabled || !preferences.task_reminders} onChange={(event) => toggleInterval(minutes, event.target.checked)} />{label}</label>)}</div>
      <PreferenceSwitch checked={preferences.overdue_task_notifications} onChange={(value) => update('overdue_task_notifications', value)} title="Просроченные задачи" description="Одно уведомление после наступления срока." disabled={!preferences.enabled} />
      <PreferenceSwitch checked={preferences.project_reminders} onChange={(value) => update('project_reminders', value)} title="Сроки проектов" description="Предупреждать перед дедлайном активного проекта." disabled={!preferences.enabled} />
      <PreferenceSwitch checked={preferences.goal_reminders} onChange={(value) => update('goal_reminders', value)} title="Напоминания о целях месяца" description="Пока недоступно: у целей нет отдельной даты напоминания." disabled />
      <div className="preferences-divider" />
      <PreferenceSwitch checked={preferences.daily_summary} onChange={(value) => update('daily_summary', value)} title="Ежедневная сводка" description="Короткий список задач со сроком на сегодня." disabled={!preferences.enabled} />
      <label className="summary-time-field"><span>Время сводки</span><input type="time" value={preferences.daily_summary_time} disabled={!preferences.enabled || !preferences.daily_summary} onChange={(event) => update('daily_summary_time', event.target.value)} /></label>
      <label className="summary-time-field"><span>Часовой пояс</span><input type="text" value={preferences.timezone_name || 'UTC'} placeholder="Asia/Almaty" onChange={(event) => update('timezone_name', event.target.value)} /></label>
      <p className="notification-timezone-note">Время дедлайнов и ежедневной сводки рассчитывается в указанном часовом поясе (формат IANA, например Asia/Almaty).</p>
      <div className="preferences-divider" />
      <div className="preferences-group-heading"><h2>Telegram</h2><p>{telegram.connected ? `Подключён${telegram.username ? `: @${telegram.username}` : ''}` : 'Подключите бота, чтобы получать напоминания в Telegram.'}</p></div>
      {!telegram.connected ? <button className="secondary-button" type="button" disabled={telegramBusy} onClick={connectTelegram}>{telegramBusy ? 'Создаём ссылку…' : 'Подключить Telegram'}</button> : <button className="secondary-button" type="button" disabled={telegramBusy} onClick={disconnectTelegramAccount}>{telegramBusy ? 'Отключаем…' : 'Отключить Telegram'}</button>}
      {telegramLink && <p><a className="text-link" href={telegramLink} target="_blank" rel="noreferrer">Открыть Telegram для подключения</a> <small>Ссылка действует 10 минут и используется один раз.</small></p>}
      {telegramLink && <button className="secondary-button" type="button" onClick={refreshTelegramStatus}>Я завершил подключение — проверить</button>}
      <PreferenceSwitch checked={Boolean(preferences.telegram_enabled)} onChange={(value) => update('telegram_enabled', value)} title="Дублировать напоминания в Telegram" description="Уведомления StudyFlow останутся доступны в приложении." disabled={!telegram.connected || !preferences.enabled} />
      {error && <p className="form-error" role="alert">{error}</p>}
      {saved && <p className="form-success" role="status">Настройки сохранены.</p>}
      <div className="notification-preferences-actions"><button className="primary-button" type="submit" disabled={saving}>{saving ? 'Сохраняем…' : 'Сохранить настройки'}</button></div>
    </form>
  </section>
}
