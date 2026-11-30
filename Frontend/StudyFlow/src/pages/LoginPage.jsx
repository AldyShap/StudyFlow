import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import AuthCard from '../features/auth/AuthCard'
import AuthField from '../features/auth/AuthField'
import { useAuth } from '../features/auth/useAuth'
import { getApiErrorMessage } from '../lib/api/errors'

export default function LoginPage() {
  const { login, status, canRetryProfile, refreshUser } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const isSubmitting = status === 'loading'

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    try {
      await login(username.trim(), password)
      setPassword('')
      const requestedPath = location.state?.from?.pathname
      navigate(requestedPath && requestedPath !== '/login' ? requestedPath : '/', { replace: true })
    } catch (loginError) {
      setPassword('')
      setError(getApiErrorMessage(loginError))
    }
  }

  async function handleRetryProfile() {
    setError('')
    try {
      await refreshUser()
      const requestedPath = location.state?.from?.pathname
      navigate(requestedPath && requestedPath !== '/login' ? requestedPath : '/', { replace: true })
    } catch (retryError) {
      setError(getApiErrorMessage(retryError))
    }
  }

  return (
    <AuthCard
      title="Вход"
      description="Войдите, чтобы открыть своё рабочее пространство."
      footer={<>Нет аккаунта? <Link to="/register">Зарегистрироваться</Link></>}
    >
      {location.state?.message && <p className="form-success" role="status">{location.state.message}</p>}
      <form className="auth-form" onSubmit={handleSubmit}>
        <AuthField
          label="Имя пользователя"
          name="username"
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
        <AuthField
          label="Пароль"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error && <p className="form-error" role="alert">{error}</p>}
        {canRetryProfile && (
          <button
            className="secondary-button"
            type="button"
            onClick={handleRetryProfile}
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Проверяем профиль…' : 'Повторить проверку профиля'}
          </button>
        )}
        <button className="primary-button" type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Входим…' : 'Войти'}
        </button>
      </form>
    </AuthCard>
  )
}
