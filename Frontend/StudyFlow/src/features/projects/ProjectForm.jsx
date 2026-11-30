import { useState } from 'react'
import { PROJECT_STATUSES } from './projectStatuses'

function toInputDate(value) {
  return value ? String(value).slice(0, 16) : ''
}

export default function ProjectForm({ project, isSaving, onCancel, onSave }) {
  const [title, setTitle] = useState(project?.title ?? '')
  const [description, setDescription] = useState(project?.description ?? '')
  const [startDate, setStartDate] = useState(project?.start_date?.slice(0, 10) ?? '')
  const [deadline, setDeadline] = useState(toInputDate(project?.deadline))
  const [status, setStatus] = useState(project?.status ?? 'planned')
  const [error, setError] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    try {
      await onSave({
        title: title.trim(),
        description: description.trim() || null,
        start_date: startDate || null,
        deadline: deadline || null,
        status,
      })
    } catch (saveError) {
      setError(saveError?.message || 'Не удалось сохранить проект.')
    }
  }

  return (
    <form className="task-form project-form" onSubmit={handleSubmit}>
      <div className="task-form-heading">
        <div>
          <p className="eyebrow">{project ? 'Редактирование' : 'Новый проект'}</p>
          <h2>{project ? 'Изменить проект' : 'Создать проект'}</h2>
        </div>
        <button className="task-icon-button" type="button" onClick={onCancel} aria-label="Закрыть форму">×</button>
      </div>

      <div className="task-form-grid">
        <label className="task-field task-field-wide">
          <span>Название</span>
          <input
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={255}
            required
            placeholder="Например, Подготовка к экзаменам"
          />
        </label>
        <label className="task-field task-field-wide">
          <span>Описание <small>необязательно</small></span>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            placeholder="Кратко опишите проект"
          />
        </label>
        <label className="task-field task-field-wide">
          <span>Статус проекта</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            {PROJECT_STATUSES.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <label className="task-field">
          <span>Дата начала <small>необязательно</small></span>
          <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </label>
        <label className="task-field">
          <span>Срок проекта <small>необязательно</small></span>
          <input type="datetime-local" value={deadline} onChange={(event) => setDeadline(event.target.value)} />
        </label>
      </div>

      {error && <p className="task-error" role="alert">{error}</p>}
      <div className="task-form-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={isSaving}>Отмена</button>
        <button className="primary-button" type="submit" disabled={isSaving || !title.trim()}>
          {isSaving ? 'Сохраняем…' : project ? 'Сохранить' : 'Создать проект'}
        </button>
      </div>
    </form>
  )
}
