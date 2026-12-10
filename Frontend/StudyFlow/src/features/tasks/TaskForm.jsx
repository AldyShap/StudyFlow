import { useEffect, useState } from 'react'
import { getApiErrorMessage } from '../../lib/api/errors'
import { getProjects } from '../projects/projectsApi'

const STATUS_OPTIONS = [
  { value: 'In Progress', label: 'В процессе' },
  { value: 'completed', label: 'Выполнена' },
]

function dateTimeInputValue(value) {
  return value ? String(value).slice(0, 16) : ''
}

export default function TaskForm({ task, initialDeadline = '', isSaving, onCancel, onSave }) {
  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [status, setStatus] = useState(task?.status ?? 'In Progress')
  const [category, setCategory] = useState(task?.category ?? 'Study')
  const [deadline, setDeadline] = useState(dateTimeInputValue(task?.deadline) || initialDeadline)
  const [projectId, setProjectId] = useState(task?.project_id ? String(task.project_id) : '')
  const [projects, setProjects] = useState([])
  const [projectsError, setProjectsError] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    getProjects({ limit: 100, sortBy: 'created_at', sortOrder: 'desc' })
      .then((items) => { if (active) setProjects(items) })
      .catch((loadError) => { if (active) setProjectsError(getApiErrorMessage(loadError)) })
    return () => { active = false }
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')

    try {
      await onSave({
        title: title.trim(),
        description: description.trim() || null,
        goal: task?.goal ?? 'task',
        status,
        category: category.trim() || null,
        // The API stores deadlines as TIMESTAMP WITHOUT TIME ZONE, so send the
        // wall-clock value from datetime-local without adding a UTC offset.
        deadline: deadline || null,
        project_id: projectId ? Number(projectId) : null,
      })
    } catch (saveError) {
      setError(saveError?.message || 'Не удалось сохранить задачу.')
    }
  }

  return (
    <form className="task-form" onSubmit={handleSubmit}>
      <div className="task-form-heading">
        <div>
          <p className="eyebrow">{task ? 'Редактирование' : 'Новая задача'}</p>
          <h2>{task ? 'Изменить задачу' : 'Создать задачу'}</h2>
        </div>
        <button className="task-icon-button" type="button" onClick={onCancel} aria-label="Закрыть форму">
          ×
        </button>
      </div>

      <div className="task-form-grid">
        <label className="task-field task-field-wide">
          <span>Название</span>
          <input
            autoFocus
            name="title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={255}
            required
            placeholder="Например, повторить тему по алгебре"
          />
        </label>

        <label className="task-field task-field-wide">
          <span>Проект <small>необязательно</small></span>
          <select name="project_id" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">Без проекта</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
          </select>
          {projectsError && <small role="alert">Не удалось загрузить проекты: {projectsError}</small>}
        </label>

        <label className="task-field task-field-wide">
          <span>Описание <small>необязательно</small></span>
          <textarea
            name="description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            placeholder="Добавьте подробности"
          />
        </label>

        <label className="task-field">
          <span>Статус</span>
          <select name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>

        <label className="task-field">
          <span>Категория</span>
          <input
            name="category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            maxLength={50}
            placeholder="Например, Учёба"
          />
        </label>

        <label className="task-field task-field-wide">
          <span>Срок <small>необязательно</small></span>
          <input
            name="deadline"
            type="datetime-local"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          />
        </label>
      </div>

      {error && <p className="task-error" role="alert">{error}</p>}

      <div className="task-form-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={isSaving}>
          Отмена
        </button>
        <button className="primary-button" type="submit" disabled={isSaving || !title.trim()}>
          {isSaving ? 'Сохраняем…' : task ? 'Сохранить' : 'Создать задачу'}
        </button>
      </div>
    </form>
  )
}
