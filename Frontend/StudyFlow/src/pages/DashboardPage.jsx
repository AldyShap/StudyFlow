import { useState } from 'react'
import TaskForm from '../features/tasks/TaskForm'
import { createTask, updateTask, updateTaskStatus } from '../features/tasks/tasksApi'
import ProjectForm from '../features/projects/ProjectForm'
import { createProject } from '../features/projects/projectsApi'
import MonthGoalForm from '../features/month-goals/MonthGoalForm'
import { createMonthGoal } from '../features/month-goals/monthGoalsApi'
import { useAuth } from '../features/auth/useAuth'
import { getApiErrorMessage } from '../lib/api/errors'
import { useDashboard } from '../features/dashboard/useDashboard'
import {
  DashboardHeader, MonthlyGoalsWidget, MonthlyProgress, OverviewStats,
  RecentProjects, TasksInProgress, WeeklyProgress,
} from '../features/dashboard/DashboardWidgets'
import '../features/dashboard/dashboard.css'
import '../features/tasks/tasks.css'
import '../features/projects/projects.css'
import '../features/month-goals/monthGoals.css'

export default function DashboardPage() {
  const { user } = useAuth()
  // Let the API choose the initial month using the timezone saved for this user.
  const [monthPeriod, setMonthPeriod] = useState('')
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [createType, setCreateType] = useState('')
  const [editingTask, setEditingTask] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [pendingTaskId, setPendingTaskId] = useState(null)
  const [actionError, setActionError] = useState('')
  const { data, loadState, loadError, reload } = useDashboard(monthPeriod)

  function startCreate(type) {
    setCreateMenuOpen(false)
    setEditingTask(null)
    setActionError('')
    setCreateType(type)
  }

  async function saveTask(values) {
    setIsSaving(true); setActionError('')
    try {
      if (editingTask) await updateTask(editingTask.id, values)
      else await createTask(values)
      setCreateType(''); setEditingTask(null); reload()
    } catch (error) {
      setActionError(getApiErrorMessage(error))
      throw error
    } finally { setIsSaving(false) }
  }

  async function saveProject(values) {
    setIsSaving(true); setActionError('')
    try { await createProject(values); setCreateType(''); reload() }
    catch (error) { setActionError(getApiErrorMessage(error)); throw error }
    finally { setIsSaving(false) }
  }

  async function saveGoal(values) {
    setIsSaving(true); setActionError('')
    try { await createMonthGoal(values); setCreateType(''); reload() }
    catch (error) { setActionError(getApiErrorMessage(error)); throw error }
    finally { setIsSaving(false) }
  }

  async function completeTask(task) {
    setPendingTaskId(task.id); setActionError('')
    try { await updateTaskStatus(task.id, 'completed'); reload() }
    catch (error) { setActionError(getApiErrorMessage(error)) }
    finally { setPendingTaskId(null) }
  }

  function openTaskEdit(task) {
    setEditingTask(task); setCreateType('task'); setActionError('')
  }

  return (
    <section className="dashboard-page">
      <DashboardHeader
        name={user?.username}
        timezone={data?.timezone}
        createMenuOpen={createMenuOpen}
        setCreateMenuOpen={setCreateMenuOpen}
        onCreateType={startCreate}
      />

      {actionError && <p className="dashboard-action-error" role="alert">{actionError}</p>}
      {createType && <div className="dashboard-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setCreateType(''); setEditingTask(null) } }}>
        <div className="dashboard-create-modal" role="dialog" aria-modal="true" aria-label="Создать в StudyFlow">
          {createType === 'task' && <TaskForm key={editingTask?.id ?? 'dashboard-new-task'} task={editingTask} isSaving={isSaving} onCancel={() => { setCreateType(''); setEditingTask(null) }} onSave={saveTask} />}
          {createType === 'project' && <ProjectForm key="dashboard-new-project" project={null} isSaving={isSaving} onCancel={() => setCreateType('')} onSave={saveProject} />}
          {createType === 'goal' && <MonthGoalForm key="dashboard-new-goal" goal={null} isSaving={isSaving} onCancel={() => setCreateType('')} onSave={saveGoal} />}
        </div>
      </div>}

      {loadState === 'loading' && <div className="dashboard-loading" role="status" aria-label="Загружаем обзор"><span /><span /><span /><span /></div>}
      {loadState === 'error' && <div className="dashboard-error" role="alert"><div><h2>Не удалось загрузить обзор</h2><p>{loadError}</p></div><button className="secondary-button" type="button" onClick={reload}>Попробовать снова</button></div>}
      {loadState === 'ready' && data && <>
        <OverviewStats overview={data.overview} />
        <div className="dashboard-focus-grid">
          <WeeklyProgress items={data.weekly_progress} today={data.local_today} />
          <aside className="dashboard-goal-rail">
            <MonthlyProgress summary={data.monthly_goals} monthPeriod={monthPeriod || data.monthly_goals.month_period} onMonthChange={setMonthPeriod} />
            <MonthlyGoalsWidget items={data.monthly_goals.items} />
          </aside>
        </div>
        <TasksInProgress items={data.tasks_in_progress} totalCount={data.overview.in_progress_tasks} onComplete={completeTask} onEdit={openTaskEdit} pendingId={pendingTaskId} />
        <RecentProjects items={data.recent_projects} />
      </>}
    </section>
  )
}
