import { useState } from 'react'
import ProjectForm from '../features/projects/ProjectForm'
import ProjectsList from '../features/projects/ProjectsList'
import { useProjects } from '../features/projects/useProjects'
import { PROJECT_STATUSES } from '../features/projects/projectStatuses'
import '../features/projects/projects.css'
import '../features/tasks/tasks.css'

export default function ProjectsPage() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [sortBy, setSortBy] = useState('created_at')
  const [sortOrder, setSortOrder] = useState('desc')
  const {
    projects, loadState, loadError, actionError, isSaving, isLoadingMore,
    hasMore, reload, create, update, remove, changeStatus, loadMore,
  } = useProjects({ search, status, sortBy, sortOrder })
  const [showForm, setShowForm] = useState(false)
  const [editingProject, setEditingProject] = useState(null)

  function openCreate() {
    setEditingProject(null)
    setShowForm(true)
  }

  function openEdit(project) {
    setEditingProject(project)
    setShowForm(true)
  }

  async function saveProject(values) {
    if (editingProject) await update(editingProject.id, values)
    else await create(values)
    setShowForm(false)
    setEditingProject(null)
  }

  async function deleteProject(project) {
    if (window.confirm(`Удалить проект «${project.title}»? Задачи проекта сохранятся отдельно.`)) {
      await remove(project.id)
    }
  }

  return (
    <section className="projects-page">
      <header className="projects-header">
        <div>
          <p className="eyebrow">StudyFlow</p>
          <h1>Мои проекты</h1>
          <p>Собирайте связанные задачи в одном месте.</p>
        </div>
        <button className="primary-button" type="button" onClick={openCreate}>+ Новый проект</button>
      </header>

      <div className="projects-toolbar">
        <input
          type="search"
          aria-label="Поиск проектов"
          placeholder="Найти проект…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select aria-label="Фильтр по статусу" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">Все статусы</option>
          {PROJECT_STATUSES.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <select aria-label="Сортировка проектов" value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
          <option value="created_at">По дате создания</option>
          <option value="deadline">По сроку</option>
        </select>
        <select aria-label="Порядок сортировки" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}>
          <option value="desc">{sortBy === 'deadline' ? 'Сначала дальние сроки' : 'Сначала новые'}</option>
          <option value="asc">{sortBy === 'deadline' ? 'Сначала ближайшие' : 'Сначала старые'}</option>
        </select>
      </div>

      {showForm && (
        <ProjectForm
          key={editingProject?.id ?? 'new-project'}
          project={editingProject}
          isSaving={isSaving}
          onCancel={() => { setShowForm(false); setEditingProject(null) }}
          onSave={saveProject}
        />
      )}
      {actionError && <p className="task-error" role="alert">{actionError}</p>}

      {loadState === 'loading' && <div className="projects-state" role="status">Загружаем проекты…</div>}
      {loadState === 'error' && (
        <div className="projects-state" role="alert">
          <h2>Не удалось загрузить проекты</h2>
          <p>{loadError}</p>
          <button className="secondary-button" type="button" onClick={reload}>Попробовать снова</button>
        </div>
      )}
      {loadState === 'ready' && projects.length === 0 && (
        <div className="projects-state">
          <h2>{search || status ? 'Проекты не найдены' : 'Пока нет проектов'}</h2>
          <p>{search || status ? 'Измените условия поиска или сбросьте фильтры.' : 'Создайте проект, чтобы объединить связанные задачи.'}</p>
          {search || status
            ? <button className="secondary-button" type="button" onClick={() => { setSearch(''); setStatus('') }}>Сбросить фильтры</button>
            : <button className="primary-button" type="button" onClick={openCreate}>Создать проект</button>}
        </div>
      )}
      {loadState === 'ready' && projects.length > 0 && (
        <>
          <ProjectsList
            projects={projects}
            onEdit={openEdit}
            onDelete={deleteProject}
            onStatusChange={(project, nextStatus) => changeStatus(project.id, nextStatus)}
          />
          {hasMore && (
            <div className="projects-load-more">
              <button className="secondary-button" type="button" onClick={loadMore} disabled={isLoadingMore}>
                {isLoadingMore ? 'Загружаем…' : 'Загрузить ещё'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
