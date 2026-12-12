import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { useAuth } from '../context/useAuth'

export default function RequireSubscriptionAccess() {
  const location = useLocation()
  const { profile, subscriptionStatus, signOut } = useAuth()

  if (!subscriptionStatus || subscriptionStatus.acesso_liberado !== false) {
    return <Outlet />
  }

  if (profile?.role === 'dono') {
    if (location.pathname !== '/planos') {
      return <Navigate to="/planos" replace />
    }
    return <Outlet />
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F5F5F7] px-5">
      <section className="w-full max-w-md rounded-3xl border border-black/[0.06] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <Lock size={24} />
        </div>
        <h1 className="text-xl font-bold text-[#1D1D1F]">Acesso operacional pausado</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#6E6E73]">
          A operação desta loja aguarda regularização pelo proprietário. Peça ao responsável pela loja para verificar o status no painel administrativo.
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
