import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import {
  getDefaultHomeRoute,
  hasAnyAdminPermission,
  hasPermission,
} from '../constants/permissions'

export default function RequirePermission({ module, anyAdmin = false }) {
  const { profile } = useAuth()

  const allowed = anyAdmin
    ? hasAnyAdminPermission(profile)
    : hasPermission(profile, module)

  if (!allowed) {
    return <Navigate to={getDefaultHomeRoute(profile)} replace />
  }

  return <Outlet />
}
