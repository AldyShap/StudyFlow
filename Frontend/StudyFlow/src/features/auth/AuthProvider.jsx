import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError } from '../../lib/api/errors'
import { setUnauthorizedHandler } from '../../lib/api/client'
import { clearAccessToken, getAccessToken, setAccessToken } from '../../lib/auth/tokenStorage'
import { getCurrentUser, loginRequest } from './authApi'
import { loginWithProfile } from './loginFlow'
import { AuthContext } from './authContext'

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')
  const [authError, setAuthError] = useState(null)
  const [canRetryProfile, setCanRetryProfile] = useState(false)

  const handleUnauthorized = useCallback((rejectedToken) => {
    if (getAccessToken() !== rejectedToken) return
    clearAccessToken()
    setUser(null)
    setAuthError(null)
    setCanRetryProfile(false)
    setStatus('unauthenticated')
  }, [])

  const refreshUser = useCallback(async () => {
    const token = getAccessToken()
    if (!token) {
      setUser(null)
      setAuthError(null)
      setCanRetryProfile(false)
      setStatus('unauthenticated')
      return null
    }

    setStatus('loading')
    setAuthError(null)
    try {
      const currentUser = await getCurrentUser()
      if (!currentUser?.username) {
        throw new ApiError('Сервер вернул некорректные данные пользователя.')
      }
      setUser(currentUser)
      setCanRetryProfile(false)
      setStatus('authenticated')
      return currentUser
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleUnauthorized(token)
      } else {
        setAuthError(error)
        setCanRetryProfile(true)
        setStatus('error')
      }
      throw error
    }
  }, [handleUnauthorized])

  useEffect(() => {
    const removeHandler = setUnauthorizedHandler(handleUnauthorized)
    Promise.resolve().then(() => refreshUser()).catch(() => {})
    return () => {
      removeHandler()
    }
  }, [handleUnauthorized, refreshUser])

  const login = useCallback(async (username, password) => {
    setStatus('loading')
    setAuthError(null)
    setCanRetryProfile(false)
    let tokenReceived = false
    try {
      const currentUser = await loginWithProfile({
        username,
        password,
        requestToken: loginRequest,
        loadProfile: getCurrentUser,
        storeToken: setAccessToken,
        clearToken: clearAccessToken,
        onTokenStored: () => { tokenReceived = true },
      })
      setUser(currentUser)
      setCanRetryProfile(false)
      setStatus('authenticated')
      return currentUser
    } catch (error) {
      setUser(null)
      setAuthError(error)
      if (error instanceof ApiError && error.status === 401) {
        clearAccessToken()
        setCanRetryProfile(false)
        setStatus('unauthenticated')
      } else if (tokenReceived || getAccessToken()) {
        setCanRetryProfile(true)
        setStatus('error')
      } else {
        setCanRetryProfile(false)
        setStatus('unauthenticated')
      }
      throw error
    }
  }, [])

  const logout = useCallback(() => {
    clearAccessToken()
    setUser(null)
    setAuthError(null)
    setCanRetryProfile(false)
    setStatus('unauthenticated')
  }, [])

  const value = useMemo(() => ({
    user,
    status,
    authError,
    canRetryProfile,
    isLoading: status === 'loading',
    isAuthenticated: status === 'authenticated',
    login,
    logout,
    refreshUser,
  }), [user, status, authError, canRetryProfile, login, logout, refreshUser])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
