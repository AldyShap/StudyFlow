import { useEffect, useRef, useState } from 'react'
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
} from 'd3-force'

function renderInterval(nodeCount) {
  if (nodeCount > 600) return 50
  if (nodeCount > 300) return 36
  return 36
}

function initialPosition(index, width, height) {
  const angle = index * Math.PI * (3 - Math.sqrt(5))
  const distance = 18 * Math.sqrt(index)
  return { x: width / 2 + Math.cos(angle) * distance, y: height / 2 + Math.sin(angle) * distance }
}

function collisionRadius(nodeCount) {
  return Math.max(18, Math.min(25, 30 - nodeCount / 45)) + 10
}

function createNodeRecords(nodes, width, height) {
  return nodes.map((node, index) => ({ id: node.id, ...initialPosition(index, width, height) }))
}

function snapshotPositions(nodesById) {
  return new Map([...nodesById].map(([id, node]) => [id, { id, x: node.x, y: node.y }]))
}

function profileForce(name, force) {
  if (typeof window === 'undefined' || !window.__GRAPH_FORCE_PROFILING__) return force
  const profiled = (alpha) => {
    const started = performance.now()
    const tickMetrics = window.__GRAPH_TICK_METRICS__
    if (tickMetrics && tickMetrics.activeStartedAt == null) tickMetrics.activeStartedAt = started
    force(alpha)
    const timings = window.__GRAPH_FORCE_TIMINGS__
    if (timings) (timings[name] ??= []).push(performance.now() - started)
  }
  profiled.initialize = (...args) => force.initialize?.(...args)
  return profiled
}

export function useGraphSimulation(nodes, edges, width, height, resetKey = 0, onTick) {
  const [positionsById, setPositionsById] = useState(() => new Map())
  const simulationRef = useRef(null)
  const inputRef = useRef({ nodes, edges, width, height })

  useEffect(() => {
    inputRef.current = { nodes, edges, width, height }
  }, [nodes, edges, width, height])

  useEffect(() => {
    const input = inputRef.current
    const simulationNodes = createNodeRecords(input.nodes, input.width, input.height)
    const links = input.edges
      .filter((edge) => edge.source && edge.target)
      .map((edge) => ({ id: edge.id, source: edge.source, target: edge.target }))
    const linkForce = forceLink(links).id((node) => node.id).distance(105).strength(0.45)
    const collisionForce = forceCollide(collisionRadius(simulationNodes.length)).iterations(1)
    const centerForce = forceCenter(input.width / 2, input.height / 2)
    const chargeForce = forceManyBody().strength(-390).theta(1.05).distanceMax(520)
    const simulation = forceSimulation(simulationNodes)
      .force('link', profileForce('link', linkForce))
      .force('charge', profileForce('charge', chargeForce))
      .force('collide', profileForce('collide', collisionForce))
      .force('center', profileForce('center', centerForce))
      .alpha(1)
      .alphaMin(0.06)
      .stop()

    const context = {
      simulation,
      simulationNodes,
      nodesById: new Map(simulationNodes.map((node) => [node.id, node])),
      linksById: new Map(links.map((link) => [String(link.id), link])),
      linkForce,
      collisionForce,
      centerForce,
      nodesInput: input.nodes,
      edgesInput: input.edges,
      width: input.width,
      height: input.height,
      publishedPositions: false,
      displayPositions: snapshotPositions(new Map(simulationNodes.map((node) => [node.id, node]))),
    }
    simulationRef.current = context

    let animationFrame = 0
    let lastUpdate = 0
    const tickIntervalMs = renderInterval(simulationNodes.length)
    simulation.on('tick.graph', () => {
      const now = performance.now()
      const tickMetrics = typeof window === 'undefined' ? null : window.__GRAPH_TICK_METRICS__
      if (tickMetrics && tickMetrics.activeStartedAt != null) {
        tickMetrics.durationsMs.push(now - tickMetrics.activeStartedAt)
        tickMetrics.activeStartedAt = null
      }
      if (now - lastUpdate < tickIntervalMs) return
      lastUpdate = now
      cancelAnimationFrame(animationFrame)
      animationFrame = requestAnimationFrame(() => {
        for (const [id, node] of context.nodesById) {
          const position = context.displayPositions.get(id)
          if (position) {
            position.x = node.x
            position.y = node.y
          }
        }
        if (!context.publishedPositions) {
          context.publishedPositions = true
          setPositionsById(new Map(context.displayPositions))
        }
        onTick?.(context)
      })
    })
    simulation.restart()

    return () => {
      simulation.on('tick.graph', null)
      simulation.stop()
      cancelAnimationFrame(animationFrame)
      if (simulationRef.current === context) simulationRef.current = null
    }
  }, [onTick, resetKey])

  useEffect(() => {
    const context = simulationRef.current
    if (!context) return

    const nodesChanged = context.nodesInput !== nodes
    const edgesChanged = context.edgesInput !== edges
    const sizeChanged = context.width !== width || context.height !== height
    if (!nodesChanged && !edgesChanged && !sizeChanged) return

    const nodesById = new Map()
    const simulationNodes = nodes.map((node, index) => {
      const existing = context.nodesById.get(node.id)
      const simulationNode = existing ?? { id: node.id, ...initialPosition(index, width, height) }
      nodesById.set(node.id, simulationNode)
      return simulationNode
    })
    const linksById = new Map()
    const links = edges
      .filter((edge) => edge.source && edge.target && nodesById.has(edge.source) && nodesById.has(edge.target))
      .map((edge) => {
        const id = String(edge.id)
        const existing = context.linksById.get(id)
        const link = existing ?? { id, source: edge.source, target: edge.target }
        linksById.set(id, link)
        return link
      })

    context.simulationNodes = simulationNodes
    context.nodesById = nodesById
    context.linksById = linksById
    context.nodesInput = nodes
    context.edgesInput = edges
    context.width = width
    context.height = height
    context.simulation.nodes(simulationNodes)
    context.linkForce.links(links)
    context.collisionForce.radius(collisionRadius(simulationNodes.length))
    context.centerForce.x(width / 2).y(height / 2)

    context.displayPositions = snapshotPositions(nodesById)
    setPositionsById(new Map(context.displayPositions))

    if (nodesChanged || edgesChanged) context.simulation.alpha(0.35).restart()
    else context.simulation.alpha(Math.max(context.simulation.alpha(), 0.12)).restart()
  }, [nodes, edges, width, height, resetKey])

  return { positionsById, simulationRef }
}
