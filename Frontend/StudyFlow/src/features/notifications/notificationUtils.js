export function getNotificationTarget(notification) {
  if (notification.related_task_id) return `/tasks?edit=${notification.related_task_id}`
  if (notification.related_project_id) return `/projects/${notification.related_project_id}`
  return '/notifications'
}

export function getNotificationIcon(type) {
  if (type.startsWith('task_')) return '✓'
  if (type === 'project_deadline') return '◆'
  if (type === 'daily_summary') return '☀'
  if (type === 'goal_reminder') return '◎'
  return '•'
}

export function formatNotificationTime(value) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(date)
}
