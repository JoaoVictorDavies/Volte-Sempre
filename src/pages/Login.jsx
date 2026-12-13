import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Clock, ShieldCheck, Store } from 'lucide-react'
import BrandLogo from '../components/BrandLogo'
import BrandWordmark from '../components/BrandWordmark'
import LegalAcceptance from '../components/LegalAcceptance'
import { useAuth } from '../context/useAuth'
import { LEGAL_VERSION } from '../constants/legal'

export default function Login() {
  const [searchParams] = useSearchParams()
  const { signInWithGoogle } = useAuth()
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  const isNovaLoja = searchParams.get('modo') === 'nova-loja'
  const [aceitouTermos, setAceitouTermos] = useState(true)

  const entrarComGoogle = async () => {
    setErro('')
    if (isNovaLoja && !aceitouTermos) {
      setErro('Para criar a conta da sua loja, confirme a leitura dos Termos de Uso e da Política de Privacidade.')
      return
    }
    setCarregando(true)
    if (isNovaLoja) {
      window.sessionStorage.setItem('volte_aceite_legal_pendente', JSON.stringify({
        versao: LEGAL_VERSION,
        aceitoEm: new Date().toISOString(),
      }))
    }
    try {
      await signInWithGoogle({ forceAccountSelect: isNovaLoja })
    } catch (error) {
      window.sessionStorage.removeItem('volte_aceite_legal_pendente')
      console.error('Erro ao iniciar login com Google:', error)
      setErro('Não foi possível iniciar o login. Tente novamente em instantes.')
      setCarregando(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#11100e] px-5 py-12 text-[#f8f6ef]">
      <section className="w-full max-w-md rounded-[2rem] border border-white/10 bg-white/[0.04] p-8 text-center shadow-2xl sm:p-10">
        <BrandLogo className="mx-auto h-16 w-16" />
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.2em] text-white/75">
          <BrandWordmark variant="dark" />
        </p>

        {isNovaLoja ? (
          <>
            <div className="mx-auto mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#ffd60a]/30 bg-[#ffd60a]/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#ffd60a]">
              <Store size={12} /> Cadastro de Nova Loja
            </div>
            <h1 className="mt-3 text-2xl sm:text-3xl font-semibold tracking-[-0.04em]">
              Criar conta da sua loja
            </h1>
            <p className="mt-2.5 text-sm leading-6 text-white/65">
              A sessão demonstrativa foi encerrada com segurança. Entre agora com a <strong className="text-white">conta Google do proprietário da loja</strong> para configurar o catálogo, escolher o plano e concluir a assinatura.
            </p>

            <div className="mt-5 rounded-2xl border border-[#ffd60a]/25 bg-[#ffd60a]/[0.07] p-4 text-left space-y-2">
              <p className="flex items-center gap-2 text-xs font-bold text-[#ffd60a]">
                <Clock size={14} /> Transparência antes de começar
              </p>
              <p className="text-xs leading-relaxed text-white/80">
                Não trabalhamos com teste grátis. O prazo para criação e liberação completa da sua loja após a confirmação é de até <strong className="text-white">5 horas</strong>.
              </p>
            </div>

            <div className="mt-5">
              <LegalAcceptance checked={aceitouTermos} onChange={setAceitouTermos} />
            </div>
          </>
        ) : (
          <>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em]">Entre na sua loja</h1>
            <p className="mt-3 text-sm leading-6 text-white/55">
              Use sua conta Google para acessar o ponto de venda com segurança.
            </p>
          </>
        )}

        {erro && <p role="alert" className="mt-5 text-sm text-rose-300">{erro}</p>}

        <button
          type="button"
          onClick={entrarComGoogle}
          disabled={carregando}
          className="mt-7 flex w-full items-center justify-center gap-3 rounded-full bg-[#ffd60a] px-6 py-4 text-sm font-semibold text-[#17140a] transition hover:bg-[#ffe45c] disabled:cursor-wait disabled:opacity-60"
        >
          {carregando
            ? 'Conectando...'
            : isNovaLoja
              ? 'Escolher conta Google da loja'
              : 'Continuar com Google'}
          {!carregando && <ArrowRight size={17} />}
        </button>

        {isNovaLoja && (
          <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-white/45">
            <ShieldCheck size={12} /> Use o e-mail Google do lojista (nunca @usevolte.com.br).
          </p>
        )}

        <Link to="/" className="mt-6 inline-flex items-center gap-2 text-sm text-white/50 transition hover:text-white">
          <ArrowLeft size={15} /> Voltar ao início
        </Link>
      </section>
    </main>
  )
}
