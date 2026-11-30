import { Link } from 'react-router-dom'
import { getProjectStatusLabel } from './projectStatuses'

function formatDate(value) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
}

export default function ProjectCard({ project, onEdit, onDelete, onStatusChange }) {
  const deadline = formatDate(project.deadline)
  const startDate = formatDate(project.start_date ?? project.created_at)
  const isArchived = project.status === 'archived'

  return (
    <article className="project-card">
      <div className="project-card-heading">
        <div className="project-mark" aria-hidden="true">{project.title?.slice(0, 1)?.toUpperCase() || 'P'}</div>
        <div className="project-card-title">
          <h2><Link to={`/projects/${project.id}`}>{project.title}</Link></h2>
          <span className={`project-status-badge status-${project.status}`}>
            {getProjectStatusLabel(project.status)}
          </span>
        </div>
      </div>
      {project.description
        ? <p className="project-card-description">{project.description}</p>
        : <p className="project-card-description project-card-description-muted">Описание не добавлено</p>}
      <div className="project-dates">
        {startDate && <span>Начало: {startDate}</span>}
        {deadline && <span>Срок: {deadline}</span>}
      </div>
      <div className="project-card-footer">
        <Link className="project-open-link" to={`/projects/${project.id}`}>Открыть проект <span aria-hidden="true">→</span></Link>
        <div className="project-card-actions">
          <button className="secondary-button" type="button" onClick={() => onEdit(project)}>Изменить</button>
          <button
            className="secondary-button project-archive-button"
            type="button"
            onClick={() => onStatusChange(project, isArchived ? 'planned' : 'archived')}
          >
            {isArchived ? 'Восстановить' : 'В архив'}
          </button>
          <button className="project-delete-button" type="button" onClick={() => onDelete(project)}>Удалить</button>
        </div>
      </div>
    </article>
  )
}
