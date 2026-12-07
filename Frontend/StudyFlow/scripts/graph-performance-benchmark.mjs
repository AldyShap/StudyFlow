import { performance } from 'node:perf_hooks'
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
} from 'd3-force'
import { deriveVisibleGraph } from '../src/features/graph/graphFilters.js'
import { searchGraphNodes } from '../src/features/graph/graphSearch.js'

const SIZES = [100, 500, 1000, 2000]
const BENCHMARK_RUNS = 15
const EDGE_PAGES = 10
const NODE_TYPES = ['note', 'task', 'project', 'goal']
const RELATIONSHIP_TYPES = ['references', 'related_to', 'depends_on', 'blocks', 'belongs_to']
const enabledTypes = new Set(NODE_TYPES)
const enabledRelationshipTypes = new Set(RELATIONSHIP_TYPES)

function median(values) {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.floor(sorted.length / 2)]
}

function measure(operation) {
  operation()
  const samples = []
  for (let run = 0; run < BENCHMARK_RUNS; run += 1) {
    const startedAt = performance.now()
    operation()
    samples.push(performance.now() - startedAt)
  }
  return Number(median(samples).toFixed(3))
}

function makeGraph(size) {
  const nodes = Array.from({ length: size }, (_, index) => ({
    id: `${NODE_TYPES[index % NODE_TYPES.length]}:${index + 1}`,
    type: NODE_TYPES[index % NODE_TYPES.length],
    title: `Synthetic topic ${index + 1}`,
  }))
  const edges = Array.from({ length: size * 2 }, (_, index) => ({
    id: `synthetic-edge:${index + 1}`,
    source: nodes[index % size].id,
    target: nodes[(index + 17) % size].id,
    type: RELATIONSHIP_TYPES[index % RELATIONSHIP_TYPES.length],
    directed: index % RELATIONSHIP_TYPES.length !== 1,
  }))
  return { nodes, edges }
}

function makeSimulation(nodes, edges) {
  const simulationNodes = nodes.map((node, index) => {
    const angle = index * Math.PI * (3 - Math.sqrt(5))
    const distance = 18 * Math.sqrt(index)
    return {
      id: node.id,
      x: 480 + Math.cos(angle) * distance,
      y: 320 + Math.sin(angle) * distance,
    }
  })
  const links = edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target }))
  const collisionRadius = Math.max(18, Math.min(25, 30 - nodes.length / 45)) + 10
  return forceSimulation(simulationNodes)
    .force('link', forceLink(links).id((node) => node.id).distance(105).strength(0.45))
    .force('charge', forceManyBody().strength(-390))
    .force('collide', forceCollide(collisionRadius).iterations(2))
    .force('center', forceCenter(480, 320))
    .stop()
}

function measureNodeIdPreparation(nodes, repeated) {
  const cachedNodeIds = repeated ? null : [...new Set(nodes.map((node) => node.id))]
  let nodeIds = cachedNodeIds
  for (let page = 0; page < EDGE_PAGES; page += 1) {
    if (repeated) nodeIds = [...new Set(nodes.map((node) => node.id))]
  }
  return nodeIds
}

function measureDuplicateMerge(nodes, edges, cloneBothMaps) {
  const canonicalNodes = new Map(nodes.map((node) => [node.id, node]))
  const canonicalEdges = new Map(edges.map((edge) => [edge.id, edge]))
  const batchNodes = nodes.slice(0, Math.min(250, nodes.length))
  const batchEdges = edges.slice(0, Math.min(500, edges.length))
  if (cloneBothMaps) {
    const nextNodes = new Map(canonicalNodes)
    const nextEdges = new Map(canonicalEdges)
    for (const node of batchNodes) if (!nextNodes.has(node.id)) nextNodes.set(node.id, node)
    for (const edge of batchEdges) if (!nextEdges.has(edge.id)) nextEdges.set(edge.id, edge)
    return nextNodes.size + nextEdges.size
  }
  let nextNodes = canonicalNodes
  let nextEdges = canonicalEdges
  for (const node of batchNodes) {
    if (nextNodes.has(node.id)) continue
    if (nextNodes === canonicalNodes) nextNodes = new Map(canonicalNodes)
    nextNodes.set(node.id, node)
  }
  for (const edge of batchEdges) {
    if (nextEdges.has(edge.id)) continue
    if (nextEdges === canonicalEdges) nextEdges = new Map(canonicalEdges)
    nextEdges.set(edge.id, edge)
  }
  return nextNodes.size + nextEdges.size
}

