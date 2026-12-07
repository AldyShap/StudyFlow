import { apiRequest } from '../../lib/api/client'

export async function getNotes({ signal } = {}) {
  const result = await apiRequest('/notes/', { signal })
  return Array.isArray(result?.matched_notes) ? result.matched_notes : []
}
