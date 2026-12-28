import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRef } from 'react'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, createMemoryRouter, RouterProvider } from 'react-router-dom'
import GraphCanvas from './GraphCanvas'
import GraphInspector from './GraphInspector'
import GraphLoadState from './GraphLoadState'
import { deriveVisibleGraph } from './graphFilters'
import { searchGraphNodes } from './graphSearch'
import { useGraphSimulation } from './useGraphSimulation'
import NotesGraphPage from '../../pages/NotesGraphPage'

vi.mock('./graphApi', () => ({
  GRAPH_PAGE_SIZE: 250,
  GRAPH_EDGE_PAGE_SIZE: 500,
  getGraphPage: vi.fn(),
  getGraphEdgesPage: vi.fn(),
  getGraphNodeDetails: vi.fn(),
}))
vi.mock('../projects/projectsApi', () => ({ getProjectProgress: vi.fn() }))
vi.mock('../notes/notesApi', () => ({ getNotes: vi.fn(), createNote: vi.fn(), updateNote: vi.fn(), deleteNote: vi.fn() }))

import { getGraphEdgesPage, getGraphNodeDetails, getGraphPage } from './graphApi'
import { useGraphData } from './useGraphData'
import { getProjectProgress } from '../projects/projectsApi'
import { getNotes } from '../notes/notesApi'
import NotesPage from '../../pages/NotesPage'

const node = {
  id: 'task:11', type: 'task', title: 'Прочитать главу', description: 'Краткое описание',
  status: 'In Progress', created_at: '2026-11-30T12:00:00',
  metadata: { deadline: '2026-12-01T10:00:00' }, navigation_target: '/tasks',
}

const loadedPage = {
  nodes: [node], edges: [], totalNodes: 1, hasMore: false, limit: 250, offset: 0, edgesTruncated: false,
}

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="current-location">{location.pathname}{location.search}</output>
}

function SvgGraphPage() {
  return <NotesGraphPage initialRenderer="svg" />
}

function mockCanvasContext() {
  const context = Object.fromEntries([
    'setTransform', 'clearRect', 'save', 'restore', 'translate', 'scale', 'beginPath', 'moveTo', 'lineTo',
    'closePath', 'arc', 'stroke', 'fill', 'setLineDash', 'strokeText', 'fillText', 'roundRect',
  ].map((method) => [method, vi.fn()]))
  context.measureText = vi.fn((text) => ({ width: text.length * 6 }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
  return context
}

const filterFixtureNodes = [
  { ...node, id: 'note:101', type: 'note', title: 'Filter note' },
  { ...node, id: 'task:102', type: 'task', title: 'Filter task' },
  { ...node, id: 'project:103', type: 'project', title: 'Filter project' },
  { ...node, id: 'goal:104', type: 'goal', title: 'Filter goal' },
]
const filterFixtureEdges = [
  { id: 'edge-note-task', source: 'note:101', target: 'task:102', type: 'references', directed: true },
  { id: 'edge-task-project', source: 'task:102', target: 'project:103', type: 'belongs_to', directed: true },
  { id: 'edge-project-goal', source: 'project:103', target: 'goal:104', type: 'related_to', directed: false },
  { id: 'edge-goal-note', source: 'goal:104', target: 'note:101', type: 'references', directed: true },
]
const relationshipFixtureNodes = [
  ...filterFixtureNodes,
  { ...node, id: 'task:105', type: 'task', title: 'Dependency task' },
  { ...node, id: 'task:106', type: 'task', title: 'Blocking task' },
]
const relationshipFixtureEdges = [
  { id: 'edge-belongs', source: 'task:102', target: 'project:103', type: 'belongs_to', directed: true },
  { id: 'edge-references', source: 'note:101', target: 'project:103', type: 'references', directed: true },
  { id: 'edge-related', source: 'project:103', target: 'goal:104', type: 'related_to', directed: false },
  { id: 'edge-dependency', source: 'task:102', target: 'task:105', type: 'depends_on', directed: true },
  { id: 'edge-blocks', source: 'task:106', target: 'task:105', type: 'blocks', directed: true },
]

function readViewportTransform() {
  const value = document.querySelector('[data-testid="graph-viewport"]')?.getAttribute('transform') ?? ''
  const match = value.match(/translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+)\)/)
  return match ? { x: Number(match[1]), y: Number(match[2]), k: Number(match[3]) } : null
}

function readNodePosition(nodeId) {
  const value = document.querySelector(`[data-node-id="${nodeId}"]`)?.getAttribute('transform') ?? ''
  const match = value.match(/translate\(([-\d.]+) ([-\d.]+)\)/)
  return match ? { x: Number(match[1]), y: Number(match[2]) } : null
}

function renderFilteredGraph() {
  getGraphPage.mockResolvedValueOnce({
    ...loadedPage, nodes: filterFixtureNodes, edges: filterFixtureEdges,
    totalNodes: filterFixtureNodes.length, hasMore: false,
  })
  getGraphEdgesPage.mockResolvedValue({
    edges: filterFixtureEdges, hasMore: false, nextCursor: null, limit: 500,
  })
  return render(
    <MemoryRouter initialEntries={['/notes/graph']}>
      <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
    </MemoryRouter>,
  )
}

function renderRelationshipGraph() {
  getGraphPage.mockResolvedValueOnce({
    ...loadedPage, nodes: relationshipFixtureNodes, edges: relationshipFixtureEdges,
    totalNodes: relationshipFixtureNodes.length, hasMore: false,
  })
  getGraphEdgesPage.mockResolvedValue({ edges: relationshipFixtureEdges, hasMore: false, nextCursor: null, limit: 500 })
  return render(
    <MemoryRouter initialEntries={['/notes/graph']}>
      <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  getGraphPage.mockReset()
  getGraphEdgesPage.mockReset()
  getGraphEdgesPage.mockResolvedValue({ edges: [], hasMore: false, nextCursor: null, limit: 500 })
  getGraphNodeDetails.mockImplementation(async (id) => ({ node: { ...node, id }, related_nodes: [], edges: [] }))
  getProjectProgress.mockResolvedValue(null)
  getNotes.mockResolvedValue([])
})
afterEach(() => cleanup())

