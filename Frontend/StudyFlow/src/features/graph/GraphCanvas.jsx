import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { useGraphSimulation } from './useGraphSimulation'
import { EDGE_STYLES, NODE_STYLES } from './graphStyles'
import {
  clampGraphZoom, GRAPH_VIEW_PADDING, INITIAL_GRAPH_VIEW, MAX_GRAPH_ZOOM,
} from './graphView'

const NODE_RADIUS = 18
const NODE_BOUND_RADIUS = 20

function getPositionBounds(targetNodes, positionById) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let count = 0
  for (const node of targetNodes) {
    const position = positionById.get(node.id)
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) continue
    minX = Math.min(minX, position.x)
    maxX = Math.max(maxX, position.x)
    minY = Math.min(minY, position.y)
    maxY = Math.max(maxY, position.y)
    count += 1
  }
  return count ? { minX, maxX, minY, maxY } : null
}

function shortTitle(title, maxLength = 20) {
  return title.length > maxLength ? `${title.slice(0, maxLength - 1)}…` : title
}

function NodeShape({ type, color }) {
  if (type === 'project') {
    return <rect x="-17" y="-14" width="34" height="28" rx="8" fill={color} />
  }
  if (type === 'task') {
    return <polygon points="0,-20 19,0 0,20 -19,0" fill={color} />
  }
  if (type === 'goal') {
    return <polygon points="-10,-18 10,-18 20,0 10,18 -10,18 -20,0" fill={color} />
  }
  return <circle r={NODE_RADIUS} fill={color} />
}

function pointerPosition(event, svg, width, height) {
  const bounds = svg.getBoundingClientRect()
  const scaleX = bounds.width ? width / bounds.width : 1
  const scaleY = bounds.height ? height / bounds.height : 1
  return { x: (event.clientX - bounds.left) * scaleX, y: (event.clientY - bounds.top) * scaleY }
}