function measureNewEdgePageMerge(nodes, edges, cloneBothMaps) {
  const canonicalNodes = new Map(nodes.map((node) => [node.id, node]))
  const canonicalEdges = new Map(edges.map((edge) => [edge.id, edge]))
  const incomingEdges = Array.from({ length: 500 }, (_, index) => ({
    id: `new-page-edge:${index + 1}`,
    source: nodes[index % nodes.length].id,
    target: nodes[(index + 23) % nodes.length].id,
    type: RELATIONSHIP_TYPES[index % RELATIONSHIP_TYPES.length],
  }))
  if (cloneBothMaps) {
    const nextNodes = new Map(canonicalNodes)
    const nextEdges = new Map(canonicalEdges)
    for (const edge of incomingEdges) if (!nextEdges.has(edge.id)) nextEdges.set(edge.id, edge)
    return nextNodes.size + nextEdges.size
  }
  let nextEdges = canonicalEdges
  for (const edge of incomingEdges) {
    if (nextEdges.has(edge.id)) continue
    if (nextEdges === canonicalEdges) nextEdges = new Map(canonicalEdges)
    nextEdges.set(edge.id, edge)
  }
  return canonicalNodes.size + nextEdges.size
}

console.log('Synthetic graph benchmark; median of 15 runs. Times are milliseconds.')
console.log('Size | derive ms | search ms | D3 20 ticks ms | repeated IDs/10 pages ms | cached IDs/10 pages ms | new edge page baseline ms | new edge page COW ms | duplicate merge baseline ms | duplicate merge COW ms')

for (const size of SIZES) {
  const { nodes, edges } = makeGraph(size)
  const simulation = makeSimulation(nodes, edges)
  const derivedMs = measure(() => deriveVisibleGraph(nodes, edges, enabledTypes, enabledRelationshipTypes))
  const searchMs = measure(() => searchGraphNodes(nodes, 'synthetic topic 1', enabledTypes))
  const d3TickBatchMs = measure(() => simulation.tick(20))
  const repeatedIdsMs = measure(() => measureNodeIdPreparation(nodes, true))
  const cachedIdsMs = measure(() => measureNodeIdPreparation(nodes, false))
  const newEdgePageBaselineMs = measure(() => measureNewEdgePageMerge(nodes, edges, true))
  const newEdgePageCopyOnWriteMs = measure(() => measureNewEdgePageMerge(nodes, edges, false))
  const duplicateMergeBaselineMs = measure(() => measureDuplicateMerge(nodes, edges, true))
  const copyOnWriteMergeMs = measure(() => measureDuplicateMerge(nodes, edges, false))
  const result = deriveVisibleGraph(nodes, edges, enabledTypes, enabledRelationshipTypes)
  if (result.nodes.length !== size || result.edges.length !== size * 2) {
    throw new Error(`Synthetic benchmark fixture validation failed for ${size} nodes`)
  }
  console.log(`${size} | ${derivedMs} | ${searchMs} | ${d3TickBatchMs} | ${repeatedIdsMs} | ${cachedIdsMs} | ${newEdgePageBaselineMs} | ${newEdgePageCopyOnWriteMs} | ${duplicateMergeBaselineMs} | ${copyOnWriteMergeMs}`)
  simulation.stop()
}
