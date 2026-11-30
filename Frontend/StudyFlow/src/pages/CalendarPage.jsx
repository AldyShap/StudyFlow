import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import TaskForm from '../features/tasks/TaskForm'
import { createTask, updateTask } from '../features/tasks/tasksApi'
import { getCalendarEvents } from '../features/calendar/calendarApi'
import { fromDateKey, getVisibleRange, makeCalendarDays, makeCalendarEvents, shiftCalendarDate, toDateKey } from '../features/calendar/calendarDates'
import '../features/calendar/calendar.css'
import '../features/calendar/calendar.css'

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const todayKey = () => toDateKey(new Date())
const monthFormatter = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' })
const dayFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })

function periodTitle(anchor, view, range) {
  if (view === 'month') return monthFormatter.format(anchor)
  if (view === 'day') return dayFormatter.format(anchor)
  const left = fromDateKey(range.start)
  const right = fromDateKey(range.end)
  const options = { day: 'numeric', month: 'short' }
  return `${new Intl.DateTimeFormat('ru-RU', options).format(left)} — ${dayFormatter.format(right)}`
}

function EventChip({ event, onClick }) {
  return <button type="button" className={`calendar-event calendar-event-${event.kind}${event.status === 'completed' ? ' is-completed' : ''} status-${event.status}`} onClick={(click) => { click.stopPropagation(); onClick(event) }} title={`${event.kind === 'task' ? event.time : event.label} · ${event.title}`}>
    {event.kind === 'task' ? <><span className="calendar-event-dot" />{event.time} {event.title}</> : <><span className="calendar-event-dot" />{event.label}: {event.title}</>}
  </button>
}

