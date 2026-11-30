export function formatDashboardDate(value, options = { day: 'numeric', month: 'short' }) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat('ru-RU', options).format(date)
}
