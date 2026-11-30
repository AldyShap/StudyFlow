import { useCallback, useEffect, useState } from 'react'
import { getApiErrorMessage } from '../../lib/api/errors'
import {
  createProject as createProjectRequest,
  deleteProject as deleteProjectRequest,
  getProjects,
  PROJECT_PAGE_SIZE,
  updateProject as updateProjectRequest,
  updateProjectStatus as updateProjectStatusRequest,
} from './projectsApi'

export function useProjects({ search = '', status = '', sortBy = 'created_at', sortOrder = 'desc' } = {}) {
  const [projects, setProjects] = useState([])
  const [loadState, setLoadState] = useState('loading')
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [loadedQueryKey, setLoadedQueryKey] = useState(null)
  const queryKey = JSON.stringify([search, status, sortBy, sortOrder])

  const matchesFilters = useCallback((project) => {
    const matchesStatus = !status || project.status === status
    const searchable = `${project.title ?? ''} ${project.description ?? ''}`.toLocaleLowerCase()
    return matchesStatus && searchable.includes(search.trim().toLocaleLowerCase())
  }, [search, status])

  const sortProjects = useCallback((items) => [...items].sort((left, right) => {
    const leftValue = sortBy === 'deadline' ? left.deadline : left.created_at
    const rightValue = sortBy === 'deadline' ? right.deadline : right.created_at
    if (!leftValue || !rightValue) {
      if (!leftValue && !rightValue) return Number(left.id) - Number(right.id)
      return leftValue ? -1 : 1
    }
    const comparison = String(leftValue).localeCompare(String(rightValue))
    return (sortOrder === 'asc' ? comparison : -comparison) || Number(left.id) - Number(right.id)
  }), [sortBy, sortOrder])

  useEffect(() => {
    let active = true
    getProjects({ search, status, sortBy, sortOrder })
      .then((result) => {
        if (!active) return
        setProjects(result)
        setOffset(result.length)
        setHasMore(result.length === PROJECT_PAGE_SIZE)
        setLoadState('ready')
        setLoadError('')
        setLoadedQueryKey(queryKey)
      })
      .catch((error) => {
        if (!active) return
        setLoadError(getApiErrorMessage(error))
        setLoadState('error')
        setLoadedQueryKey(queryKey)
      })
    return () => { active = false }
  }, [queryKey, reloadKey, search, sortBy, sortOrder, status])

  const reload = useCallback(() => {
    setLoadState('loading')
    setLoadError('')
    setReloadKey((key) => key + 1)
  }, [])

  const create = useCallback(async (values) => {
    setIsSaving(true)
    setActionError('')
    try {
      const result = await createProjectRequest(values)
      const project = result?.Project ?? result?.project
      if (project && matchesFilters(project)) {
        setProjects((current) => sortProjects([project, ...current]))
      }
      return project
    } catch (error) {
      setActionError(getApiErrorMessage(error))
      throw error
    } finally {
      setIsSaving(false)
    }
  }, [matchesFilters, sortProjects])

  const update = useCallback(async (id, values) => {
    setIsSaving(true)
    setActionError('')
    try {
      await updateProjectRequest(id, values)
      setProjects((current) => sortProjects(current.map((project) => (
        project.id === id ? { ...project, ...values } : project
      )).filter(matchesFilters)))
    } catch (error) {
      setActionError(getApiErrorMessage(error))
      throw error
    } finally {
      setIsSaving(false)
    }
  }, [matchesFilters, sortProjects])

  const changeStatus = useCallback(async (id, nextStatus) => {
    setActionError('')
    try {
      await updateProjectStatusRequest(id, nextStatus)
      setProjects((current) => current.map((project) => (
        project.id === id ? { ...project, status: nextStatus } : project
      )).filter(matchesFilters))
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    }
  }, [matchesFilters])

  const remove = useCallback(async (id) => {
    setActionError('')
    try {
      await deleteProjectRequest(id)
      setProjects((current) => current.filter((project) => project.id !== id))
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    }
  }, [])

  const loadMore = useCallback(async () => {
    setIsLoadingMore(true)
    setActionError('')
    try {
      const result = await getProjects({ offset, search, status, sortBy, sortOrder })
      setProjects((current) => [...current, ...result])
      setOffset((current) => current + result.length)
      setHasMore(result.length === PROJECT_PAGE_SIZE)
    } catch (error) {
      setActionError(getApiErrorMessage(error))
    } finally {
      setIsLoadingMore(false)
    }
  }, [offset, search, sortBy, sortOrder, status])

  return {
    projects, loadState: loadedQueryKey === queryKey ? loadState : 'loading',
    loadError, actionError, isSaving,
    isLoadingMore, hasMore, reload, create, update, remove, changeStatus, loadMore,
  }
}
