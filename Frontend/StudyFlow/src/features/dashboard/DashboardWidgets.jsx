import { Link } from 'react-router-dom'
import { formatDashboardDate } from './dashboardFormat'

const taskStatusLabels = { active: 'В процессе', completed: 'Выполнена', cancelled: 'Отменена' }
const projectStatusLabels = { planned: 'Запланирован', active: 'Активный', on_hold: 'Приостановлен', completed: 'Завершён' }

export function DashboardHeader({ name, timezone, createMenuOpen, setCreateMenuOpen, onCreateType }) {
  const dateLabel = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', ...(timezone ? { timeZone: timezone } : {}) }).format(new Date())
  return (
    <header className="dashboard-header">
      <div><p className="dashboard-date">{dateLabel}</p><h1>Привет, {name || 'друг'}!</h1><p className="dashboard-subtitle">Вот как продвигаются ваши планы.</p></div>
      <div className="dashboard-header-actions">
        <div className="dashboard-create-wrap">
          <button className="dashboard-create-button" type="button" onClick={() => setCreateMenuOpen(!createMenuOpen)} aria-expanded={createMenuOpen}>＋ <span>Создать</span></button>
          {createMenuOpen && <div className="dashboard-create-menu" role="menu"><button type="button" role="menuitem" onClick={() => onCreateType('task')}>＋ Новая задача</button><button type="button" role="menuitem" onClick={() => onCreateType('project')}>▧ Новый проект</button><button type="button" role="menuitem" onClick={() => onCreateType('goal')}>◎ Цель месяца</button></div>}
        </div>
        <span className="dashboard-avatar" aria-label={`Профиль ${name || ''}`}>{name?.trim()?.slice(0, 1)?.toLocaleUpperCase() || 'S'}</span>
      </div>
    </header>
  )
}

export function OverviewStats({ overview }) {
  const completionRate = Math.min(100, Math.max(0, overview.task_completion_rate || 0))
  return (
    <section className="dashboard-card dashboard-overview" aria-labelledby="overview-title">
      <div className="dashboard-card-heading"><h2 id="overview-title">Общая информация</h2><span className="dashboard-card-icon" aria-hidden="true">⌁</span></div>
      <div className="dashboard-overview-total"><strong>{overview.total_tasks}</strong><span>задач всего</span><i aria-hidden="true" /><strong>{overview.completed_tasks}</strong><span>выполнено</span></div>
      <div className="dashboard-progress-caption"><span>Выполнение задач</span><strong>{completionRate}%</strong></div>
      <div className="dashboard-linear-track" role="progressbar" aria-label="Выполнение задач" aria-valuemin="0" aria-valuemax="100" aria-valuenow={completionRate}><span style={{ width: `${completionRate}%` }} /></div>
      <div className="dashboard-overview-tiles">
        <div className="dashboard-mini-tile tile-violet"><span>В работе</span><strong>{overview.in_progress_tasks}</strong><small>задач</small></div>
        <div className="dashboard-mini-tile tile-pink"><span>Активные</span><strong>{overview.active_projects}</strong><small>проектов</small></div>
        <div className="dashboard-mini-tile tile-yellow"><span>Завершены</span><strong>{overview.completed_projects}</strong><small>проекта</small></div>
      </div>
    </section>
  )
}

export function WeeklyProgress({ items, today }) {
  const maxCount = Math.max(1, ...items.map((item) => item.completed_tasks))
  return (
    <section className="dashboard-card dashboard-weekly" aria-labelledby="weekly-title">
      <div className="dashboard-card-heading"><h2 id="weekly-title">За неделю</h2><span className="dashboard-card-icon" aria-hidden="true">◷</span></div>
      <p className="dashboard-card-description">События завершения за последние семь дней</p>
      <div className="dashboard-week-chart">
        {items.map((item) => {
          const active = item.date === today
          const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(new Date(`${item.date}T12:00:00`)).replace('.', '')
          const height = item.completed_tasks ? Math.max(8, item.completed_tasks / maxCount * 100) : 3
          return <div className={`dashboard-week-day${active ? ' is-today' : ''}`} key={item.date} role="img" title={`${item.date}: ${item.completed_tasks} задач`} aria-label={`${item.date}: ${item.completed_tasks} завершённых задач`}><span className="dashboard-week-value">{item.completed_tasks || ''}</span><div className="dashboard-week-track"><span style={{ height: `${height}%` }} /></div><span className="dashboard-week-label">{weekday}</span></div>
        })}
      </div>
      <div className="dashboard-week-footer"><span><i /> События завершения</span><span>7 дней</span></div>
    </section>
  )
}

