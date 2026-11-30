import { apiRequest } from '../../lib/api/client'

export const getAnalytics = ({ days = 30, start, end } = {}) => {
  const params = new URLSearchParams({ days: String(days) })
  if (start) params.set('start', start)
  if (end) params.set('end', end)
  return apiRequest(`/analytics/overview?${params}`)
}
