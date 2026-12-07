import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import GraphCanvas from './GraphCanvas'
import GraphInspector from './GraphInspector'
import GraphLoadState from './GraphLoadState'
import { useGraphSimulation } from './useGraphSimulation'
import NotesGraphPage from '../../pages/NotesGraphPage'

vi.mock('./graphApi', () => ({ GRAPH_PAGE_SIZE: 250, getGraphPage: vi.fn(), getGraphNodeDetails: vi.fn() }))
vi.mock('../projects/projectsApi', () => ({ getProjectProgress: vi.fn() }))
vi.mock('../notes/notesApi', () => ({ getNotes: vi.fn() }))

import { getGraphNodeDetails, getGraphPage } from './graphApi'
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

beforeEach(() => {
  vi.clearAllMocks()
  getGraphNodeDetails.mockImplementation(async (id) => ({ node: { ...node, id }, related_nodes: [], edges: [] }))
  getProjectProgress.mockResolvedValue(null)
  getNotes.mockResolvedValue([])
})
afterEach(() => cleanup())

describe('Knowledge Graph frontend', () => {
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
          <Route path="/notes/graph" element={<NotesGraphPage />} />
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
        <Routes><Route path="/notes/graph" element={<NotesGraphPage />} /></Routes>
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
        <Routes><Route path="/notes/graph" element={<NotesGraphPage />} /></Routes>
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
            <Route path="/notes/graph" element={<NotesGraphPage />} />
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
    render(
      <MemoryRouter initialEntries={['/notes/graph']}>
        <Routes>
          <Route path="/notes/graph" element={<NotesGraphPage />} />
          <Route path="/notes" element={<NotesPage />} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Заметка: Source note' }))
    await waitFor(() => expect(getGraphNodeDetails).toHaveBeenCalledWith('note:7', expect.anything()))
    fireEvent.click(screen.getByRole('button', { name: /Открыть элемент/ }))
    expect(await screen.findByRole('heading', { name: 'Source note' })).toBeTruthy()
    expect(screen.getByText('Body with [[Target note]]', { selector: 'p' })).toBeTruthy()
  })
})
