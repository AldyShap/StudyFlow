export function deriveVisibleGraph(nodes, edges, enabledTypes, enabledRelationshipTypes = null) {
  const visibleNodes = nodes.filter((node) => enabledTypes.has(node.type))
  const visibleNodeIds = new Set(visibleNodes.map((node) => node.id))
  const visibleEdges = edges.filter(
    (edge) => visibleNodeIds.has(edge.source)
      && visibleNodeIds.has(edge.target)
      && (!enabledRelationshipTypes || enabledRelationshipTypes.has(edge.type)),
  )
  return { nodes: visibleNodes, edges: visibleEdges }
}
