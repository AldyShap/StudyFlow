import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import NotificationBell from '../features/notifications/NotificationBell'

const navigation = [
  ['/', 'Обзор'],
  ['/calendar', 'Календарь'],
  ['/tasks', 'Задачи'],
  ['/projects', 'Проекты'],
  ['/goals', 'Цели месяца'],
  ['/analytics', 'Аналитика'],
  ['/notes', 'Заметки'],
  ['/settings', 'Настройки'],
]

export default function AppLayout() {
  const { user, logout } = useAuth()

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Основная навигация">
        <div className="notification-bell-layout">
          <NavLink className="brand" to="/">StudyFlow</NavLink>
          <NotificationBell />
        </div>
        <nav className="nav-list">
          {navigation.map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-account">
          <span className="muted">{user?.username}</span>
          <button className="secondary-button" type="button" onClick={logout}>Выйти</button>
        </div>
      </aside>
      <main className="main-content">
        <Outlet />
      </main>
    </div>
  )
}
