import { createBrowserRouter } from 'react-router-dom'
import AppLayout from '../layouts/AppLayout'
import AuthLayout from '../layouts/AuthLayout'
import DashboardPage from '../pages/DashboardPage'
import TasksPage from '../pages/TasksPage'
import CalendarPage from '../pages/CalendarPage'
import ProjectsPage from '../pages/ProjectsPage'
import ProjectDetailsPage from '../pages/ProjectDetailsPage'
import MonthGoalsPage from '../pages/MonthGoalsPage'
import AnalyticsPage from '../pages/AnalyticsPage'
import NotesPage from '../pages/NotesPage'
import NotesGraphPage from '../pages/NotesGraphPage'
import SettingsPage from '../pages/SettingsPage'
import LoginPage from '../pages/LoginPage'
import RegisterPage from '../pages/RegisterPage'
import NotFoundPage from '../pages/NotFoundPage'
import NotificationsPage from '../pages/NotificationsPage'
import ProtectedRoute from '../features/auth/ProtectedRoute'

export const router = createBrowserRouter([
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: '/', element: <DashboardPage /> },
          { path: '/tasks', element: <TasksPage /> },
          { path: '/calendar', element: <CalendarPage /> },
          { path: '/projects', element: <ProjectsPage /> },
          { path: '/projects/:projectId', element: <ProjectDetailsPage /> },
          { path: '/goals', element: <MonthGoalsPage /> },
          { path: '/analytics', element: <AnalyticsPage /> },
          { path: '/notes', element: <NotesPage /> },
          { path: '/notes/graph', element: <NotesGraphPage /> },
          { path: '/settings', element: <SettingsPage /> },
          { path: '/notifications', element: <NotificationsPage /> },
        ],
      },
    ],
  },
  {
    element: <AuthLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
])