export function MonthlyProgress({ summary, monthPeriod, onMonthChange }) {
  const value = Math.min(100, Math.max(0, Number(summary.average_progress) || 0))
  const [year, month] = monthPeriod.split('-').map(Number)
  const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1))
  function moveMonth(delta) {
    const next = new Date(year, month - 1 + delta, 1)
    onMonthChange(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`)
  }
  const circumference = 2 * Math.PI * 43
  return (
    <section className="dashboard-card dashboard-monthly" aria-labelledby="monthly-title">
      <div className="dashboard-card-heading"><h2 id="monthly-title">Цели месяца</h2><Link className="dashboard-icon-link" to="/goals" aria-label="Открыть цели месяца">↗</Link></div>
      <div className="dashboard-month-switch"><button type="button" onClick={() => moveMonth(-1)} aria-label="Предыдущий месяц">‹</button><span>{monthLabel}</span><button type="button" onClick={() => moveMonth(1)} aria-label="Следующий месяц">›</button></div>
      <div className="dashboard-ring-layout">
        <div className="dashboard-ring" role="img" aria-label={`Средний прогресс целей ${value}%`}><svg viewBox="0 0 100 100" aria-hidden="true"><circle className="dashboard-ring-bg" cx="50" cy="50" r="43" /><circle className="dashboard-ring-value" cx="50" cy="50" r="43" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - value / 100)} /></svg><div><strong>{value}%</strong><span>прогресс</span></div></div>
        <div className="dashboard-goal-counts"><p><i className="goal-dot dot-purple" />{summary.active} <span>в процессе</span></p><p><i className="goal-dot dot-pink" />{summary.completed} <span>выполнено</span></p><p><i className="goal-dot dot-yellow" />{summary.total} <span>всего целей</span></p></div>
      </div>
      <Link className="dashboard-card-link" to="/goals">Все цели <span aria-hidden="true">→</span></Link>
    </section>
  )
}

export function MonthlyGoalsWidget({ items }) {
  return (
    <section className="dashboard-card dashboard-goals-widget" aria-labelledby="goals-widget-title">
      <div className="dashboard-card-heading"><h2 id="goals-widget-title">Мои цели</h2><Link className="dashboard-icon-link" to="/goals" aria-label="Редактировать цели месяца">↗</Link></div>
      {items.length ? <ul className="dashboard-goal-list">{items.map((goal) => <li key={goal.id}><span className={`dashboard-goal-check${goal.status === 'completed' ? ' is-done' : ''}`} aria-hidden="true">{goal.status === 'completed' ? '✓' : ''}</span><div className="dashboard-goal-info"><strong>{goal.title}</strong><span>{goal.category || taskStatusLabels[goal.status] || 'Цель месяца'}</span><div className="dashboard-linear-track"><span style={{ width: `${Math.min(100, Math.max(0, goal.progress))}%` }} /></div></div><b>{goal.progress}%</b></li>)}</ul> : <div className="dashboard-widget-empty">На этот месяц целей пока нет.</div>}
      <Link className="dashboard-card-link" to="/goals">Перейти к целям <span aria-hidden="true">→</span></Link>
    </section>
  )
}

export function TasksInProgress({ items, totalCount, onComplete, onEdit, pendingId }) {
  return (
    <section className="dashboard-section dashboard-tasks-section" aria-labelledby="in-progress-title">
      <div className="dashboard-section-heading"><div><p className="dashboard-section-kicker">Следующий шаг</p><h2 id="in-progress-title">Задачи в работе <span>({totalCount})</span></h2></div><Link to="/tasks">Все задачи <span aria-hidden="true">→</span></Link></div>
      {items.length ? <div className="dashboard-task-list">{items.map((task) => {
        const deadline = formatDashboardDate(task.deadline, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
        const overdue = task.is_overdue ?? (task.deadline && new Date(task.deadline) < new Date())
        return <article className={`dashboard-task-card${overdue ? ' is-overdue' : ''}`} key={task.id}><div className="dashboard-task-mark" aria-hidden="true">{task.category?.slice(0, 1)?.toLocaleUpperCase() || '•'}</div><div className="dashboard-task-content"><span className="dashboard-task-status">В процессе</span><h3>{task.title}</h3>{task.description && <p>{task.description}</p>}<div className="dashboard-task-meta">{task.category && <span>{task.category}</span>}{task.project_title && <Link to={`/projects/${task.project_id}`}>{task.project_title}</Link>}{deadline && <span className={overdue ? 'is-overdue-label' : ''}>{overdue ? 'Просрочено · ' : 'Срок · '}{deadline}</span>}</div></div><div className="dashboard-task-actions"><button type="button" className="dashboard-task-edit" onClick={() => onEdit(task)}>Изменить</button><button type="button" className="dashboard-task-done" disabled={pendingId === task.id} onClick={() => onComplete(task)} aria-label={`Завершить задачу ${task.title}`}>{pendingId === task.id ? '…' : '✓'}</button></div></article>
      })}</div> : <div className="dashboard-widget-empty">Нет задач в работе. Отличная возможность запланировать следующий шаг.</div>}
    </section>
  )
}

export function RecentProjects({ items }) {
  return (
    <section className="dashboard-section dashboard-projects-section" aria-labelledby="recent-projects-title">
      <div className="dashboard-section-heading"><div><p className="dashboard-section-kicker">В фокусе</p><h2 id="recent-projects-title">Последние проекты</h2></div><Link to="/projects">Все проекты <span aria-hidden="true">→</span></Link></div>
      {items.length ? <div className="dashboard-project-grid">{items.map((project) => {
        const progress = Math.min(100, Math.max(0, project.progress || 0))
        const deadline = formatDashboardDate(project.deadline, { day: 'numeric', month: 'short', year: 'numeric' })
        return <Link className="dashboard-project-card" to={`/projects/${project.id}`} key={project.id}><div className="dashboard-project-heading"><span className={`dashboard-project-dot status-${project.status}`} /><span>{projectStatusLabels[project.status] || project.status}</span><span className="dashboard-project-progress">{project.completed_tasks}/{project.total_tasks}</span></div><h3>{project.title}</h3><p>{project.description || 'Описание не добавлено'}</p><div className="dashboard-linear-track"><span style={{ width: `${progress}%` }} /></div><div className="dashboard-project-footer"><span>{progress}% выполнено</span><span>{deadline ? `Срок · ${deadline}` : 'Без срока'}</span></div></Link>
      })}</div> : <div className="dashboard-widget-empty">Здесь появятся ваши активные проекты.<Link to="/projects">Открыть проекты →</Link></div>}
    </section>
  )
}
