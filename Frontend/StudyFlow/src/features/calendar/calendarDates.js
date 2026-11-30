export function toDateKey(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function fromDateKey(key) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

export function getVisibleRange(anchor, view) {
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 12)
  const end = new Date(start)
  if (view === 'month') {
    start.setDate(1)
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
    end.setTime(start.getTime())
    end.setDate(end.getDate() + 41)
  } else if (view === 'week') {
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
    end.setTime(start.getTime())
    end.setDate(end.getDate() + 6)
  }
  return { start: toDateKey(start), end: toDateKey(end) }
}

export function shiftCalendarDate(anchor, view, direction) {
  const next = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 12)
  if (view === 'month') next.setMonth(next.getMonth() + direction)
  else if (view === 'week') next.setDate(next.getDate() + direction * 7)
  else next.setDate(next.getDate() + direction)
  return next
}

export function makeCalendarDays(start, end) {
  const result = []
  const cursor = fromDateKey(start)
  const final = fromDateKey(end)
  while (cursor <= final) {
    result.push(toDateKey(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return result
}

export function makeCalendarEvents(data) {
  const tasks = (data?.tasks ?? []).map((task) => ({
    id: `task-${task.id}`,
    entityId: task.id,
    kind: 'task',
    title: task.title,
    date: task.deadline.slice(0, 10),
    status: task.status,
    category: task.category,
    time: task.deadline.slice(11, 16),
  }))
  const projects = (data?.projects ?? []).flatMap((project) => [
    project.start_date && {
      id: `project-${project.id}-start`, entityId: project.id, kind: 'project',
      title: project.title, date: project.start_date, status: project.status, label: 'Старт',
    },
    project.deadline && {
      id: `project-${project.id}-deadline`, entityId: project.id, kind: 'project',
      title: project.title, date: project.deadline.slice(0, 10), status: project.status, label: 'Срок',
    },
  ].filter(Boolean))
  return [...tasks, ...projects]
}
