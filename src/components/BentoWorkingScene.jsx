import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ClipboardList, FileText, Package, Search, Square, Tags } from 'lucide-react'
import { BentoCharacterSvg } from './BentoIdentity'

const SCENE_CONFIG = {
  financeiro: {
    mood: 'happy',
    badge: 'Bento no Financeiro',
    frases: [
      'Bento está conferindo os números e contando os centavos...',
      'Cruzando faturamento, descontos e margem líquida da loja...',
      'Olhando o giro por setor e as fichas em aberto para você...',
    ],
  },
  foto: {
    mood: 'wink',
    badge: 'Bento com a Lupa',
    frases: [
      'Bento pegou a lupa e está lendo o rótulo bem de perto...',
      'Conferindo nome, marca, volume e validade na embalagem...',
      'Encaixando o produto no setor certinho sem chutar nada...',
    ],
  },
  catalogo: {
    mood: 'happy',
    badge: 'Bento Organizando',
    frases: [
      'Bento está encaixando suas marcas nas prateleiras certas...',
      'Verificando setores existentes para não duplicar nada...',
      'Montando sua estrutura de catálogo pronta para confirmar...',
    ],
  },
  nota: {
    mood: 'focus',
    badge: 'Bento Conferindo Lote',
    frases: [
      'Bento está folheando o documento e separando cada item...',
      'Lendo nomes, validades e marcas para preencher seu lote...',
      'Quase tudo pronto para sua revisão final em um toque...',
    ],
  },
  agente: {
    mood: 'thinking',
    badge: 'Bento no Balcão',
    frases: [
      'Bento está consultando as prateleiras e o estoque da loja...',
      'Preparando a sugestão com conferência contra duplicidades...',
      'Organizando os dados para você aprovar antes de gravar...',
    ],
  },
}

function PropsFinanceiro() {
  return (
    <div className="relative h-14 w-20 flex items-end justify-center gap-1 select-none shrink-0" aria-hidden="true">
      {/* Mini gráfico de barras subindo */}
      {[18, 28, 38, 46].map((h, i) => (
        <motion.div
          key={h}
          className={`w-2.5 rounded-t-md ${i === 3 ? 'bg-[#FFD60A] border border-[#E6B800]' : 'bg-[#1D1D1F]/80'}`}
          initial={{ height: 8 }}
          animate={{ height: [Math.round(h * 0.55), h, Math.round(h * 0.72), h] }}
          transition={{ duration: 1.6, repeat: Infinity, delay: i * 0.14, ease: 'easeInOut' }}
        />
      ))}

      {/* Cédulas e moedas R$ voando enquanto Bento conta dinheiro */}
      <motion.span
        className="absolute -top-1 left-0 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[9px] font-black text-white shadow-sm"
        animate={{ y: [6, -6, 6], rotate: [-8, 6, -8], opacity: [0.85, 1, 0.85] }}
        transition={{ duration: 1.7, repeat: Infinity, ease: 'easeInOut' }}
      >
        R$
      </motion.span>
      <motion.span
        className="absolute top-2 right-0 h-4 w-4 rounded-full bg-[#FFD60A] border border-[#B88A00] flex items-center justify-center text-[8px] font-black text-[#17140A] shadow-sm"
        animate={{ y: [-4, 5, -4], scale: [0.92, 1.08, 0.92] }}
        transition={{ duration: 1.4, repeat: Infinity, delay: 0.35, ease: 'easeInOut' }}
      >
        $
      </motion.span>
    </div>
  )
}

function PropsFoto({ previewUrl }) {
  return (
    <div className="relative h-16 w-16 flex items-center justify-center shrink-0" aria-hidden="true">
      {previewUrl ? (
        <img
          src={previewUrl}
          alt="Foto em análise"
          className="h-16 w-16 rounded-2xl object-cover border border-black/[0.1] shadow-xs"
        />
      ) : (
        <div className="h-14 w-14 rounded-2xl bg-[#FFFDF2] border border-[#F4D03F] flex items-center justify-center text-[#9B7413]">
          <Package size={24} />
        </div>
      )}

      {/* Lupa animada varrendo o produto */}
      <motion.div
        className="absolute -bottom-1 -right-1 h-8 w-8 rounded-full bg-[#FFD60A] border-2 border-[#1D1D1F] flex items-center justify-center text-[#1D1D1F] shadow-md"
        animate={{
          x: [-14, 4, -8, -14],
          y: [-10, -2, 4, -10],
          rotate: [-12, 10, -5, -12],
        }}
        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
      >
        <Search size={14} strokeWidth={2.6} />
      </motion.div>
    </div>
  )
}

