import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowUp, Loader2, ShieldCheck, X } from 'lucide-react'
import { authorizedFetch } from '../services/apiAuth'
import { useAuth } from '../context/useAuth'
import { BentoAvatar, BentoBadge } from './BentoIdentity'

const BENTO_FINANCEIRO_PROMPTS = [
  'Resuma o desempenho financeiro do período',
  'Quanto dei de desconto e qual o impacto no faturamento?',
  'Quais produtos, setores e marcas mais venderam?',
  'Como está meu fiado a receber e quem deve mais?',
  'Quanto dinheiro tenho parado em estoque hoje?',
  'Quais são os melhores dias da semana da loja?',
]

export default function BentoFinanceiroDrawer({
  aberto,
  onFechar,
  periodoInicio,
  periodoFim,
  periodoLabel,
  taxasCartao,
  promptInicial = '',
  onPromptConsumido,
}) {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [mensagens, setMensagens] = useState([])
  const [entrada, setEntrada] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [usoIA, setUsoIA] = useState(null)
  const chatEndRef = useRef(null)
  const enviandoRef = useRef(false)
  const mensagensRef = useRef([])
  const lastPromptSentRef = useRef('')

  useEffect(() => {
    mensagensRef.current = mensagens
  }, [mensagens])

  useEffect(() => {
    if (!aberto) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onFechar()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [aberto, onFechar])

  useEffect(() => {
    if (aberto) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [aberto, enviando, mensagens])

  const enviarPergunta = useCallback(async (textoOpcional) => {
    const texto = (typeof textoOpcional === 'string' ? textoOpcional : entrada).trim()
    if (!texto || enviandoRef.current) return

    enviandoRef.current = true
    const userMsg = { id: crypto.randomUUID(), role: 'user', text: texto }
    const proximas = [...mensagensRef.current, userMsg]
    mensagensRef.current = proximas
    setMensagens(proximas)
    if (typeof textoOpcional !== 'string') setEntrada('')
    setEnviando(true)

    try {
      const response = await authorizedFetch('/api/bento-financeiro', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: proximas.map((m) => ({ role: m.role, text: m.text })),
          periodoInicio,
          periodoFim,
          periodoLabel,
          taxasCartao,
        }),
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        const err = new Error(data?.error || 'Não foi possível obter análise do Bento.')
        err.motivo = data?.motivo || null
        throw err
      }

      if (data.usage) setUsoIA(data.usage)

      setMensagens((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: data.reply,
        },
      ])
    } catch (error) {
      setMensagens((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: error.message || 'Não consegui consultar os dados financeiros agora.',
          showPlanLink: profile?.role === 'dono'
            && (error.motivo === 'cota_mensal_esgotada' || error.motivo === 'assinatura_bloqueada'),
        },
      ])
    } finally {
      enviandoRef.current = false
      setEnviando(false)
    }
  }, [entrada, periodoFim, periodoInicio, periodoLabel, profile?.role, taxasCartao])

  useEffect(() => {
    if (!aberto || !promptInicial) {
      lastPromptSentRef.current = ''
      return
    }
    if (lastPromptSentRef.current === promptInicial) return
    lastPromptSentRef.current = promptInicial
    void enviarPergunta(promptInicial)
    onPromptConsumido?.()
  }, [aberto, enviarPergunta, onPromptConsumido, promptInicial])

  if (!aberto) return null

  return (
    <div className="fixed inset-0 z-[100] flex justify-end">
      <div
        onClick={onFechar}
        className="absolute inset-0 bg-black/45 backdrop-blur-xs"
      />

      <aside
        aria-label="Bento Financeiro"
        className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl border-l border-black/[0.08]"
      >
        <div className="h-1.5 w-full bg-[#FFD60A] shrink-0" />

        <header className="shrink-0 border-b border-black/[0.08] px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BentoAvatar size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[#1D1D1F] tracking-tight">Bento</h2>
                <BentoBadge>Pede para o Bento</BentoBadge>
              </div>
              <p className="text-[11px] font-medium text-[#6E6E73] truncate mt-0.5">
                Analisando dados reais: {periodoLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar painel do Bento"
            className="p-2 rounded-xl text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7] transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </header>

        <div className="shrink-0 bg-[#FFFDF2] border-b border-[#F4D03F]/50 px-5 py-2.5 flex items-center gap-2 text-[11px] font-medium text-[#6E6E73]">
          <ShieldCheck size={14} className="text-[#9B7413] shrink-0" />
          <span>Leitura segura isolada por loja • Números auditados diretamente no banco</span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {mensagens.length === 0 ? (
            <div className="py-6 space-y-5">
              <div className="text-center max-w-sm mx-auto space-y-2">
                <BentoAvatar size="lg" className="mx-auto" />
                <h3 className="text-lg font-bold text-[#1D1D1F]">Pede para o Bento</h3>
                <p className="text-xs leading-relaxed text-[#6E6E73]">
                  Pergunte qualquer detalhe sobre faturamento, descontos, estoque parado, melhores dias, ranking de vendas ou fiado da sua loja.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#86868B] px-1">
                  Sugestões rápidas
                </p>
                <div className="grid grid-cols-1 gap-2">
                  {BENTO_FINANCEIRO_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void enviarPergunta(prompt)}
                      className="text-left rounded-xl border border-black/[0.08] bg-[#F5F5F7] hover:bg-[#FFF8D6] hover:border-[#F4D03F] px-3.5 py-2.5 text-xs font-semibold text-[#1D1D1F] transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            mensagens.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#1D1D1F] text-white'
                      : 'bg-[#FFFDF4] text-[#1D1D1F] border border-[#F4D03F]/70'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                  {msg.showPlanLink && (
                    <button
                      type="button"
                      onClick={() => navigate('/planos')}
                      className="mt-3 inline-flex items-center rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] px-3 py-1.5 text-xs font-bold text-[#17140A]"
                    >
                      Ver Planos e Assinaturas
                    </button>
                  )}
                </div>
              </div>
            ))
          )}

          {enviando && (
            <div className="flex items-start">
              <div className="rounded-2xl px-4 py-3 bg-[#FFF8D6] border border-[#F4D03F] text-xs font-semibold text-[#17140A] flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" />
                <span>Bento está conferindo os números da loja...</span>
              </div>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void enviarPergunta()
          }}
          className="shrink-0 p-4 border-t border-black/[0.08] bg-white"
        >
          <div className="flex items-center gap-2 bg-[#F5F5F7] rounded-2xl p-1.5 pl-4 border border-black/[0.08] focus-within:border-[#E6B800] focus-within:bg-white transition-colors">
            <input
              type="text"
              value={entrada}
              onChange={(e) => setEntrada(e.target.value)}
              disabled={enviando}
              placeholder="Pergunte ao Bento sobre os números da loja..."
              className="flex-1 bg-transparent text-xs sm:text-sm text-[#1D1D1F] placeholder-[#86868B] outline-none py-2 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={enviando || !entrada.trim()}
              aria-label="Enviar pergunta para o Bento"
              className="w-9 h-9 rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] text-[#17140A] flex items-center justify-center transition-colors disabled:bg-gray-200 disabled:text-gray-400 shrink-0"
            >
              {enviando ? <Loader2 size={15} className="animate-spin" /> : <ArrowUp size={16} />}
            </button>
          </div>
          {usoIA?.tokens_limite && (
            <p className="text-[10px] text-[#86868B] mt-1.5 text-center">
              Consumo do mês: {Number(usoIA.tokens_consumidos || 0).toLocaleString('pt-BR')} / {Number(usoIA.tokens_limite).toLocaleString('pt-BR')} tokens
            </p>
          )}
        </form>
      </aside>
    </div>
  )
}
