import { apiRequest } from '../../lib/api/client'

export const MONTH_GOAL_PAGE_SIZE = 100

export async function getMonthGoals({ monthPeriod, status, category, search, sortBy = 'created_at', sortOrder = 'desc', limit = MONTH_GOAL_PAGE_SIZE, offset = 0 } = {}) {
  const query = new URLSearchParams({ sort_by: sortBy, sort_order: sortOrder, limit: String(limit), offset: String(offset) })
  if (monthPeriod) query.set('month_period', monthPeriod)
  if (status) query.set('status', status)
  if (category) query.set('category', category)
  if (search?.trim()) query.set('search', search.trim())
  const result = await apiRequest(`/month_goal/?${query}`)
  return result?.month_goals ?? []
}

export async function getMonthGoalProgress(monthPeriod) {
  return apiRequest(`/month_goal/progress?month_period=${encodeURIComponent(monthPeriod)}`)
}

export async function createMonthGoal(goal) {
  return apiRequest('/month_goal/', { method: 'POST', body: JSON.stringify(goal) })
}

export function updateMonthGoal(id, goal) {
  return apiRequest(`/month_goal/${id}`, { method: 'PATCH', body: JSON.stringify(goal) })
}

export function updateMonthGoalStatus(id, status) {
  return apiRequest(`/month_goal/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
}

export function updateMonthGoalProgress(id, progress) {
  return apiRequest(`/month_goal/${id}/progress`, { method: 'PATCH', body: JSON.stringify({ progress }) })
}

export function deleteMonthGoal(id) {
  return apiRequest(`/month_goal/${id}`, { method: 'DELETE' })
}
