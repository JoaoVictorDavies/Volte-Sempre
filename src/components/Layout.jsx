import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { Bell, CheckCircle2, ChevronDown, Link2, LogOut, Send, User, Volume2, VolumeX } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import BrandLogo from './BrandLogo'
import BrandWordmark from './BrandWordmark'
import AppByVolte from './AppByVolte'
import { getDefaultHomeRoute } from '../constants/permissions'
import { ativarNotificacoesNoAparelho, obterEstadoNotificacoes } from '../services/onesignal'
import { testarNotificacaoAparelho } from '../services/notificacoes'
import {
  isSoundEnabled,
  playNotificationChime,
  setSoundEnabled,
  triggerNotificationVibration,
} from '../utils/notificationFeedback'

export default function Layout() {
  const location = useLocation()
  const { user, profile, hasGoogleLinked, linkGoogleAccount, signOut } = useAuth()
  const [menuAberto, setMenuAberto] = useState(false)
  const [vinculandoGoogle, setVinculandoGoogle] = useState(false)
  const [erroVinculo, setErroVinculo] = useState('')
  const [notifEstado, setNotifEstado] = useState(() => obterEstadoNotificacoes())
  const [notifCarregando, setNotifCarregando] = useState(false)
  const [notifFeedback, setNotifFeedback] = useState('')
  const [somAtivo, setSomAtivo] = useState(() => isSoundEnabled())
  const menuRef = useRef(null)

  const isViewportLocked = location.pathname === '/registro-ia'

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

  const handleAtivarNotificacoes = async () => {
    setNotifFeedback('')
    setNotifCarregando(true)
    try {
      const resultado = await ativarNotificacoesNoAparelho({ user, profile })
      setNotifEstado(obterEstadoNotificacoes())
      setNotifFeedback(resultado.message)
    } catch (error) {
      setNotifFeedback(error?.message || 'Não foi possível ativar as notificações neste aparelho.')
    } finally {
      setNotifCarregando(false)
    }
  }

  const handleAlternarSom = () => {
    const proximo = !somAtivo
    setSomAtivo(proximo)
    setSoundEnabled(proximo)
    if (proximo) {
      triggerNotificationVibration('info')
      void playNotificationChime('info')
    }
  }

  const handleTestarNotificacao = async () => {
    setNotifFeedback('')
    setNotifCarregando(true)
    try {
      if (somAtivo) {
        triggerNotificationVibration('venda')
        void playNotificationChime('venda')
      }
      const resultado = await testarNotificacaoAparelho()
      setNotifFeedback(
        resultado?.sent > 0
          ? 'Notificação de teste enviada para todos os seus aparelhos conectados.'
          : 'Solicitação concluída. Confira se os alertas do navegador estão permitidos neste aparelho.',
      )
    } catch (error) {
      setNotifFeedback(error?.message || 'Não foi possível enviar a notificação de teste.')
    } finally {
      setNotifCarregando(false)
    }
  }

  const rawEmail = profile?.email || user?.email || ''
  const displayEmail = rawEmail && !rawEmail.endsWith('@voltesempre.app') ? rawEmail : ''

  return (
    <div
      className={`flex flex-col bg-[#f7f5ee] ${
        isViewportLocked ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'
      }`}
    >
      <header className="sticky top-0 z-50 flex h-16 shrink-0 items-center justify-between border-b border-black/[0.06] bg-[#f7f5ee]/90 px-5 backdrop-blur-md sm:px-8">
        <Link
          to={getDefaultHomeRoute(profile)}
          className="flex items-center gap-3 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#b88a00]"
        >
          <BrandLogo className="h-9 w-9" />
          <BrandWordmark variant="light" className="text-sm" />
        </Link>

        <div className="flex items-center gap-2.5 sm:gap-3">
          {profile?.nome && (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => {
                  const proximo = !menuAberto
                  if (proximo) {
                    setNotifEstado(obterEstadoNotificacoes())
                    setNotifFeedback('')
                  }
                  setMenuAberto(proximo)
                }}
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
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-black/[0.08] bg-white p-4 shadow-xl z-50">
                  <div className="border-b border-black/[0.06] pb-3">
                    <p className="text-sm font-bold text-[#1D1D1F] truncate">{profile.nome}</p>
                    <p className="text-[11px] font-medium text-[#6E6E73] mt-0.5">
                      {profile.role === 'dono' ? 'Proprietário' : 'Funcionário'}
                      {displayEmail ? ` • ${displayEmail}` : ''}
                    </p>
                  </div>

                  {/* Controle discreto de notificações no aparelho */}
                  <div className="py-3 space-y-2 border-b border-black/[0.06]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]">
                        <Bell size={13} className="text-[#6E6E73]" />
                        Notificações no aparelho
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          notifEstado.optedIn
                            ? 'bg-emerald-50 text-emerald-700'
                            : notifEstado.permission === 'denied'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {notifEstado.optedIn
                          ? 'Ativas'
                          : notifEstado.permission === 'denied'
                            ? 'Bloqueadas'
                            : 'Desativadas'}
                      </span>
                    </div>

                    <div className="flex gap-2">
                      {!notifEstado.optedIn && (
                        <button
                          type="button"
                          onClick={() => void handleAtivarNotificacoes()}
                          disabled={notifCarregando}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black px-2.5 py-2 text-[11px] font-semibold text-white transition-colors disabled:opacity-50"
                        >
                          <Bell size={12} />
                          {notifCarregando ? 'Ativando...' : 'Ativar notificações'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleTestarNotificacao()}
                        disabled={notifCarregando}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-black/12 bg-[#F5F5F7] hover:bg-[#EBEBED] px-2.5 py-2 text-[11px] font-semibold text-[#1D1D1F] transition-colors disabled:opacity-50 ${
                          notifEstado.optedIn ? 'w-full' : ''
                        }`}
                      >
                        <Send size={12} />
                        Testar em todos meus aparelhos
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleAlternarSom}
                      className="w-full flex items-center justify-between gap-2 rounded-xl border border-black/[0.07] bg-[#F5F5F7]/70 hover:bg-[#F5F5F7] px-2.5 py-1.5 text-[11px] font-medium text-[#1D1D1F] transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {somAtivo ? <Volume2 size={13} className="text-emerald-700" /> : <VolumeX size={13} className="text-[#6E6E73]" />}
                        Som e vibração nos alertas
                      </span>
                      <span className={`font-bold ${somAtivo ? 'text-emerald-700' : 'text-[#6E6E73]'}`}>
                        {somAtivo ? 'Ligado' : 'Mudo'}
                      </span>
                    </button>

                    {notifFeedback && (
                      <p className="rounded-lg bg-[#F5F5F7] px-2.5 py-1.5 text-[11px] leading-relaxed text-[#6E6E73]">
                        {notifFeedback}
                      </p>
                    )}
                  </div>

                  {/* Vínculo opcional com Google */}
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
        </div>
      </header>

      <main className={`flex flex-1 flex-col ${isViewportLocked ? 'min-h-0 overflow-hidden' : 'pt-2'}`}>
        <Outlet />
      </main>

      {!isViewportLocked && (
        <footer className="border-t border-black/[0.06] py-5 text-center">
          <div className="flex flex-col items-center justify-center gap-2 sm:flex-row sm:gap-4">
            <p className="text-xs tracking-wide text-black/45">
              © 2024 <BrandWordmark variant="light" />
            </p>
            <AppByVolte />
          </div>
        </footer>
      )}
    </div>
  )
}
