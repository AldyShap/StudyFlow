import { apiRequest } from '../../lib/api/client'

export const GRAPH_PAGE_SIZE = 250
export const GRAPH_EDGE_PAGE_SIZE = 500

function uniqueById(items = []) {
  const unique = new Map()
  for (const item of items) {
    if (item?.id !== undefined && !unique.has(String(item.id))) unique.set(String(item.id), item)
  }
  return [...unique.values()]
}

function normalizeNode(node) {
  if (!node?.id || !['note', 'project', 'task', 'goal'].includes(node.type)) return null
  const rawId = node.id.slice(node.id.indexOf(':') + 1)
  const fallbackTarget = node.type === 'note' ? `/notes?note=${rawId}`
    : node.type === 'task' ? `/tasks?edit=${rawId}`
      : node.type === 'project' ? `/projects/${rawId}` : '/goals'
  const navigationTarget = node.type === 'note' || node.type === 'task'
    ? fallbackTarget : node.navigation_target || fallbackTarget
  return { ...node, title: node.title ?? '', description: node.description ?? null,
    status: node.status ?? null, metadata: node.metadata ?? {}, navigation_target: navigationTarget }
}

function normalizeEdges(edges, nodeIds) {
  const unique = new Map()
  for (const edge of edges) {
    if (!edge?.id || !edge?.source || !edge?.target
      || (nodeIds && (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)))) continue
    if (!unique.has(String(edge.id))) unique.set(String(edge.id), { ...edge, id: String(edge.id) })
  }
  return [...unique.values()]
}

export async function getGraphPage({ limit = GRAPH_PAGE_SIZE, offset = 0, signal } = {}) {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  const result = await apiRequest(`/graph?${query}`, { signal })
  const page = {
    nodes: uniqueById((Array.isArray(result?.nodes) ? result.nodes : []).map(normalizeNode).filter(Boolean)),
    edges: [],
    totalNodes: Number.isFinite(result?.total_nodes) ? result.total_nodes : 0,
    hasMore: Boolean(result?.has_more),
    limit: result?.limit ?? limit,
    offset: result?.offset ?? offset,
    edgesTruncated: Boolean(result?.edges_truncated),
  }
  const nodeIds = new Set(page.nodes.map((node) => node.id))
  page.edges = normalizeEdges(Array.isArray(result?.edges) ? result.edges : [], nodeIds)
  return page
}

export async function getGraphEdgesPage({ nodeIds, limit = GRAPH_EDGE_PAGE_SIZE, cursor = null, signal } = {}) {
  const body = { node_ids: nodeIds, limit }
  if (cursor) body.cursor = cursor
  const result = await apiRequest('/graph/edges/query', {
    method: 'POST',
    body: JSON.stringify(body),
    signal,
  })
  return {
    edges: normalizeEdges(Array.isArray(result?.edges) ? result.edges : []),
    hasMore: Boolean(result?.has_more),
    nextCursor: result?.next_cursor ?? null,
    limit: result?.limit ?? limit,
  }
}

export function getGraphNodeDetails(nodeId, { signal } = {}) {
  const separator = nodeId.indexOf(':')
  const entityType = nodeId.slice(0, separator)
  const entityId = nodeId.slice(separator + 1)
  return apiRequest(`/graph/nodes/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`, { signal }).then((result) => {
  const node = normalizeNode(result?.node)
  const relatedNodes = uniqueById((Array.isArray(result?.related_nodes) ? result.related_nodes : [])
    .map(normalizeNode).filter((item) => item && item.id !== node?.id))
  const nodeIds = new Set([node?.id, ...relatedNodes.map((item) => item.id)].filter(Boolean))
  return { node, related_nodes: relatedNodes,
    edges: normalizeEdges(Array.isArray(result?.edges) ? result.edges : [], nodeIds) }
  })
}
