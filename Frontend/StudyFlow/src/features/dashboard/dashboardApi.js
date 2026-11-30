import { apiRequest } from '../../lib/api/client'

export function getDashboardOverview(monthPeriod) {
  const query = monthPeriod ? `?month_period=${encodeURIComponent(monthPeriod)}` : ''
  return apiRequest(`/dashboard/overview${query}`)
}
