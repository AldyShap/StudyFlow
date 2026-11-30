import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthCard from '../features/auth/AuthCard'
import AuthField from '../features/auth/AuthField'
import { registerRequest } from '../features/auth/authApi'
import { getApiErrorMessage } from '../lib/api/errors'

export default function RegisterPage() {
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setIsSubmitting(true)
    try {
      await registerRequest({ username: username.trim(), email: email.trim(), password })
      navigate('/login', {
        replace: true,
        state: { message: 'Аккаунт создан. Теперь войдите.' },
      })
    } catch (registrationError) {
      setError(getApiErrorMessage(registrationError))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthCard
      title="Регистрация"
      description="Создайте аккаунт StudyFlow."
      footer={<>Уже есть аккаунт? <Link to="/login">Войти</Link></>}
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        <AuthField
          label="Имя пользователя"
          name="username"
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          minLength={3}
          maxLength={50}
        />
        <AuthField
          label="Электронная почта"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <AuthField
          label="Пароль"
          name="password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Создаём аккаунт…' : 'Создать аккаунт'}
        </button>
      </form>
    </AuthCard>
  )
}
