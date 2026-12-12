import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import {
  getDefaultHomeRoute,
  hasAnyAdminPermission,
  hasPermission,
} from '../constants/permissions'

export default function RequirePermission({ module, anyAdmin = false }) {
  const location = useLocation()
  const { profile, signOut } = useAuth()

  const allowed = anyAdmin
    ? hasAnyAdminPermission(profile)
    : hasPermission(profile, module)

  if (!allowed) {
    const fallbackRoute = getDefaultHomeRoute(profile)
    if (fallbackRoute && fallbackRoute !== location.pathname) {
      return <Navigate to={fallbackRoute} replace />
    }

    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F5F5F7] px-5">
        <section className="w-full max-w-md rounded-3xl border border-black/[0.06] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100 text-[#1D1D1F]">
            <Lock size={24} />
          </div>
          <h1 className="text-xl font-bold text-[#1D1D1F]">Sem módulos liberados</h1>
          <p className="mt-3 text-sm leading-relaxed text-[#6E6E73]">
            Sua conta não possui módulos ativos no momento. Solicite ao proprietário da loja a liberação de acesso em Gerenciar Equipe.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-6 rounded-2xl bg-[#1D1D1F] px-6 py-3 text-sm font-semibold text-white hover:bg-black transition-colors"
          >
            Sair da conta
          </button>
        </section>
      </main>
    )
  }

  return <Outlet />
}