const GraphCanvas = forwardRef(function GraphCanvas(props, ref) {
  const { nodes, edges, selectedNodeId, onSelectNode, onNavigateNode, onZoomChange } = props
  const simulationNodes = props.simulationNodes ?? nodes
  const simulationEdges = props.simulationEdges ?? edges
  const containerRef = useRef(null)
  const svgRef = useRef(null)
  const gestureRef = useRef(null)
  const pendingCenterRef = useRef(null)
  const transformAnimationRef = useRef(null)
  const [size, setSize] = useState({ width: 960, height: 640 })
  const [transform, setTransform] = useState(INITIAL_GRAPH_VIEW)
  const [isTransformAnimated, setIsTransformAnimated] = useState(false)
  const [hoveredNode, setHoveredNode] = useState(null)
  const { positions, simulationRef } = useGraphSimulation(
    simulationNodes, simulationEdges, size.width, size.height,
  )

  function transitionTransform(nextTransform) {
    setIsTransformAnimated(true)
    setTransform(nextTransform)
    clearTimeout(transformAnimationRef.current)
    transformAnimationRef.current = setTimeout(() => setIsTransformAnimated(false), 220)
  }

  useEffect(() => () => clearTimeout(transformAnimationRef.current), [])

  useEffect(() => {
    onZoomChange?.(transform.k)
  }, [onZoomChange, transform.k])

  const positionById = useMemo(() => new Map(positions.map((position) => [position.id, position])), [positions])
  useEffect(() => {
    const pendingId = pendingCenterRef.current
    const position = pendingId ? positionById.get(pendingId) : null
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return
    transitionTransform((current) => {
      const k = clampGraphZoom(Math.max(current.k, 1.2))
      return { k, x: size.width / 2 - position.x * k, y: size.height / 2 - position.y * k }
    })
    pendingCenterRef.current = null
  }, [positionById, size])
  const connectedIds = useMemo(() => {
    if (!selectedNodeId) return new Set()
    const connected = new Set([selectedNodeId])
    edges.forEach((edge) => {
      if (edge.source === selectedNodeId) connected.add(edge.target)
      if (edge.target === selectedNodeId) connected.add(edge.source)
    })
    return connected
  }, [edges, selectedNodeId])

  useImperativeHandle(ref, () => ({
    fitToView(targetNodes = nodes) {
      const bounds = getPositionBounds(targetNodes, positionById)
      if (!bounds) return false
      const minX = bounds.minX - NODE_BOUND_RADIUS
      const maxX = bounds.maxX + NODE_BOUND_RADIUS
      const minY = bounds.minY - NODE_BOUND_RADIUS
      const maxY = bounds.maxY + NODE_BOUND_RADIUS
      const graphWidth = Math.max(1, maxX - minX)
      const graphHeight = Math.max(1, maxY - minY)
      const availableWidth = Math.max(1, size.width - GRAPH_VIEW_PADDING * 2)
      const availableHeight = Math.max(1, size.height - GRAPH_VIEW_PADDING * 2)
      const k = clampGraphZoom(Math.min(availableWidth / graphWidth, availableHeight / graphHeight, MAX_GRAPH_ZOOM))
      transitionTransform({
        k,
        x: size.width / 2 - ((minX + maxX) / 2) * k,
        y: size.height / 2 - ((minY + maxY) / 2) * k,
      })
      return true
    },
    centerView(targetNodes = nodes) {
      const bounds = getPositionBounds(targetNodes, positionById)
      if (!bounds) return false
      const centerX = (bounds.minX + bounds.maxX) / 2
      const centerY = (bounds.minY + bounds.maxY) / 2
      transitionTransform((current) => ({
        ...current,
        x: size.width / 2 - centerX * current.k,
        y: size.height / 2 - centerY * current.k,
      }))
      return true
    },
    centerOnNode(nodeId) {
      const position = positionById.get(nodeId)
      if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
        pendingCenterRef.current = simulationNodes.some((node) => node.id === nodeId) ? nodeId : null
        return false
      }
      pendingCenterRef.current = null
      const k = clampGraphZoom(Math.max(transform.k, 1.2))
      transitionTransform({ k, x: size.width / 2 - position.x * k, y: size.height / 2 - position.y * k })
      return true
    },
    resetView() {
      pendingCenterRef.current = null
      transitionTransform({ ...INITIAL_GRAPH_VIEW })
    },
    zoomBy(factor) {
      transitionTransform((current) => {
        const k = clampGraphZoom(current.k * factor)
        const ratio = k / current.k
        return { k, x: size.width / 2 - (size.width / 2 - current.x) * ratio,
          y: size.height / 2 - (size.height / 2 - current.y) * ratio }
      })
    },
  }), [nodes, positionById, simulationNodes, size, transform.k])

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !containerRef.current) return undefined
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setSize({ width, height })
    })
    observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [])

  function startPan(event) {
    if (event.target !== svgRef.current && event.target.dataset?.canvasBackground !== 'true') return
    const point = pointerPosition(event, svgRef.current, size.width, size.height)
    gestureRef.current = { kind: 'pan', startX: point.x, startY: point.y, transform }
    svgRef.current.setPointerCapture?.(event.pointerId)
  }

  function startDrag(event, node) {
    event.stopPropagation()
    const point = pointerPosition(event, svgRef.current, size.width, size.height)
    const simulationNode = simulationRef.current?.nodesById.get(node.id)
    if (!simulationNode) return
    const world = { x: (point.x - transform.x) / transform.k, y: (point.y - transform.y) / transform.k }
    simulationNode.fx = world.x
    simulationNode.fy = world.y
    gestureRef.current = { kind: 'drag', nodeId: node.id, transform }
    svgRef.current.setPointerCapture?.(event.pointerId)
  }

  function movePointer(event) {
    const gesture = gestureRef.current
    if (!gesture) return
    const point = pointerPosition(event, svgRef.current, size.width, size.height)
    if (gesture.kind === 'pan') {
      setTransform({ ...gesture.transform, x: gesture.transform.x + point.x - gesture.startX,
        y: gesture.transform.y + point.y - gesture.startY })
      return
    }
    if (gesture.kind === 'drag') {
      const simulationNode = simulationRef.current?.nodesById.get(gesture.nodeId)
      if (!simulationNode) return
      simulationNode.fx = (point.x - transform.x) / transform.k
      simulationNode.fy = (point.y - transform.y) / transform.k
      simulationRef.current.simulation.alpha(0.18).restart()
    }
  }

  function endPointer() {
    const gesture = gestureRef.current
    if (gesture?.kind === 'drag') {
      const simulationNode = simulationRef.current?.nodesById.get(gesture.nodeId)
      if (simulationNode) {
        simulationNode.fx = null
        simulationNode.fy = null
      }
    }
    gestureRef.current = null
  }

  function zoomAt(event) {
    event.preventDefault()
    const point = pointerPosition(event, svgRef.current, size.width, size.height)
    transitionTransform((current) => {
      const k = clampGraphZoom(current.k * (event.deltaY < 0 ? 1.12 : 1 / 1.12))
      const ratio = k / current.k
      return { k, x: point.x - (point.x - current.x) * ratio,
        y: point.y - (point.y - current.y) * ratio }
    })
  }

  return (
    <div className="graph-canvas" ref={containerRef} data-testid="graph-canvas">
      <svg
        ref={svgRef}
        className="graph-canvas-svg"
        viewBox={`0 0 ${size.width} ${size.height}`}
        role="group"
        aria-label="Интерактивный граф знаний"
        onPointerDown={startPan}
        onPointerMove={movePointer}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onWheel={zoomAt}
        onClick={(event) => {
          if (event.target === svgRef.current || event.target.dataset?.canvasBackground === 'true') {
            pendingCenterRef.current = null
            onSelectNode(null)
          }
        }}
      >
        <defs>
          <marker id="graph-arrow" viewBox="0 -5 10 10" refX="9" refY="0" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,-5L10,0L0,5" fill="context-stroke" />
          </marker>
        </defs>
        <rect width={size.width} height={size.height} fill="transparent" data-canvas-background="true" />
        <g className={`graph-viewport${isTransformAnimated ? ' is-animated' : ''}`} data-testid="graph-viewport"
          transform={`translate(${transform.x} ${transform.y}) scale(${transform.k})`}>
          <g className="graph-edges">
            {edges.map((edge) => {
              const source = positionById.get(edge.source)
              const target = positionById.get(edge.target)
              if (!source || !target) return null
              const style = EDGE_STYLES[edge.type] ?? EDGE_STYLES.related_to
              const active = !selectedNodeId || edge.source === selectedNodeId || edge.target === selectedNodeId
              return (
                <line key={edge.id} x1={source.x} y1={source.y} x2={target.x} y2={target.y}
                  stroke={style.color} strokeDasharray={style.dash} strokeWidth={active ? 1.8 : 1}
                  opacity={active ? 0.75 : 0.12} markerEnd={edge.directed ? 'url(#graph-arrow)' : undefined}
                  data-edge-type={edge.type} />
              )
            })}
          </g>
          <g className="graph-nodes">
            {nodes.map((node) => {
              const position = positionById.get(node.id)
              if (!position) return null
              const style = NODE_STYLES[node.type] ?? NODE_STYLES.note
              const selected = node.id === selectedNodeId
              const connected = !selectedNodeId || connectedIds.has(node.id)
              const title = node.title || 'Без названия'
              return (
                <g key={node.id} className={`graph-node${selected ? ' is-selected' : ''}${connected ? '' : ' is-dimmed'}`}
                  data-node-id={node.id} transform={`translate(${position.x} ${position.y})`} role="button" tabIndex={0}
                  aria-label={`${style.label}: ${title}`} aria-pressed={selected}
                  onPointerDown={(event) => startDrag(event, node)}
                  onClick={(event) => { event.stopPropagation(); pendingCenterRef.current = null; onSelectNode(node) }}
                  onDoubleClick={(event) => { event.stopPropagation(); onNavigateNode(node) }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      pendingCenterRef.current = null
                      onSelectNode(node)
                    }
                    if (event.key === 'Enter' && event.shiftKey) onNavigateNode(node)
                  }}
                  onPointerEnter={(event) => {
                    const bounds = svgRef.current.getBoundingClientRect()
                    setHoveredNode({ node, x: event.clientX - bounds.left, y: event.clientY - bounds.top })
                  }}
                  onPointerLeave={() => setHoveredNode(null)}
                >
                  <circle className="graph-node-halo" r="25" fill={style.color} />
                  <NodeShape type={node.type} color={style.color} />
                  <text x="25" y="4" className="graph-node-label">{shortTitle(title)}</text>
                  <title>{`${style.label}: ${title}`}</title>
                </g>
              )
            })}
          </g>
        </g>
      </svg>
      {hoveredNode && (
        <div className="graph-hover-card" style={{ left: hoveredNode.x + 12, top: hoveredNode.y + 12 }} role="tooltip">
          <strong>{hoveredNode.node.title}</strong>
          <span>{NODE_STYLES[hoveredNode.node.type]?.label ?? 'Элемент'}</span>
        </div>
      )}
      <div className="graph-legend" aria-label="Легенда графа">
        {Object.entries(NODE_STYLES).map(([type, style]) => (
          <span key={type}><i style={{ backgroundColor: style.color }} />{style.label}</span>
        ))}
      </div>
    </div>
  )
})

export default GraphCanvas
