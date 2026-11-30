import { apiRequest } from '../../lib/api/client'

const PAGE_SIZE = 100

export async function getTasks({ limit = PAGE_SIZE, offset = 0 } = {}) {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  const result = await apiRequest(`/tasks/?${query}`)
  return {
    tasks: result?.tasks ?? [],
    limit: result?.limit ?? limit,
    offset: result?.offset ?? offset,
  }
}

export function createTask(task) {
  return apiRequest('/tasks/', {
    method: 'POST',
    body: JSON.stringify(task),
  })
}

export function getTaskById(id) {
  return apiRequest(`/tasks/${id}`)
}

export function updateTask(id, task) {
  return apiRequest(`/tasks/${id}`, {
    method: 'PUT',
    body: JSON.stringify(task),
  })
}

export function updateTaskStatus(id, status) {
  return apiRequest(`/tasks/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
}

export function deleteTask(id) {
  return apiRequest(`/tasks/${id}`, { method: 'DELETE' })
}

export { PAGE_SIZE }
