import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { getApiErrorMessage } from '../../lib/api/errors'
import { useAuth } from './useAuth'

export default function ProtectedRoute() {
  const { status, authError, refreshUser } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return <div className="auth-status" role="status">Проверяем сессию…</div>
  }

  if (status === 'error') {
    return (
      <main className="auth-layout">
        <section className="page-placeholder" aria-live="polite">
          <h1>Не удалось проверить сессию</h1>
          <p className="muted">{getApiErrorMessage(authError)}</p>
          <button className="primary-button" type="button" onClick={() => refreshUser().catch(() => {})}>
            Повторить
          </button>
        </section>
      </main>
    )
  }

  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return <Outlet />
}
