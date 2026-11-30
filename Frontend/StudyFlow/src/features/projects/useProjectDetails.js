import { useCallback, useEffect, useState } from 'react'
import { getApiErrorMessage } from '../../lib/api/errors'
import { deleteTask, updateTask, updateTaskStatus } from '../tasks/tasksApi'
import {
  createProjectTask,
  deleteProject,
  getProjectById,
  getProjectProgress,
  getProjectTasks,
  PROJECT_TASK_PAGE_SIZE,
  updateProject,
  updateProjectStatus as updateProjectStatusRequest,
} from './projectsApi'

export function useProjectDetails(projectId) {
  const [project, setProject] = useState(null)
  const [tasks, setTasks] = useState([])
  const [progressInfo, setProgressInfo] = useState(null)
  const [loadState, setLoadState] = useState('loading')
  const [resolvedProjectId, setResolvedProjectId] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [pendingStatusId, setPendingStatusId] = useState(null)
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const loadedProject = await getProjectById(projectId)
        if (!active) return
        if (!loadedProject) {
          setProject(null)
          setTasks([])
          setLoadState('not-found')
          setResolvedProjectId(projectId)
          return
        }
        const loadedTasks = await getProjectTasks(projectId, { offset: 0 })
        if (!active) return
        const loadedProgress = await getProjectProgress(projectId).catch(() => null)
        if (!active) return
        setProject(loadedProject)
        setTasks(loadedTasks)
        setProgressInfo(loadedProgress)
        setOffset(loadedTasks.length)
        setHasMore(loadedTasks.length === PROJECT_TASK_PAGE_SIZE)
        setLoadState('ready')
        setLoadError('')
        setResolvedProjectId(projectId)
      } catch (error) {
        if (!active) return
        setLoadError(getApiErrorMessage(error))
        setLoadState('error')
        setResolvedProjectId(projectId)
      }
    }
    load()
    return () => { active = false }
  }, [projectId, reloadKey])

  const reload = useCallback(() => {
    setLoadError('')
    setLoadState('loading')
    setReloadKey((key) => key + 1)
  }, [])

  const refreshProgress = useCallback(async () => {
    try {
      setProgressInfo(await getProjectProgress(projectId))
    } catch {
      setProgressInfo(null)
    }
  }, [projectId])

  const saveProject = useCallback(async (values) => {
    setIsSaving(true)
    setActionError('')
    try {
      await updateProject(projectId, values)
      setProject((current) => ({ ...current, ...values }))
    } catch (error) {
      setActionError(getApiErrorMessage(error))
      throw error
    } finally {
      setIsSaving(false)
    }
  }, [projectId])

  const changeProjectStatus = useCallback(async (status) => {
    setActionError('')
    try {
      await updateProjectStatusRequest(projectId, status)
      setProject((current) => ({ ...current, status }))
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    }
  }, [projectId])

  const removeProject = useCallback(async () => {
    setActionError('')
    try {
      await deleteProject(projectId)
      return true
    } catch (error) {
      setActionError(getApiErrorMessage(error))
      return false
    }
  }, [projectId])

  const createTask = useCallback(async (values) => {
    setIsSaving(true)
    setActionError('')
    try {
      const result = await createProjectTask(projectId, values)
      if (result?.task) setTasks((current) => [result.task, ...current])
      await refreshProgress()
      return result?.task
    } catch (error) {
      setActionError(getApiErrorMessage(error))
      throw error
    } finally {
      setIsSaving(false)
    }
  }, [projectId, refreshProgress])

  const editTask = useCallback(async (id, values) => {
    setIsSaving(true)
    setActionError('')
    try {
      await updateTask(id, values)
      setTasks((current) => current.map((task) => (task.id === id ? { ...task, ...values } : task)))
      await refreshProgress()
    } catch (error) {
      setActionError(getApiErrorMessage(error))
      throw error
    } finally {
      setIsSaving(false)
    }
  }, [refreshProgress])

  const changeTaskStatus = useCallback(async (task, status) => {
    setPendingStatusId(task.id)
    setActionError('')
    try {
      await updateTaskStatus(task.id, status)
      setTasks((current) => current.map((item) => (item.id === task.id ? { ...item, status } : item)))
      await refreshProgress()
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    } finally {
      setPendingStatusId(null)
    }
  }, [refreshProgress])

  const removeTask = useCallback(async (id) => {
    setActionError('')
    try {
      await deleteTask(id)
      setTasks((current) => current.filter((task) => task.id !== id))
      await refreshProgress()
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    }
  }, [refreshProgress])

  const loadMoreTasks = useCallback(async () => {
    setIsLoadingMore(true)
    setActionError('')
    try {
      const result = await getProjectTasks(projectId, { offset })
      setTasks((current) => [...current, ...result])
      setOffset((current) => current + result.length)
      setHasMore(result.length === PROJECT_TASK_PAGE_SIZE)
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    } finally {
      setIsLoadingMore(false)
    }
  }, [offset, projectId])

  return {
    project, tasks, progressInfo,
    loadState: resolvedProjectId === projectId ? loadState : 'loading',
    loadError, actionError, isSaving, pendingStatusId,
    isLoadingMore, hasMore, reload, saveProject, removeProject,
    createTask, editTask, changeTaskStatus, removeTask, loadMoreTasks,
    changeProjectStatus,
  }
}
