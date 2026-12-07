import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import GraphCanvas from './GraphCanvas'
import GraphInspector from './GraphInspector'
import { deriveVisibleGraph } from './graphFilters'
import { searchGraphNodes } from './graphSearch'

vi.mock('./useGraphSimulation', () => ({
  useGraphSimulation: () => ({ positionsById: new Map(), simulationRef: { current: null } }),
}))

afterEach(() => cleanup())

function makeSyntheticGraph(size) {
  const types = ['note', 'task', 'project', 'goal']
  const relationships = ['references', 'related_to', 'depends_on', 'blocks', 'belongs_to']
  const nodes = Array.from({ length: size }, (_, index) => ({
    id: `${types[index % types.length]}:${index + 1}`,
    type: types[index % types.length],
    title: `Synthetic topic ${index + 1}`,
  }))
  const edges = Array.from({ length: size * 2 }, (_, index) => ({
    id: `edge:${index + 1}`,
    source: nodes[index % size].id,
    target: nodes[(index + 17) % size].id,
    type: relationships[index % relationships.length],
  }))
  return { nodes, edges }
}

describe('Knowledge Graph scalability checks', () => {
  it.each([100, 500, 1000, 2000])('search and derived filtering remain correct for %i synthetic nodes', (size) => {
    const { nodes, edges } = makeSyntheticGraph(size)
    const enabledTypes = new Set(['note', 'task', 'project', 'goal'])
    const enabledRelationships = new Set(['references', 'related_to', 'depends_on', 'blocks', 'belongs_to'])
    const search = searchGraphNodes(nodes, 'synthetic topic 1', enabledTypes)
    const expected = nodes.filter((node) => node.title.toLowerCase().includes('synthetic topic 1'))
    const graph = deriveVisibleGraph(nodes, edges, enabledTypes, enabledRelationships)

    expect(search.map((node) => node.id)).toEqual(expected.map((node) => node.id))
    expect(graph.nodes).toHaveLength(size)
    expect(graph.edges).toHaveLength(size * 2)
    expect(new Set(graph.nodes.map((node) => node.id)).size).toBe(size)
    expect(new Set(graph.edges.map((edge) => edge.id)).size).toBe(size * 2)
  })

  it('memoized Canvas and Inspector skip commits for unrelated parent state changes', () => {
    const nodes = []
    const edges = []
    const node = { id: 'note:1', type: 'note', title: 'Stable inspector' }
    const onSelectNode = vi.fn()
    const onNavigateNode = vi.fn()
    const onOpen = vi.fn()
    const onSelectRelated = vi.fn()
    const canvasRender = vi.spyOn(GraphCanvas.type, 'render')
    const inspectorRender = vi.spyOn(GraphInspector, 'type')
    const inspectorMemoized = GraphInspector.$$typeof === Symbol.for('react.memo')
    function ParentWithUnrelatedState() {
      const [query, setQuery] = useState('')
      return (
        <>
          <GraphCanvas nodes={nodes} edges={edges} simulationNodes={nodes} simulationEdges={edges}
            selectedNodeId={null} onSelectNode={onSelectNode} onNavigateNode={onNavigateNode} />
          <GraphInspector node={node} onOpen={onOpen} details={null} detailState="idle"
            relatedNodes={nodes} edges={edges} onSelectRelated={onSelectRelated} />
          <button type="button" onClick={() => setQuery('changed')} aria-label="change parent state">{query || 'change parent state'}</button>
        </>
      )
    }

    render(<ParentWithUnrelatedState />)
    const before = canvasRender.mock.calls.length
    const inspectorBefore = inspectorRender.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'change parent state' }))

    expect(canvasRender).toHaveBeenCalledTimes(before)
    expect(inspectorRender).toHaveBeenCalledTimes(inspectorBefore)
    expect(inspectorMemoized).toBe(true)
  })
})
import { useState } from 'react'
