import { useEffect, useRef, useState } from 'react'
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
} from 'd3-force'

const TICK_INTERVAL_MS = 36

export function useGraphSimulation(nodes, edges, width, height, resetKey = 0) {
  const [positions, setPositions] = useState([])
  const simulationRef = useRef(null)

  useEffect(() => {
    if (!nodes.length || width <= 0 || height <= 0) {
      simulationRef.current = null
      return undefined
    }

    const radius = Math.max(18, Math.min(25, 30 - nodes.length / 45))
    const simulationNodes = nodes.map((node, index) => {
      const angle = index * Math.PI * (3 - Math.sqrt(5))
      const distance = 18 * Math.sqrt(index)
      return {
        id: node.id,
        x: width / 2 + Math.cos(angle) * distance,
        y: height / 2 + Math.sin(angle) * distance,
      }
    })
    const links = edges
      .filter((edge) => edge.source && edge.target)
      .map((edge) => ({ source: edge.source, target: edge.target }))
    const simulation = forceSimulation(simulationNodes)
      .force('link', forceLink(links).id((node) => node.id).distance(105).strength(0.45))
      .force('charge', forceManyBody().strength(-390))
      .force('collide', forceCollide(radius + 10).iterations(2))
      .force('center', forceCenter(width / 2, height / 2))
      .alpha(1)
      .alphaMin(0.06)
      .stop()

    const nodesById = new Map(simulationNodes.map((node) => [node.id, node]))
    simulationRef.current = { simulation, nodesById }
    let animationFrame = 0
    let lastUpdate = 0
    simulation.on('tick.graph', () => {
      const now = performance.now()
      if (now - lastUpdate < TICK_INTERVAL_MS) return
      lastUpdate = now
      cancelAnimationFrame(animationFrame)
      animationFrame = requestAnimationFrame(() => {
        setPositions(simulationNodes.map(({ id, x, y }) => ({ id, x, y })))
      })
    })
    simulation.restart()

    return () => {
      simulation.on('tick.graph', null)
      simulation.stop()
      cancelAnimationFrame(animationFrame)
      if (simulationRef.current?.simulation === simulation) simulationRef.current = null
    }
  }, [nodes, edges, width, height, resetKey])

  return { positions, simulationRef }
}
