import { EDGE_STYLES, NODE_STYLES, getGraphPalette } from './graphStyles'

const NODE_RADIUS = 18
const DASH_PATTERNS = Object.fromEntries(Object.entries(EDGE_STYLES).map(([type, style]) => [
  type, style.dash ? style.dash.split(' ').map(Number) : [],
]))

function segmentIntersectsViewport(source, target, viewport) {
  const minX = Math.min(source.x, target.x)
  const maxX = Math.max(source.x, target.x)
  const minY = Math.min(source.y, target.y)
  const maxY = Math.max(source.y, target.y)
  return maxX >= viewport.minX && minX <= viewport.maxX
    && maxY >= viewport.minY && minY <= viewport.maxY
}

function traceNode(context, node, x, y, radius) {
  context.beginPath()
  if (node.type === 'project') {
    context.roundRect(x - 17, y - 14, 34, 28, 8)
  } else if (node.type === 'task') {
    context.moveTo(x, y - radius)
    context.lineTo(x + radius, y)
    context.lineTo(x, y + radius)
    context.lineTo(x - radius, y)
    context.closePath()
  } else if (node.type === 'goal') {
    context.moveTo(x - 10, y - radius)
    context.lineTo(x + 10, y - radius)
    context.lineTo(x + radius, y)
    context.lineTo(x + 10, y + radius)
    context.lineTo(x - 10, y + radius)
    context.lineTo(x - radius, y)
    context.closePath()
  } else {
    context.arc(x, y, NODE_RADIUS, 0, Math.PI * 2)
  }
}

export function drawCanvasGraph(canvas, {
  nodes, edges, simulation, transform, width, height, dpr, selectedNodeId, hoveredNodeId,
}) {
  if (!canvas) return
  const context = canvas.getContext('2d')
  if (!context) return
  const palette = getGraphPalette()
  const drawMetrics = typeof window === 'undefined' ? null : window.__GRAPH_DRAW_METRICS__
  const drawStartedAt = drawMetrics ? performance.now() : 0
  canvas.dataset.renderedFrame = String(Number(canvas.dataset.renderedFrame || 0) + 1)
  const pixelRatio = dpr || 1
  const pixelWidth = Math.max(1, Math.round(width * pixelRatio))
  const pixelHeight = Math.max(1, Math.round(height * pixelRatio))
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth
    canvas.height = pixelHeight
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
  }
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  context.clearRect(0, 0, width, height)
  context.save()
  context.translate(transform.x, transform.y)
  context.scale(transform.k, transform.k)

  const links = simulation?.simulationNodes ? simulation.linksById : null
  const positions = simulation?.nodesById
  const cullingEnabled = typeof window === 'undefined' || window.__GRAPH_DISABLE_CULLING__ !== true
  const worldViewport = {
    minX: (-transform.x) / transform.k - 28,
    maxX: (width - transform.x) / transform.k + 28,
    minY: (-transform.y) / transform.k - 28,
    maxY: (height - transform.y) / transform.k + 28,
  }
  let renderedEdges = 0
  for (const edge of edges) {
    const link = links?.get(String(edge.id))
    const sourceId = typeof link?.source === 'object' ? link.source.id : (link?.source ?? edge.source)
    const targetId = typeof link?.target === 'object' ? link.target.id : (link?.target ?? edge.target)
    const source = positions?.get(sourceId)
    const target = positions?.get(targetId)
    if (!source || !target || !Number.isFinite(source.x) || !Number.isFinite(target.x)) continue
    if (cullingEnabled && !segmentIntersectsViewport(source, target, worldViewport)) continue
    renderedEdges += 1
    const style = EDGE_STYLES[edge.type] ?? EDGE_STYLES.related_to
    const active = !selectedNodeId || sourceId === selectedNodeId || targetId === selectedNodeId
    context.beginPath()
    context.moveTo(source.x, source.y)
    context.lineTo(target.x, target.y)
    context.strokeStyle = palette?.edges[edge.type] ?? style.color
    context.lineWidth = active ? 2 : 1.2
    context.globalAlpha = active ? 0.85 : 0.32
    context.setLineDash(DASH_PATTERNS[edge.type] ?? [])
    context.stroke()
    if (edge.directed) {
      const angle = Math.atan2(target.y - source.y, target.x - source.x)
      const tipX = target.x - Math.cos(angle) * NODE_RADIUS
      const tipY = target.y - Math.sin(angle) * NODE_RADIUS
      context.beginPath()
      context.moveTo(tipX, tipY)
      context.lineTo(tipX - 8 * Math.cos(angle - Math.PI / 6), tipY - 8 * Math.sin(angle - Math.PI / 6))
      context.lineTo(tipX - 8 * Math.cos(angle + Math.PI / 6), tipY - 8 * Math.sin(angle + Math.PI / 6))
      context.closePath()
      context.fillStyle = palette?.edges[edge.type] ?? style.color
      context.fill()
    }
  }
  context.setLineDash([])
  context.globalAlpha = 1
  const maxVisibleLabels = transform.k < 0.55 ? 30 : 120
  const labelStep = Math.max(1, Math.ceil(nodes.length / maxVisibleLabels))
  const connectedIds = selectedNodeId ? new Set([selectedNodeId]) : null
  if (selectedNodeId) for (const edge of edges) {
    if (edge.source === selectedNodeId) connectedIds.add(edge.target)
    if (edge.target === selectedNodeId) connectedIds.add(edge.source)
  }
  let renderedNodes = 0
  for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
    const node = nodes[nodeIndex]
    const position = simulation?.nodesById.get(node.id)
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) continue
    const labelAllowance = nodeIndex % labelStep === 0 || node.id === selectedNodeId || node.id === hoveredNodeId ? 210 / transform.k : 0
    if (cullingEnabled && (position.x + Math.max(NODE_RADIUS, labelAllowance) < worldViewport.minX
      || position.x - NODE_RADIUS > worldViewport.maxX
      || position.y + NODE_RADIUS < worldViewport.minY || position.y - NODE_RADIUS > worldViewport.maxY)) continue
    renderedNodes += 1
    const style = NODE_STYLES[node.type] ?? NODE_STYLES.note
    const selected = node.id === selectedNodeId
    const isHovered = node.id === hoveredNodeId
    const connected = !selectedNodeId || connectedIds.has(node.id)
    context.globalAlpha = connected ? 1 : 0.58
    if (selected) {
      context.beginPath()
      context.arc(position.x, position.y, 25, 0, Math.PI * 2)
      context.fillStyle = palette?.nodes[node.type] ?? style.color
      context.globalAlpha = 0.16
      context.fill()
      context.globalAlpha = 1
    }
    traceNode(context, node, position.x, position.y, NODE_RADIUS)
    context.fillStyle = palette?.nodes[node.type] ?? style.color
    context.fill()
    context.strokeStyle = selected ? '#fff' : 'rgb(255 255 255 / 45%)'
    context.lineWidth = selected ? 2.5 : 1
    context.stroke()
    if (nodeIndex % labelStep !== 0 && !selected && !isHovered) {
      context.globalAlpha = 1
      continue
    }
    const title = node.title || 'Без названия'
    const label = title.length > 20 ? `${title.slice(0, 19)}…` : title
    context.font = `${selected ? 700 : 600} ${12 / transform.k}px system-ui, sans-serif`
    context.textBaseline = 'middle'
    context.lineWidth = 3
    context.strokeStyle = '#171b24'
    context.lineJoin = 'round'
    const labelX = position.x + 25
    const availableWidth = Math.max(0, Math.min(180 / transform.k, (width - transform.x) / transform.k - labelX - 8))
    const fittedLabel = fitCanvasLabel(context, label, availableWidth)
    context.strokeText(fittedLabel, labelX, position.y + 4)
    context.fillStyle = selected || isHovered ? '#ffffff' : '#e4e8f2'
    context.fillText(fittedLabel, labelX, position.y + 4)
    if (isHovered) {
      context.beginPath()
      context.arc(position.x, position.y, 25, 0, Math.PI * 2)
      context.strokeStyle = palette?.nodes[node.type] ?? style.color
      context.lineWidth = 2 / transform.k
      context.globalAlpha = 0.95
      context.stroke()
    }
    context.globalAlpha = 1
  }
  context.restore()
  canvas.dataset.renderedNodes = String(renderedNodes)
  canvas.dataset.renderedEdges = String(renderedEdges)
  if (drawMetrics) {
    const phase = drawMetrics.currentPhase ?? 'unspecified'
    const phaseMetrics = drawMetrics.phases[phase] ??= { durationsMs: [], timestamps: [] }
    const finishedAt = performance.now()
    phaseMetrics.durationsMs.push(finishedAt - drawStartedAt)
    phaseMetrics.timestamps.push(finishedAt)
    phaseMetrics.renderedNodes = renderedNodes
    phaseMetrics.renderedEdges = renderedEdges
  }
}

