import { apiRequest } from '../../lib/api/client'
export { formatNotificationTime, getNotificationIcon, getNotificationTarget } from './notificationUtils.js'

export function getNotifications({ limit = 20, offset = 0, unreadOnly = false } = {}) {
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    unread_only: String(unreadOnly),
  })
  return apiRequest(`/notifications?${query}`)
}

export const getUnreadCount = () => apiRequest('/notifications/unread-count')
export const markNotificationRead = (id) => apiRequest(`/notifications/${id}/read`, { method: 'PATCH' })
export const markAllNotificationsRead = () => apiRequest('/notifications/read-all', { method: 'PATCH' })
export const deleteNotification = (id) => apiRequest(`/notifications/${id}`, { method: 'DELETE' })
export const getNotificationPreferences = () => apiRequest('/notifications/preferences')
export const saveNotificationPreferences = (preferences) => apiRequest('/notifications/preferences', {
  method: 'PUT',
  body: JSON.stringify(preferences),
})
export const getTelegramStatus = () => apiRequest('/notifications/telegram/status')
export const createTelegramLink = () => apiRequest('/notifications/telegram/link', { method: 'POST' })
export const disconnectTelegram = () => apiRequest('/notifications/telegram/link', { method: 'DELETE' })

