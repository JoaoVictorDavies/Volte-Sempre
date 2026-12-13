import { useState } from 'react'
import { Download, X } from 'lucide-react'
import { usePwaInstall } from '../utils/pwaInstall'

export default function InstalacaoBanner() {
  const { canPromptNative, isStandalone, triggerNativeInstall } = usePwaInstall()
  const [dispensado, setDispensado] = useState(false)

  if (isStandalone || !canPromptNative || dispensado) return null

  const handleInstallClick = async () => {
    const result = await triggerNativeInstall()
    if (result.outcome === 'accepted' || !result.triggered) {
      setDispensado(true)
    }
  }

  return (
    <div className="fixed bottom-6 left-4 right-4 z-[999] max-w-md mx-auto bg-[#1D1D1F] text-white p-5 rounded-3xl shadow-2xl border border-white/10 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-11 h-11 rounded-2xl bg-[#FFD60A] flex items-center justify-center text-[#17140A] shrink-0 shadow-md">
          <Download size={20} />
        </div>
        <div className="min-w-0">
          <h4 className="font-bold text-sm leading-tight">Instalar Volte!Sempre</h4>
          <p className="text-xs text-white/60 mt-0.5 truncate">Acesse em tela cheia como aplicativo.</p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="bg-[#FFD60A] hover:bg-[#ffe45c] text-[#17140A] px-3.5 py-2.5 rounded-xl font-bold text-xs shadow-sm transition-transform active:scale-95"
        >
          Instalar
        </button>
        <button
          type="button"
          onClick={() => setDispensado(true)}
          aria-label="Fechar aviso de instalação"
          className="text-white/50 hover:text-white p-2 rounded-xl"
        >
          <X size={18} />
        </button>
      </div>
    </div>
  )
}