function fitCanvasLabel(context, label, maxWidth) {
  if (maxWidth <= 0 || context.measureText(label).width <= maxWidth) return maxWidth <= 0 ? '' : label
  let fitted = label
  while (fitted.length > 1 && context.measureText(`${fitted}…`).width > maxWidth) fitted = fitted.slice(0, -1)
  return fitted.length > 1 ? `${fitted}…` : ''
}

function containsNode(point, node, position, tolerance) {
  const dx = Math.abs(point.x - position.x)
  const dy = Math.abs(point.y - position.y)
  const radius = 18 + tolerance
  if (node.type === 'project') return dx <= 17 + tolerance && dy <= 14 + tolerance
  if (node.type === 'task') return dx + dy <= radius
  if (node.type === 'goal') return dy <= radius && dx <= 20 + tolerance - (10 / 18) * Math.max(0, dy - 18)
  return dx * dx + dy * dy <= radius * radius
}

export function hitTestCanvasNode(point, nodes, simulation, transform, bounds) {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(transform.k) || transform.k <= 0) return null
  if (bounds && (point.x < 0 || point.y < 0 || point.x >= bounds.width || point.y >= bounds.height)) return null
  const worldX = (point.x - transform.x) / transform.k
  const worldY = (point.y - transform.y) / transform.k
  const worldPoint = { x: worldX, y: worldY }
  const tolerance = 6 / transform.k
  let closest = null
  let closestDistance = Infinity
  const hitMetrics = typeof window === 'undefined' ? null : window.__GRAPH_HIT_TEST_METRICS__
  const hitStartedAt = hitMetrics ? performance.now() : 0
  let checkedNodes = 0
  for (const node of nodes) {
    checkedNodes += 1
    const position = simulation?.nodesById.get(node.id)
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) continue
    if (!containsNode(worldPoint, node, position, tolerance)) continue
    const distance = (worldX - position.x) ** 2 + (worldY - position.y) ** 2
    if (distance < closestDistance) {
      closest = node
      closestDistance = distance
    }
  }
  if (hitMetrics) {
    hitMetrics.durationsMs.push(performance.now() - hitStartedAt)
    hitMetrics.checkedNodes.push(checkedNodes)
  }
  return closest
}
