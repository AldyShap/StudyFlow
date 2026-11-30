import { apiRequest } from '../../lib/api/client'

export function getCalendarEvents({ start, end, tasks = true, projects = true, includeArchived = false }) {
  const params = new URLSearchParams({
    start,
    end,
    tasks: String(tasks),
    projects: String(projects),
    include_archived: String(includeArchived),
  })
  return apiRequest(`/calendar/events?${params}`)
}
