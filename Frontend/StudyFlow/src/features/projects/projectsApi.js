import { apiRequest } from '../../lib/api/client'

export const PROJECT_PAGE_SIZE = 100
export const PROJECT_TASK_PAGE_SIZE = 100

export async function getProjects({
  limit = PROJECT_PAGE_SIZE,
  offset = 0,
  search = '',
  status = '',
  sortBy = 'created_at',
  sortOrder = 'desc',
} = {}) {
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    sort_by: sortBy,
    sort_order: sortOrder,
  })
  if (search.trim()) query.set('search', search.trim())
  if (status) query.set('status', status)
  const result = await apiRequest(`/project/?${query}`)
  return result?.projects ?? []
}

export async function getProjectById(id) {
  let offset = 0
  while (true) {
    const projects = await getProjects({ offset })
    const project = projects.find((item) => String(item.id) === String(id))
    if (project) return project
    if (projects.length < PROJECT_PAGE_SIZE) return null
    offset += projects.length
  }
}

export async function getProjectTasks(projectId, { limit = PROJECT_TASK_PAGE_SIZE, offset = 0 } = {}) {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  const result = await apiRequest(`/project/${projectId}/tasks/?${query}`)
  return result?.tasks ?? []
}

export function getProjectProgress(projectId, { signal } = {}) {
  return apiRequest(`/project/${projectId}/progress`, { signal })
}

export function createProject(project) {
  return apiRequest('/project/', { method: 'POST', body: JSON.stringify(project) })
}

export function updateProject(id, project) {
  return apiRequest(`/project/${id}`, { method: 'PUT', body: JSON.stringify(project) })
}

export function updateProjectStatus(id, status) {
  return apiRequest(`/project/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
}

export function deleteProject(id) {
  return apiRequest(`/project/${id}`, { method: 'DELETE' })
}

export function createProjectTask(projectId, task) {
  return apiRequest(`/project/${projectId}/tasks/`, { method: 'POST', body: JSON.stringify(task) })
}
