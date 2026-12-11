import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import GraphCanvas from './GraphCanvas'

const node = { id: 'note:1', type: 'note', title: 'Canvas selectable' }
const simulation = {
  simulationNodes: [{ ...node, x: 20, y: 20 }],
  nodesById: new Map([[node.id, { ...node, x: 20, y: 20 }]]),
  displayPositions: new Map([[node.id, { id: node.id, x: 20, y: 20 }]]),
  linksById: new Map(),
}
const simulationRef = { current: simulation }
const positionsById = new Map([[node.id, { id: node.id, x: 20, y: 20 }]])
const useGraphSimulation = vi.fn(() => ({ positionsById, simulationRef }))

vi.mock('./useGraphSimulation', () => ({
  useGraphSimulation: (...args) => useGraphSimulation(...args),
}))

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function mockCanvasContext() {
  const context = Object.fromEntries([
    'setTransform', 'clearRect', 'save', 'restore', 'translate', 'scale', 'beginPath', 'moveTo', 'lineTo',
    'closePath', 'arc', 'stroke', 'fill', 'setLineDash', 'strokeText', 'fillText', 'roundRect',
  ].map((method) => [method, vi.fn()]))
  context.measureText = vi.fn((text) => ({ width: text.length * 6 }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
  return context
}

describe('GraphCanvas renderer switching', () => {
  it('switches visible geometry and keeps the D3 simulation instance and selection', () => {
    mockCanvasContext()
    const onSelectNode = vi.fn()
    const props = { nodes: [node], edges: [], simulationNodes: [node], simulationEdges: [],
      selectedNodeId: null, onSelectNode, onNavigateNode: vi.fn() }
    const view = render(<GraphCanvas {...props} renderer="svg" />)
    expect(view.container.querySelectorAll('.graph-node')).toHaveLength(1)
    const originalSimulation = simulationRef.current

    view.rerender(<GraphCanvas {...props} renderer="canvas" />)

    expect(simulationRef.current).toBe(originalSimulation)
    expect(view.container.querySelectorAll('.graph-node')).toHaveLength(0)
    expect(view.container.querySelectorAll('.graph-canvas-accessible [role="option"]')).toHaveLength(1)
    fireEvent.click(view.container.querySelector('.graph-canvas-svg'), { clientX: 20, clientY: 20 })
    expect(onSelectNode).toHaveBeenCalledWith(node)

    const activeOption = view.container.querySelector('.graph-canvas-accessible [role="option"]')
    view.rerender(<GraphCanvas {...props} edges={[{ id: 'edge:new', source: node.id, target: node.id }]} renderer="canvas" />)
    expect(view.container.querySelector('.graph-canvas-accessible [role="option"]')).toBe(activeOption)
  })

  it('updates hover only when the target node changes and hides the tooltip on leave', () => {
    mockCanvasContext()
    const onSelectNode = vi.fn()
    const view = render(<GraphCanvas nodes={[node]} edges={[]} selectedNodeId={null}
      onSelectNode={onSelectNode} onNavigateNode={vi.fn()} renderer="canvas" />)
    const renderSpy = vi.spyOn(GraphCanvas.type, 'render')
    const svg = view.container.querySelector('.graph-canvas-svg')

    fireEvent.pointerMove(svg, { clientX: 20, clientY: 20 })
    expect(view.getByRole('tooltip').textContent).toContain('Canvas selectable')
    const firstHoverRenderCount = renderSpy.mock.calls.length
    fireEvent.pointerMove(svg, { clientX: 21, clientY: 20 })
    expect(renderSpy).toHaveBeenCalledTimes(firstHoverRenderCount)
    view.rerender(<GraphCanvas nodes={[]} edges={[]} selectedNodeId={null}
      onSelectNode={onSelectNode} onNavigateNode={vi.fn()} renderer="canvas" />)
    expect(view.queryByRole('tooltip')).toBeNull()
    fireEvent.pointerLeave(svg)
    expect(view.queryByRole('tooltip')).toBeNull()
    renderSpy.mockRestore()
  })

  it('supports roving keyboard focus and selection in Canvas mode', () => {
    mockCanvasContext()
    const second = { id: 'task:2', type: 'task', title: 'Keyboard target' }
    simulation.nodesById.set(second.id, { ...second, x: 80, y: 80 })
    positionsById.set(second.id, { ...second, x: 80, y: 80 })
    const onSelectNode = vi.fn()
    const view = render(<GraphCanvas nodes={[node, second]} edges={[]} selectedNodeId={null}
      onSelectNode={onSelectNode} onNavigateNode={vi.fn()} renderer="canvas" />)
    const listbox = view.getByRole('listbox', { name: 'Узлы графа: 2' })
    listbox.focus()
    fireEvent.keyDown(listbox, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(listbox)
    let option = view.getByRole('option', { name: 'Задача: Keyboard target' })
    expect(option.getAttribute('aria-posinset')).toBe('2')
    expect(option.getAttribute('aria-setsize')).toBe('2')
    fireEvent.keyDown(listbox, { key: ' ' })
    expect(onSelectNode).toHaveBeenCalledWith(second)
    fireEvent.keyDown(listbox, { key: 'ArrowUp' })
    expect(view.getByRole('option', { name: 'Заметка: Canvas selectable' }).getAttribute('aria-posinset')).toBe('1')
    fireEvent.keyDown(listbox, { key: 'Enter' })
    expect(onSelectNode).toHaveBeenLastCalledWith(node)
    fireEvent.keyDown(listbox, { key: 'End' })
    view.rerender(<GraphCanvas nodes={[node]} edges={[]} selectedNodeId={null}
      onSelectNode={onSelectNode} onNavigateNode={vi.fn()} renderer="canvas" />)
    expect(document.activeElement).toBe(listbox)
    expect(view.getByRole('option', { name: 'Заметка: Canvas selectable' }).getAttribute('aria-posinset')).toBe('1')
    simulation.nodesById.delete(second.id)
    positionsById.delete(second.id)
  })

  it('virtualizes accessible options while keeping every node keyboard reachable', () => {
    mockCanvasContext()
    const manyNodes = Array.from({ length: 2000 }, (_, index) => ({
      id: `note:${index}`, type: 'note', title: `Accessible node ${index + 1}`,
    }))
    const onSelectNode = vi.fn()
    const view = render(<GraphCanvas nodes={manyNodes} edges={[]} selectedNodeId={null}
      onSelectNode={onSelectNode} onNavigateNode={vi.fn()} renderer="canvas" />)
    const listbox = view.getByRole('listbox', { name: 'Узлы графа: 2000' })
    expect(listbox.querySelectorAll('[role="option"]')).toHaveLength(1)
    expect(view.getByRole('option', { name: 'Заметка: Accessible node 1' }).getAttribute('aria-setsize')).toBe('2000')

    fireEvent.focus(listbox)
    fireEvent.keyDown(listbox, { key: 'End' })
    const finalOption = view.getByRole('option', { name: 'Заметка: Accessible node 2000' })
    expect(finalOption.getAttribute('aria-posinset')).toBe('2000')
    fireEvent.keyDown(listbox, { key: 'Enter' })
    expect(onSelectNode).toHaveBeenCalledWith(manyNodes[1999])
  })

  it('keeps SVG event surface and Canvas drawing synchronized during camera zoom', async () => {
    const context = mockCanvasContext()
    const canvasRef = { current: null }
    const view = render(<GraphCanvas ref={canvasRef} nodes={[node]} edges={[]} selectedNodeId={null}
      onSelectNode={vi.fn()} onNavigateNode={vi.fn()} renderer="canvas" />)

    act(() => canvasRef.current.zoomBy(1.2))

    expect(view.getByTestId('graph-viewport').getAttribute('transform')).toBe('translate(-96 -64) scale(1.2)')
    await waitFor(() => expect(context.translate).toHaveBeenCalledWith(-96, -64))
    expect(context.scale).toHaveBeenCalledWith(1.2, 1.2)
  })

  it('cancels a scheduled Canvas frame when unmounted', () => {
    mockCanvasContext()
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame')
    const view = render(<GraphCanvas nodes={[node]} edges={[]} selectedNodeId={null}
      onSelectNode={vi.fn()} onNavigateNode={vi.fn()} renderer="canvas" />)

    view.unmount()

    expect(cancelFrame).toHaveBeenCalledWith(expect.any(Number))
  })
})