describe('Knowledge Graph frontend', () => {
  it('defaults to Canvas and keeps SVG available as a fallback', async () => {
    mockCanvasContext()
    getGraphPage.mockResolvedValueOnce(loadedPage)
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<NotesGraphPage />} /></Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('button', { name: 'Renderer: Canvas' })).toBeTruthy()
    expect(await screen.findByRole('listbox', { name: 'Узлы графа: 1' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Renderer: Canvas' }))
    expect(await screen.findByRole('button', { name: 'Renderer: SVG' })).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Задача: Прочитать главу' })).toBeTruthy()
  })

  it('searches loaded node titles case-insensitively across supported types without duplicate IDs', () => {
    const repeatedNode = { ...filterFixtureNodes[0], title: 'filter Note' }
    const results = searchGraphNodes(
      [...filterFixtureNodes, repeatedNode], ' FILTER ', new Set(['note', 'task', 'project', 'goal']),
    )
    expect(results.map(({ id, entityLabel }) => [id, entityLabel])).toEqual([
      ['note:101', 'Заметка'], ['task:102', 'Задача'], ['project:103', 'Проект'], ['goal:104', 'Цель'],
    ])
    expect(searchGraphNodes(filterFixtureNodes, '   ', new Set(['note', 'task', 'project', 'goal']))).toEqual([])
    expect(searchGraphNodes(filterFixtureNodes, 'missing', new Set(['note', 'task', 'project', 'goal']))).toEqual([])
    expect(searchGraphNodes(filterFixtureNodes, 'ссылается', new Set(['note', 'task', 'project', 'goal']))).toEqual([])
    const canonicalNodes = new Map(filterFixtureNodes.map((item) => [item.id, item]))
    const beforeSearch = [...canonicalNodes.entries()]
    searchGraphNodes([...canonicalNodes.values()], 'filter', new Set(['note', 'task', 'project', 'goal']))
    expect([...canonicalNodes.entries()]).toEqual(beforeSearch)
  })

  it('safely ignores attempts to center a node without a D3 position', () => {
    const canvasRef = createRef()
    render(<GraphCanvas ref={canvasRef} nodes={[]} edges={[]} simulationNodes={[]} simulationEdges={[]}
      selectedNodeId={null} onSelectNode={vi.fn()} onNavigateNode={vi.fn()} />)
    expect(canvasRef.current.centerOnNode('note:not-loaded')).toBe(false)
  })

  it('applies a pending center request once simulation coordinates become available', async () => {
    const canvasRef = createRef()
    const graphNode = { ...node, id: 'task:center-later' }
    render(<GraphCanvas ref={canvasRef} nodes={[graphNode]} edges={[]} simulationNodes={[graphNode]} simulationEdges={[]}
      selectedNodeId={null} onSelectNode={vi.fn()} onNavigateNode={vi.fn()} />)
    expect(canvasRef.current.centerOnNode(graphNode.id)).toBe(false)
    await waitFor(() => expect(document.querySelector('.graph-canvas-svg > g')?.getAttribute('transform'))
      .not.toBe('translate(0 0) scale(1)'))
  })

  it('search results follow node filters, ignore relationship filters, navigate selection and make no search requests', async () => {
    renderFilteredGraph()
    const input = await screen.findByRole('searchbox', { name: 'Поиск узлов по названию' })
    fireEvent.change(input, { target: { value: 'FILTER' } })
    await waitFor(() => expect(screen.getByText('Найдено: 4')).toBeTruthy())
    fireEvent.click(screen.getByTestId('graph-relationship-filter-references'))
    expect(screen.getByText('Найдено: 4')).toBeTruthy()

    fireEvent.click(screen.getByTestId('graph-filter-note'))
    expect(screen.getByText('Найдено: 3')).toBeTruthy()
    expect(screen.queryByTestId('graph-search-result-note:101')).toBeNull()
    fireEvent.click(screen.getByTestId('graph-filter-note'))
    fireEvent.click(screen.getByTestId('graph-search-result-note:101'))
    expect(await screen.findByRole('heading', { name: 'Filter note' })).toBeTruthy()
    expect(document.querySelector('[data-testid="graph-search-result-note:101"]')?.getAttribute('aria-current')).toBe('true')
    expect(getGraphPage).toHaveBeenCalledOnce()
    expect(getGraphEdgesPage).toHaveBeenCalledOnce()
    expect(getGraphNodeDetails).toHaveBeenCalledOnce()
  })

  it('moves selection through search results in both directions and updates the Inspector', async () => {
    getGraphPage.mockResolvedValueOnce({ ...loadedPage, nodes: filterFixtureNodes, totalNodes: 4 })
    getGraphEdgesPage.mockResolvedValue({ edges: filterFixtureEdges, hasMore: false, nextCursor: null, limit: 500 })
    getGraphNodeDetails.mockImplementation(async (id) => ({
      node: filterFixtureNodes.find((item) => item.id === id), related_nodes: [], edges: [],
    }))
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
      </MemoryRouter>,
    )
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Поиск узлов по названию' }), { target: { value: 'Filter' } })
    fireEvent.click(screen.getByRole('button', { name: 'Следующий результат' }))
    expect(await screen.findByRole('heading', { name: 'Filter note' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Следующий результат' }))
    expect(await screen.findByRole('heading', { name: 'Filter task' })).toBeTruthy()
    expect(screen.getByTestId('graph-search-result-task:102').getAttribute('aria-current')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Предыдущий результат' }))
    expect(await screen.findByRole('heading', { name: 'Filter note' })).toBeTruthy()
    expect(getGraphNodeDetails).toHaveBeenCalledTimes(2)
  })

  it('does not restart D3 when the search query or selected result changes', async () => {
    const graphNodes = filterFixtureNodes
    const graphEdges = filterFixtureEdges
    const { result, rerender, unmount } = renderHook(
      ({ query, selectedId }) => ({
        results: searchGraphNodes(graphNodes, query, new Set(['note', 'task', 'project', 'goal'])),
        simulation: useGraphSimulation(graphNodes, graphEdges, 800, 500),
        selectedId,
      }),
      { initialProps: { query: '', selectedId: null } },
    )
    await waitFor(() => expect(result.current.simulation.simulationRef.current).not.toBeNull())
    const simulation = result.current.simulation.simulationRef.current.simulation
    const restart = vi.spyOn(simulation, 'restart')
    rerender({ query: 'Filter', selectedId: 'note:101' })
    expect(result.current.results).toHaveLength(4)
    expect(result.current.simulation.simulationRef.current.simulation).toBe(simulation)
    expect(restart).not.toHaveBeenCalled()
    unmount()
  })

  it('updates search results when a later graph page adds matching nodes', async () => {
    getGraphPage
      .mockResolvedValueOnce({ ...loadedPage, nodes: filterFixtureNodes.slice(0, 2), totalNodes: 4, hasMore: true, limit: 2 })
      .mockResolvedValueOnce({ ...loadedPage, nodes: filterFixtureNodes.slice(2), totalNodes: 4, hasMore: false, limit: 2, offset: 2 })
    getGraphEdgesPage.mockResolvedValue({ edges: filterFixtureEdges, hasMore: false, nextCursor: null, limit: 500 })
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
      </MemoryRouter>,
    )
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Поиск узлов по названию' }), { target: { value: 'Filter' } })
    expect(screen.getByText('Найдено: 2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }))
    await waitFor(() => expect(screen.getByText('Найдено: 4')).toBeTruthy())
    expect(getGraphPage).toHaveBeenCalledTimes(2)
    expect(getGraphEdgesPage).toHaveBeenCalledTimes(2)
  })

  it('shows loading, empty, and retryable error states', () => {
    const view = render(<GraphLoadState state="loading" />)
    expect(screen.getByRole('status').textContent).toContain('Загружаем граф')
    view.rerender(<GraphLoadState state="empty" />)
    expect(screen.getByRole('heading', { name: 'Граф пока пуст' })).toBeTruthy()
    const onRetry = vi.fn()
    view.rerender(<GraphLoadState state="error" message="Сервер недоступен" onRetry={onRetry} />)
    expect(screen.getByRole('alert').textContent).toContain('Сервер недоступен')
    fireEvent.click(screen.getByRole('button', { name: 'Попробовать снова' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('selects a node and opens its backend-provided destination on double click', async () => {
    const selected = vi.fn()
    const navigated = vi.fn()
    render(<GraphCanvas nodes={[node]} edges={[]} selectedNodeId={null}
      onSelectNode={selected} onNavigateNode={navigated} />)
    const graphNode = await screen.findByRole('button', { name: 'Задача: Прочитать главу' })
    fireEvent.click(graphNode)
    expect(selected).toHaveBeenCalledWith(node)
    fireEvent.doubleClick(graphNode)
    expect(navigated).toHaveBeenCalledWith(node)
  })

  it('supports pointer pan and wheel zoom in the SVG viewport', async () => {
    render(<GraphCanvas nodes={[node]} edges={[]} selectedNodeId={null}
      onSelectNode={vi.fn()} onNavigateNode={vi.fn()} />)
    const svg = await screen.findByRole('group', { name: 'Интерактивный граф знаний' })
    const viewport = svg.querySelector('g')
    const initial = viewport.getAttribute('transform')
    fireEvent.pointerDown(svg, { pointerId: 1, clientX: 20, clientY: 30 })
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 60, clientY: 70 })
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 60, clientY: 70 })
    expect(viewport.getAttribute('transform')).not.toBe(initial)
    const panned = viewport.getAttribute('transform')
    fireEvent.wheel(svg, { deltaY: -100, clientX: 100, clientY: 100 })
    expect(viewport.getAttribute('transform')).not.toBe(panned)
    expect(viewport.style.transition).toContain('transform')
    fireEvent.pointerDown(svg, { pointerId: 2, clientX: 20, clientY: 30 })
    fireEvent.pointerMove(svg, { pointerId: 2, clientX: 35, clientY: 45 })
    expect(viewport.style.transition).toBe('none')
    fireEvent.pointerUp(svg, { pointerId: 2, clientX: 35, clientY: 45 })
  })

  it('zooms in and out, reports the current scale, and clamps the zoom range', async () => {
    renderFilteredGraph()
    await screen.findByRole('button', { name: 'Заметка: Filter note' })
    expect(screen.getByLabelText('Масштаб графа: 100%')).toBeTruthy()
    fireEvent.wheel(screen.getByRole('group', { name: 'Интерактивный граф знаний' }), {
      deltaY: -100, clientX: 100, clientY: 100,
    })
    expect(await screen.findByLabelText('Масштаб графа: 112%')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить вид' }))
    expect(await screen.findByLabelText('Масштаб графа: 100%')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Увеличить масштаб' }))
    expect(await screen.findByLabelText('Масштаб графа: 120%')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Уменьшить масштаб' }))
    expect(await screen.findByLabelText('Масштаб графа: 100%')).toBeTruthy()
    for (let i = 0; i < 12; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Увеличить масштаб' }))
    expect(await screen.findByLabelText('Масштаб графа: 250%')).toBeTruthy()
    for (let i = 0; i < 20; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Уменьшить масштаб' }))
    expect(await screen.findByLabelText('Масштаб графа: 10%')).toBeTruthy()
  })

  it('updates the zoom indicator for Fit to Screen, Center View, and Reset View', async () => {
    getGraphPage.mockResolvedValueOnce(loadedPage)
    render(<MemoryRouter initialEntries={['/notes/graph']}>
      <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
    </MemoryRouter>)
    await screen.findByRole('button', { name: 'Задача: Прочитать главу' })
    await waitFor(() => expect(readNodePosition('task:11')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'По размеру' }))
    expect(await screen.findByLabelText('Масштаб графа: 250%')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Центрировать' }))
    expect(screen.getByLabelText('Масштаб графа: 250%')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить вид' }))
    expect(await screen.findByLabelText('Масштаб графа: 100%')).toBeTruthy()
  })

  it('fits multiple nodes inside the viewport bounds with padding', async () => {
    const canvasRef = createRef()
    const graphNodes = filterFixtureNodes.slice(0, 3)
    render(<GraphCanvas ref={canvasRef} nodes={graphNodes} edges={filterFixtureEdges.slice(0, 2)}
      simulationNodes={graphNodes} simulationEdges={filterFixtureEdges.slice(0, 2)} selectedNodeId={null}
      onSelectNode={vi.fn()} onNavigateNode={vi.fn()} />)
    await screen.findByRole('button', { name: 'Заметка: Filter note' })
    await waitFor(() => expect(readNodePosition('project:103')).not.toBeNull())
    const positions = graphNodes.map((item) => readNodePosition(item.id))
    act(() => expect(canvasRef.current.fitToView(graphNodes)).toBe(true))
    const { x, y, k } = readViewportTransform()
    expect(k).toBeGreaterThanOrEqual(0.1)
    expect(k).toBeLessThanOrEqual(2.5)
    const fittedX = positions.map((position) => position.x * k + x)
    const fittedY = positions.map((position) => position.y * k + y)
    expect(Math.min(...fittedX) - 18 * k).toBeGreaterThanOrEqual(47)
    expect(Math.max(...fittedX) + 18 * k).toBeLessThanOrEqual(913)
    expect(Math.min(...fittedY) - 18 * k).toBeGreaterThanOrEqual(47)
    expect(Math.max(...fittedY) + 18 * k).toBeLessThanOrEqual(593)
  })

  it('fits a single node and safely no-ops for an empty visible graph', async () => {
    const canvasRef = createRef()
    const onlyNode = filterFixtureNodes[0]
    const view = render(<GraphCanvas ref={canvasRef} nodes={[onlyNode]} edges={[]} selectedNodeId={null}
      onSelectNode={vi.fn()} onNavigateNode={vi.fn()} />)
    await screen.findByRole('button', { name: 'Заметка: Filter note' })
    await waitFor(() => expect(readNodePosition(onlyNode.id)).not.toBeNull())
    act(() => expect(canvasRef.current.fitToView([onlyNode])).toBe(true))
    const singleFit = readViewportTransform()
    const position = readNodePosition(onlyNode.id)
    expect(singleFit.k).toBe(2.5)
    expect(position.x * singleFit.k + singleFit.x).toBeCloseTo(480)
    expect(position.y * singleFit.k + singleFit.y).toBeCloseTo(320)

    view.rerender(<GraphCanvas ref={canvasRef} nodes={[]} edges={[]} simulationNodes={[]} simulationEdges={[]}
      selectedNodeId={null} onSelectNode={vi.fn()} onNavigateNode={vi.fn()} />)
    expect(canvasRef.current.fitToView([])).toBe(false)
  })

  it('fits only visible nodes and centers the current graph without changing zoom', async () => {
    const canvasRef = createRef()
    const visibleNode = filterFixtureNodes[0]
    const hiddenNode = filterFixtureNodes[2]
    render(<GraphCanvas ref={canvasRef} nodes={[visibleNode]} edges={[]}
      simulationNodes={[visibleNode, hiddenNode]} simulationEdges={[]} selectedNodeId={null}
      onSelectNode={vi.fn()} onNavigateNode={vi.fn()} />)
    await screen.findByRole('button', { name: 'Заметка: Filter note' })
    await waitFor(() => expect(readNodePosition(visibleNode.id)).not.toBeNull())
    const visiblePosition = readNodePosition(visibleNode.id)
    act(() => expect(canvasRef.current.fitToView([visibleNode])).toBe(true))
    let transform = readViewportTransform()
    expect(visiblePosition.x * transform.k + transform.x).toBeCloseTo(480)
    expect(visiblePosition.y * transform.k + transform.y).toBeCloseTo(320)

    act(() => canvasRef.current.zoomBy(1.5))
    transform = readViewportTransform()
    const zoomBeforeCenter = transform.k
    act(() => expect(canvasRef.current.centerView([visibleNode])).toBe(true))
    transform = readViewportTransform()
    expect(transform.k).toBe(zoomBeforeCenter)
    expect(visiblePosition.x * transform.k + transform.x).toBeCloseTo(480)
    expect(visiblePosition.y * transform.k + transform.y).toBeCloseTo(320)
  })

  it('resets the viewport and keeps controls independent of the D3 simulation', async () => {
    const canvasRef = createRef()
    const graphNodes = filterFixtureNodes.slice(0, 2)
    const graphEdges = []
    const { result, rerender, unmount } = renderHook(
      ({ viewport }) => ({ simulation: useGraphSimulation(graphNodes, graphEdges, 800, 500), viewport }),
      { initialProps: { viewport: { x: 0, y: 0, k: 1 } } },
    )
    await waitFor(() => expect(result.current.simulation.simulationRef.current).not.toBeNull())
    const simulation = result.current.simulation.simulationRef.current.simulation
    const restart = vi.spyOn(simulation, 'restart')
    render(<GraphCanvas ref={canvasRef} nodes={graphNodes} edges={[]} simulationNodes={graphNodes}
      simulationEdges={[]} selectedNodeId={null} onSelectNode={vi.fn()} onNavigateNode={vi.fn()} />)
    await screen.findByRole('button', { name: 'Заметка: Filter note' })
    act(() => {
      canvasRef.current.zoomBy(1.8)
      canvasRef.current.centerView(graphNodes)
      canvasRef.current.fitToView(graphNodes)
      canvasRef.current.resetView()
    })
    rerender({ viewport: { x: 100, y: 50, k: 1.8 } })
    expect(readViewportTransform()).toEqual({ x: 0, y: 0, k: 1 })
    expect(restart).not.toHaveBeenCalled()
    unmount()
  })

  it('preserves the camera through filters, Inspector selection, and pagination', async () => {
    getGraphPage
      .mockResolvedValueOnce({ ...loadedPage, nodes: filterFixtureNodes.slice(0, 2), totalNodes: 4, hasMore: true, limit: 2 })
      .mockResolvedValueOnce({ ...loadedPage, nodes: filterFixtureNodes.slice(2), totalNodes: 4, hasMore: false, limit: 2, offset: 2 })
    getGraphEdgesPage.mockResolvedValue({ edges: filterFixtureEdges, hasMore: false, nextCursor: null, limit: 500 })
    render(<MemoryRouter initialEntries={['/notes/graph']}>
      <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
    </MemoryRouter>)
    await screen.findByRole('button', { name: 'Заметка: Filter note' })
    fireEvent.click(screen.getByRole('button', { name: 'Увеличить масштаб' }))
    const svg = document.querySelector('.graph-canvas-svg')
    fireEvent.pointerDown(svg, { pointerId: 3, clientX: 20, clientY: 30 })
    fireEvent.pointerMove(svg, { pointerId: 3, clientX: 50, clientY: 70 })
    fireEvent.pointerUp(svg, { pointerId: 3, clientX: 50, clientY: 70 })
    const cameraBeforeFilters = document.querySelector('[data-testid="graph-viewport"]').getAttribute('transform')
    fireEvent.click(screen.getByTestId('graph-filter-project'))
    fireEvent.click(screen.getByTestId('graph-relationship-filter-references'))
    expect(document.querySelector('[data-testid="graph-viewport"]').getAttribute('transform')).toBe(cameraBeforeFilters)
    fireEvent.click(screen.getByRole('button', { name: 'Заметка: Filter note' }))
    expect(await screen.findByRole('heading', { name: 'Filter note' })).toBeTruthy()
    expect(document.querySelector('[data-testid="graph-viewport"]').getAttribute('transform')).toBe(cameraBeforeFilters)
    fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }))
    await screen.findByRole('button', { name: 'Цель: Filter goal' })
    expect(document.querySelector('[data-testid="graph-viewport"]').getAttribute('transform')).toBe(cameraBeforeFilters)
  })

  it('stops the D3 simulation and removes its tick handler on unmount', async () => {
    const { result, unmount } = renderHook(() => useGraphSimulation([node], [], 800, 500))
    await waitFor(() => expect(result.current.simulationRef.current).not.toBeNull())
    const simulation = result.current.simulationRef.current.simulation
    const stop = vi.spyOn(simulation, 'stop')
    expect(simulation.on('tick.graph')).toBeTypeOf('function')
    unmount()
    expect(simulation.on('tick.graph')).toBeUndefined()
    expect(stop).toHaveBeenCalledOnce()
  })

  it('loads a graph page through the authenticated API client flow and navigates via router', async () => {
    getGraphPage.mockResolvedValue(loadedPage)
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes>
          <Route path="/notes/graph" element={<SvgGraphPage />} />
          <Route path="/tasks" element={<h1>Экран задачи</h1>} />
          <Route path="/notes" element={<h1>Заметки</h1>} />
        </Routes>
      </MemoryRouter>,
    )
    const graphNode = await screen.findByRole('button', { name: 'Задача: Прочитать главу' })
    fireEvent.click(graphNode)
    expect(await screen.findByRole('heading', { name: 'Прочитать главу' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Открыть элемент/ }))
    expect(await screen.findByRole('heading', { name: 'Экран задачи' })).toBeTruthy()
    expect(getGraphPage).toHaveBeenCalledWith(expect.objectContaining({ limit: 250, offset: 0 }))
  })

  it('shows API errors and retries the request', async () => {
    getGraphPage.mockRejectedValueOnce(new Error('API временно недоступен')).mockResolvedValueOnce(loadedPage)
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
      </MemoryRouter>,
    )
    expect((await screen.findByRole('alert')).textContent).toContain('API временно недоступен')
    fireEvent.click(screen.getByRole('button', { name: 'Попробовать снова' }))
    expect(await screen.findByRole('button', { name: 'Задача: Прочитать главу' })).toBeTruthy()
    expect(getGraphPage).toHaveBeenCalledTimes(2)
  })

  it('uses backend pagination instead of assuming one response is the whole graph', async () => {
    getGraphPage
      .mockResolvedValueOnce({ ...loadedPage, hasMore: true, totalNodes: 300 })
      .mockResolvedValueOnce({ ...loadedPage, offset: 250, hasMore: false })
    const { unmount } = render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
      </MemoryRouter>,
    )
    await screen.findByRole('button', { name: 'Следующая страница' })
    fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }))
    await waitFor(() => expect(getGraphPage).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1 })))
    unmount()
  })

  it('renders metadata for all four entity types and tolerates missing optional fields', () => {
    const examples = [
      { ...node, id: 'note:1', type: 'note', title: 'Research note', description: 'Note content', metadata: { updated_at: '2026-11-30' } },
      { ...node, id: 'project:2', type: 'project', title: 'Research project', status: 'active', metadata: { start_date: '2026-11-01', deadline: null } },
      { ...node, id: 'task:3', type: 'task', title: 'Review sources', status: 'In Progress', metadata: { project_id: null, deadline: null } },
      { ...node, id: 'goal:4', type: 'goal', title: 'Read monthly', description: 'Build a habit', status: 'active', metadata: { progress: 60, month_period: '2026-11' } },
    ]
    for (const example of examples) {
      const view = render(<GraphInspector node={example} onOpen={vi.fn()} />)
      expect(screen.getByRole('heading', { name: example.title })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Открыть элемент/ })).toBeTruthy()
      view.unmount()
    }
  })

  it('shows related nodes once and labels incoming and outgoing relationship types', () => {
    const project = { ...node, id: 'project:4', type: 'project', title: 'Project Alpha' }
    const goal = { ...node, id: 'goal:9', type: 'goal', title: 'Monthly goal' }
    const relatedNodes = [...new Map([project, project, goal].map((item) => [item.id, item])).values()]
    const edges = [...new Map([
      { id: 'edge-1', source: node.id, target: project.id, type: 'belongs_to', directed: true },
      { id: 'edge-1', source: node.id, target: project.id, type: 'belongs_to', directed: true },
      { id: 'edge-2', source: goal.id, target: node.id, type: 'references', directed: true },
    ].map((item) => [item.id, item])).values()]
    render(<GraphInspector node={node} details={{ node, related_nodes: relatedNodes, edges }} detailState="ready"
      relatedNodes={relatedNodes} edges={edges} onOpen={vi.fn()} onSelectRelated={vi.fn()} />)
    expect(screen.getAllByText('Project Alpha')).toHaveLength(1)
    expect(screen.getByText('Исходящая · Входит в')).toBeTruthy()
    expect(screen.getByText('Входящая · Ссылается')).toBeTruthy()
  })

  it('renders distinct SVG nodes and directional edge styles for every backend type', async () => {
    const nodes = [
      { ...node, id: 'note:1', type: 'note', title: 'Note' },
      { ...node, id: 'project:2', type: 'project', title: 'Project' },
      { ...node, id: 'task:3', type: 'task', title: 'Task' },
      { ...node, id: 'goal:4', type: 'goal', title: 'Goal' },
      { ...node, id: 'task:5', title: 'Task two' },
    ]
    const types = ['belongs_to', 'references', 'related_to', 'depends_on', 'blocks']
    const edges = types.map((type, index) => ({ id: `e${index}`, source: nodes[index % 4].id,
      target: nodes[index === 2 ? 4 : 4].id, type, directed: type !== 'related_to' }))
    render(<GraphCanvas nodes={nodes} edges={edges} selectedNodeId={null}
      onSelectNode={vi.fn()} onNavigateNode={vi.fn()} />)
    for (const [label, title] of [['Заметка', 'Note'], ['Проект', 'Project'], ['Задача', 'Task'], ['Цель', 'Goal']]) {
      expect(await screen.findByRole('button', { name: `${label}: ${title}` })).toBeTruthy()
    }
    for (const type of types) expect(document.querySelector(`[data-edge-type="${type}"]`)).toBeTruthy()
    expect(document.querySelector('[data-edge-type="related_to"]').getAttribute('marker-end')).toBeNull()
  })

  it('loads actual node details and navigates note, project, task, and goal nodes to supported routes', async () => {
    const examples = [
      { ...node, id: 'note:7', type: 'note', title: 'Note seven', navigation_target: '/notes' },
      { ...node, id: 'project:8', type: 'project', title: 'Project eight', navigation_target: '/projects/8' },
      { ...node, id: 'task:9', type: 'task', title: 'Task nine', navigation_target: '/tasks' },
      { ...node, id: 'goal:10', type: 'goal', title: 'Goal ten', navigation_target: '/goals' },
    ]
    const paths = ['/notes?note=7', '/projects/8', '/tasks?edit=9', '/goals']
    const destinationNames = ['Notes destination', 'Project destination', 'Task destination', 'Goal destination']
    for (let index = 0; index < examples.length; index += 1) {
      getGraphPage.mockResolvedValueOnce({ ...loadedPage, nodes: [examples[index]] })
      const { unmount } = render(
        <MemoryRouter initialEntries={['/notes/graph']}>
          <Routes>
            <Route path="/notes/graph" element={<SvgGraphPage />} />
            <Route path="/notes" element={<h1>Notes destination</h1>} />
            <Route path="/projects/:projectId" element={<h1>Project destination</h1>} />
            <Route path="/tasks" element={<h1>Task destination</h1>} />
            <Route path="/goals" element={<h1>Goal destination</h1>} />
          </Routes>
          <LocationProbe />
        </MemoryRouter>,
      )
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(examples[index].title) }))
      await waitFor(() => expect(getGraphNodeDetails).toHaveBeenCalledWith(examples[index].id, expect.anything()))
      fireEvent.click(screen.getByRole('button', { name: /Открыть элемент/ }))
      expect(await screen.findByRole('heading', { name: destinationNames[index] })).toBeTruthy()
      expect(screen.getByTestId('current-location').textContent).toBe(paths[index])
      unmount()
    }
  })

  it('opens the selected real note from the Notes collection response', async () => {
    const noteNode = { ...node, id: 'note:7', type: 'note', title: 'Source note', navigation_target: '/notes?note=7' }
    getGraphPage.mockResolvedValueOnce({ ...loadedPage, nodes: [noteNode] })
    getNotes.mockResolvedValueOnce([{ id: 7, title: 'Source note', content: 'Body with [[Target note]]', created_at: '2026-11-30T12:00:00' }])
    const router = createMemoryRouter([
      { path: '/notes/graph', element: <SvgGraphPage /> },
      { path: '/notes', element: <NotesPage /> },
    ], { initialEntries: ['/notes/graph'] })
    render(<RouterProvider router={router} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Заметка: Source note' }))
    await waitFor(() => expect(getGraphNodeDetails).toHaveBeenCalledWith('note:7', expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: /Открыть элемент/ }))
    expect(await screen.findByDisplayValue('Source note')).toBeTruthy()
    expect(screen.getByDisplayValue('Body with [[Target note]]')).toBeTruthy()
  })

  it('accumulates nodes and all edge pages while retaining dangling edges until their endpoint loads', async () => {
    const firstNode = { ...node, id: 'note:21', type: 'note', title: 'Page one note' }
    const duplicateFirstNode = { ...firstNode, title: 'Duplicate page one note' }
    const secondNode = { ...node, id: 'project:22', type: 'project', title: 'Page two project' }
    const crossPageEdge = { id: 'edge-cross', source: firstNode.id, target: secondNode.id, type: 'references', directed: true }
    const secondEdge = { id: 'edge-second', source: firstNode.id, target: secondNode.id, type: 'related_to', directed: false }
    getGraphPage
      .mockResolvedValueOnce({ ...loadedPage, nodes: [firstNode, duplicateFirstNode], hasMore: true, totalNodes: 2, offset: 0 })
      .mockResolvedValueOnce({ ...loadedPage, nodes: [secondNode, secondNode], hasMore: false, totalNodes: 2, offset: 2 })
    getGraphEdgesPage
      .mockResolvedValueOnce({ edges: [crossPageEdge], hasMore: true, nextCursor: 'edge-cursor-1', limit: 500 })
      .mockResolvedValueOnce({ edges: [crossPageEdge, secondEdge], hasMore: false, nextCursor: null, limit: 500 })
      .mockResolvedValueOnce({ edges: [crossPageEdge], hasMore: false, nextCursor: null, limit: 500 })

    const { result } = renderHook(() => useGraphData())
    await waitFor(() => expect(result.current.currentPageState?.edgeStatus).toBe('ready'))

    expect(result.current.canonicalGraph.nodes.size).toBe(1)
    expect(result.current.canonicalGraph.edges.size).toBe(2)
    expect(result.current.renderEdges).toHaveLength(0)
    expect(getGraphEdgesPage).toHaveBeenNthCalledWith(1, expect.objectContaining({
      nodeIds: [firstNode.id], cursor: null, limit: 500, signal: expect.any(AbortSignal),
    }))
    expect(getGraphEdgesPage).toHaveBeenNthCalledWith(2, expect.objectContaining({
      nodeIds: [firstNode.id], cursor: 'edge-cursor-1', limit: 500,
    }))
    expect(getGraphEdgesPage.mock.calls[1][0].nodeIds).toBe(getGraphEdgesPage.mock.calls[0][0].nodeIds)

    act(() => result.current.loadNext())
    await waitFor(() => expect(result.current.offset).toBe(2))
    await waitFor(() => expect(result.current.currentPageState?.edgeStatus).toBe('ready'))
    expect(result.current.canonicalGraph.nodes.size).toBe(2)
    expect(result.current.canonicalGraph.edges.size).toBe(2)
    expect(result.current.canonicalGraph.nodes.get(firstNode.id).title).toBe('Page one note')
    expect(result.current.renderEdges).toHaveLength(2)
  })

  it('keeps simulation inputs stable when an edge page adds only dangling edges', async () => {
    const firstNode = { ...node, id: 'note:27', type: 'note', title: 'Known endpoint' }
    const danglingEdge = { id: 'edge-dangling-only', source: firstNode.id, target: 'project:999', type: 'references', directed: true }
    let resolveEdgePage
    getGraphPage.mockResolvedValueOnce({ ...loadedPage, nodes: [firstNode], hasMore: false })
    getGraphEdgesPage.mockImplementationOnce(() => new Promise((resolve) => { resolveEdgePage = resolve }))

    const { result, unmount } = renderHook(() => {
      const graph = useGraphData()
      const simulation = useGraphSimulation(graph.nodes, graph.renderEdges, 800, 500)
      return { graph, simulation }
    })
    await waitFor(() => {
      expect(result.current.graph.currentPageState?.edgeStatus).toBe('loading')
      expect(result.current.simulation.simulationRef.current?.nodesInput).toBe(result.current.graph.nodes)
    })
    const nodesReference = result.current.graph.nodes
    const renderEdgesReference = result.current.graph.renderEdges
    const simulation = result.current.simulation.simulationRef.current.simulation
    const restart = vi.spyOn(simulation, 'restart')

    act(() => resolveEdgePage({ edges: [danglingEdge], hasMore: false, nextCursor: null, limit: 500 }))
    await waitFor(() => expect(result.current.graph.currentPageState?.edgeStatus).toBe('ready'))

    expect(result.current.graph.canonicalGraph.edges.has(danglingEdge.id)).toBe(true)
    expect(result.current.graph.nodes).toBe(nodesReference)
    expect(result.current.graph.renderEdges).toBe(renderEdgesReference)
    expect(restart).not.toHaveBeenCalled()
    unmount()
  })

  it('draws a cross-page edge only after both endpoint nodes are loaded', async () => {
    const firstNode = { ...node, id: 'note:25', type: 'note', title: 'Canvas source' }
    const secondNode = { ...node, id: 'project:26', type: 'project', title: 'Canvas target' }
    const crossPageEdge = { id: 'edge-canvas', source: firstNode.id, target: secondNode.id, type: 'references', directed: true }
    getGraphPage
      .mockResolvedValueOnce({ ...loadedPage, nodes: [firstNode], hasMore: true, totalNodes: 2, offset: 0 })
      .mockResolvedValueOnce({ ...loadedPage, nodes: [secondNode], hasMore: false, totalNodes: 2, offset: 1 })
    getGraphEdgesPage.mockResolvedValue({ edges: [crossPageEdge], hasMore: false, nextCursor: null, limit: 500 })

    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('button', { name: 'Заметка: Canvas source' })).toBeTruthy()
    expect(document.querySelector('[data-edge-type="references"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }))
    expect(await screen.findByRole('button', { name: 'Проект: Canvas target' })).toBeTruthy()
    await waitFor(() => expect(document.querySelector('[data-edge-type="references"]')).toBeTruthy())
  })

  it('does not refetch or duplicate cached pages when navigating back and forward', async () => {
    const firstNode = { ...node, id: 'note:31', type: 'note', title: 'Cached note' }
    const secondNode = { ...node, id: 'task:32', title: 'Cached task' }
    getGraphPage
      .mockResolvedValueOnce({ ...loadedPage, nodes: [firstNode], totalNodes: 2, hasMore: true, offset: 0 })
      .mockResolvedValueOnce({ ...loadedPage, nodes: [secondNode], totalNodes: 2, hasMore: false, offset: 1 })
    getGraphEdgesPage.mockResolvedValue({
      edges: [{ id: 'edge-cached', source: firstNode.id, target: secondNode.id, type: 'references', directed: true }],
      hasMore: false, nextCursor: null, limit: 500,
    })
    const { result } = renderHook(() => useGraphData())
    await waitFor(() => expect(result.current.currentPageState?.edgeStatus).toBe('ready'))
    act(() => result.current.loadNext())
    await waitFor(() => expect(result.current.offset).toBe(1))
    await waitFor(() => expect(result.current.currentPageState?.edgeStatus).toBe('ready'))
    act(() => result.current.loadPrevious())
    await waitFor(() => expect(result.current.offset).toBe(0))
    act(() => result.current.loadNext())
    await waitFor(() => expect(result.current.offset).toBe(1))

    expect(getGraphPage).toHaveBeenCalledTimes(2)
    expect(getGraphEdgesPage).toHaveBeenCalledTimes(2)
    expect(result.current.canonicalGraph.nodes.size).toBe(2)
    expect(result.current.canonicalGraph.edges.size).toBe(1)
  })

  it('aborts an in-flight stale node page when navigating back', async () => {
    const firstNode = { ...node, id: 'note:35', type: 'note', title: 'Current page' }
    let staleRequestSignal
    getGraphPage.mockResolvedValueOnce({ ...loadedPage, nodes: [firstNode], totalNodes: 2, hasMore: true, offset: 0 })
      .mockImplementationOnce(({ signal }) => {
        staleRequestSignal = signal
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Request aborted')), { once: true })
        })
      })
    getGraphEdgesPage.mockResolvedValue({ edges: [], hasMore: false, nextCursor: null, limit: 500 })

    const { result } = renderHook(() => useGraphData())
    await waitFor(() => expect(result.current.currentPageState?.edgeStatus).toBe('ready'))

    act(() => result.current.loadNext())
    await waitFor(() => expect(result.current.offset).toBe(1))
    await waitFor(() => expect(staleRequestSignal).toBeInstanceOf(AbortSignal))
    expect(staleRequestSignal.aborted).toBe(false)

    act(() => result.current.loadPrevious())
    await waitFor(() => expect(result.current.offset).toBe(0))
    expect(staleRequestSignal.aborted).toBe(true)
    expect(result.current.canonicalGraph.nodes.has(firstNode.id)).toBe(true)
  })

  it('preserves the loaded graph when the next node page fails', async () => {
    const firstNode = { ...node, id: 'note:41', type: 'note', title: 'Still available' }
    getGraphPage.mockResolvedValueOnce({ ...loadedPage, nodes: [firstNode], totalNodes: 2, hasMore: true, offset: 0 })
      .mockRejectedValueOnce(new Error('Next page failed'))
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('button', { name: 'Заметка: Still available' })).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Следующая страница' }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Next page failed')
    expect(screen.getByRole('button', { name: 'Заметка: Still available' })).toBeTruthy()
    expect(screen.getByText('Загружено 1 из 2')).toBeTruthy()
  })

  it('keeps partially loaded edges and retries edge pagination without reloading nodes', async () => {
    const firstNode = { ...node, id: 'note:51', type: 'note', title: 'Retry source' }
    const secondNode = { ...node, id: 'note:52', type: 'note', title: 'Retry target' }
    const edge = { id: 'edge-retry', source: firstNode.id, target: secondNode.id, type: 'references', directed: true }
    getGraphPage.mockResolvedValueOnce({ ...loadedPage, nodes: [firstNode, secondNode], hasMore: false })
    getGraphEdgesPage
      .mockResolvedValueOnce({ edges: [edge], hasMore: true, nextCursor: 'cursor-retry', limit: 500 })
      .mockRejectedValueOnce(new Error('Edge page failed'))
      .mockResolvedValueOnce({ edges: [edge], hasMore: false, nextCursor: null, limit: 500 })

    const { result } = renderHook(() => useGraphData())
    await waitFor(() => expect(result.current.currentPageState?.edgeStatus).toBe('error'))
    expect(result.current.canonicalGraph.edges.size).toBe(1)
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.currentPageState?.edgeStatus).toBe('ready'))
    expect(getGraphPage).toHaveBeenCalledOnce()
    expect(result.current.canonicalGraph.edges.size).toBe(1)
    expect(result.current.renderEdges).toHaveLength(1)
  })

  it('prevents an infinite loop when the edge API repeats its cursor', async () => {
    getGraphPage.mockResolvedValueOnce({ ...loadedPage, hasMore: false })
    getGraphEdgesPage.mockResolvedValue({
      edges: [], hasMore: true, nextCursor: 'same-cursor', limit: 500,
    })
    const { result } = renderHook(() => useGraphData())
    await waitFor(() => expect(result.current.currentPageState?.edgeStatus).toBe('error'))
    expect(getGraphEdgesPage).toHaveBeenCalledTimes(2)
    expect(result.current.currentPageState.edgeError).toContain('повторяющийся')
  })

  it('preserves D3 coordinates and velocity for existing nodes when new nodes and edges merge', async () => {
    const first = { ...node, id: 'note:61', type: 'note', title: 'Positioned node' }
    const second = { ...node, id: 'project:62', type: 'project', title: 'New node' }
    const firstEdges = []
    const { result, rerender, unmount } = renderHook(
      ({ nodes, edges }) => useGraphSimulation(nodes, edges, 800, 500),
      { initialProps: { nodes: [first], edges: firstEdges } },
    )
    await waitFor(() => expect(result.current.simulationRef.current).not.toBeNull())
    const simulation = result.current.simulationRef.current.simulation
    simulation.stop()
    const original = result.current.simulationRef.current.nodesById.get(first.id)
    Object.assign(original, { x: 123, y: 234, vx: 3, vy: -4 })

    rerender({ nodes: [first, second], edges: [
      { id: 'edge-position', source: first.id, target: second.id, type: 'belongs_to', directed: true },
    ] })

    const context = result.current.simulationRef.current
    expect(context.simulation).toBe(simulation)
    expect(context.nodesById.get(first.id)).toBe(original)
    expect([original.x, original.y, original.vx, original.vy]).toEqual([123, 234, 3, -4])
    expect(context.nodesById.has(second.id)).toBe(true)
    unmount()
  })

  it('publishes simulation positions as a keyed Map for Canvas lookup', async () => {
    const { result, unmount } = renderHook(() => useGraphSimulation([node], [], 800, 500))
    await waitFor(() => expect(result.current.positionsById.has(node.id)).toBe(true))
    const position = result.current.positionsById.get(node.id)
    expect(position).toEqual(expect.objectContaining({ id: node.id }))
    expect(Number.isFinite(position.x)).toBe(true)
    expect(Number.isFinite(position.y)).toBe(true)
    unmount()
  })

  it('does not restart D3 when only inspector state changes', async () => {
    const graphNodes = [node]
    const graphEdges = []
    const { result, rerender, unmount } = renderHook(
      ({ inspectorState }) => ({ ...useGraphSimulation(graphNodes, graphEdges, 800, 500), inspectorState }),
      { initialProps: { inspectorState: 'closed' } },
    )
    await waitFor(() => expect(result.current.simulationRef.current).not.toBeNull())
    const simulation = result.current.simulationRef.current.simulation
    const restart = vi.spyOn(simulation, 'restart')
    rerender({ inspectorState: 'open' })
    expect(result.current.simulationRef.current.simulation).toBe(simulation)
    expect(restart).not.toHaveBeenCalled()
    unmount()
  })

  it('does not restart D3 when only the derived visible node types change', async () => {
    const canonicalNodes = filterFixtureNodes
    const canonicalEdges = filterFixtureEdges
    const { result, rerender, unmount } = renderHook(
      ({ enabledTypes }) => ({
        visible: deriveVisibleGraph(canonicalNodes, canonicalEdges, enabledTypes),
        simulation: useGraphSimulation(canonicalNodes, canonicalEdges, 800, 500),
      }),
      { initialProps: { enabledTypes: new Set(['note', 'task', 'project', 'goal']) } },
    )
    await waitFor(() => expect(result.current.simulation.simulationRef.current).not.toBeNull())
    const simulation = result.current.simulation.simulationRef.current.simulation
    const restart = vi.spyOn(simulation, 'restart')

    rerender({ enabledTypes: new Set(['note', 'project', 'goal']) })

    expect(result.current.visible.nodes).toHaveLength(3)
    expect(result.current.simulation.simulationRef.current.simulation).toBe(simulation)
    expect(restart).not.toHaveBeenCalled()
    unmount()
  })

  it('does not restart D3 when only visible relationship types change', async () => {
    const canonicalNodes = relationshipFixtureNodes
    const canonicalEdges = relationshipFixtureEdges
    const { result, rerender, unmount } = renderHook(
      ({ enabledEdges }) => ({
        visible: deriveVisibleGraph(canonicalNodes, canonicalEdges, new Set(['note', 'task', 'project', 'goal']), enabledEdges),
        simulation: useGraphSimulation(canonicalNodes, canonicalEdges, 800, 500),
      }),
      { initialProps: { enabledEdges: new Set(['belongs_to', 'references', 'related_to', 'depends_on', 'blocks']) } },
    )
    await waitFor(() => expect(result.current.simulation.simulationRef.current).not.toBeNull())
    const simulation = result.current.simulation.simulationRef.current.simulation
    const restart = vi.spyOn(simulation, 'restart')

    rerender({ enabledEdges: new Set(['belongs_to', 'references', 'related_to', 'depends_on']) })

    expect(result.current.visible.edges).toHaveLength(4)
    expect(result.current.simulation.simulationRef.current.simulation).toBe(simulation)
    expect(restart).not.toHaveBeenCalled()
    unmount()
  })

  it('enables every backend relationship type by default', async () => {
    renderRelationshipGraph()
    await waitFor(() => expect(document.querySelectorAll('.graph-edges line')).toHaveLength(5))
    for (const type of ['belongs_to', 'references', 'related_to', 'depends_on', 'blocks']) {
      expect(screen.getByTestId(`graph-relationship-filter-${type}`).getAttribute('aria-pressed')).toBe('true')
    }
    expect(screen.getByText('Включено типов: 5 из 5')).toBeTruthy()
  })

  it.each(['belongs_to', 'references', 'related_to', 'depends_on', 'blocks'])(
    'independently hides only %s edges while retaining isolated nodes', async (type) => {
      renderRelationshipGraph()
      await waitFor(() => expect(document.querySelectorAll('.graph-edges line')).toHaveLength(5))
      fireEvent.click(screen.getByTestId(`graph-relationship-filter-${type}`))
      await waitFor(() => expect(document.querySelectorAll('.graph-edges line')).toHaveLength(4))
      expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(6)
      expect([...document.querySelectorAll('.graph-edges line')]
        .map((line) => line.getAttribute('data-edge-type'))).not.toContain(type)
      expect(screen.getByTestId(`graph-relationship-filter-${type}`).getAttribute('aria-pressed')).toBe('false')
      expect(getGraphPage).toHaveBeenCalledOnce()
      expect(getGraphEdgesPage).toHaveBeenCalledOnce()
    },
  )

  it('combines node and relationship filters and reset restores the derived graph without refetching', async () => {
    renderRelationshipGraph()
    await waitFor(() => expect(document.querySelectorAll('.graph-edges line')).toHaveLength(5))
    fireEvent.click(screen.getByTestId('graph-filter-project'))
    fireEvent.click(screen.getByTestId('graph-relationship-filter-depends_on'))
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(5))
    expect(document.querySelectorAll('.graph-edges line')).toHaveLength(1)
    expect([...document.querySelectorAll('.graph-edges line')].map((line) => line.getAttribute('data-edge-type')))
      .toEqual(['blocks'])

    fireEvent.click(screen.getByTestId('graph-filter-project'))
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры связей' }))
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(6))
    expect(document.querySelectorAll('.graph-edges line')).toHaveLength(5)
    expect(getGraphPage).toHaveBeenCalledOnce()
    expect(getGraphEdgesPage).toHaveBeenCalledOnce()
  })

  it('keeps Inspector and loaded pages usable while relationship filters change', async () => {
    const selected = relationshipFixtureNodes[0]
    getGraphPage
      .mockResolvedValueOnce({ ...loadedPage, nodes: relationshipFixtureNodes.slice(0, 3), edges: [], totalNodes: 6, hasMore: true })
      .mockResolvedValueOnce({ ...loadedPage, nodes: relationshipFixtureNodes.slice(3), edges: [], totalNodes: 6, hasMore: false, offset: 3 })
    getGraphEdgesPage.mockResolvedValue({ edges: relationshipFixtureEdges, hasMore: false, nextCursor: null, limit: 500 })
    getGraphNodeDetails.mockResolvedValue({ node: selected, related_nodes: [], edges: [] })
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Заметка: Filter note' }))
    expect(await screen.findByRole('heading', { name: 'Filter note' })).toBeTruthy()
    fireEvent.click(screen.getByTestId('graph-relationship-filter-references'))
    expect(screen.getByRole('heading', { name: 'Filter note' })).toBeTruthy()
    expect(getGraphNodeDetails).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }))
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(6))
    expect(getGraphPage).toHaveBeenCalledTimes(2)
    expect(getGraphEdgesPage).toHaveBeenCalledTimes(2)
    expect(document.querySelectorAll('.graph-edges line').length).toBeLessThan(5)
  })

  it('enables all four node type filters by default', async () => {
    renderFilteredGraph()
    for (const type of ['note', 'task', 'project', 'goal']) {
      expect((await screen.findByTestId(`graph-filter-${type}`)).getAttribute('aria-pressed')).toBe('true')
    }
    expect(screen.getByText('Включено типов: 4 из 4')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Сбросить фильтры' }).disabled).toBe(true)
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(4))
  })

  it.each([
    ['note', 'Заметка: Filter note'],
    ['task', 'Задача: Filter task'],
    ['project', 'Проект: Filter project'],
    ['goal', 'Цель: Filter goal'],
  ])('hides only %s nodes and their incident edges, then restores them', async (type, hiddenNodeLabel) => {
    renderFilteredGraph()
    await screen.findByRole('button', { name: hiddenNodeLabel })
    await waitFor(() => expect(document.querySelectorAll('.graph-edges line')).toHaveLength(4))

    const filter = screen.getByTestId(`graph-filter-${type}`)
    fireEvent.click(filter)
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(3))
    expect(screen.queryByRole('button', { name: hiddenNodeLabel })).toBeNull()
    expect(filter.getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => expect(document.querySelectorAll('.graph-edges line')).toHaveLength(2))

    fireEvent.click(filter)
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(4))
    expect(screen.getByRole('button', { name: hiddenNodeLabel })).toBeTruthy()
    await waitFor(() => expect(document.querySelectorAll('.graph-edges line')).toHaveLength(4))
    expect(getGraphPage).toHaveBeenCalledOnce()
    expect(getGraphEdgesPage).toHaveBeenCalledOnce()
  })

  it('derives a filtered view without mutating canonical graph Maps or dangling edges', () => {
    const danglingEdge = { id: 'edge-dangling', source: 'note:101', target: 'goal:999', type: 'references', directed: true }
    const canonicalNodes = new Map(filterFixtureNodes.map((item) => [item.id, item]))
    const canonicalEdges = new Map([...filterFixtureEdges, danglingEdge].map((item) => [item.id, item]))
    const nodesBefore = [...canonicalNodes.entries()]
    const edgesBefore = [...canonicalEdges.entries()]

    const visible = deriveVisibleGraph(
      [...canonicalNodes.values()], [...canonicalEdges.values()], new Set(['note', 'goal']),
    )

    expect(visible.nodes.map((item) => item.id)).toEqual(['note:101', 'goal:104'])
    expect(visible.edges.map((item) => item.id)).toEqual(['edge-goal-note'])
    expect(canonicalNodes.size).toBe(4)
    expect(canonicalEdges.size).toBe(5)
    expect([...canonicalNodes.entries()]).toEqual(nodesBefore)
    expect([...canonicalEdges.entries()]).toEqual(edgesBefore)
    expect(canonicalEdges.has('edge-dangling')).toBe(true)

    const relationshipFiltered = deriveVisibleGraph(
      [...canonicalNodes.values()], [...canonicalEdges.values()],
      new Set(['note', 'task', 'project', 'goal']), new Set(['belongs_to', 'related_to']),
    )
    expect(relationshipFiltered.nodes).toHaveLength(4)
    expect(relationshipFiltered.edges.map((item) => item.id)).toEqual(['edge-task-project', 'edge-project-goal'])
    expect(canonicalNodes.size).toBe(4)
    expect(canonicalEdges.size).toBe(5)
  })

  it('reset filters shows every node type without making another graph request', async () => {
    renderFilteredGraph()
    await screen.findByRole('button', { name: 'Заметка: Filter note' })
    fireEvent.click(screen.getByTestId('graph-filter-note'))
    fireEvent.click(screen.getByTestId('graph-filter-project'))
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }))
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(4))
    expect(screen.getByText('Включено типов: 4 из 4')).toBeTruthy()
    expect(getGraphPage).toHaveBeenCalledOnce()
    expect(getGraphEdgesPage).toHaveBeenCalledOnce()
  })

  it('hides Inspector details for a filtered selected node and restores them without refetching', async () => {
    const selectedNote = filterFixtureNodes[0]
    getGraphPage.mockResolvedValueOnce({ ...loadedPage, nodes: filterFixtureNodes, edges: filterFixtureEdges, totalNodes: 4 })
    getGraphEdgesPage.mockResolvedValue({ edges: filterFixtureEdges, hasMore: false, nextCursor: null, limit: 500 })
    getGraphNodeDetails.mockResolvedValue({ node: selectedNote, related_nodes: [], edges: [] })
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Заметка: Filter note' }))
    expect(await screen.findByRole('heading', { name: 'Filter note' })).toBeTruthy()
    expect(getGraphNodeDetails).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByTestId('graph-filter-note'))
    expect(await screen.findByRole('heading', { name: 'Элемент скрыт фильтрами' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Filter note' })).toBeNull()
    fireEvent.click(screen.getByTestId('graph-filter-note'))
    expect(await screen.findByRole('heading', { name: 'Filter note' })).toBeTruthy()
    expect(getGraphNodeDetails).toHaveBeenCalledOnce()
  })

  it('filters accumulated pages while preserving cross-page data for reactivation', async () => {
    const [noteNode, taskNode, projectNode, goalNode] = filterFixtureNodes
    getGraphPage
      .mockResolvedValueOnce({
        ...loadedPage, nodes: [noteNode, taskNode], edges: [filterFixtureEdges[0]],
        totalNodes: 4, hasMore: true, limit: 2, offset: 0,
      })
      .mockResolvedValueOnce({
        ...loadedPage, nodes: [projectNode, goalNode], edges: [filterFixtureEdges[2], filterFixtureEdges[3]],
        totalNodes: 4, hasMore: false, limit: 2, offset: 2,
      })
    getGraphEdgesPage
      .mockResolvedValueOnce({ edges: [filterFixtureEdges[0], filterFixtureEdges[1]], hasMore: false, nextCursor: null, limit: 500 })
      .mockResolvedValueOnce({ edges: filterFixtureEdges, hasMore: false, nextCursor: null, limit: 500 })
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes><Route path="/notes/graph" element={<SvgGraphPage />} /></Routes>
      </MemoryRouter>,
    )
    await screen.findByRole('button', { name: 'Задача: Filter task' })
    fireEvent.click(screen.getByTestId('graph-filter-project'))
    fireEvent.click(screen.getByRole('button', { name: 'Следующая страница' }))
    await screen.findByRole('button', { name: 'Цель: Filter goal' })
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(3))
    expect(screen.queryByRole('button', { name: 'Проект: Filter project' })).toBeNull()
    expect(document.querySelectorAll('.graph-edges line')).toHaveLength(2)

    fireEvent.click(screen.getByTestId('graph-filter-project'))
    await waitFor(() => expect(document.querySelectorAll('.graph-nodes .graph-node')).toHaveLength(4))
    expect(document.querySelectorAll('.graph-edges line')).toHaveLength(4)
    expect(getGraphPage).toHaveBeenCalledTimes(2)
    expect(getGraphEdgesPage).toHaveBeenCalledTimes(2)
  })
})
