export const NODE_STYLES = {
  note: { color: '#4d8ed8', shape: 'note', label: 'Заметка' },
  project: { color: '#28a99a', shape: 'project', label: 'Проект' },
  task: { color: '#d49a2e', shape: 'task', label: 'Задача' },
  goal: { color: '#7864dc', shape: 'goal', label: 'Цель' },
}

export const EDGE_STYLES = {
  belongs_to: { color: '#28a99a', dash: undefined, label: 'Входит в' },
  references: { color: '#4d8ed8', dash: '5 4', label: 'Ссылается' },
  related_to: { color: '#989bb0', dash: '2 5', label: 'Связано' },
  depends_on: { color: '#d49a2e', dash: undefined, label: 'Зависит от' },
  blocks: { color: '#cf5267', dash: '8 4', label: 'Блокирует' },
}
