import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getApiErrorMessage } from '../../lib/api/errors'
import {
  getGraphEdgesPage,
  getGraphPage,
  GRAPH_EDGE_PAGE_SIZE,
  GRAPH_PAGE_SIZE,
} from './graphApi'

const MAX_EDGE_PAGES_PER_NODE_PAGE = 1000

function emptyGraph() {
  return { nodes: new Map(), edges: new Map() }
}

function mergeIntoGraph(graph, incomingNodes = [], incomingEdges = []) {
  let nodes = graph.nodes
  let edges = graph.edges
  for (const node of incomingNodes) {
    if (node?.id && !nodes.has(node.id)) {
      if (nodes === graph.nodes) nodes = new Map(graph.nodes)
      nodes.set(node.id, node)
    }
  }
  for (const edge of incomingEdges) {
    if (edge?.id && edge.source && edge.target && !edges.has(String(edge.id))) {
      if (edges === graph.edges) edges = new Map(graph.edges)
      edges.set(String(edge.id), { ...edge, id: String(edge.id) })
    }
  }
  return nodes === graph.nodes && edges === graph.edges ? graph : { nodes, edges }
}

function deriveRenderableEdges(graph) {
  const nodeIds = new Set(graph.nodes.keys())
  return [...graph.edges.values()].filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
}

function keepPreviousArrayWhenEqual(previous, next) {
  return previous.length === next.length && previous.every((value, index) => value === next[index])
    ? previous
    : next
}

function normalizeError(error) {
  if (error instanceof Error && error.message) return error.message
  return getApiErrorMessage(error)
}

