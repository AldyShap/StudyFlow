import { useCallback, useEffect, useState } from 'react'
import { getApiErrorMessage } from '../../lib/api/errors'
import { getProjectProgress } from '../projects/projectsApi'
import { getGraphNodeDetails } from './graphApi'

const DETAIL_CACHE_LIMIT = 80
const IN_FLIGHT_DETAILS = new Map()

function cacheResult(cache, key, value) {
  cache.delete(key)
  cache.set(key, value)
  if (cache.size > DETAIL_CACHE_LIMIT) cache.delete(cache.keys().next().value)
}

export function useGraphNodeDetails(nodeId, nodeType) {
  const [cache, setCache] = useState(() => new Map())
  const [request, setRequest] = useState({ nodeId: null, status: 'idle', details: null, projectProgress: null, error: '', progressError: '' })
  const [refreshNodeId, setRefreshNodeId] = useState(null)

  useEffect(() => {
    if (!nodeId || (cache.has(nodeId) && refreshNodeId !== nodeId)) return undefined
    const controller = new AbortController()
    let active = true
    let pending = IN_FLIGHT_DETAILS.get(nodeId)
    if (!pending) {
      const detailRequest = getGraphNodeDetails(nodeId, { signal: controller.signal })
      const progressRequest = nodeType === 'project'
        ? getProjectProgress(nodeId.slice(nodeId.indexOf(':') + 1), { signal: controller.signal })
        : Promise.resolve(null)
      pending = Promise.allSettled([detailRequest, progressRequest])
      IN_FLIGHT_DETAILS.set(nodeId, pending)
    }

    pending.then(([detailResult, progressResult]) => {
      if (!active || controller.signal.aborted) return
      const value = {
        details: detailResult.status === 'fulfilled' ? detailResult.value : null,
        projectProgress: progressResult.status === 'fulfilled' ? progressResult.value : null,
        error: detailResult.status === 'rejected' ? getApiErrorMessage(detailResult.reason) : '',
        progressError: progressResult.status === 'rejected' ? getApiErrorMessage(progressResult.reason) : '',
      }
      setCache((current) => {
        const next = new Map(current)
        cacheResult(next, nodeId, value)
        return next
      })
      setRequest({ nodeId, status: value.details ? 'ready' : 'error', ...value })
      setRefreshNodeId((current) => current === nodeId ? null : current)
    }).finally(() => {
      if (IN_FLIGHT_DETAILS.get(nodeId) === pending) IN_FLIGHT_DETAILS.delete(nodeId)
    })

    return () => {
      active = false
      // The shared request may be serving a subsequent selection of this node.
      // It is short-lived and its response is cached for later selections.
    }
  }, [nodeId, nodeType, refreshNodeId, cache])

  const cached = nodeId ? cache.get(nodeId) : null
  const retry = useCallback(() => {
    if (!nodeId) return
    setCache((current) => {
      const next = new Map(current)
      next.delete(nodeId)
      return next
    })
    setRefreshNodeId(nodeId)
  }, [nodeId])
  if (!nodeId) return { status: 'idle', details: null, projectProgress: null, error: '', progressError: '', retry }
  if (cached && refreshNodeId !== nodeId) return { status: cached.details ? 'ready' : 'error', ...cached, retry }
  if (request.nodeId === nodeId && refreshNodeId !== nodeId) return { ...request, retry }
  return { status: 'loading', details: null, projectProgress: null, error: '', progressError: '', retry }
}
