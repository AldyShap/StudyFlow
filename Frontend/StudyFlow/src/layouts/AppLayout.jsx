import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/useAuth'
import NotificationBell from '../features/notifications/NotificationBell'
import { setThemePreference, useThemePreference } from '../features/theme/theme'
import BrandLogo from '../components/BrandLogo'

const navigation = [
  { group: 'Рабочее пространство', items: [
    ['/', 'Обзор', '⌂'], ['/tasks', 'Задачи', '✓'], ['/projects', 'Проекты', '▤'], ['/calendar', 'Календарь', '▦'],
  ] },
  { group: 'Планирование', items: [
    ['/goals', 'Цели месяца', '◎'], ['/notes', 'Заметки', '▧'],
  ] },
  { group: 'Инсайты', items: [
    ['/analytics', 'Аналитика', '▥'],
  ] },
  { group: 'Приложение', items: [
    ['/settings', 'Настройки', '⚙'],
  ] },
]

const routeTitles = {
  '/': 'Обзор', '/calendar': 'Календарь', '/tasks': 'Задачи', '/projects': 'Проекты',
  '/goals': 'Цели месяца', '/analytics': 'Аналитика', '/notes': 'Заметки', '/notes/graph': 'Граф знаний',
  '/settings': 'Настройки', '/notifications': 'Уведомления',
}

export default function AppLayout() {
  const { user, logout } = useAuth()
  const theme = useThemePreference()
  const location = useLocation()
  const pageTitle = routeTitles[location.pathname] ?? (location.pathname.startsWith('/projects/') ? 'Проект' : 'StudyFlow')

  async function handleLogout() {
    const request = { pending: Promise.resolve(true) }
    window.dispatchEvent(new CustomEvent('studyflow:before-logout', { detail: request }))
    if (await request.pending) logout()
  }

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Основная навигация">
        <NavLink className="brand sidebar-brand" to="/" aria-label="StudyFlow">
          <BrandLogo compactOnMobile /><span className="brand-caption">Личное пространство</span>
        </NavLink>
        <nav className="nav-list">
          {navigation.map(({ group, items }) => (
            <div className="nav-group" key={group}>
              <p className="nav-group-label">{group}</p>
              {items.map(([to, label, icon]) => (
                <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}>
                  <span className="nav-icon" aria-hidden="true">{icon}</span><span>{label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-account">
          <span className="muted">{user?.username}</span>
          <button className="secondary-button" type="button" onClick={handleLogout}>Выйти</button>
        </div>
      </aside>
      <main className="main-content">
        <div className="app-topbar">
          <div className="topbar-breadcrumb"><span>StudyFlow</span><i>/</i><strong>{pageTitle}</strong></div>
          <div className="topbar-actions"><select className="theme-select" aria-label="Тема оформления" value={theme} onChange={(event) => setThemePreference(event.target.value)}>
            <option value="light">Светлая</option><option value="dark">Тёмная</option><option value="system">Системная</option>
          </select><NotificationBell /><span className="topbar-user">{user?.username}</span><span className="topbar-avatar" aria-hidden="true">{user?.username?.trim()?.slice(0, 1)?.toLocaleUpperCase() || 'S'}</span></div>
        </div>
        <Outlet />
      </main>
    </div>
  )
}