function PropsCatalogo() {
  const tags = ['Setor', 'Marca', 'Linha']
  return (
    <div className="relative h-14 w-20 flex flex-col justify-center gap-1 shrink-0" aria-hidden="true">
      {tags.map((tag, i) => (
        <motion.div
          key={tag}
          className="flex items-center gap-1 rounded-lg border border-[#E6B800]/60 bg-[#FFFDF2] px-2 py-0.5 text-[9px] font-bold text-[#1D1D1F] shadow-2xs"
          animate={{ x: [i % 2 === 0 ? -4 : 4, 0, i % 2 === 0 ? -4 : 4] }}
          transition={{ duration: 1.5, repeat: Infinity, delay: i * 0.2, ease: 'easeInOut' }}
        >
          <Tags size={10} className="text-[#9B7413]" />
          <span>{tag}</span>
        </motion.div>
      ))}
    </div>
  )
}

function PropsNota() {
  return (
    <div className="relative h-14 w-16 flex items-center justify-center shrink-0" aria-hidden="true">
      <div className="relative h-14 w-11 rounded-xl border border-black/[0.12] bg-white shadow-xs flex flex-col items-center justify-center gap-1 overflow-hidden px-1.5">
        <FileText size={16} className="text-[#1D1D1F]" />
        <div className="w-full h-1 rounded bg-black/10" />
        <div className="w-4/5 h-1 rounded bg-black/10" />
        {/* Feixe dourado escaneando o PDF/nota */}
        <motion.div
          className="absolute inset-x-0 h-1 bg-[#FFD60A] shadow-[0_0_8px_rgba(255,214,10,0.9)]"
          animate={{ top: ['10%', '85%', '10%'] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
        />
      </div>
    </div>
  )
}

function PropsAgente() {
  return (
    <div className="relative h-14 w-16 flex items-center justify-center shrink-0" aria-hidden="true">
      <div className="h-13 w-11 rounded-xl border border-black/[0.12] bg-white shadow-xs flex flex-col items-center justify-center gap-1 p-1.5">
        <ClipboardList size={14} className="text-[#1D1D1F]" />
        <div className="flex items-center gap-1 w-full justify-center">
          <motion.span
            className="h-2.5 w-2.5 rounded-full bg-emerald-500 text-white flex items-center justify-center"
            animate={{ scale: [0.8, 1.15, 0.8] }}
            transition={{ duration: 1.3, repeat: Infinity }}
          >
            <Check size={7} strokeWidth={3} />
          </motion.span>
          <span className="h-1 flex-1 rounded bg-black/15" />
        </div>
      </div>
      <motion.div
        className="absolute -bottom-0.5 right-0.5 h-6 w-6 rounded-full bg-[#FFD60A] border border-[#1D1D1F] flex items-center justify-center text-[#1D1D1F]"
        animate={{ rotate: [-10, 14, -10], y: [0, -3, 0] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
      >
        <Search size={11} strokeWidth={2.5} />
      </motion.div>
    </div>
  )
}

function ContextualProps({ variant, previewUrl }) {
  if (variant === 'financeiro') return <PropsFinanceiro />
  if (variant === 'foto') return <PropsFoto previewUrl={previewUrl} />
  if (variant === 'catalogo') return <PropsCatalogo />
  if (variant === 'nota') return <PropsNota />
  return <PropsAgente />
}

const DEFAULT_BACKGROUND_NOTICE =
  'O Bento já está trabalhando nisso — caso demorar, você pode usar o app normalmente ou voltar depois.'

export default function BentoWorkingScene({
  variant = 'agente',
  layout = 'compact',
  previewUrl = '',
  statusText = '',
  subtitle = '',
  backgroundNotice = DEFAULT_BACKGROUND_NOTICE,
  tentativaAtual = 0,
  onStop = null,
  stopLoading = false,
}) {
  const cfg = SCENE_CONFIG[variant] || SCENE_CONFIG.agente
  const [fraseIdx, setFraseIdx] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setFraseIdx((prev) => (prev + 1) % cfg.frases.length)
    }, 2400)
    return () => window.clearInterval(timer)
  }, [cfg.frases.length])

  const mensagemAtual = statusText || cfg.frases[fraseIdx]
  const isCard = layout === 'card'

  if (isCard) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md mx-auto rounded-3xl border border-[#F4D03F] bg-gradient-to-b from-[#FFFDF2] to-white p-6 sm:p-8 shadow-xl text-center space-y-5"
      >
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#1D1D1F] px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#FFD60A]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#FFD60A] animate-ping" />
          <span>{cfg.badge}</span>
        </div>

        <div className="flex items-center justify-center gap-4">
          <motion.div
            className="h-20 w-20 rounded-3xl overflow-hidden border-2 border-[#E6B800] bg-[#FFD60A] shadow-md shrink-0"
            animate={{ y: [0, -4, 0], rotate: [-1.5, 1.5, -1.5] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          >
            <BentoCharacterSvg mood={cfg.mood} animated />
          </motion.div>

          <ContextualProps variant={variant} previewUrl={previewUrl} />
        </div>

        <div className="space-y-1.5 min-h-[48px] flex flex-col justify-center">
          <AnimatePresence mode="wait">
            <motion.p
              key={mensagemAtual}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="text-sm sm:text-base font-bold text-[#1D1D1F]"
            >
              {mensagemAtual}
            </motion.p>
          </AnimatePresence>
          {subtitle && (
            <p className="text-xs text-[#6E6E73] max-w-xs mx-auto leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>

        <div className="h-1.5 w-full rounded-full bg-[#FFF3C4] overflow-hidden">
          <motion.div
            className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#E6B800] via-[#FFD60A] to-[#1D1D1F]"
            animate={{ x: ['-100%', '220%'] }}
            transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
          />
        </div>

        {(backgroundNotice || tentativaAtual > 1) && (
          <div className="rounded-2xl border border-[#E6B800]/35 bg-[#FFF9DC]/80 px-3.5 py-2.5 text-[11px] text-[#5C4609] leading-relaxed space-y-1">
            {backgroundNotice && <p className="font-medium">{backgroundNotice}</p>}
            {tentativaAtual > 1 && (
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9B7413]">
                Retentativa automática em segundo plano ({tentativaAtual})
              </p>
            )}
          </div>
        )}

        {onStop && (
          <div className="pt-1 flex justify-center">
            <button
              type="button"
              onClick={onStop}
              disabled={stopLoading}
              className="inline-flex items-center gap-2 rounded-full border border-[#1D1D1F]/20 bg-white px-4 py-2 text-xs font-bold text-[#1D1D1F] hover:bg-[#1D1D1F] hover:text-white transition disabled:opacity-50"
            >
              <Square size={11} fill="currentColor" />
              <span>{stopLoading ? 'Interrompendo...' : 'Interromper'}</span>
            </button>
          </div>
        )}
      </motion.div>
    )
  }

  // Layout compacto inline para bolhas de chat (BentoFinanceiroDrawer, BentoCatalogoAssistant, RegistroIA)
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex items-center gap-3 rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] px-3.5 py-2.5 shadow-2xs max-w-[95%] sm:max-w-[88%]"
    >
      <motion.div
        className="h-10 w-10 rounded-xl overflow-hidden border border-[#E6B800] bg-[#FFD60A] shrink-0"
        animate={{ y: [0, -2.5, 0] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
      >
        <BentoCharacterSvg mood={cfg.mood} animated />
      </motion.div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#D9A700] animate-ping shrink-0" />
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#9B7413]">
            {cfg.badge}
          </span>
          {tentativaAtual > 1 && (
            <span className="rounded-full bg-[#FFF0B3] px-1.5 py-0.5 text-[9px] font-bold text-[#7A5908]">
              Tentativa {tentativaAtual}
            </span>
          )}
        </div>
        <AnimatePresence mode="wait">
          <motion.p
            key={mensagemAtual}
            initial={{ opacity: 0, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2 }}
            transition={{ duration: 0.2 }}
            className="text-xs font-semibold text-[#1D1D1F] leading-snug"
          >
            {mensagemAtual}
          </motion.p>
        </AnimatePresence>
        {backgroundNotice && (
          <p className="text-[11px] text-[#6E6E73] leading-snug">
            {backgroundNotice}
          </p>
        )}
      </div>

      {onStop ? (
        <button
          type="button"
          onClick={onStop}
          disabled={stopLoading}
          title="Interromper solicitação"
          className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] px-2.5 py-1.5 text-[11px] font-bold text-[#FFD60A] hover:bg-black transition disabled:opacity-50"
        >
          <Square size={10} fill="currentColor" />
          <span className="hidden sm:inline">{stopLoading ? 'Parando' : 'Parar'}</span>
        </button>
      ) : (
        <ContextualProps variant={variant} previewUrl={previewUrl} />
      )}
    </motion.div>
  )
}
