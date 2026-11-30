import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ProjectForm from '../features/projects/ProjectForm'
import { useProjectDetails } from '../features/projects/useProjectDetails'
import { getProjectStatusLabel, PROJECT_STATUSES } from '../features/projects/projectStatuses'
import TaskForm from '../features/tasks/TaskForm'
import TasksList from '../features/tasks/TasksList'
import '../features/projects/projects.css'
import '../features/tasks/tasks.css'

function formatProjectDate(value, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!value) return 'Не задана'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Не задана'
  return new Intl.DateTimeFormat('ru-RU', options).format(date)
}

export default function ProjectDetailsPage() {
  const { projectId } = useParams()
  const navigate = useNavigate()
  const {
    project, tasks, progressInfo, loadState, loadError, actionError, isSaving, pendingStatusId,
    isLoadingMore, hasMore, reload, saveProject, removeProject,
    createTask, editTask, changeTaskStatus, removeTask, loadMoreTasks, changeProjectStatus,
  } = useProjectDetails(projectId)
  const [editingProject, setEditingProject] = useState(false)
  const [showTaskForm, setShowTaskForm] = useState(false)
  const [editingTask, setEditingTask] = useState(null)

  async function saveTask(values) {
    if (editingTask) await editTask(editingTask.id, values)
    else await createTask(values)
    setShowTaskForm(false)
    setEditingTask(null)
  }

  async function deleteTask(task) {
    if (window.confirm(`Удалить задачу «${task.title}»?`)) await removeTask(task.id)
  }

  async function deleteCurrentProject() {
    if (!window.confirm(`Удалить проект «${project.title}»? Задачи проекта сохранятся отдельно.`)) return
    if (await removeProject()) navigate('/projects')
  }

  if (loadState === 'loading') {
    return <section className="projects-page"><div className="projects-state" role="status">Загружаем проект и его задачи…</div></section>
  }

  if (loadState === 'error') {
    return (
      <section className="projects-page">
        <div className="projects-state" role="alert">
          <h2>Не удалось загрузить проект</h2>
          <p>{loadError}</p>
          <button className="secondary-button" type="button" onClick={reload}>Попробовать снова</button>
        </div>
      </section>
    )
  }

  if (loadState === 'not-found' || !project) {
    return (
      <section className="projects-page">
        <div className="projects-state">
          <h2>Проект не найден</h2>
          <p>Возможно, проект был удалён или ссылка устарела.</p>
          <Link className="project-open-link" to="/projects">Вернуться к проектам</Link>
        </div>
      </section>
    )
  }

  const completedCount = progressInfo?.task_completed ?? tasks.filter((task) => task.status === 'completed').length
  const totalTaskCount = progressInfo?.total_tasks ?? tasks.length
  const remainingCount = progressInfo?.remaining_tasks ?? Math.max(0, totalTaskCount - completedCount)
  const progress = progressInfo?.progress ?? (tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0)
  const startDate = project.start_date ?? project.created_at

  return (
    <section className="project-details-page">
      <Link className="project-back-link" to="/projects">← Все проекты</Link>
      <header className="project-details-header">
        <div>
          <p className="eyebrow">Проект · {getProjectStatusLabel(project.status)}</p>
          <h1>{project.title}</h1>
          {project.description && <p className="project-detail-description">{project.description}</p>}
          <div className="project-detail-dates">
            <span>Начало: {formatProjectDate(startDate)}</span>
            <span>Срок: {formatProjectDate(project.deadline, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        </div>
        <div className="project-header-actions">
          <select
            className="project-status-control"
            aria-label="Статус проекта"
            value={project.status}
            onChange={(event) => changeProjectStatus(event.target.value)}
          >
            {PROJECT_STATUSES.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <button className="secondary-button" type="button" onClick={() => setEditingProject(true)}>Изменить</button>
          <button className="project-delete-button" type="button" onClick={deleteCurrentProject}>Удалить</button>
        </div>
      </header>

      {editingProject && (
        <ProjectForm
          key={project.id}
          project={project}
          isSaving={isSaving}
          onCancel={() => setEditingProject(false)}
          onSave={async (values) => { await saveProject(values); setEditingProject(false) }}
        />
      )}
      {actionError && <p className="task-error" role="alert">{actionError}</p>}

      <div className="project-statistics" aria-label={`Прогресс проекта ${progress}%`}>
        <div className="project-statistic"><strong>{totalTaskCount}</strong><span>Всего задач</span></div>
        <div className="project-statistic"><strong>{completedCount}</strong><span>Выполнено</span></div>
        <div className="project-statistic"><strong>{remainingCount}</strong><span>Осталось</span></div>
      </div>
      <div className="project-progress" aria-label={`Выполнено ${progress}% задач`}>
        <span>Прогресс · {progress}%</span>
        <div className="project-progress-track"><div className="project-progress-value" style={{ width: `${progress}%` }} /></div>
      </div>

      <div className="project-task-section-heading">
        <h2>Задачи проекта <span>({totalTaskCount})</span></h2>
        <button
          className="primary-button"
          type="button"
          onClick={() => { setEditingTask(null); setShowTaskForm(true) }}
        >
          + Новая задача
        </button>
      </div>

      {showTaskForm && (
        <TaskForm
          key={editingTask?.id ?? `project-${project.id}-new-task`}
          task={editingTask}
          isSaving={isSaving}
          onCancel={() => { setShowTaskForm(false); setEditingTask(null) }}
          onSave={saveTask}
        />
      )}

      {tasks.length === 0 ? (
        <div className="projects-state">
          <h2>В проекте пока нет задач</h2>
          <p>Добавьте первую задачу, чтобы отслеживать ход проекта.</p>
          <button className="primary-button" type="button" onClick={() => setShowTaskForm(true)}>Добавить задачу</button>
        </div>
      ) : (
        <>
          <TasksList
            tasks={tasks}
            pendingStatusId={pendingStatusId}
            onEdit={(task) => { setEditingTask(task); setShowTaskForm(true) }}
            onDelete={deleteTask}
            onStatusChange={changeTaskStatus}
          />
          {hasMore && (
            <div className="projects-load-more">
              <button className="secondary-button" type="button" onClick={loadMoreTasks} disabled={isLoadingMore}>
                {isLoadingMore ? 'Загружаем…' : 'Загрузить ещё'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
