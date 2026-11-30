import { useCallback, useEffect, useMemo, useState } from 'react'
import { getApiErrorMessage } from '../../lib/api/errors'
import {
  createMonthGoal, deleteMonthGoal, getMonthGoals, MONTH_GOAL_PAGE_SIZE,
  updateMonthGoal, updateMonthGoalProgress, updateMonthGoalStatus,
} from './monthGoalsApi'

export function useMonthGoals({ monthPeriod, status = '', category = '', search = '', sortBy = 'created_at', sortOrder = 'desc' } = {}) {
  const [goals, setGoals] = useState([])
  const [loadState, setLoadState] = useState('loading')
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const query = useMemo(() => ({ monthPeriod, status, category, search, sortBy, sortOrder }), [monthPeriod, status, category, search, sortBy, sortOrder])
  const queryKey = JSON.stringify(query)
  const [loadedQueryKey, setLoadedQueryKey] = useState(null)

  useEffect(() => {
    let active = true
    getMonthGoals(query).then((items) => {
      if (!active) return
      setGoals(items); setOffset(items.length); setHasMore(items.length === MONTH_GOAL_PAGE_SIZE)
      setLoadState('ready'); setLoadError(''); setLoadedQueryKey(queryKey)
    }).catch((error) => {
      if (!active) return
      setLoadError(getApiErrorMessage(error)); setLoadState('error'); setLoadedQueryKey(queryKey)
    })
    return () => { active = false }
  }, [query, queryKey, reloadKey])

  const reload = useCallback(() => { setLoadError(''); setLoadState('loading'); setReloadKey((key) => key + 1) }, [])
  const perform = useCallback(async (action) => {
    setActionError(''); setIsSaving(true)
    try { return await action() } catch (error) { setActionError(getApiErrorMessage(error)); throw error } finally { setIsSaving(false) }
  }, [])
  const create = useCallback((values) => perform(async () => {
    const result = await createMonthGoal(values)
    reload()
    return result.goal ?? result.task
  }), [perform, reload])
  const update = useCallback((id, values) => perform(async () => {
    await updateMonthGoal(id, values); reload()
  }), [perform, reload])
  const changeStatus = useCallback(async (id, nextStatus) => {
    try { await perform(async () => { await updateMonthGoalStatus(id, nextStatus); reload() }) } catch { /* Error is shown above the list. */ }
  }, [perform, reload])
  const changeProgress = useCallback(async (id, progress) => {
    try { await perform(async () => { await updateMonthGoalProgress(id, progress); reload() }) } catch { /* Error is shown above the list. */ }
  }, [perform, reload])
  const remove = useCallback(async (id) => {
    try { await perform(async () => { await deleteMonthGoal(id); setGoals((current) => current.filter((goal) => goal.id !== id)) }) } catch { /* Error is shown above the list. */ }
  }, [perform])
  const loadMore = useCallback(async () => {
    setIsLoadingMore(true); setActionError('')
    try {
      const items = await getMonthGoals({ ...query, offset })
      setGoals((current) => [...current, ...items]); setOffset((current) => current + items.length)
      setHasMore(items.length === MONTH_GOAL_PAGE_SIZE)
    } catch (error) { setActionError(getApiErrorMessage(error)) } finally { setIsLoadingMore(false) }
  }, [query, offset])

  return {
    goals, loadState: loadedQueryKey === queryKey ? loadState : 'loading', loadError,
    actionError, isSaving, isLoadingMore, hasMore, reload, create, update,
    changeStatus, changeProgress, remove, loadMore,
  }
}
