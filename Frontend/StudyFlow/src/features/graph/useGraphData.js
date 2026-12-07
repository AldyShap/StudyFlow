import { useCallback, useEffect, useState } from 'react'
import { getApiErrorMessage } from '../../lib/api/errors'
import { getGraphPage, GRAPH_PAGE_SIZE } from './graphApi'

export function useGraphData() {
  const [page, setPage] = useState(null)
  const [offset, setOffset] = useState(0)
  const [loadState, setLoadState] = useState('loading')
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [resolvedRequest, setResolvedRequest] = useState(null)
  const requestKey = `${offset}:${reloadKey}`

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    getGraphPage({ limit: GRAPH_PAGE_SIZE, offset, signal: controller.signal })
      .then((result) => {
        if (!active) return
        setPage(result)
        setLoadError('')
        setLoadState('ready')
        setResolvedRequest(requestKey)
      })
      .catch((error) => {
        if (!active || controller.signal.aborted) return
        setLoadError(getApiErrorMessage(error))
        setLoadState('error')
        setResolvedRequest(requestKey)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [offset, reloadKey, requestKey])

  const reload = useCallback(() => setReloadKey((value) => value + 1), [])
  const loadNext = useCallback(() => {
    if (page?.hasMore) setOffset((value) => value + page.nodes.length)
  }, [page])
  const loadPrevious = useCallback(() => setOffset((value) => Math.max(0, value - GRAPH_PAGE_SIZE)), [])

  return { page, offset, loadState: resolvedRequest === requestKey ? loadState : 'loading',
    loadError, reload, loadNext, loadPrevious }
}
