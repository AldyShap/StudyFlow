import { ApiError, createApiError, parseResponseBody } from './errors'
import { clearAccessToken, getAccessToken } from '../auth/tokenStorage'

const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL
const API_BASE_URL = configuredBaseUrl?.replace(/\/+$/, '')
let unauthorizedHandler = null

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null
  }
}

export async function apiRequest(path, { token, headers: inputHeaders, ...options } = {}) {
  if (!API_BASE_URL) {
    throw new ApiError('Не задан VITE_API_BASE_URL. Укажите адрес FastAPI в .env.local.')
  }

  const headers = new Headers(inputHeaders)
  const accessToken = token ?? getAccessToken()
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)

  const hasBody = options.body !== undefined && options.body !== null
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData
  const isUrlEncoded = typeof URLSearchParams !== 'undefined' && options.body instanceof URLSearchParams
  if (hasBody && isUrlEncoded && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/x-www-form-urlencoded;charset=UTF-8')
  } else if (hasBody && !isFormData && !isUrlEncoded && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  headers.set('Accept', 'application/json')

  let response
  try {
    response = await fetch(`${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`, {
      ...options,
      headers,
    })
  } catch (error) {
    throw new ApiError('Не удалось связаться с сервером. Проверьте адрес API и соединение.', {
      detail: error,
    })
  }

  const body = await parseResponseBody(response)
  if (!response.ok) {
    if (response.status === 401 && accessToken) {
      if (unauthorizedHandler) unauthorizedHandler(accessToken)
      else if (getAccessToken() === accessToken) clearAccessToken()
    }
    throw createApiError(response, body)
  }
  return body
}

export { API_BASE_URL }
