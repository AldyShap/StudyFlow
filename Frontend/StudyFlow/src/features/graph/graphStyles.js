export const NODE_STYLES = {
  note: { color: '#68aaf5', shape: 'note', label: 'Заметка' },
  project: { color: '#45c4ae', shape: 'project', label: 'Проект' },
  task: { color: '#edb84e', shape: 'task', label: 'Задача' },
  goal: { color: '#a28af5', shape: 'goal', label: 'Цель' },
}

export const EDGE_STYLES = {
  belongs_to: { color: '#45bba9', dash: undefined, label: 'Входит в' },
  references: { color: '#68aaf5', dash: '5 4', label: 'Ссылается' },
  related_to: { color: '#a3a9c1', dash: '2 5', label: 'Связано' },
  depends_on: { color: '#e6af45', dash: undefined, label: 'Зависит от' },
  blocks: { color: '#f0788c', dash: '8 4', label: 'Блокирует' },
}

let cachedTheme
let cachedPalette

export function getGraphPalette() {
  if (typeof document === 'undefined') return null
  const theme = document.documentElement.dataset.theme
  if (cachedPalette && cachedTheme === theme) return cachedPalette
  const styles = window.getComputedStyle(document.documentElement)
  const colors = (kind, entries) => Object.fromEntries(Object.entries(entries).map(([type, style]) => [
    type, styles.getPropertyValue(`--graph-${kind}-${type}`).trim() || style.color,
  ]))
  cachedTheme = theme
  cachedPalette = { nodes: colors('node', NODE_STYLES), edges: colors('edge', EDGE_STYLES) }
  return cachedPalette
}
