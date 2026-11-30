import { useState } from 'react'

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
}

const labels = { active: 'В процессе', completed: 'Выполнена', cancelled: 'Отменена' }

export default function MonthGoalCard({ goal, onEdit, onDelete, onStatusChange, onProgressChange }) {
  const [progress, setProgress] = useState(goal.progress)
  return (
    <article className="month-goal-card">
      <div className="month-goal-card-heading">
        <div><h2>{goal.title}</h2><span className={`month-goal-status status-${goal.status}`}>{labels[goal.status] ?? goal.status}</span></div>
        <div className="month-goal-card-actions"><button type="button" className="secondary-button" onClick={() => onEdit(goal)}>Изменить</button><button type="button" className="month-goal-delete" onClick={() => onDelete(goal)}>Удалить</button></div>
      </div>
      {goal.description && <p className="month-goal-description">{goal.description}</p>}
      <div className="month-goal-meta"><span>{goal.category || 'Без категории'}</span><span>Создана: {formatDate(goal.created_at)}</span><span>Целевой месяц: {goal.month_period}</span></div>
      <div className="month-goal-progress-label"><span>Прогресс</span><label>{progress}% <input type="range" min="0" max="100" value={progress} aria-label={`Прогресс цели ${goal.title}`} onChange={(event) => setProgress(Number(event.target.value))} onPointerUp={() => onProgressChange(goal, progress)} onKeyUp={() => onProgressChange(goal, progress)} /></label></div>
      <div className="month-goal-progress-track" role="progressbar" aria-label={`Прогресс цели ${goal.title}`} aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}><div style={{ width: `${progress}%` }} /></div>
      <label className="month-goal-status-control">Изменить статус<select value={goal.status} onChange={(event) => onStatusChange(goal, event.target.value)}><option value="active">В процессе</option><option value="completed">Выполнена</option><option value="cancelled">Отменена</option></select></label>
    </article>
  )
}

