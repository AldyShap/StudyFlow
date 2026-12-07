const ENTITY_LABELS = {
  note: 'Заметка',
  task: 'Задача',
  project: 'Проект',
  goal: 'Цель',
}

export function searchGraphNodes(nodes, query, enabledTypes) {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  if (!normalizedQuery) return []

  const matches = new Map()
  for (const node of nodes) {
    if (!enabledTypes.has(node.type) || typeof node.title !== 'string') continue
    if (node.title.toLocaleLowerCase().includes(normalizedQuery) && !matches.has(node.id)) {
      matches.set(node.id, { ...node, entityLabel: ENTITY_LABELS[node.type] ?? node.type })
    }
  }
  return [...matches.values()]
}
