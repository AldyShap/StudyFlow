import { useCallback, useEffect, useState } from 'react'
import { getApiErrorMessage } from '../../lib/api/errors'
import {
  createTask as createTaskRequest,
  deleteTask as deleteTaskRequest,
  getTasks,
  PAGE_SIZE,
  updateTask as updateTaskRequest,
  updateTaskStatus as updateTaskStatusRequest,
} from './tasksApi'

export function useTasks() {
  const [tasks, setTasks] = useState([])
  const [loadState, setLoadState] = useState('loading')
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [pendingStatusId, setPendingStatusId] = useState(null)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true

    getTasks({ limit: PAGE_SIZE, offset: 0 })
      .then((result) => {
        if (!active) return
        setTasks(result.tasks)
        setOffset(result.tasks.length)
        setHasMore(result.tasks.length === result.limit)
        setLoadState('ready')
        setLoadError('')
      })
      .catch((error) => {
        if (!active) return
        setLoadError(getApiErrorMessage(error))
        setLoadState('error')
      })

    return () => {
      active = false
    }
  }, [reloadKey])

  const reload = useCallback(() => {
    setLoadState('loading')
    setLoadError('')
    setReloadKey((key) => key + 1)
  }, [])

  const create = useCallback(async (task) => {
    setIsSaving(true)
    setActionError('')
    try {
      const result = await createTaskRequest(task)
      if (result?.task) setTasks((current) => [result.task, ...current])
      return result?.task
    } catch (error) {
      setActionError(getApiErrorMessage(error))
      throw error
    } finally {
      setIsSaving(false)
    }
  }, [])

  const update = useCallback(async (id, task) => {
    setIsSaving(true)
    setActionError('')
    try {
      await updateTaskRequest(id, task)
      setTasks((current) => current.map((item) => (
        item.id === id ? { ...item, ...task } : item
      )))
    } catch (error) {
      setActionError(getApiErrorMessage(error))
      throw error
    } finally {
      setIsSaving(false)
    }
  }, [])

  const changeStatus = useCallback(async (task, status) => {
    setPendingStatusId(task.id)
    setActionError('')
    try {
      await updateTaskStatusRequest(task.id, status)
      setTasks((current) => current.map((item) => (
        item.id === task.id ? { ...item, status } : item
      )))
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    } finally {
      setPendingStatusId(null)
    }
  }, [])

  const remove = useCallback(async (id) => {
    setActionError('')
    try {
      await deleteTaskRequest(id)
      setTasks((current) => current.filter((task) => task.id !== id))
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    }
  }, [])

  const loadMore = useCallback(async () => {
    setIsLoadingMore(true)
    setActionError('')
    try {
      const result = await getTasks({ limit: PAGE_SIZE, offset })
      setTasks((current) => [...current, ...result.tasks])
      setOffset((current) => current + result.tasks.length)
      setHasMore(result.tasks.length === result.limit)
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    } finally {
      setIsLoadingMore(false)
    }
  }, [offset])

  return {
    tasks,
    loadState,
    loadError,
    actionError,
    isSaving,
    pendingStatusId,
    isLoadingMore,
    hasMore,
    reload,
    create,
    update,
    changeStatus,
    remove,
    loadMore,
  }
}
