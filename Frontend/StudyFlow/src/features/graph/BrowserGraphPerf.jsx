import { Profiler, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import GraphCanvas from './GraphCanvas'
import GraphInspector from './GraphInspector'
import { filterGraphEdges, filterGraphNodes } from './graphFilters'
import { searchGraphNodes } from './graphSearch'
import { EDGE_STYLES, NODE_STYLES } from './graphStyles'
import './graph.css'
import './graphPerf.css'

const SIZES = [100, 500, 1000, 2000]
const REQUIRED_SIZES = [100, 500, 1000]
const NODE_TYPES = ['note', 'task', 'project', 'goal']
const EDGE_TYPES = Object.keys(EDGE_STYLES)
const RUNS_PER_SIZE = 3
const NOOP = () => {}

function makeDataset(size) {
  const nodes = Array.from({ length: size }, (_, index) => {
    const bucket = index % 100
    const type = bucket < 45 ? 'note' : bucket < 80 ? 'task' : bucket < 92 ? 'project' : 'goal'
    return { id: `${type}:${index + 1}`, type, title: `${type} synthetic topic ${index + 1}` }
  })
  const projectNodes = nodes.filter((node) => node.type === 'project')
  const edges = []
  let edgeNumber = 1
  const addEdge = (source, target, type, directed = true) => {
    edges.push({ id: `synthetic:${edgeNumber++}`, source, target, type, directed })
  }

  // Most nodes form a local ring with a smaller number of long-range links.
  for (let index = 0; index < Math.floor(size * 0.94); index += 1) {
    addEdge(nodes[index].id, nodes[(index + 1) % Math.floor(size * 0.94)].id,
      index % 3 ? 'references' : 'related_to', index % 3 !== 1)
    if (index % 2 === 0) addEdge(nodes[index].id, nodes[(index + 17) % Math.floor(size * 0.94)].id,
      index % 4 === 0 ? 'depends_on' : 'blocks')
  }

  // Realistic Task → Project ownership edges; remaining nodes are deliberately isolated.
  let projectCursor = 0
  for (const task of nodes.filter((node) => node.type === 'task')) {
    if (projectNodes.length) {
      addEdge(task.id, projectNodes[projectCursor % projectNodes.length].id, 'belongs_to')
      projectCursor += 1
    }
  }
  for (let index = 0; index < Math.ceil(size * 0.02); index += 1) {
    addEdge(nodes[index].id, `note:missing-${index + 1}`, 'references', false)
  }

  return { nodes, edges }
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

function percentile(values, fraction) {
  if (!values.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)]
}

function summarize(values) {
  if (!values.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  return {
    median: Number(sorted[Math.floor(sorted.length / 2)].toFixed(1)),
    p95: Number(percentile(sorted, 0.95).toFixed(1)),
  }
}

function summarizeCanvasDraws(metrics, phase) {
  const sample = metrics?.phases?.[phase]
  if (!sample?.durationsMs?.length) return null
  const intervals = sample.timestamps.slice(1).map((time, index) => time - sample.timestamps[index])
  const duration = summarize(sample.durationsMs)
  const frameInterval = summarize(intervals)
  const spanMs = sample.timestamps.at(-1) - sample.timestamps[0]
  return {
    drawCount: sample.durationsMs.length,
    drawDurationP50Ms: duration?.median ?? null,
    drawDurationP95Ms: duration?.p95 ?? null,
    frameIntervalP50Ms: frameInterval?.median ?? null,
    frameIntervalP95Ms: frameInterval?.p95 ?? null,
    drawFps: spanMs > 0 ? Number(((sample.timestamps.length - 1) * 1000 / spanMs).toFixed(1)) : null,
  }
}

function summarizeHitTests(metrics) {
  if (!metrics?.durationsMs?.length) return null
  return {
    samples: metrics.durationsMs.length,
    latencyP50Ms: summarize(metrics.durationsMs)?.median ?? null,
    latencyP95Ms: summarize(metrics.durationsMs)?.p95 ?? null,
    checkedNodesP50: summarize(metrics.checkedNodes)?.median ?? null,
    checkedNodesP95: summarize(metrics.checkedNodes)?.p95 ?? null,
  }
}

function aggregateRuns(results) {
  return ['svg', 'canvas'].flatMap((renderer) => SIZES.map((size) => {
    const runs = results.filter((result) => result.nodes === size && result.renderer === renderer)
    const measureField = (field) => summarize(runs
      .map((result) => result[field])
      .filter((value) => typeof value === 'number' && Number.isFinite(value)))
    const interactions = runs[0]?.interactionsMs.map((interaction) => {
      const samples = runs.map((run) => run.interactionsMs.find((item) => item.name === interaction.name)).filter(Boolean)
      return {
        name: interaction.name,
        medianMs: summarize(samples.map((item) => item.median))?.median ?? null,
        p95Ms: summarize(samples.map((item) => item.p95))?.p95 ?? null,
      }
    }) ?? []
    return {
      size,
      renderer,
      repeats: runs.length,
      stabilizationTimeouts: runs.filter((result) => result.stabilizationTimedOut).length,
      initialRender: measureField('initialRenderMs'),
      stabilization: measureField('stabilizationMs'),
      fps: measureField('averageFpsWhileWaitingForStability'),
      frameP95: measureField('frameDurationP95Ms'),
      drawDurationP50: measureField('canvasDrawDurationP50Ms'),
      drawDurationP95: measureField('canvasDrawDurationP95Ms'),
      hitLatencyP50: measureField('hitTestLatencyP50Ms'),
      hitLatencyP95: measureField('hitTestLatencyP95Ms'),
      hitCheckedP95: measureField('hitTestCheckedNodesP95'),
      svgElements: measureField('svgElements'),
      renderedEdges: measureField('renderedEdges'),
      canvasNodes: measureField('canvasRenderedNodes'),
      longTaskCount: measureField('longTaskCount'),
      longestTask: measureField('longestTaskMs'),
      heapDelta: measureField('heapDeltaBytes'),
      forces: Object.fromEntries(['link', 'charge', 'collide', 'center'].map((name) => {
        const samples = runs.flatMap((run) => run.forceTimings?.[name] ?? [])
        return [name, samples.length ? {
          calls: samples.length,
          averageMsPerTick: Number((samples.reduce((total, sample) => total + sample, 0) / samples.length).toFixed(3)),
          p95MsPerTick: Number(percentile(samples, 0.95).toFixed(3)),
        } : null]
      })),
      tickTiming: {
        count: runs.reduce((total, run) => total + (run.d3TickTiming?.count ?? 0), 0),
        medianMs: summarize(runs.map((run) => run.d3TickTiming?.medianMs).filter(Number.isFinite))?.median ?? null,
        p95Ms: summarize(runs.map((run) => run.d3TickTiming?.p95Ms).filter(Number.isFinite))?.p95 ?? null,
        maxMs: runs.length ? Math.max(...runs.map((run) => run.d3TickTiming?.maxMs ?? 0)) : null,
      },
      filterPerformance: Object.fromEntries(['node filter', 'relationship filter', 'combined filters'].map((name) => {
        const operations = runs.map((run) => run.filterPerformance?.[name]).filter(Boolean)
        const collect = (field, measure = 'median') => summarize(operations
          .map((operation) => operation[field]?.[measure])
          .filter(Number.isFinite))
        return [name, {
          latencyP50Ms: collect('latencyMs', 'median')?.median ?? null,
          latencyP95Ms: collect('latencyMs', 'p95')?.p95 ?? null,
          reactP50Ms: collect('reactRenderMs', 'median')?.median ?? null,
          reactP95Ms: collect('reactRenderMs', 'p95')?.p95 ?? null,
          visibleNodes: collect('visibleNodes')?.median ?? null,
          visibleEdges: collect('visibleEdges')?.median ?? null,
          accessibleDomNodes: collect('accessibleDomNodes')?.median ?? null,
          processedNodes: operations[0]?.processedNodes ?? null,
          processedEdges: operations[0]?.processedEdges ?? null,
          longTasksP95: collect('longTasks', 'p95')?.p95 ?? null,
        }]
      })),
      interactions,
    }
  })).filter((row) => row.repeats > 0)
}

function svgCounts() {
  const svg = document.querySelector('.graph-canvas-svg')
  return {
    total: svg?.querySelectorAll('*').length ?? 0,
    nodes: svg?.querySelectorAll('.graph-node').length ?? 0,
    edges: svg?.querySelectorAll('.graph-edges line').length ?? 0,
    canvas: document.querySelectorAll('.graph-canvas-layer').length,
    canvasNodes: Number(document.querySelector('.graph-canvas-layer')?.dataset.renderedNodes ?? 0),
    canvasEdges: Number(document.querySelector('.graph-canvas-layer')?.dataset.renderedEdges ?? 0),
    accessibleOptionElements: document.querySelectorAll('.graph-canvas-accessible [role="option"]').length,
  }
}

function currentHeap() {
  return typeof performance.memory?.usedJSHeapSize === 'number'
    ? performance.memory.usedJSHeapSize
    : null
}

function useLongTaskObserver() {
  const observerRef = useRef(null)
  const longTasksRef = useRef([])
  useEffect(() => {
    if (typeof PerformanceObserver === 'undefined'
      || !PerformanceObserver.supportedEntryTypes?.includes('longtask')) return undefined
    const observer = new PerformanceObserver((list) => {
      longTasksRef.current.push(...list.getEntries().map((entry) => entry.duration))
    })
    observerRef.current = observer
    observer.observe({ type: 'longtask', buffered: true })
    return () => {
      observer.disconnect()
      observerRef.current = null
    }
  }, [])
  return longTasksRef
}

export default function BrowserGraphPerf() {
  const canvasRef = useRef(null)
  const startedAtRef = useRef(0)
  const [size, setSize] = useState(100)
  const [renderer, setRenderer] = useState('svg')
  const [include2000, setInclude2000] = useState(false)
  const [disableCulling, setDisableCulling] = useState(false)
  const [selectedSizeOnly, setSelectedSizeOnly] = useState(false)
  const [mounted, setMounted] = useState(true)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [nodeEnabled, setNodeEnabled] = useState(() => new Set(NODE_TYPES))
  const [edgeEnabled, setEdgeEnabled] = useState(() => new Set(EDGE_TYPES))
  const [profileState, setProfileState] = useState('Готов к запуску')
  const [results, setResults] = useState([])
  const [lifecycleAudit, setLifecycleAudit] = useState(null)
  const graph = useMemo(() => makeDataset(size), [size])
  const nodeIds = useMemo(() => new Set(graph.nodes.map((node) => node.id)), [graph.nodes])
  const renderableEdges = useMemo(() => graph.edges.filter(
    (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
  ), [graph.edges, nodeIds])
  const visibleNodes = useMemo(() => filterGraphNodes(graph.nodes, nodeEnabled), [graph.nodes, nodeEnabled])
  const visibleEdges = useMemo(() => filterGraphEdges(renderableEdges, visibleNodes, edgeEnabled),
    [renderableEdges, visibleNodes, edgeEnabled])
  const visible = useMemo(() => ({ nodes: visibleNodes, edges: visibleEdges }), [visibleNodes, visibleEdges])
  const visibleGraphRef = useRef(visible)
  useEffect(() => { visibleGraphRef.current = visible }, [visible])
  const resultsForQuery = useMemo(() => searchGraphNodes(graph.nodes, query, nodeEnabled), [graph.nodes, query, nodeEnabled])
  const longTasksRef = useLongTaskObserver()
  const reactProfileRef = useRef({ commits: 0, renderTimeMs: 0 })
  const aggregateResults = useMemo(() => aggregateRuns(results), [results])
  const handleZoomChange = useCallback(() => {}, [])
  const handleSelectNode = useCallback((node) => setSelectedId(node?.id ?? null), [])
  const recordGraphRender = useCallback((_id, _phase, actualDuration) => {
    reactProfileRef.current.commits += 1
    reactProfileRef.current.renderTimeMs += actualDuration
  }, [])

  async function runLifecycleAudit() {
    setProfileState('Lifecycle audit: подготовка')
    setLifecycleAudit(null)
    setMounted(false)
    await nextFrame()
    await nextFrame()
    setSize(2000)
    setRenderer('canvas')
    setQuery('')
    setSelectedId(null)
    setNodeEnabled(new Set(NODE_TYPES))
    setEdgeEnabled(new Set(EDGE_TYPES))
    await nextFrame()
    await nextFrame()

    const heapBeforeCyclesBytes = currentHeap()
    const gcAvailable = typeof window.gc === 'function'
    const cycles = []
    for (let index = 0; index < 6; index += 1) {
      const mountRenderer = index % 2 === 0 ? 'canvas' : 'svg'
      setProfileState(`Lifecycle audit: цикл ${index + 1}/6`)
      setRenderer(mountRenderer)
      setMounted(true)
      await nextFrame()
      await nextFrame()
      const mounted = svgCounts()

      const switchedRenderer = mountRenderer === 'canvas' ? 'svg' : 'canvas'
      setRenderer(switchedRenderer)
      await nextFrame()
      await nextFrame()
      const switched = svgCounts()

      setMounted(false)
      await nextFrame()
      await nextFrame()
      const unmounted = svgCounts()
      cycles.push({
        cycle: index + 1,
        mountRenderer,
        switchedRenderer,
        mounted: { svgElements: mounted.total, canvases: mounted.canvas, canvasNodes: mounted.canvasNodes,
          accessibleOptions: mounted.accessibleOptionElements },
        switched: { svgElements: switched.total, canvases: switched.canvas, accessibleOptions: switched.accessibleOptionElements },
        unmounted: { svgElements: unmounted.total, canvases: unmounted.canvas,
          accessibleOptions: unmounted.accessibleOptionElements },
      })
    }

    const heapAfterCyclesBytes = currentHeap()
    if (gcAvailable) window.gc()
    await nextFrame()
    await nextFrame()
    const heapAfterGcBytes = gcAvailable ? currentHeap() : null
    const audit = {
      graphNodes: 2000,
      cycleCount: cycles.length,
      heapBeforeCyclesBytes,
      heapAfterCyclesBytes,
      forcedGcAvailable: gcAvailable,
      heapAfterGcBytes,
      allUnmountsDomClean: cycles.every((cycle) => cycle.unmounted.svgElements === 0
        && cycle.unmounted.canvases === 0 && cycle.unmounted.accessibleOptions === 0),
      allMountsHaveExpectedSurfaces: cycles.every((cycle) => cycle.mounted.svgElements > 0
        && cycle.mounted.canvases === 1 && cycle.switched.canvases === 1),
      cycles,
    }
    setLifecycleAudit(audit)
    setMounted(true)
    setRenderer('canvas')
    setProfileState(`Lifecycle audit complete: ${audit.cycles.length}/6 циклов; DOM cleanup ${audit.allUnmountsDomClean ? 'OK' : 'check'}; forced GC ${gcAvailable ? 'available' : 'unavailable'}`)
  }

  const measureAction = useCallback(async (action) => {
    const started = performance.now()
    action()
    await nextFrame()
    await nextFrame()
    return performance.now() - started
  }, [])

  async function waitForFirstPaint(rendererToRun, maxWaitMs = 15000) {
    while (performance.now() - startedAtRef.current < maxWaitMs) {
      await nextFrame()
      if ((rendererToRun === 'svg' && document.querySelectorAll('.graph-node').length > 0)
        || (rendererToRun === 'canvas' && Number(document.querySelector('.graph-canvas-layer')?.dataset.renderedFrame) > 0)) {
        return performance.now() - startedAtRef.current
      }
    }
    throw new Error(`No graph nodes rendered within ${maxWaitMs} ms`)
  }

  async function waitForStability(rendererToRun, maxWaitMs = 20000) {
    const started = performance.now()
    let previous = ''
    let stableFrames = 0
    const intervals = []
    let lastFrame = performance.now()
    while (performance.now() - started < maxWaitMs) {
      await nextFrame()
      const now = performance.now()
      intervals.push(now - lastFrame)
      lastFrame = now
      const renderedNodes = document.querySelectorAll('.graph-node')
      const stride = Math.max(1, Math.floor(renderedNodes.length / 80))
      const positions = []
      for (let index = 0; index < renderedNodes.length; index += stride) {
        positions.push(renderedNodes[index].getAttribute('transform'))
      }
      const snapshot = rendererToRun === 'canvas'
        ? document.querySelector('.graph-canvas-layer')?.dataset.renderedFrame ?? ''
        : positions.join('|')
      if (snapshot && snapshot === previous) stableFrames += 1
      else stableFrames = 0
      previous = snapshot
      if (stableFrames >= 8) return { elapsed: now - started, intervals }
    }
    return { elapsed: null, intervals }
  }

  async function runOne(sizeToRun, rendererToRun) {
    const graphForRun = makeDataset(sizeToRun)
    const visibleRunNodes = filterGraphNodes(graphForRun.nodes, new Set(NODE_TYPES))
    const visibleForRun = {
      nodes: visibleRunNodes,
      edges: filterGraphEdges(graphForRun.edges, visibleRunNodes, new Set(EDGE_TYPES)),
    }
    setProfileState(`Подготовка ${sizeToRun} узлов`)
    setMounted(false)
    await nextFrame()
    await nextFrame()
    setSize(sizeToRun)
    setRenderer(rendererToRun)
    setQuery('')
    setSelectedId(null)
    setNodeEnabled(new Set(NODE_TYPES))
    setEdgeEnabled(new Set(EDGE_TYPES))
    const longTaskStart = longTasksRef.current.length
    const renderCountStart = reactProfileRef.current.commits
    const renderTimeStart = reactProfileRef.current.renderTimeMs
    startedAtRef.current = performance.now()
    window.__GRAPH_FORCE_TIMINGS__ = {}
    window.__GRAPH_TICK_METRICS__ = { activeStartedAt: null, durationsMs: [] }
    window.__GRAPH_FORCE_PROFILING__ = true
    window.__GRAPH_DISABLE_CULLING__ = disableCulling
    window.__GRAPH_DRAW_METRICS__ = { currentPhase: 'initial', phases: {} }
    window.__GRAPH_HIT_TEST_METRICS__ = { durationsMs: [], checkedNodes: [] }
    setMounted(true)
    await nextFrame()
    const firstNodeMs = await waitForFirstPaint(rendererToRun)
    const initialCanvasDraw = summarizeCanvasDraws(window.__GRAPH_DRAW_METRICS__, 'initial')
    const renderCountAtFirstPaint = reactProfileRef.current.commits
    const renderTimeAtFirstPaint = reactProfileRef.current.renderTimeMs
    window.__GRAPH_DRAW_METRICS__.currentPhase = 'stabilization'
    const stabilization = await waitForStability(rendererToRun)
    const renderCountAtStability = reactProfileRef.current.commits
    const renderTimeAtStability = reactProfileRef.current.renderTimeMs
    const svgCountsAfterStabilization = svgCounts()
    const canvasDraw = summarizeCanvasDraws(window.__GRAPH_DRAW_METRICS__, 'stabilization')
    window.__GRAPH_DRAW_METRICS__.currentPhase = 'interactions'
    const heapBeforeInteractions = currentHeap()
    const actionTimes = []
    const run = async (name, action) => {
      const samples = []
      const filterSamples = []
      for (let index = 0; index < 5; index += 1) {
        const commitsBefore = reactProfileRef.current.commits
        const renderMsBefore = reactProfileRef.current.renderTimeMs
        const longTasksBefore = longTasksRef.current.length
        const latencyMs = await measureAction(() => action(index))
        samples.push(latencyMs)
        if (name === 'node filter' || name === 'relationship filter' || name === 'combined filters') {
          const isCanvas = rendererToRun === 'canvas'
          filterSamples.push({
            latencyMs,
            commits: reactProfileRef.current.commits - commitsBefore,
            reactRenderMs: reactProfileRef.current.renderTimeMs - renderMsBefore,
            visibleNodes: isCanvas ? visibleGraphRef.current.nodes.length : document.querySelectorAll('.graph-node').length,
            visibleEdges: visibleGraphRef.current.edges.length,
            accessibleDomNodes: document.querySelectorAll('.graph-canvas-accessible [role="option"]').length,
            inputNodes: graphForRun.nodes.length,
            inputEdges: renderableEdges.length,
            longTasks: longTasksRef.current.length - longTasksBefore,
          })
        }
      }
      actionTimes.push({ name, ...summarize(samples), ...(filterSamples.length && { filterSamples }) })
    }

    const svg = document.querySelector('.graph-canvas-svg')
    let hitTesting = null
    if (rendererToRun === 'canvas' && svg) {
      const bounds = svg.getBoundingClientRect()
      for (let index = 0; index < 120; index += 1) {
        const horizontal = ((index * 0.61803398875) % 0.94) + 0.03
        const vertical = ((index * 0.41421356237) % 0.94) + 0.03
        svg.dispatchEvent(new PointerEvent('pointermove', {
          bubbles: true, pointerId: 1,
          clientX: bounds.left + bounds.width * horizontal,
          clientY: bounds.top + bounds.height * vertical,
        }))
      }
      hitTesting = summarizeHitTests(window.__GRAPH_HIT_TEST_METRICS__)
    }

    await run('zoom in', () => canvasRef.current?.zoomBy(1.2))
    await run('zoom out', () => canvasRef.current?.zoomBy(1 / 1.2))
    await run('fit', () => canvasRef.current?.fitToView(visibleForRun.nodes))
    await run('center', () => canvasRef.current?.centerView(visibleForRun.nodes))
    await run('search', () => setQuery((current) => current ? '' : 'synthetic topic 1'))
    await run('keyboard navigation', () => {
      const nodeList = document.querySelector('.graph-canvas-accessible[role="listbox"]')
      nodeList?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    const resetFilters = async () => {
      setNodeEnabled(new Set(NODE_TYPES))
      setEdgeEnabled(new Set(EDGE_TYPES))
      await nextFrame()
      await nextFrame()
    }
    await resetFilters()
    await run('node filter', (index) => setNodeEnabled(new Set(index % 2 === 0
      ? NODE_TYPES.filter((type) => type !== 'note') : NODE_TYPES)))
    await resetFilters()
    await run('relationship filter', (index) => setEdgeEnabled(new Set(index % 2 === 0
      ? EDGE_TYPES.filter((type) => type !== 'references') : EDGE_TYPES)))
    await resetFilters()
    await run('combined filters', (index) => {
      setNodeEnabled(new Set(index % 2 === 0 ? NODE_TYPES.filter((type) => type !== 'note') : NODE_TYPES))
      setEdgeEnabled(new Set(index % 2 === 0 ? EDGE_TYPES.filter((type) => type !== 'references') : EDGE_TYPES))
    })
    await run('pan', () => {
      if (!svg) return
      svg.setPointerCapture = () => {}
      svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 30, clientY: 30 }))
      svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 50, clientY: 50 }))
      svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 50, clientY: 50 }))
    })
    const renderedNodes = rendererToRun === 'canvas'
      ? document.querySelectorAll('.graph-canvas-accessible [role="option"]')
      : document.querySelectorAll('.graph-node')
    let selectedIndex = 0
    await run('node selection / inspector', () => {
      renderedNodes[selectedIndex % renderedNodes.length]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      selectedIndex += 1
    })

    const heapAfterInteractions = currentHeap()
    setMounted(false)
    await nextFrame()
    await nextFrame()
    const interactionDraw = summarizeCanvasDraws(window.__GRAPH_DRAW_METRICS__, 'interactions')
    const summarizeFilterSamples = (name, field) => {
      const samples = actionTimes.find((action) => action.name === name)?.filterSamples ?? []
      const values = samples.map((sample) => sample[field])
      return values.length ? summarize(values) : null
    }
    const filterPerformance = Object.fromEntries(['node filter', 'relationship filter', 'combined filters'].map((name) => [name, {
      latencyMs: summarizeFilterSamples(name, 'latencyMs'),
      reactCommits: summarizeFilterSamples(name, 'commits'),
      reactRenderMs: summarizeFilterSamples(name, 'reactRenderMs'),
      visibleNodes: summarizeFilterSamples(name, 'visibleNodes'),
      visibleEdges: summarizeFilterSamples(name, 'visibleEdges'),
      accessibleDomNodes: summarizeFilterSamples(name, 'accessibleDomNodes'),
      processedNodes: sizeToRun,
      processedEdges: graphForRun.edges.length,
      longTasks: summarizeFilterSamples(name, 'longTasks'),
    }]))
    const hitTestLatencyP50Ms = hitTesting?.latencyP50Ms ?? null
    const hitTestLatencyP95Ms = hitTesting?.latencyP95Ms ?? null
    const hitTestCheckedNodesP95 = hitTesting?.checkedNodesP95 ?? null
    const forceTimings = window.__GRAPH_FORCE_TIMINGS__
    const tickDurations = window.__GRAPH_TICK_METRICS__?.durationsMs ?? []
    const tickSummary = summarize(tickDurations)
    const d3TickTiming = tickSummary ? {
      count: tickDurations.length,
      medianMs: tickSummary.median,
      p95Ms: tickSummary.p95,
      maxMs: Number(Math.max(...tickDurations).toFixed(1)),
    } : { count: 0, medianMs: null, p95Ms: null, maxMs: null }
    window.__GRAPH_FORCE_PROFILING__ = false
    window.__GRAPH_DRAW_METRICS__ = null
    window.__GRAPH_HIT_TEST_METRICS__ = null
    window.__GRAPH_FORCE_TIMINGS__ = null
    window.__GRAPH_TICK_METRICS__ = null
    const countAfterClose = svgCounts()
    const longTasks = longTasksRef.current.slice(longTaskStart)

    return {
      nodes: sizeToRun,
      renderer: rendererToRun,
      viewportCulling: !disableCulling,
      edgesInFixture: graphForRun.edges.length,
      initialRenderMs: firstNodeMs,
      initialCanvasDraw,
      stabilizationMs: stabilization.elapsed,
      stabilizationTimedOut: stabilization.elapsed === null,
      canvasDraw,
      canvasDrawDurationP50Ms: canvasDraw?.drawDurationP50Ms ?? null,
      canvasDrawDurationP95Ms: canvasDraw?.drawDurationP95Ms ?? null,
      interactionDraw,
      averageFpsWhileWaitingForStability: canvasDraw?.drawFps ?? null,
      frameDurationP50Ms: canvasDraw?.frameIntervalP50Ms ?? null,
      frameDurationP95Ms: canvasDraw?.frameIntervalP95Ms ?? null,
      reactCommitsToFirstPaint: renderCountAtFirstPaint - renderCountStart,
      reactCommitsWhileStabilizing: renderCountAtStability - renderCountAtFirstPaint,
      reactRenderMsToFirstPaint: Number((renderTimeAtFirstPaint - renderTimeStart).toFixed(1)),
      reactRenderMsWhileStabilizing: Number((renderTimeAtStability - renderTimeAtFirstPaint).toFixed(1)),
      longTaskCount: longTasks.length,
      longestTaskMs: Number(Math.max(0, ...longTasks).toFixed(1)),
      svgElements: svgCountsAfterStabilization.total,
      canvasElements: svgCountsAfterStabilization.canvas,
      accessibleOptionElements: svgCountsAfterStabilization.accessibleOptionElements,
      renderedNodeElements: svgCountsAfterStabilization.nodes,
      canvasRenderedNodes: rendererToRun === 'canvas' ? svgCountsAfterStabilization.canvasNodes : 0,
      renderedEdges: rendererToRun === 'canvas' ? svgCountsAfterStabilization.canvasEdges : svgCountsAfterStabilization.edges,
      interactionsMs: actionTimes,
      filterPerformance,
      accessibleList: {
        renderedNodes: sizeToRun,
        optionDomElements: svgCountsAfterStabilization.accessibleOptionElements,
        keyboardNavigation: actionTimes.find((action) => action.name === 'keyboard navigation') ?? null,
        reactRenderMsToFirstPaint: Number((renderTimeAtFirstPaint - renderTimeStart).toFixed(1)),
      },
      hitTesting,
      hitTestLatencyP50Ms, hitTestLatencyP95Ms, hitTestCheckedNodesP95,
      heapDeltaBytes: heapBeforeInteractions !== null && heapAfterInteractions !== null
        ? heapAfterInteractions - heapBeforeInteractions : null,
      forceTimings,
      d3TickTiming,
      svgElementsAfterUnmount: countAfterClose.total,
      nodeElementsAfterUnmount: countAfterClose.nodes,
      canvasElementsAfterUnmount: countAfterClose.canvas,
      accessibleOptionElementsAfterUnmount: countAfterClose.accessibleOptionElements,
    }
  }

  async function runCanvasStressSuite() {
    setResults([])
    longTasksRef.current = []
    try {
      const all = []
      const sizesToRun = selectedSizeOnly ? [size] : (include2000 ? SIZES : REQUIRED_SIZES)
      for (const targetSize of sizesToRun) {
        for (let repeat = 0; repeat < RUNS_PER_SIZE; repeat += 1) {
          setProfileState(`Canvas stress ${targetSize}: запуск ${repeat + 1}/${RUNS_PER_SIZE}`)
          const result = await runOne(targetSize, 'canvas')
          all.push(result)
          setResults((current) => [...current, result])
        }
      }
      setProfileState(`Canvas stress complete: ${all.length} запусков; результаты доступны в таблице и window.__GRAPH_PROFILE_RESULTS__`)
      window.__GRAPH_PROFILE_RESULTS__ = all
    } catch (error) {
      setMounted(false)
      window.__GRAPH_FORCE_PROFILING__ = false
      window.__GRAPH_DRAW_METRICS__ = null
      window.__GRAPH_HIT_TEST_METRICS__ = null
      setProfileState(`Canvas stress error: ${error.message}`)
    }
  }

  async function runSuite() {
    setResults([])
    longTasksRef.current = []
    try {
      const all = []
      const sizesToRun = selectedSizeOnly ? [size] : (include2000 ? SIZES : REQUIRED_SIZES)
      for (const targetSize of sizesToRun) {
        for (const targetRenderer of ['svg', 'canvas']) {
          const runs = []
          for (let repeat = 0; repeat < RUNS_PER_SIZE; repeat += 1) {
            setProfileState(`Профиль ${targetRenderer} ${targetSize}: запуск ${repeat + 1}/${RUNS_PER_SIZE}`)
            const result = await runOne(targetSize, targetRenderer)
            runs.push(result)
            setResults((current) => [...current, result])
          }
          all.push(...runs)
        }
      }
      setProfileState(`Готово: ${all.length} запусков; результаты доступны в таблице и window.__GRAPH_PROFILE_RESULTS__`)
      window.__GRAPH_PROFILE_RESULTS__ = all
    } catch (error) {
      window.__GRAPH_FORCE_PROFILING__ = false
      window.__GRAPH_DRAW_METRICS__ = null
      window.__GRAPH_HIT_TEST_METRICS__ = null
      window.__GRAPH_FORCE_TIMINGS__ = null
      setProfileState(`Ошибка профилирования: ${error.message}`)
    }
  }

  const browserInfo = {
    userAgent: navigator.userAgent,
    viewport: `${window.innerWidth} × ${window.innerHeight}`,
    devicePixelRatio: window.devicePixelRatio,
    visualViewportScale: window.visualViewport?.scale ?? null,
    longTaskObserver: typeof PerformanceObserver !== 'undefined'
      && PerformanceObserver.supportedEntryTypes?.includes('longtask'),
    heapApi: typeof performance.memory?.usedJSHeapSize === 'number',
  }

  return (
    <main className="knowledge-graph-page browser-profile-page">
      <h1>Knowledge Graph — browser performance profile</h1>
      <p data-testid="profile-state" role="status">{profileState}</p>
      <pre>{JSON.stringify(browserInfo, null, 2)}</pre>
      <div className="browser-profile-actions">
        <button type="button" onClick={runSuite} disabled={profileState.startsWith('Профиль') || profileState.startsWith('Подготовка') || profileState.startsWith('Lifecycle audit:') || (profileState.startsWith('Canvas stress') && !profileState.startsWith('Canvas stress complete'))}>Запустить сравнение SVG/Canvas</button>
        <button type="button" onClick={runCanvasStressSuite} disabled={profileState.startsWith('Профиль') || profileState.startsWith('Подготовка') || profileState.startsWith('Lifecycle audit:') || (profileState.startsWith('Canvas stress') && !profileState.startsWith('Canvas stress complete'))}>Canvas benchmark (3 повтора на размер)</button>
        <button type="button" onClick={runLifecycleAudit} disabled={profileState.startsWith('Профиль') || profileState.startsWith('Подготовка') || profileState.startsWith('Lifecycle audit:') || (profileState.startsWith('Canvas stress') && !profileState.startsWith('Canvas stress complete'))}>Memory lifecycle audit (6 cycles)</button>
        <button type="button" data-testid="renderer-toggle" onClick={() => setRenderer((current) => current === 'svg' ? 'canvas' : 'svg')}>
          Renderer: {renderer.toUpperCase()}
        </button>
        <label className="browser-profile-size">Размер графа для проверки
          <select aria-label="Размер графа для проверки" value={size} onChange={(event) => {
            setSize(Number(event.target.value))
            setQuery('')
            setSelectedId(null)
            setNodeEnabled(new Set(NODE_TYPES))
            setEdgeEnabled(new Set(EDGE_TYPES))
          }}>{(include2000 ? SIZES : REQUIRED_SIZES).map((option) => <option key={option} value={option}>{option}</option>)}</select>
        </label>
        <label><input type="checkbox" checked={include2000} onChange={(event) => setInclude2000(event.target.checked)} />Включить 2000 узлов (может перегрузить браузер)</label>
        <label><input type="checkbox" checked={disableCulling} onChange={(event) => setDisableCulling(event.target.checked)} />Отключить viewport culling для сравнения</label>
        <label><input type="checkbox" checked={selectedSizeOnly} onChange={(event) => setSelectedSizeOnly(event.target.checked)} />Запустить только выбранный размер</label>
        <button type="button" onClick={() => setMounted((current) => !current)}>Открыть / закрыть граф</button>
      </div>
      {lifecycleAudit && <details open>
        <summary>Memory lifecycle report: 6 mount/unmount and renderer-switch cycles</summary>
        <pre data-testid="lifecycle-audit-results">{JSON.stringify(lifecycleAudit, null, 2)}</pre>
      </details>}
      <div className="graph-workspace">
        <div className="graph-canvas-panel">
          <Profiler id="GraphCanvas" onRender={recordGraphRender}>
        {mounted && <GraphCanvas ref={canvasRef} nodes={visible.nodes} edges={visible.edges}
              simulationNodes={graph.nodes} simulationEdges={renderableEdges} selectedNodeId={selectedId}
          renderer={renderer}
              onZoomChange={handleZoomChange} onSelectNode={handleSelectNode} onNavigateNode={NOOP} />}
          </Profiler>
          <div className="browser-profile-actions">
            <input aria-label="Поиск синтетических узлов" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search loaded synthetic nodes" />
            {NODE_TYPES.map((type) => <button key={type} type="button" aria-pressed={nodeEnabled.has(type)}
              onClick={() => setNodeEnabled((current) => new Set(current.has(type) ? [...current].filter((item) => item !== type) : [...current, type]))}>{type}</button>)}
            {EDGE_TYPES.map((type) => <button key={type} type="button" aria-pressed={edgeEnabled.has(type)}
              onClick={() => setEdgeEnabled((current) => new Set(current.has(type) ? [...current].filter((item) => item !== type) : [...current, type]))}>{type}</button>)}
            <output>Найдено {resultsForQuery.length}</output>
          </div>
        </div>
        <GraphInspector node={graph.nodes.find((node) => node.id === selectedId) ?? null}
          onOpen={() => {}} details={null} detailState="idle" relatedNodes={[]} edges={[]} />
      </div>
      <table>
        <caption>Сводка по размеру: медиана и p95 среди трёх повторов, где применимо</caption>
        <thead><tr><th>Renderer · nodes</th><th>Initial render ms</th><th>Stabilization ms</th><th>Canvas FPS</th><th>Draw p50 / p95 ms</th><th>Frame p95 ms</th><th>Hit p50 / p95 ms</th><th>Hit checks p95</th><th>D3 tick p50 / p95 / max ms</th><th>Timeouts</th><th>SVG elements</th><th>Canvas nodes</th><th>Rendered edges</th><th>Long Tasks</th><th>React commits / stabilization ms</th><th>Charge avg / p95 ms</th><th>Collide avg / p95 ms</th><th>Link avg / p95 ms</th><th>Center avg / p95 ms</th><th>Heap Δ bytes</th></tr></thead>
        <tbody>{aggregateResults.map((result) => <tr key={`summary-${result.renderer}-${result.size}`}>
          <td>{result.renderer.toUpperCase()} · {result.size} ({result.repeats}/3)</td>
          <td>{result.initialRender ? `${result.initialRender.median} / ${result.initialRender.p95}` : '—'}</td>
          <td>{result.stabilization ? `${result.stabilization.median} / ${result.stabilization.p95}` : '—'}</td>
          <td>{result.fps ? `${result.fps.median} / ${result.fps.p95}` : '—'}</td>
          <td>{result.drawDurationP50 ? `${result.drawDurationP50.median} / ${result.drawDurationP95?.p95} ms` : '—'}</td>
          <td>{result.frameP95 ? `${result.frameP95.median} / ${result.frameP95.p95}` : '—'}</td>
          <td>{result.hitLatencyP50 ? `${result.hitLatencyP50.median} / ${result.hitLatencyP95?.p95} ms` : '—'}</td>
          <td>{result.hitCheckedP95 ? `${result.hitCheckedP95.p95}` : '—'}</td>
          <td>{result.tickTiming.count ? `${result.tickTiming.medianMs} / ${result.tickTiming.p95Ms} / ${result.tickTiming.maxMs}` : '—'}</td>
          <td>{result.stabilizationTimeouts} / {result.repeats}</td>
          <td>{result.svgElements ? `${result.svgElements.median} / ${result.svgElements.p95}` : '—'}</td>
          <td>{result.canvasNodes ? `${result.canvasNodes.median} / ${result.canvasNodes.p95}` : '—'}</td>
          <td>{result.renderedEdges ? `${result.renderedEdges.median} / ${result.renderedEdges.p95}` : '—'}</td>
          <td>{result.longTaskCount ? `${result.longTaskCount.median} / ${result.longTaskCount.p95}; max ${result.longestTask?.p95 ?? '—'} ms` : '—'}</td>
          <td>{(() => { const matchingRuns = results.filter((run) => run.nodes === result.size && run.renderer === result.renderer); const value = summarize(matchingRuns.map((run) => run.reactCommitsWhileStabilizing)); return value ? `${value.median} / ${summarize(matchingRuns.map((run) => run.reactRenderMsWhileStabilizing))?.median} ms` : '—' })()}</td>
          {['charge', 'collide', 'link', 'center'].map((name) => <td key={name}>{result.forces[name] ? `${result.forces[name].averageMsPerTick} / ${result.forces[name].p95MsPerTick}` : '—'}</td>)}
          <td>{result.heapDelta ? `${result.heapDelta.median} / ${result.heapDelta.p95}` : 'N/A'}</td>
        </tr>)}</tbody>
        <thead><tr><th colSpan="14">Взаимодействия: медиана / p95 времени отклика (мс)</th></tr></thead>
        <tbody>{aggregateResults.flatMap((result) => result.interactions.map((interaction) => <tr key={`${result.renderer}-${result.size}-${interaction.name}`}>
          <td>{result.renderer.toUpperCase()} · {result.size}</td><td colSpan="8">{interaction.name}: {interaction.medianMs ?? '—'} / {interaction.p95Ms ?? '—'}</td>
        </tr>))}</tbody>
        <thead><tr><th colSpan="10">Filter, React, and accessible-list metrics (median / p95 across repeats)</th></tr></thead>
        <tbody>{aggregateResults.filter((result) => result.renderer === 'canvas').flatMap((result) =>
          ['node filter', 'relationship filter', 'combined filters'].map((name) => {
            const metric = result.filterPerformance[name]
            return <tr key={`${result.size}-${name}`}>
              <td>CANVAS · {result.size}</td><td>{name}</td><td>{metric.processedNodes} nodes / {metric.processedEdges} edges scanned</td>
              <td>filter {metric.latencyP50Ms} / {metric.latencyP95Ms} ms</td>
              <td>GraphCanvas React {metric.reactP50Ms} / {metric.reactP95Ms} ms</td>
              <td>visible {metric.visibleNodes} nodes / {metric.visibleEdges} edges</td>
              <td>accessible DOM {metric.accessibleDomNodes}</td><td>Long Tasks p95 {metric.longTasksP95}</td>
              <td>keyboard {result.interactions.find((item) => item.name === 'keyboard navigation')?.medianMs ?? '—'} / {result.interactions.find((item) => item.name === 'keyboard navigation')?.p95Ms ?? '—'} ms</td>
            </tr>
          }))}</tbody>
        <thead><tr><th>Renderer · nodes</th><th>Initial ms</th><th>Stable ms</th><th>FPS</th><th>Frame p95 ms</th><th>SVG</th><th>Canvas nodes</th><th>Edges drawn</th><th>Long Tasks</th><th>Heap Δ</th><th>React commits</th><th>SVG after unmount</th><th>Canvas after unmount</th><th>Accessible options after unmount</th></tr></thead>
        <tbody>{results.map((result, index) => <tr key={`${result.nodes}-${index}`}>
          <td>{result.renderer.toUpperCase()} · {result.nodes}</td><td>{result.initialRenderMs.toFixed(1)}</td><td>{result.stabilizationMs?.toFixed(1) ?? 'timeout'}</td>
          <td>{result.averageFpsWhileWaitingForStability ?? '—'}</td><td>{result.frameDurationP95Ms ?? '—'}</td>
          <td>{result.svgElements}</td><td>{result.canvasRenderedNodes}</td><td>{result.renderedEdges}</td><td>{result.longTaskCount} / {result.longestTaskMs} ms</td>
          <td>{result.heapDeltaBytes === null ? 'N/A' : result.heapDeltaBytes}</td><td>{result.reactCommitsWhileStabilizing}</td>
          <td>{result.svgElementsAfterUnmount}</td><td>{result.canvasElementsAfterUnmount}</td><td>{result.accessibleOptionElementsAfterUnmount}</td>
        </tr>)}</tbody>
      </table>
      <details><summary>Полные результаты: p95 взаимодействий, FPS и lifecycle</summary>
        <pre>{JSON.stringify(results, null, 2)}</pre>
      </details>
      <p>Типы узлов: {NODE_TYPES.map((type) => `${type} ${NODE_STYLES[type].label}`).join(' · ')}. Данные генерируются в памяти браузера, API/БД не вызываются.</p>
    </main>
  )
}
