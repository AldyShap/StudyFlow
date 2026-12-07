export const NODE_STYLES = {
  note: { color: '#55a7ff', shape: 'note', label: 'Заметка' },
  project: { color: '#55d98c', shape: 'project', label: 'Проект' },
  task: { color: '#f6bd45', shape: 'task', label: 'Задача' },
  goal: { color: '#b28aff', shape: 'goal', label: 'Цель' },
}

export const EDGE_STYLES = {
  belongs_to: { color: '#55d98c', dash: undefined, label: 'Входит в' },
  references: { color: '#55a7ff', dash: '5 4', label: 'Ссылается' },
  related_to: { color: '#a1a1aa', dash: '2 5', label: 'Связано' },
  depends_on: { color: '#f6bd45', dash: undefined, label: 'Зависит от' },
  blocks: { color: '#ff7185', dash: '8 4', label: 'Блокирует' },
}
