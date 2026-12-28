import { RouterProvider } from 'react-router-dom'
import { router } from './router'
import AuthProvider from '../features/auth/AuthProvider'
import '../styles/redesign.css'
import '../styles/dark.css'

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}
