import { useEffect, useState } from 'react'
import MonthGoalCard from '../features/month-goals/MonthGoalCard'
import MonthGoalForm from '../features/month-goals/MonthGoalForm'
import { useMonthGoals } from '../features/month-goals/useMonthGoals'
import { getMonthGoalProgress } from '../features/month-goals/monthGoalsApi'
import '../features/month-goals/monthGoals.css'
import '../features/tasks/tasks.css'

function currentMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export default function MonthGoalsPage() {
  const [monthPeriod, setMonthPeriod] = useState(currentMonth)
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('created_at')
  const [sortOrder, setSortOrder] = useState('desc')
  const [summary, setSummary] = useState({ total_goals: 0, active_goals: 0, completed_goals: 0, progress: 0 })
  const [showForm, setShowForm] = useState(false)
  const [editingGoal, setEditingGoal] = useState(null)
  const {
    goals, loadState, loadError, actionError, isSaving, hasMore, isLoadingMore,
    reload, create, update, remove, changeStatus, changeProgress, loadMore,
  } = useMonthGoals({ monthPeriod, status, category, search, sortBy, sortOrder })

  useEffect(() => {
    let active = true
    getMonthGoalProgress(monthPeriod).then((result) => { if (active) setSummary(result) })
      .catch(() => { if (active) setSummary({ total_goals: 0, active_goals: 0, completed_goals: 0, progress: 0 }) })
    return () => { active = false }
  }, [monthPeriod, goals])

  const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(new Date(`${monthPeriod}-01T12:00:00`))

  function openCreate() { setEditingGoal(null); setShowForm(true) }
  function openEdit(goal) { setEditingGoal(goal); setShowForm(true) }

  async function saveGoal(values) {
    if (editingGoal) await update(editingGoal.id, values)
    else await create(values)
    setShowForm(false); setEditingGoal(null)
  }

  async function deleteGoal(goal) {
    if (window.confirm(`Удалить цель «${goal.title}»?`)) await remove(goal.id)
  }

  return (
    <section className="month-goals-page">
      <header className="month-goals-header">
        <div><p className="eyebrow">StudyFlow · планирование</p><h1>Цели месяца</h1><p>Выберите главное и отмечайте свой прогресс.</p></div>
        <button className="primary-button" type="button" onClick={openCreate}>+ Новая цель</button>
      </header>

      <div className="month-goals-summary">
        <div className="month-goals-summary-main"><label htmlFor="month-goal-period">Месяц</label><input id="month-goal-period" type="month" value={monthPeriod} onChange={(event) => setMonthPeriod(event.target.value)} /><h2>{monthLabel}</h2></div>
        <div className="month-goals-stat"><strong>{summary.total_goals}</strong><span>Всего целей</span></div>
        <div className="month-goals-stat"><strong>{summary.active_goals}</strong><span>В процессе</span></div>
        <div className="month-goals-stat"><strong>{summary.completed_goals}</strong><span>Выполнено</span></div>
        <div className="month-goals-stat month-goals-overall"><strong>{summary.progress}%</strong><span>Средний прогресс</span><div className="month-goal-progress-track"><div style={{ width: `${summary.progress}%` }} /></div></div>
      </div>

      <div className="month-goals-toolbar">
        <input type="search" aria-label="Поиск целей" placeholder="Найти цель…" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select aria-label="Фильтр по статусу" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Все статусы</option><option value="active">В процессе</option><option value="completed">Выполнена</option><option value="cancelled">Отменена</option></select>
        <input aria-label="Фильтр по категории" placeholder="Категория" value={category} onChange={(event) => setCategory(event.target.value)} />
        <select aria-label="Сортировка целей" value={sortBy} onChange={(event) => setSortBy(event.target.value)}><option value="created_at">По дате создания</option><option value="progress">По прогрессу</option></select>
        <select aria-label="Порядок сортировки" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}><option value="desc">Сначала новые / больше</option><option value="asc">Сначала старые / меньше</option></select>
      </div>

      {showForm && <MonthGoalForm key={editingGoal?.id ?? 'new-goal'} goal={editingGoal} isSaving={isSaving} onCancel={() => { setShowForm(false); setEditingGoal(null) }} onSave={saveGoal} />}
      {actionError && <p className="task-error" role="alert">{actionError}</p>}
      {loadState === 'loading' && <div className="month-goals-state" role="status">Загружаем цели…</div>}
      {loadState === 'error' && <div className="month-goals-state" role="alert"><h2>Не удалось загрузить цели</h2><p>{loadError}</p><button className="secondary-button" type="button" onClick={reload}>Попробовать снова</button></div>}
      {loadState === 'ready' && goals.length === 0 && <div className="month-goals-state"><h2>{search || status || category ? 'Цели не найдены' : 'Пока нет целей на этот месяц'}</h2><p>{search || status || category ? 'Измените условия поиска или сбросьте фильтры.' : 'Добавьте цель, чтобы держать в фокусе то, что важно.'}</p>{search || status || category ? <button className="secondary-button" type="button" onClick={() => { setSearch(''); setStatus(''); setCategory('') }}>Сбросить фильтры</button> : <button className="primary-button" type="button" onClick={openCreate}>Создать цель</button>}</div>}
      {loadState === 'ready' && goals.length > 0 && <><div className="month-goals-grid">{goals.map((goal) => <MonthGoalCard key={`${goal.id}-${goal.progress}`} goal={goal} onEdit={openEdit} onDelete={deleteGoal} onStatusChange={(item, value) => changeStatus(item.id, value)} onProgressChange={(item, value) => changeProgress(item.id, value)} />)}</div>{hasMore && <div className="projects-load-more"><button className="secondary-button" type="button" onClick={loadMore} disabled={isLoadingMore}>{isLoadingMore ? 'Загружаем…' : 'Загрузить ещё'}</button></div>}</>}
    </section>
  )
}
