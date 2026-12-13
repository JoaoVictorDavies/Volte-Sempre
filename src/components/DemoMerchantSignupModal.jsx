import { useEffect, useState } from 'react'
import { Check, Clock, Copy, QrCode, ShieldAlert, Smartphone, X } from 'lucide-react'
import QrCodeBox from './QrCodeBox'
import BrandWordmark from './BrandWordmark'
import { useDemoPresentation } from '../context/useDemoPresentation'

export default function DemoMerchantSignupModal() {
  const { isRepDemoAccount, merchantSignupQrOpen, closeMerchantSignupQr } = useDemoPresentation()
  const [copiado, setCopiado] = useState(false)

  useEffect(() => {
    if (!isRepDemoAccount || !merchantSignupQrOpen) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        closeMerchantSignupQr()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [closeMerchantSignupQr, isRepDemoAccount, merchantSignupQrOpen])

  if (!isRepDemoAccount || !merchantSignupQrOpen) {
    return null
  }

  const signupUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/login?modo=nova-loja`
      : 'https://usevolte.com.br/login?modo=nova-loja'

  const copiarLink = async () => {
    try {
      await navigator.clipboard.writeText(signupUrl)
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      // ignore clipboard errors on restricted contexts
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-qr-signup-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          closeMerchantSignupQr()
        }
      }}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div className="relative w-full max-w-md rounded-3xl border border-black/[0.08] bg-white p-6 sm:p-7 text-[#1D1D1F] shadow-[0_32px_90px_rgba(0,0,0,0.35)]">
        <button
          type="button"
          onClick={closeMerchantSignupQr}
          aria-label="Fechar janela de cadastro"
          className="absolute right-4 top-4 rounded-full p-2 text-[#6E6E73] hover:bg-black/[0.05] hover:text-[#1D1D1F] transition-colors cursor-pointer"
        >
          <X size={18} />
        </button>

        <div className="pr-8">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#1D1D1F] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#FFD60A]">
            <QrCode size={12} /> Cadastro no celular do lojista
          </div>
          <h2 id="demo-qr-signup-title" className="mt-3 text-xl font-bold tracking-tight text-[#1D1D1F]">
            Criar conta da loja na hora
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-[#6E6E73]">
            Peça para o proprietário apontar a câmera do próprio celular para o QR Code abaixo. Ele criará a conta direto no aparelho dele, mantendo a demonstração aberta no seu tablet.
          </p>
        </div>

        <div className="mt-5 flex flex-col items-center rounded-2xl border border-black/[0.06] bg-[#F5F5F7] px-4 py-5">
          <QrCodeBox
            value={signupUrl}
            size={210}
            label="QR Code oficial para cadastro de nova loja"
          />

          <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]">
            <Smartphone size={14} className="text-[#9B7413]" />
            <span>Abra a câmera do celular e toque no link</span>
          </div>

          <div className="mt-3 flex w-full items-center gap-2 rounded-xl border border-black/[0.08] bg-white px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#6E6E73]">
              {signupUrl}
            </span>
            <button
              type="button"
              onClick={() => void copiarLink()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1D1D1F] hover:bg-black px-2.5 py-1 text-[11px] font-semibold text-white transition-colors cursor-pointer"
            >
              {copiado ? <Check size={12} className="text-[#FFD60A]" /> : <Copy size={12} />}
              {copiado ? 'Copiado' : 'Copiar link'}
            </button>
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] p-3.5 space-y-1.5">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#9B7413]">
            <ShieldAlert size={13} /> Aviso obrigatório ao lojista
          </p>
          <p className="text-xs leading-relaxed text-[#1D1D1F]">
            O <BrandWordmark variant="light" /> <strong>não possui teste grátis</strong>. Após criar a conta e concluir a assinatura do plano, o prazo para criação e liberação completa da loja é de até <strong>5 horas</strong>.
          </p>
          <p className="inline-flex items-center gap-1 text-[11px] text-[#6E6E73]">
            <Clock size={11} /> A sessão de demonstração neste tablet continua intacta.
          </p>
        </div>

        <button
          type="button"
          onClick={closeMerchantSignupQr}
          className="mt-5 w-full rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-3.5 text-sm font-bold text-white transition-colors cursor-pointer"
        >
          Fechar e voltar à apresentação
        </button>
      </div>
    </div>
  )
}
