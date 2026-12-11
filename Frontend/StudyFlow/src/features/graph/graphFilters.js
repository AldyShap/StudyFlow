export function deriveVisibleGraph(nodes, edges, enabledTypes, enabledRelationshipTypes = null) {
  const visibleNodes = filterGraphNodes(nodes, enabledTypes)
  const visibleEdges = filterGraphEdges(edges, visibleNodes, enabledRelationshipTypes)
  return { nodes: visibleNodes, edges: visibleEdges }
}

export function filterGraphNodes(nodes, enabledTypes) {
  return nodes.filter((node) => enabledTypes.has(node.type))
}

export function filterGraphEdges(edges, visibleNodes, enabledRelationshipTypes = null) {
  const visibleNodeIds = new Set(visibleNodes.map((node) => node.id))
  const visibleEdges = edges.filter(
    (edge) => visibleNodeIds.has(edge.source)
      && visibleNodeIds.has(edge.target)
      && (!enabledRelationshipTypes || enabledRelationshipTypes.has(edge.type)),
  )
  return visibleEdges
}
