import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowRight, LoaderCircle, LogOut, ShieldCheck, Store } from 'lucide-react'
import BrandLogo from '../components/BrandLogo'
import { useAuth } from '../context/useAuth'
import { supabase } from '../services/supabase'

const inFlightTokenConsumption = new Set()

export default function AcessoFuncionario() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, profile, isLoading, retryProfile, signOut } = useAuth()

  const searchParams = new URLSearchParams(location.search)
  const token = String(searchParams.get('token') || searchParams.get('convite') || '').trim()

  const [status, setStatus] = useState('carregando') // 'carregando' | 'sessao_existente' | 'autenticando' | 'erro'
  const [erro, setErro] = useState('')
  const [inspectInfo, setInspectInfo] = useState(null)
  const [trocandoSessao, setTrocandoSessao] = useState(false)
  const manualSwitchRef = useRef(false)

  useEffect(() => {
    if (!token) {
      void Promise.resolve().then(() => {
        setStatus('erro')
        setErro('Link de acesso inválido ou incompleto.')
      })
      return undefined
    }
    if (isLoading || manualSwitchRef.current) return undefined

    let cancelado = false

    void Promise.resolve().then(async () => {
      if (user) {
        setStatus('carregando')
        setErro('')
        try {
          const response = await fetch('/api/acesso-funcionario', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'inspect_token', token }),
          })
          const data = await response.json().catch(() => ({}))
          if (cancelado) return
          if (!response.ok || !data?.valido) {
            setStatus('erro')
            setErro(data?.error || 'Este link de convite já foi utilizado, revogado ou expirou.')
            return
          }
          setInspectInfo(data)
          setStatus('sessao_existente')
        } catch {
          if (!cancelado) {
            setStatus('erro')
            setErro('Não foi possível validar este link de convite no momento.')
          }
        }
        return
      }

      if (inFlightTokenConsumption.has(token)) return
      inFlightTokenConsumption.add(token)
      setStatus('autenticando')
      setErro('')

      try {
        const response = await fetch('/api/acesso-funcionario', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'consume_token', token }),
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          throw new Error(data?.error || 'Este link de convite já foi utilizado ou expirou.')
        }

        const { error: sessionError } = await supabase.auth.setSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
        })
        if (sessionError) throw sessionError

        await retryProfile()
        if (!cancelado) {
          navigate(data.redirect_to || '/boas-vindas', { replace: true })
        }
      } catch (error) {
        inFlightTokenConsumption.delete(token)
        if (!cancelado) {
          setStatus('erro')
          setErro(error?.message || 'Este link de convite já foi utilizado ou expirou.')
        }
      }
    })

    return () => {
      cancelado = true
    }
  }, [isLoading, navigate, retryProfile, token, user])

  const sairEEntrarComoFuncionario = async () => {
    if (!token || trocandoSessao) return
    manualSwitchRef.current = true
    setTrocandoSessao(true)
    setErro('')
    try {
      await signOut()
      inFlightTokenConsumption.delete(token)
      inFlightTokenConsumption.add(token)
      setStatus('autenticando')

      const response = await fetch('/api/acesso-funcionario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'consume_token', token }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data?.error || 'Este link de convite já foi utilizado ou expirou.')
      }

      const { error: sessionError } = await supabase.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      })
      if (sessionError) throw sessionError

      await retryProfile()
      navigate(data.redirect_to || '/boas-vindas', { replace: true })
    } catch (error) {
      inFlightTokenConsumption.delete(token)
      manualSwitchRef.current = false
      setStatus('erro')
      setErro(error?.message || 'Não foi possível entrar com este link de convite.')
    } finally {
      setTrocandoSessao(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F5F5F7] px-5 py-12">
      <section className="w-full max-w-md rounded-3xl border border-black/[0.06] bg-white p-8 text-center shadow-sm">
        <BrandLogo className="mx-auto h-14 w-14" />
        <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.2em] text-[#6E6E73]">
          Volte!Sempre · Acesso Rápido
        </p>

        {(status === 'carregando' || status === 'autenticando') && (
          <div className="py-10 flex flex-col items-center">
            <LoaderCircle size={28} className="animate-spin text-[#1D1D1F]" />
            <h1 className="mt-4 text-xl font-bold text-[#1D1D1F]">
              {status === 'autenticando' ? 'Conectando você à loja...' : 'Validando seu link de acesso...'}
            </h1>
            <p className="mt-2 text-sm text-[#6E6E73]">
              Aguarde um instante enquanto preparamos sua sessão.
            </p>
          </div>
        )}

        {status === 'sessao_existente' && inspectInfo && (
          <div className="mt-4 space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#F5F5F7] px-3.5 py-1.5 text-xs font-semibold text-[#1D1D1F]">
              <Store size={14} /> {inspectInfo.nome_loja}
            </div>
            <h1 className="text-xl font-bold text-[#1D1D1F]">
              Entrar como {inspectInfo.nome_funcionario}
            </h1>
            <p className="text-sm leading-relaxed text-[#6E6E73]">
              Você já está conectado neste navegador como{' '}
              <strong>{profile?.nome || user?.email || 'usuário atual'}</strong>.
              Deseja sair da conta atual para usar este link único como{' '}
              <strong>{inspectInfo.nome_funcionario}</strong>?
            </p>

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void sairEEntrarComoFuncionario()}
                disabled={trocandoSessao}
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black text-white px-5 py-3.5 text-sm font-semibold transition-colors disabled:opacity-50"
              >
                <LogOut size={16} />
                {trocandoSessao ? 'Entrando...' : `Sair e entrar como ${inspectInfo.nome_funcionario}`}
              </button>
              <button
                type="button"
                onClick={() => navigate('/inicio', { replace: true })}
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-black/[0.08] bg-white hover:bg-gray-50 text-[#1D1D1F] px-5 py-3 text-sm font-semibold transition-colors"
              >
                <ShieldCheck size={16} /> Manter minha sessão atual
              </button>
            </div>
          </div>
        )}

        {status === 'erro' && (
          <div className="mt-5 space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <AlertTriangle size={24} />
            </div>
            <h1 className="text-xl font-bold text-[#1D1D1F]">Convite expirado ou já utilizado</h1>
            <p className="text-sm leading-relaxed text-[#6E6E73]">
              {erro || 'Este link de convite é de uso único e já foi utilizado ou expirou. Solicite um novo link ou QR Code ao proprietário da loja.'}
            </p>
            <Link
              to="/login"
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black text-white px-5 py-3.5 text-sm font-semibold transition-colors"
            >
              Ir para a tela de login <ArrowRight size={16} />
            </Link>
          </div>
        )}
      </section>
    </main>
  )
}
