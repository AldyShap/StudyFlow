import { apiRequest } from '../../lib/api/client'

export async function loginRequest(username, password) {
  const credentials = new URLSearchParams({ username, password })
  return apiRequest('/jwt-auth/login', {
    method: 'POST',
    body: credentials,
  })
}

export function registerRequest({ username, password, email }) {
  return apiRequest('/jwt-auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, email }),
  })
}

export function getCurrentUser() {
  return apiRequest('/jwt-auth/users/me')
}
