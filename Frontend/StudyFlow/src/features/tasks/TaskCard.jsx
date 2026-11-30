function formatDeadline(value) {
  if (!value) return null
  const deadline = new Date(value)
  if (Number.isNaN(deadline.getTime())) return null
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(deadline)
}

export default function TaskCard({ task, isUpdatingStatus, onStatusChange, onEdit, onDelete }) {
  const isCompleted = task.status === 'completed'
  const deadline = formatDeadline(task.deadline)

  return (
    <article className={`task-card${isCompleted ? ' task-card-completed' : ''}`}>
      <div className="task-card-main">
        <label className="task-completion-control">
          <input
            type="checkbox"
            checked={isCompleted}
            disabled={isUpdatingStatus}
            onChange={() => onStatusChange(task, isCompleted ? 'In Progress' : 'completed')}
            aria-label={isCompleted ? `Вернуть задачу «${task.title}» в работу` : `Отметить задачу «${task.title}» выполненной`}
          />
          <span aria-hidden="true" />
        </label>

        <div className="task-card-content">
          <div className="task-card-title-row">
            <h3>{task.title}</h3>
            <span className={`task-status-badge${isCompleted ? ' is-completed' : ''}`}>
              {isCompleted ? 'Выполнена' : 'В процессе'}
            </span>
          </div>
          {task.description && <p className="task-card-description">{task.description}</p>}
          <div className="task-card-meta">
            {task.category && <span className="task-category">{task.category}</span>}
            {deadline && <span className="task-deadline">Срок: {deadline}</span>}
          </div>
        </div>
      </div>

      <div className="task-card-actions">
        <button className="secondary-button" type="button" onClick={() => onEdit(task)}>
          Изменить
        </button>
        <button className="task-delete-button" type="button" onClick={() => onDelete(task)}>
          Удалить
        </button>
      </div>
    </article>
  )
}