export function useGraphData() {
  const [canonicalGraph, setCanonicalGraph] = useState(emptyGraph)
  const canonicalGraphRef = useRef(canonicalGraph)
  const [renderEdges, setRenderEdges] = useState([])
  const renderEdgesRef = useRef(renderEdges)
  const [pagesByOffset, setPagesByOffset] = useState(new Map())
  const pagesRef = useRef(pagesByOffset)
  const [offset, setOffset] = useState(0)
  const [retryKey, setRetryKey] = useState(0)
  const activeControllerRef = useRef(null)

  const updatePage = useCallback((pageOffset, updater) => {
    const nextPages = new Map(pagesRef.current)
    const current = nextPages.get(pageOffset) ?? {
      data: null,
      nodeStatus: 'idle',
      nodeError: '',
      edgeStatus: 'idle',
      edgeError: '',
      edgePagesLoaded: 0,
    }
    nextPages.set(pageOffset, typeof updater === 'function' ? updater(current) : { ...current, ...updater })
    pagesRef.current = nextPages
    setPagesByOffset(nextPages)
  }, [])

  const mergeGraph = useCallback((nodes, edges) => {
    const nextGraph = mergeIntoGraph(canonicalGraphRef.current, nodes, edges)
    if (nextGraph !== canonicalGraphRef.current) {
      const nextRenderableEdges = keepPreviousArrayWhenEqual(
        renderEdgesRef.current,
        deriveRenderableEdges(nextGraph),
      )
      renderEdgesRef.current = nextRenderableEdges
      canonicalGraphRef.current = nextGraph
      setCanonicalGraph(nextGraph)
      setRenderEdges(nextRenderableEdges)
    }
  }, [])

  const reload = useCallback(() => {
    activeControllerRef.current?.abort()
    activeControllerRef.current = null
    const nextGraph = emptyGraph()
    canonicalGraphRef.current = nextGraph
    setCanonicalGraph(nextGraph)
    renderEdgesRef.current = []
    setRenderEdges(renderEdgesRef.current)
    const nextPages = new Map()
    pagesRef.current = nextPages
    setPagesByOffset(nextPages)
    setOffset(0)
    setRetryKey((value) => value + 1)
  }, [])

  const retry = useCallback(() => setRetryKey((value) => value + 1), [])

  useEffect(() => {
    const existingPage = pagesRef.current.get(offset)
    if (existingPage?.data && existingPage.edgeStatus === 'ready') return undefined

    const controller = new AbortController()
    activeControllerRef.current?.abort()
    activeControllerRef.current = controller
    let active = true
    const isCurrent = () => active && !controller.signal.aborted

    if (!existingPage?.data) {
      updatePage(offset, { nodeStatus: 'loading', nodeError: '', edgeStatus: 'idle', edgeError: '' })
    } else {
      updatePage(offset, { edgeStatus: 'loading', edgeError: '', nodeError: '' })
    }

    async function loadPageAndEdges() {
      let pageData = existingPage?.data ?? null
      try {
        if (!pageData) {
          pageData = await getGraphPage({ limit: GRAPH_PAGE_SIZE, offset, signal: controller.signal })
          if (!isCurrent()) return
          mergeGraph(pageData.nodes, pageData.edges)
          updatePage(offset, {
            data: pageData,
            nodeStatus: 'ready',
            nodeError: '',
            edgeStatus: 'loading',
            edgeError: '',
            edgePagesLoaded: 0,
          })
        } else {
          // A retry after an edge error reuses the node response and merges its
          // local edges idempotently before restarting edge pagination.
          mergeGraph(pageData.nodes, pageData.edges)
        }

        if (pageData.nodes.length) {
          const pageNodeIds = [...new Set(pageData.nodes.map((node) => node.id))]
          let cursor = null
          const seenCursors = new Set()
          let edgePageCount = 0
          while (true) {
            if (edgePageCount >= MAX_EDGE_PAGES_PER_NODE_PAGE) {
              throw new Error('Превышено допустимое число страниц связей для этой страницы графа.')
            }
            const edgePage = await getGraphEdgesPage({
              nodeIds: pageNodeIds,
              limit: GRAPH_EDGE_PAGE_SIZE,
              cursor,
              signal: controller.signal,
            })
            if (!isCurrent()) return
            edgePageCount += 1
            mergeGraph([], edgePage.edges)
            updatePage(offset, { edgePagesLoaded: edgePageCount })

            if (!edgePage.hasMore) break
            if (!edgePage.nextCursor || seenCursors.has(edgePage.nextCursor)) {
              throw new Error('Сервер вернул повторяющийся или пустой курсор связей. Повторите загрузку.')
            }
            seenCursors.add(edgePage.nextCursor)
            cursor = edgePage.nextCursor
          }
        }

        if (!isCurrent()) return
        updatePage(offset, { nodeStatus: 'ready', edgeStatus: 'ready', nodeError: '', edgeError: '' })
      } catch (error) {
        if (!isCurrent()) return
        const message = normalizeError(error)
        if (pageData) {
          updatePage(offset, { nodeStatus: 'ready', edgeStatus: 'error', edgeError: message })
        } else {
          updatePage(offset, { nodeStatus: 'error', nodeError: message })
        }
      }
    }

    loadPageAndEdges()
    return () => {
      active = false
      controller.abort()
      if (activeControllerRef.current === controller) activeControllerRef.current = null
    }
  }, [offset, retryKey, updatePage, mergeGraph])

  const currentPage = pagesByOffset.get(offset) ?? null
  const nodes = useMemo(() => [...canonicalGraph.nodes.values()], [canonicalGraph.nodes])
  const edges = useMemo(() => [...canonicalGraph.edges.values()], [canonicalGraph.edges])
  const loadState = nodes.length > 0 ? 'ready'
    : currentPage?.nodeStatus === 'error' ? 'error'
      : currentPage?.nodeStatus === 'ready' ? 'ready' : 'loading'
  const loadError = currentPage?.nodeError ?? ''
  const knownPage = [...pagesByOffset.values()].find((entry) => entry.data)?.data
  const loadNext = useCallback(() => {
    if (currentPage?.data?.hasMore && currentPage.edgeStatus === 'ready') {
      setOffset(offset + currentPage.data.nodes.length)
    }
  }, [currentPage, offset])
  const loadPrevious = useCallback(() => {
    const previousOffsets = [...pagesRef.current.keys()].filter((pageOffset) => pageOffset < offset)
    if (previousOffsets.length) setOffset(Math.max(...previousOffsets))
    else if (offset > 0) setOffset(Math.max(0, offset - GRAPH_PAGE_SIZE))
  }, [offset])

  return {
    canonicalGraph,
    nodes,
    edges,
    renderEdges,
    page: currentPage?.data ?? null,
    currentPageState: currentPage,
    totalNodes: currentPage?.data?.totalNodes ?? knownPage?.totalNodes ?? 0,
    offset,
    loadState,
    loadError,
    reload,
    retry,
    loadNext,
    loadPrevious,
  }
}
