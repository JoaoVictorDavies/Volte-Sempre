import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { getDefaultHomeRoute } from '../constants/permissions'

export default function RequireRole({ role }) {
  const { profile } = useAuth()

  if (profile?.role !== role) {
    return <Navigate to={getDefaultHomeRoute(profile)} replace />
  }

  return <Outlet />
}
