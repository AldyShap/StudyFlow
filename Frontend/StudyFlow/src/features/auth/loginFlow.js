import { ApiError } from '../../lib/api/errors.js'

export async function loginWithProfile({
  username,
  password,
  requestToken,
  loadProfile,
  storeToken,
  clearToken,
  onTokenStored,
}) {
  const tokenResponse = await requestToken(username, password)
  if (!tokenResponse?.access_token || tokenResponse.token_type?.toLowerCase() !== 'bearer') {
    throw new ApiError('Сервер вернул некорректный ответ при входе.')
  }

  storeToken(tokenResponse.access_token)
  onTokenStored?.()

  try {
    const user = await loadProfile()
    if (!user?.username) {
      throw new ApiError('Сервер вернул некорректные данные пользователя.')
    }
    return user
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) clearToken()
    throw error
  }
}
