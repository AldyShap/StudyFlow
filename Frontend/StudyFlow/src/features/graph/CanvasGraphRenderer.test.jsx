import { describe, expect, it, vi } from 'vitest'
import { drawCanvasGraph, hitTestCanvasNode } from './CanvasGraphRenderer'

function canvasFixture() {
  const context = Object.fromEntries([
    'setTransform', 'clearRect', 'save', 'restore', 'translate', 'scale', 'beginPath', 'moveTo', 'lineTo',
    'closePath', 'arc', 'stroke', 'fill', 'setLineDash', 'strokeText', 'fillText', 'roundRect',
  ].map((method) => [method, vi.fn()]))
  context.measureText = vi.fn((text) => ({ width: text.length * 6 }))
  const canvas = { width: 0, height: 0, style: {}, dataset: {}, getContext: () => context }
  return { canvas, context }
}

const nodes = [
  { id: 'note:1', type: 'note', title: 'First node' },
  { id: 'task:2', type: 'task', title: 'Second node' },
]
const simulation = {
  nodesById: new Map([
    ['note:1', { id: 'note:1', x: 10, y: 20 }],
    ['task:2', { id: 'task:2', x: 110, y: 120 }],
  ]),
  linksById: new Map([['edge:1', { id: 'edge:1', source: nodes[0], target: nodes[1] }]]),
}

describe('Canvas graph renderer', () => {
  it('draws filtered edges and typed nodes with a DPR-scaled camera transform', () => {
    const { canvas, context } = canvasFixture()
    drawCanvasGraph(canvas, {
      nodes,
      edges: [
        { id: 'edge:1', source: 'note:1', target: 'task:2', type: 'references', directed: true },
        { id: 'edge:missing', source: 'note:1', target: 'note:missing', type: 'blocks' },
      ],
      simulation,
      transform: { x: 5, y: 7, k: 2 },
      width: 400,
      height: 300,
      dpr: 2,
      selectedNodeId: 'task:2',
    })

    expect(canvas.width).toBe(800)
    expect(canvas.height).toBe(600)
    expect(context.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0)
    expect(context.translate).toHaveBeenCalledWith(5, 7)
    expect(context.scale).toHaveBeenCalledWith(2, 2)
    expect(context.stroke).toHaveBeenCalledTimes(3) // One edge and two nodes.
    expect(context.setLineDash).toHaveBeenCalledWith([5, 4])
    expect(canvas.dataset.renderedFrame).toBe('1')
    expect(canvas.dataset.renderedNodes).toBe('2')
    expect(canvas.dataset.renderedEdges).toBe('1')
  })

  it('culls distant nodes and edges while preserving a segment crossing the viewport', () => {
    const offscreenNodes = [
      { id: 'note:left', type: 'note', title: 'Left' },
      { id: 'note:right', type: 'note', title: 'Right' },
      { id: 'note:far', type: 'note', title: 'Far' },
    ]
    const offscreenSimulation = {
      nodesById: new Map([
        ['note:left', { x: -400, y: 50 }],
        ['note:right', { x: 600, y: 50 }],
        ['note:far', { x: 1000, y: 400 }],
      ]),
      linksById: new Map(),
    }
    const { canvas, context } = canvasFixture()

    drawCanvasGraph(canvas, {
      nodes: offscreenNodes,
      edges: [
        { id: 'crossing', source: 'note:left', target: 'note:right', type: 'references' },
        { id: 'outside', source: 'note:right', target: 'note:far', type: 'references' },
      ],
      simulation: offscreenSimulation,
      transform: { x: 0, y: 0, k: 1 }, width: 100, height: 100, dpr: 1,
    })

    expect(canvas.dataset.renderedNodes).toBe('0')
    expect(canvas.dataset.renderedEdges).toBe('1')
    expect(context.stroke).toHaveBeenCalledTimes(1)
  })

  it('hit tests screen coordinates through the same camera transform', () => {
    expect(hitTestCanvasNode({ x: 30, y: 47 }, nodes, simulation, { x: 10, y: 7, k: 2 })).toBe(nodes[0])
    expect(hitTestCanvasNode({ x: 500, y: 500 }, nodes, simulation, { x: 10, y: 7, k: 2 })).toBeNull()
  })

  it.each([
    [{ x: 0, y: 0, k: 0.5 }, { x: 5, y: 10 }],
    [{ x: 0, y: 0, k: 2 }, { x: 20, y: 40 }],
  ])('keeps hit testing in CSS pixels at zoom %s', (transform, point) => {
    expect(hitTestCanvasNode(point, nodes, simulation, transform, { width: 400, height: 300 })).toBe(nodes[0])
  })

  it('selects the nearest overlapping visible node independent of array order', () => {
    const overlapping = [
      { id: 'note:far', type: 'note', title: 'Far' },
      { id: 'note:near', type: 'note', title: 'Near' },
    ]
    const positions = { nodesById: new Map([
      ['note:far', { x: 12, y: 20 }], ['note:near', { x: 10, y: 20 }],
    ]) }
    expect(hitTestCanvasNode({ x: 10, y: 20 }, overlapping, positions, { x: 0, y: 0, k: 1 })).toBe(overlapping[1])
    expect(hitTestCanvasNode({ x: 10, y: 20 }, [overlapping[1]], positions, { x: 0, y: 0, k: 1 })).toBe(overlapping[1])
  })

  it('rejects points outside the canvas and outside a typed node shape', () => {
    const task = { id: 'task:2', type: 'task', title: 'Diamond' }
    const taskSimulation = { nodesById: new Map([[task.id, { x: 50, y: 50 }]]) }
    expect(hitTestCanvasNode({ x: -1, y: 50 }, [task], taskSimulation, { x: 0, y: 0, k: 1 }, { width: 100, height: 100 })).toBeNull()
    expect(hitTestCanvasNode({ x: 66, y: 66 }, [task], taskSimulation, { x: 0, y: 0, k: 1 })).toBeNull()
  })

  it('limits dense-graph labels while keeping selected and hovered labels and a readable screen size', () => {
    const denseNodes = Array.from({ length: 1000 }, (_, index) => ({
      id: `note:${index}`, type: 'note', title: `Long synthetic label ${index}`,
    }))
    denseNodes[998].title = 'Hovered 998'
    denseNodes[999].title = 'Selected 999'
    const denseSimulation = { nodesById: new Map(denseNodes.map((node, index) => [node.id, { x: index * 30, y: 100 }])) }
    const { canvas, context } = canvasFixture()

    drawCanvasGraph(canvas, {
      nodes: denseNodes, edges: [], simulation: denseSimulation,
      transform: { x: 0, y: 0, k: 2 }, width: 120000, height: 300, dpr: 1,
      selectedNodeId: 'note:999', hoveredNodeId: 'note:998',
    })

    expect(context.fillText.mock.calls.length).toBeLessThanOrEqual(122)
    expect(context.font).toBe('550 5px system-ui, sans-serif')
    expect(context.fillText).toHaveBeenCalledWith(expect.stringContaining('998'), expect.any(Number), 104)
    expect(context.fillText).toHaveBeenCalledWith(expect.stringContaining('999'), expect.any(Number), 104)
  })
})