export default function CalendarPage() {
  const navigate = useNavigate()
  const [view, setView] = useState('month')
  const [anchor, setAnchor] = useState(() => new Date())
  const [showTasks, setShowTasks] = useState(true)
  const [showProjects, setShowProjects] = useState(true)
  const [includeArchived, setIncludeArchived] = useState(false)
  const [data, setData] = useState(null)
  const [loadState, setLoadState] = useState('loading')
  const [loadedQueryKey, setLoadedQueryKey] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [editingTask, setEditingTask] = useState(null)
  const [newDeadline, setNewDeadline] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const range = useMemo(() => getVisibleRange(anchor, view), [anchor, view])
  const { start: rangeStart, end: rangeEnd } = range
  const queryKey = JSON.stringify([rangeStart, rangeEnd, showTasks, showProjects, includeArchived])
  useEffect(() => {
    let active = true
    getCalendarEvents({ start: rangeStart, end: rangeEnd, tasks: showTasks, projects: showProjects, includeArchived })
      .then((result) => { if (active) { setData(result); setLoadedQueryKey(queryKey); setLoadState('ready'); setLoadError('') } })
      .catch((error) => { if (active) { setLoadedQueryKey(queryKey); setLoadError(error.message || 'Не удалось загрузить события.'); setLoadState('error') } })
    return () => { active = false }
  }, [rangeStart, rangeEnd, showTasks, showProjects, includeArchived, queryKey, reloadKey])

  const visibleLoadState = loadedQueryKey === queryKey ? loadState : 'loading'
  const days = useMemo(() => makeCalendarDays(rangeStart, rangeEnd), [rangeStart, rangeEnd])
  const events = useMemo(() => makeCalendarEvents(data), [data])
  const eventsByDate = useMemo(() => events.reduce((map, event) => {
    map[event.date] = [...(map[event.date] ?? []), event]
    return map
  }, {}), [events])

  function openCreate(day) {
    setEditingTask(null)
    setNewDeadline(`${day}T09:00`)
  }

  function openEvent(event) {
    if (event.kind === 'project') {
      navigate(`/projects/${event.entityId}`)
      return
    }
    setEditingTask(data.tasks.find((task) => task.id === event.entityId))
    setNewDeadline('')
  }

  async function saveTask(values) {
    setIsSaving(true)
    try {
      if (editingTask) await updateTask(editingTask.id, values)
      else await createTask(values)
      setEditingTask(null)
      setNewDeadline('')
      setReloadKey((value) => value + 1)
    } finally {
      setIsSaving(false)
    }
  }

  const eventTask = editingTask
  const closeForm = () => { setEditingTask(null); setNewDeadline('') }

  return <section className="calendar-page">
    <header className="calendar-header">
      <div><p className="eyebrow">StudyFlow · планирование</p><h1>Календарь</h1><p className="muted">Сроки задач и ключевые даты проектов в одном месте.</p></div>
      <button type="button" className="primary-button" onClick={() => openCreate(todayKey())}>+ Новая задача</button>
    </header>

    <div className="calendar-toolbar">
      <div className="calendar-period-nav"><button type="button" className="calendar-nav-button" aria-label="Предыдущий период" onClick={() => setAnchor((date) => shiftCalendarDate(date, view, -1))}>‹</button><button type="button" className="secondary-button calendar-today-button" onClick={() => setAnchor(new Date())}>Сегодня</button><button type="button" className="calendar-nav-button" aria-label="Следующий период" onClick={() => setAnchor((date) => shiftCalendarDate(date, view, 1))}>›</button><h2>{periodTitle(anchor, view, range)}</h2></div>
      <div className="calendar-view-switch" aria-label="Вид календаря">{[['month', 'Месяц'], ['week', 'Неделя'], ['day', 'День']].map(([id, label]) => <button key={id} type="button" className={view === id ? 'is-active' : ''} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}</div>
    </div>

    <div className="calendar-filters">
      <label><input type="checkbox" checked={showTasks} onChange={(event) => setShowTasks(event.target.checked)} /><i className="filter-swatch task-swatch" />Задачи</label>
      <label><input type="checkbox" checked={showProjects} onChange={(event) => setShowProjects(event.target.checked)} /><i className="filter-swatch project-swatch" />Проекты</label>
      {showProjects && <label className="calendar-archived-filter"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} />Показывать архивные</label>}
      {visibleLoadState === 'ready' && <span className="calendar-event-count">{events.length} событий в периоде</span>}
    </div>

    {visibleLoadState === 'loading' && <div className="calendar-state" role="status"><i className="calendar-spinner" /> Загружаем календарь…</div>}
    {visibleLoadState === 'error' && <div className="calendar-state calendar-state-error" role="alert"><h2>Не удалось загрузить календарь</h2><p>{loadError}</p><button className="secondary-button" type="button" onClick={() => { setLoadState('loading'); setReloadKey((value) => value + 1) }}>Попробовать снова</button></div>}
    {visibleLoadState === 'ready' && events.length === 0 && <div className="calendar-empty-note">В этом периоде пока нет событий. Нажмите на дату, чтобы запланировать задачу.</div>}

    {visibleLoadState === 'ready' && view !== 'day' && <div className={`calendar-grid-shell calendar-${view}-shell`}>
      <div className="calendar-weekday-row">{WEEKDAYS.map((weekday) => <span key={weekday}>{weekday}</span>)}</div>
      <div className={`calendar-grid calendar-grid-${view}`}>
        {days.map((day) => {
          const date = fromDateKey(day)
          const dayEvents = eventsByDate[day] ?? []
          const isOutsideMonth = view === 'month' && date.getMonth() !== anchor.getMonth()
          return <div key={day} role="button" tabIndex={0} className={`calendar-day${day === todayKey() ? ' is-today' : ''}${isOutsideMonth ? ' is-outside' : ''}`} onClick={() => openCreate(day)} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openCreate(day) } }} aria-label={`${day}: ${dayEvents.length} событий. Нажмите, чтобы добавить задачу.`}>
            <span className="calendar-day-number">{date.getDate()}</span>
            <span className="calendar-day-events">{dayEvents.slice(0, view === 'month' ? 3 : 8).map((event) => <EventChip key={event.id} event={event} onClick={openEvent} />)}{dayEvents.length > (view === 'month' ? 3 : 8) && <span className="calendar-more-events">+ ещё {dayEvents.length - (view === 'month' ? 3 : 8)}</span>}</span>
          </div>
        })}
      </div>
    </div>}

    {visibleLoadState === 'ready' && view === 'day' && <div className="calendar-day-agenda"><div className="calendar-agenda-heading"><span className="calendar-day-number">{anchor.getDate()}</span><strong>{dayFormatter.format(anchor)}</strong></div>{(eventsByDate[toDateKey(anchor)] ?? []).length ? (eventsByDate[toDateKey(anchor)] ?? []).map((event) => <EventChip key={event.id} event={event} onClick={openEvent} />) : <p>На этот день событий нет. <button type="button" onClick={() => openCreate(toDateKey(anchor))}>Добавить задачу</button></p>}</div>}

    {(eventTask || newDeadline) && <div className="calendar-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSaving) closeForm() }}><div className="calendar-task-modal" role="dialog" aria-modal="true" aria-label={eventTask ? 'Изменить задачу' : 'Новая задача'}>
      <TaskForm key={eventTask?.id ?? newDeadline} task={eventTask} initialDeadline={newDeadline} isSaving={isSaving} onCancel={closeForm} onSave={saveTask} />
    </div></div>}
  </section>
}
