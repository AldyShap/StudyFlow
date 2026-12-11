import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import TaskForm from '../features/tasks/TaskForm'
import { getTaskById } from '../features/tasks/tasksApi'
import TasksList from '../features/tasks/TasksList'
import { useTasks } from '../features/tasks/useTasks'
import '../features/tasks/tasks.css'

const FILTERS = [
  { value: 'all', label: 'Все' },
  { value: 'active', label: 'В процессе' },
  { value: 'completed', label: 'Выполненные' },
]

export default function TasksPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const editId = searchParams.get('edit')
  const {
    tasks, loadState, loadError, actionError, isSaving, pendingStatusId,
    isLoadingMore, hasMore, reload, create, update, changeStatus, remove, loadMore,
  } = useTasks()
  const [filter, setFilter] = useState('all')
  const [editingTask, setEditingTask] = useState(null)
  const [showForm, setShowForm] = useState(false)

  useEffect(() => {
    if (!editId) return undefined
    let active = true
    const existing = tasks.find((task) => String(task.id) === editId)
    const resolveTask = existing ? Promise.resolve(existing) : getTaskById(editId)
    resolveTask.then((task) => {
      if (active && task) { setEditingTask(task); setShowForm(true) }
    }).catch(() => {
      if (active) {
        const next = new URLSearchParams(searchParams)
        next.delete('edit')
        setSearchParams(next, { replace: true })
      }
    })
    return () => { active = false }
  }, [editId, tasks, searchParams, setSearchParams])

  function closeTaskForm() {
    setShowForm(false)
    setEditingTask(null)
    if (editId) {
      const next = new URLSearchParams(searchParams)
      next.delete('edit')
      setSearchParams(next, { replace: true })
    }
  }

  const visibleTasks = useMemo(() => tasks.filter((task) => {
    if (filter === 'completed') return task.status === 'completed'
    if (filter === 'active') return task.status !== 'completed'
    return true
  }), [filter, tasks])
  const completedCount = useMemo(() => tasks.filter((task) => task.status === 'completed').length, [tasks])
  const activeCount = tasks.length - completedCount

  async function saveTask(values) {
    if (editingTask) await update(editingTask.id, values)
    else await create(values)
    closeTaskForm()
  }

  function openCreate() {
    setEditingTask(null)
    setShowForm(true)
  }

  function openEdit(task) {
    if (editId) {
      const next = new URLSearchParams(searchParams)
      next.delete('edit')
      setSearchParams(next, { replace: true })
    }
    setEditingTask(task)
    setShowForm(true)
  }

  async function deleteTask(task) {
    if (window.confirm(`Удалить задачу «${task.title}»?`)) await remove(task.id)
  }

  return (
    <section className="tasks-page">
      <header className="tasks-header">
        <div>
          <p className="eyebrow">StudyFlow</p>
          <h1>Мои задачи</h1>
          <p className="tasks-subtitle">Планируйте дела и отмечайте выполненное.</p>
        </div>
        <button className="primary-button" type="button" onClick={openCreate}>+ Новая задача</button>
      </header>

      <div className="tasks-summary" aria-label="Сводка задач">
        <div className="tasks-summary-item"><span>Всего задач</span><strong>{tasks.length}</strong><i>▤</i></div>
        <div className="tasks-summary-item is-active"><span>В процессе</span><strong>{activeCount}</strong><i>◷</i></div>
        <div className="tasks-summary-item is-complete"><span>Выполнено</span><strong>{completedCount}</strong><i>✓</i></div>
      </div>

      {showForm && (
        <TaskForm
          key={editingTask?.id ?? 'new-task'}
          task={editingTask}
          isSaving={isSaving}
          onCancel={closeTaskForm}
          onSave={saveTask}
        />
      )}

      {actionError && <p className="task-error task-action-error" role="alert">{actionError}</p>}

      <div className="tasks-toolbar">
        <h2>Список задач <span>{tasks.length}</span></h2>
        <div className="task-filters" aria-label="Фильтр задач">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={`task-filter${filter === item.value ? ' is-active' : ''}`}
              onClick={() => setFilter(item.value)}
              aria-pressed={filter === item.value}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {loadState === 'loading' && (
        <div className="tasks-state" role="status"><span className="task-spinner" /> Загружаем задачи…</div>
      )}
      {loadState === 'error' && (
        <div className="tasks-state tasks-state-error" role="alert">
          <h2>Не удалось загрузить задачи</h2>
          <p>{loadError}</p>
          <button className="secondary-button" type="button" onClick={reload}>Попробовать снова</button>
        </div>
      )}
      {loadState === 'ready' && tasks.length === 0 && (
        <div className="tasks-state tasks-empty">
          <div className="tasks-empty-icon">✓</div>
          <h2>Пока нет задач</h2>
          <p>Создайте первую задачу, чтобы начать планировать.</p>
          <button className="primary-button" type="button" onClick={openCreate}>Создать задачу</button>
        </div>
      )}
      {loadState === 'ready' && tasks.length > 0 && visibleTasks.length === 0 && (
        <div className="tasks-state">Для этого фильтра задач пока нет.</div>
      )}
      {loadState === 'ready' && visibleTasks.length > 0 && (
        <>
          <TasksList
            tasks={visibleTasks}
            pendingStatusId={pendingStatusId}
            onEdit={openEdit}
            onDelete={deleteTask}
            onStatusChange={changeStatus}
          />
          {hasMore && filter === 'all' && (
            <div className="tasks-load-more">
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
