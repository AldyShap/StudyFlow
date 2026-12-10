import { Profiler, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import GraphCanvas from './GraphCanvas'
import GraphInspector from './GraphInspector'
import { deriveVisibleGraph } from './graphFilters'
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

function aggregateRuns(results) {
  return SIZES.map((size) => {
    const runs = results.filter((result) => result.nodes === size)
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
      repeats: runs.length,
      initialRender: measureField('initialRenderMs'),
      stabilization: measureField('stabilizationMs'),
      fps: measureField('averageFpsWhileWaitingForStability'),
      frameP95: measureField('frameDurationP95Ms'),
      svgElements: measureField('svgElements'),
      renderedEdges: measureField('renderedEdges'),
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
      interactions,
    }
  }).filter((row) => row.repeats > 0)
}

function svgCounts() {
  const svg = document.querySelector('.graph-canvas-svg')
  return {
    total: svg?.querySelectorAll('*').length ?? 0,
    nodes: svg?.querySelectorAll('.graph-node').length ?? 0,
    edges: svg?.querySelectorAll('.graph-edges line').length ?? 0,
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
  const [include2000, setInclude2000] = useState(false)
  const [mounted, setMounted] = useState(true)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [nodeEnabled, setNodeEnabled] = useState(() => new Set(NODE_TYPES))
  const [edgeEnabled, setEdgeEnabled] = useState(() => new Set(EDGE_TYPES))
  const [profileState, setProfileState] = useState('Готов к запуску')
  const [results, setResults] = useState([])
  const graph = useMemo(() => makeDataset(size), [size])
  const nodeIds = useMemo(() => new Set(graph.nodes.map((node) => node.id)), [graph.nodes])
  const renderableEdges = useMemo(() => graph.edges.filter(
    (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
  ), [graph.edges, nodeIds])
  const visible = useMemo(() => deriveVisibleGraph(graph.nodes, renderableEdges, nodeEnabled, edgeEnabled),
    [graph.nodes, renderableEdges, nodeEnabled, edgeEnabled])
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

  const measureAction = useCallback(async (action) => {
    const started = performance.now()
    action()
    await nextFrame()
    await nextFrame()
    return performance.now() - started
  }, [])

  async function waitForFirstPaint(maxWaitMs = 15000) {
    while (performance.now() - startedAtRef.current < maxWaitMs) {
      await nextFrame()
      if (document.querySelectorAll('.graph-node').length > 0) return performance.now() - startedAtRef.current
    }
    throw new Error(`No graph nodes rendered within ${maxWaitMs} ms`)
  }

  async function waitForStability(maxWaitMs = 20000) {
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
      const snapshot = positions.join('|')
      if (snapshot && snapshot === previous) stableFrames += 1
      else stableFrames = 0
      previous = snapshot
      if (stableFrames >= 8) return { elapsed: now - started, intervals }
    }
    return { elapsed: null, intervals }
  }

  async function runOne(sizeToRun) {
    const graphForRun = makeDataset(sizeToRun)
    const visibleForRun = deriveVisibleGraph(
      graphForRun.nodes,
      graphForRun.edges,
      new Set(NODE_TYPES),
      new Set(EDGE_TYPES),
    )
    setProfileState(`Подготовка ${sizeToRun} узлов`)
    setMounted(false)
    await nextFrame()
    await nextFrame()
    setSize(sizeToRun)
    setQuery('')
    setSelectedId(null)
    setNodeEnabled(new Set(NODE_TYPES))
    setEdgeEnabled(new Set(EDGE_TYPES))
    const longTaskStart = longTasksRef.current.length
    const renderCountStart = reactProfileRef.current.commits
    const renderTimeStart = reactProfileRef.current.renderTimeMs
    startedAtRef.current = performance.now()
    window.__GRAPH_FORCE_TIMINGS__ = {}
    window.__GRAPH_FORCE_PROFILING__ = true
    setMounted(true)
    await nextFrame()
    const firstNodeMs = await waitForFirstPaint()
    const renderCountAtFirstPaint = reactProfileRef.current.commits
    const renderTimeAtFirstPaint = reactProfileRef.current.renderTimeMs
    const frameStart = performance.now()
    const stabilization = await waitForStability()
    const renderCountAtStability = reactProfileRef.current.commits
    const renderTimeAtStability = reactProfileRef.current.renderTimeMs
    const duration = performance.now() - frameStart
    const frameIntervals = stabilization.intervals
    const svgCountsAfterStabilization = svgCounts()
    const averageFps = frameIntervals.length && duration > 0
      ? Number((frameIntervals.length * 1000 / duration).toFixed(1))
      : null
    const heapBeforeInteractions = currentHeap()
    const actionTimes = []
    const run = async (name, action) => {
      const samples = []
      for (let index = 0; index < 5; index += 1) samples.push(await measureAction(action))
      actionTimes.push({ name, ...summarize(samples) })
    }

    await run('zoom in', () => canvasRef.current?.zoomBy(1.2))
    await run('zoom out', () => canvasRef.current?.zoomBy(1 / 1.2))
    await run('fit', () => canvasRef.current?.fitToView(visibleForRun.nodes))
    await run('center', () => canvasRef.current?.centerView(visibleForRun.nodes))
    await run('search', () => setQuery((current) => current ? '' : 'synthetic topic 1'))
    await run('node filter', () => setNodeEnabled((current) => {
      const next = new Set(current)
      if (next.has('note')) next.delete('note')
      else next.add('note')
      return next
    }))
    await run('relationship filter', () => setEdgeEnabled((current) => {
      const next = new Set(current)
      if (next.has('references')) next.delete('references')
      else next.add('references')
      return next
    }))
    const svg = document.querySelector('.graph-canvas-svg')
    await run('pan', () => {
      if (!svg) return
      svg.setPointerCapture = () => {}
      svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 30, clientY: 30 }))
      svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 50, clientY: 50 }))
      svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 50, clientY: 50 }))
    })
    const renderedNodes = document.querySelectorAll('.graph-node')
    let selectedIndex = 0
    await run('node selection / inspector', () => {
      renderedNodes[selectedIndex % renderedNodes.length]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      selectedIndex += 1
    })

    const heapAfterInteractions = currentHeap()
    setMounted(false)
    await nextFrame()
    await nextFrame()
    window.__GRAPH_FORCE_PROFILING__ = false
    const countAfterClose = svgCounts()
    const longTasks = longTasksRef.current.slice(longTaskStart)

    return {
      nodes: sizeToRun,
      edgesInFixture: graphForRun.edges.length,
      initialRenderMs: firstNodeMs,
      stabilizationMs: stabilization.elapsed,
      averageFpsWhileWaitingForStability: averageFps,
      frameDurationP95Ms: Number(percentile(frameIntervals, 0.95)?.toFixed(1) ?? null),
      reactCommitsToFirstPaint: renderCountAtFirstPaint - renderCountStart,
      reactCommitsWhileStabilizing: renderCountAtStability - renderCountAtFirstPaint,
      reactRenderMsToFirstPaint: Number((renderTimeAtFirstPaint - renderTimeStart).toFixed(1)),
      reactRenderMsWhileStabilizing: Number((renderTimeAtStability - renderTimeAtFirstPaint).toFixed(1)),
      longTaskCount: longTasks.length,
      longestTaskMs: Number(Math.max(0, ...longTasks).toFixed(1)),
      svgElements: svgCountsAfterStabilization.total,
      renderedNodeElements: svgCountsAfterStabilization.nodes,
      renderedEdges: svgCountsAfterStabilization.edges,
      interactionsMs: actionTimes,
      heapDeltaBytes: heapBeforeInteractions !== null && heapAfterInteractions !== null
        ? heapAfterInteractions - heapBeforeInteractions : null,
      forceTimings: window.__GRAPH_FORCE_TIMINGS__,
      svgElementsAfterUnmount: countAfterClose.total,
      nodeElementsAfterUnmount: countAfterClose.nodes,
    }
  }

  async function runSuite() {
    setResults([])
    longTasksRef.current = []
    try {
      const all = []
      const sizesToRun = include2000 ? SIZES : REQUIRED_SIZES
      for (const targetSize of sizesToRun) {
        const runs = []
        for (let repeat = 0; repeat < RUNS_PER_SIZE; repeat += 1) {
          setProfileState(`Профиль ${targetSize}: запуск ${repeat + 1}/${RUNS_PER_SIZE}`)
          const result = await runOne(targetSize)
          runs.push(result)
          setResults((current) => [...current, result])
        }
        all.push(...runs)
      }
      setProfileState(`Готово: ${all.length} запусков; результаты доступны в таблице и window.__GRAPH_PROFILE_RESULTS__`)
      window.__GRAPH_PROFILE_RESULTS__ = all
    } catch (error) {
      window.__GRAPH_FORCE_PROFILING__ = false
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
        <button type="button" onClick={runSuite} disabled={profileState.startsWith('Профиль') || profileState.startsWith('Подготовка')}>Запустить профиль (3 повтора)</button>
        <label><input type="checkbox" checked={include2000} onChange={(event) => setInclude2000(event.target.checked)} />Включить 2000 узлов (может перегрузить браузер)</label>
        <button type="button" onClick={() => setMounted((current) => !current)}>Открыть / закрыть граф</button>
      </div>
      <div className="graph-workspace">
        <div className="graph-canvas-panel">
          <Profiler id="GraphCanvas" onRender={recordGraphRender}>
            {mounted && <GraphCanvas ref={canvasRef} nodes={visible.nodes} edges={visible.edges}
              simulationNodes={graph.nodes} simulationEdges={renderableEdges} selectedNodeId={selectedId}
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
        <thead><tr><th>Nodes</th><th>Initial render ms</th><th>Stabilization ms</th><th>FPS</th><th>Frame p95 ms</th><th>SVG elements</th><th>Edges</th><th>Long Tasks</th><th>React commits / stabilization ms</th><th>Charge avg / p95 ms</th><th>Collide avg / p95 ms</th><th>Link avg / p95 ms</th><th>Center avg / p95 ms</th><th>Heap Δ bytes</th></tr></thead>
        <tbody>{aggregateResults.map((result) => <tr key={`summary-${result.size}`}>
          <td>{result.size} ({result.repeats}/3)</td>
          <td>{result.initialRender ? `${result.initialRender.median} / ${result.initialRender.p95}` : '—'}</td>
          <td>{result.stabilization ? `${result.stabilization.median} / ${result.stabilization.p95}` : '—'}</td>
          <td>{result.fps ? `${result.fps.median} / ${result.fps.p95}` : '—'}</td>
          <td>{result.frameP95 ? `${result.frameP95.median} / ${result.frameP95.p95}` : '—'}</td>
          <td>{result.svgElements ? `${result.svgElements.median} / ${result.svgElements.p95}` : '—'}</td>
          <td>{result.renderedEdges ? `${result.renderedEdges.median} / ${result.renderedEdges.p95}` : '—'}</td>
          <td>{result.longTaskCount ? `${result.longTaskCount.median} / ${result.longTaskCount.p95}; max ${result.longestTask?.p95 ?? '—'} ms` : '—'}</td>
          <td>{(() => { const value = summarize(results.filter((run) => run.nodes === result.size).map((run) => run.reactCommitsWhileStabilizing)); return value ? `${value.median} / ${summarize(results.filter((run) => run.nodes === result.size).map((run) => run.reactRenderMsWhileStabilizing))?.median} ms` : '—' })()}</td>
          {['charge', 'collide', 'link', 'center'].map((name) => <td key={name}>{result.forces[name] ? `${result.forces[name].averageMsPerTick} / ${result.forces[name].p95MsPerTick}` : '—'}</td>)}
          <td>{result.heapDelta ? `${result.heapDelta.median} / ${result.heapDelta.p95}` : 'N/A'}</td>
        </tr>)}</tbody>
        <thead><tr><th colSpan="14">Взаимодействия: медиана / p95 времени отклика (мс)</th></tr></thead>
        <tbody>{aggregateResults.flatMap((result) => result.interactions.map((interaction) => <tr key={`${result.size}-${interaction.name}`}>
          <td>{result.size}</td><td colSpan="8">{interaction.name}: {interaction.medianMs ?? '—'} / {interaction.p95Ms ?? '—'}</td>
        </tr>))}</tbody>
        <thead><tr><th>Nodes</th><th>Initial ms</th><th>Stable ms</th><th>FPS</th><th>Frame p95 ms</th><th>SVG</th><th>Edges</th><th>Long Tasks</th><th>Heap Δ</th><th>React commits</th></tr></thead>
        <tbody>{results.map((result, index) => <tr key={`${result.nodes}-${index}`}>
          <td>{result.nodes}</td><td>{result.initialRenderMs.toFixed(1)}</td><td>{result.stabilizationMs?.toFixed(1) ?? 'timeout'}</td>
          <td>{result.averageFpsWhileWaitingForStability ?? '—'}</td><td>{result.frameDurationP95Ms ?? '—'}</td>
          <td>{result.svgElements}</td><td>{result.renderedEdges}</td><td>{result.longTaskCount} / {result.longestTaskMs} ms</td>
          <td>{result.heapDeltaBytes === null ? 'N/A' : result.heapDeltaBytes}</td><td>{result.reactCommitsWhileStabilizing}</td>
        </tr>)}</tbody>
      </table>
      <details><summary>Полные результаты: p95 взаимодействий, FPS и lifecycle</summary>
        <pre>{JSON.stringify(results, null, 2)}</pre>
      </details>
      <p>Типы узлов: {NODE_TYPES.map((type) => `${type} ${NODE_STYLES[type].label}`).join(' · ')}. Данные генерируются в памяти браузера, API/БД не вызываются.</p>
    </main>
  )
}
