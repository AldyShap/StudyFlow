export const PROJECT_STATUSES = [
  { value: 'planned', label: 'Запланирован' },
  { value: 'active', label: 'Активный' },
  { value: 'on_hold', label: 'Приостановлен' },
  { value: 'completed', label: 'Завершён' },
  { value: 'archived', label: 'В архиве' },
]

export function getProjectStatusLabel(value) {
  return PROJECT_STATUSES.find((status) => status.value === value)?.label ?? value
}
