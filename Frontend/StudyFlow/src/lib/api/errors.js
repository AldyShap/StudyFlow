export class ApiError extends Error {
  constructor(message, { status = 0, detail = null, body = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
    this.body = body
  }
}

export async function parseResponseBody(response) {
  if (response.status === 204) return null

  const text = await response.text()
  if (!text) return null

  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

export function getApiErrorMessage(error) {
  if (error instanceof ApiError) return error.message
  if (error instanceof TypeError) return 'Не удалось связаться с сервером. Проверьте соединение.'
  return error?.message || 'Произошла неизвестная ошибка.'
}

export function createApiError(response, body) {
  const detail = typeof body === 'object' && body !== null ? body.detail : null
  const message = Array.isArray(detail)
    ? detail.map((item) => item.msg).filter(Boolean).join('; ')
    : typeof detail === 'string'
      ? detail
      : typeof body === 'string' && body.trim()
        ? body
      : `Ошибка запроса (${response.status})`

  return new ApiError(message, { status: response.status, detail, body })
}
