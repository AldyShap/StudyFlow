import { apiRequest } from '../../lib/api/client'

export async function getNotes({ signal } = {}) {
  const result = await apiRequest('/notes/', { signal })
  return Array.isArray(result?.matched_notes) ? result.matched_notes : []
}

export function createNote(note, creationKey) {
  return apiRequest('/notes/', { method: 'POST', body: JSON.stringify(note),
    headers: creationKey ? { 'Idempotency-Key': creationKey } : undefined })
}

export function updateNote(id, note) {
  return apiRequest(`/notes/${id}`, { method: 'PATCH', body: JSON.stringify(note) })
}

export function deleteNote(id) {
  return apiRequest(`/notes/${id}`, { method: 'DELETE' })
}
