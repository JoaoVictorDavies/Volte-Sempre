import { useEffect, useRef, useState } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { CheckCircle2, ChevronDown, Link2, LogOut, User } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import BrandLogo from './BrandLogo'
import AppByVolte from './AppByVolte'
import { getDefaultHomeRoute } from '../constants/permissions'

export default function Layout() {
  const { user, profile, hasGoogleLinked, linkGoogleAccount, signOut } = useAuth()
  const [menuAberto, setMenuAberto] = useState(false)
  const [vinculandoGoogle, setVinculandoGoogle] = useState(false)
  const [erroVinculo, setErroVinculo] = useState('')
  const menuRef = useRef(null)

  useEffect(() => {
    if (!menuAberto) return undefined
    const onClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuAberto(false)
      }
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMenuAberto(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onClickOutside)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuAberto])

  const sair = async () => {
    try {
      await signOut()
    } catch (error) {
      console.error('Erro ao sair da conta:', error)
    }
  }

  const iniciarVinculoGoogle = async () => {
    setErroVinculo('')
    setVinculandoGoogle(true)
    try {
      await linkGoogleAccount()
    } catch (error) {
      console.error('Erro ao vincular conta Google:', error)
      setErroVinculo(
        error?.message
        || 'Não foi possível iniciar a vinculação com Google. Verifique se a conta já não está em uso ou tente novamente.',
      )
      setVinculandoGoogle(false)
    }
  }

  const rawEmail = profile?.email || user?.email || ''
  const displayEmail = rawEmail && !rawEmail.endsWith('@voltesempre.app') ? rawEmail : ''

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f5ee]">
      <header className="sticky top-0 z-50 flex h-16 items-center justify-between border-b border-black/[0.06] bg-[#f7f5ee]/90 px-5 backdrop-blur-md sm:px-8">
        <Link to={getDefaultHomeRoute(profile)} className="flex items-center gap-3 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#b88a00]">
          <BrandLogo className="h-9 w-9" />
          <span className="text-sm font-semibold tracking-tight text-[#191813]">Volte!Sempre</span>
        </Link>

        <div className="flex items-center gap-2.5 sm:gap-3">
          {profile?.nome && (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuAberto((prev) => !prev)}
                className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-[#191813] transition hover:border-black/25 hover:bg-white"
              >
                <User size={14} className="text-black/55" />
                <span className="max-w-[140px] truncate">{profile.nome}</span>
                {!hasGoogleLinked && (
                  <span className="hidden h-2 w-2 rounded-full bg-amber-500 sm:inline-block" title="Conta Google opcional não vinculada" />
                )}
                <ChevronDown size={13} className={`text-black/45 transition-transform ${menuAberto ? 'rotate-180' : ''}`} />
              </button>

              {menuAberto && (
                <div className="absolute right-0 mt-2 w-72 rounded-2xl border border-black/[0.08] bg-white p-4 shadow-xl z-50">
                  <div className="border-b border-black/[0.06] pb-3">
                    <p className="text-sm font-bold text-[#1D1D1F] truncate">{profile.nome}</p>
                    <p className="text-[11px] font-medium text-[#6E6E73] mt-0.5">
                      {profile.role === 'dono' ? 'Proprietário' : 'Funcionário'}
                      {displayEmail ? ` • ${displayEmail}` : ''}
                    </p>
                  </div>

                  <div className="py-3 space-y-2.5 border-b border-black/[0.06]">
                    {hasGoogleLinked ? (
                      <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                        <CheckCircle2 size={15} className="shrink-0" />
                        <span>Conta Google vinculada</span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11px] leading-relaxed text-[#6E6E73]">
                          Você entrou via link direto. Se quiser facilitar futuros acessos em outros aparelhos, pode vincular uma conta Google (opcional):
                        </p>
                        {erroVinculo && (
                          <p className="rounded-lg bg-rose-50 p-2 text-[11px] text-rose-700">
                            {erroVinculo}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => void iniciarVinculoGoogle()}
                          disabled={vinculandoGoogle}
                          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-black/15 bg-[#F5F5F7] hover:bg-[#EBEBED] px-3 py-2 text-xs font-semibold text-[#1D1D1F] transition-colors disabled:opacity-50"
                        >
                          <Link2 size={14} />
                          {vinculandoGoogle ? 'Conectando ao Google...' : 'Vincular conta Google (opcional)'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="pt-2.5 flex items-center justify-between gap-2">
                    <Link
                      to={getDefaultHomeRoute(profile)}
                      onClick={() => setMenuAberto(false)}
                      className="rounded-xl px-3 py-2 text-xs font-semibold text-[#1D1D1F] hover:bg-[#F5F5F7] transition-colors"
                    >
                      Ir para início
                    </Link>
                    <button
                      type="button"
                      onClick={sair}
                      className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors"
                    >
                      <LogOut size={13} /> Sair
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={sair}
            className="inline-flex items-center gap-2 rounded-full border border-black/10 px-4 py-2 text-xs font-medium text-black/65 transition hover:border-black/25 hover:text-black"
          >
            <LogOut size={15} /> Sair
          </button>
        </div>
      </header>
      <main className="flex flex-1 flex-col pt-2">
        <Outlet />
      </main>
      <footer className="border-t border-black/[0.06] py-5 text-center">
        <div className="flex flex-col items-center justify-center gap-2 sm:flex-row sm:gap-4">
          <p className="text-xs tracking-wide text-black/40">© {new Date().getFullYear()} Volte!Sempre</p>
          <AppByVolte />
        </div>
      </footer>
    </div>
  )
}
