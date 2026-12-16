import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowUp, Loader2, ShieldCheck, Square, Trash2, X } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useBentoJobs } from '../context/useBentoJobs'
import { BentoAvatar, BentoBadge } from './BentoIdentity'
import BentoWorkingScene from './BentoWorkingScene'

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
  const {
    mensagensPorContexto,
    conversasCarregadas,
    carregandoContexto,
    erroContexto,
    carregarConversa,
    enviarMensagemBento,
    cancelarTarefa,
    limparConversa,
    getTarefaAtivaPorTipo,
    setViewActive,
  } = useBentoJobs()

  const [entrada, setEntrada] = useState('')
  const [enviandoLocal, setEnviandoLocal] = useState(false)
  const [interrompendo, setInterrompendo] = useState(false)
  const [erroEnvio, setErroEnvio] = useState(null)
  const chatEndRef = useRef(null)
  const enviandoRef = useRef(false)
  const lastPromptSentRef = useRef('')

  const mensagens = mensagensPorContexto.financeiro || []
  const tarefaAtiva = getTarefaAtivaPorTipo('financeiro')
  const processando = enviandoLocal || Boolean(tarefaAtiva)
  const carregandoHistorico = Boolean(
    carregandoContexto.financeiro && !conversasCarregadas.financeiro && mensagens.length === 0,
  )
  const erroHistorico = erroContexto?.financeiro || ''

  useEffect(() => {
    setViewActive('financeiro', aberto)
    return () => setViewActive('financeiro', false)
  }, [aberto, setViewActive])

  useEffect(() => {
    if (!aberto) return undefined
    void Promise.resolve().then(() => {
      void carregarConversa('financeiro', { force: true })
    })
    return undefined
  }, [aberto, carregarConversa])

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
  }, [aberto, processando, mensagens.length])

  const enviarPergunta = useCallback(async (textoOpcional) => {
    const texto = (typeof textoOpcional === 'string' ? textoOpcional : entrada).trim()
    if (!texto || enviandoRef.current || processando) return

    enviandoRef.current = true
    if (typeof textoOpcional !== 'string') setEntrada('')
    setErroEnvio(null)
    setEnviandoLocal(true)

    try {
      await enviarMensagemBento({
        contexto: 'financeiro',
        texto,
        payloadExtra: {
          periodoInicio,
          periodoFim,
          periodoLabel,
          taxasCartao,
        },
      })
    } catch (error) {
      setErroEnvio({
        text: error?.message || 'Não consegui consultar os dados financeiros agora.',
        showPlanLink: profile?.role === 'dono'
          && (error?.motivo === 'cota_mensal_esgotada' || error?.motivo === 'assinatura_bloqueada'),
      })
    } finally {
      enviandoRef.current = false
      setEnviandoLocal(false)
    }
  }, [entrada, enviarMensagemBento, periodoFim, periodoInicio, periodoLabel, processando, profile?.role, taxasCartao])

  const handleInterromper = useCallback(async () => {
    if (!tarefaAtiva?.id || interrompendo) return
    setInterrompendo(true)
    try {
      await cancelarTarefa(tarefaAtiva.id)
    } finally {
      setInterrompendo(false)
    }
  }, [cancelarTarefa, interrompendo, tarefaAtiva?.id])

  useEffect(() => {
    if (!aberto || !promptInicial) {
      lastPromptSentRef.current = ''
      return undefined
    }
    if (lastPromptSentRef.current === promptInicial) return undefined
    lastPromptSentRef.current = promptInicial
    void Promise.resolve().then(() => {
      void enviarPergunta(promptInicial)
      onPromptConsumido?.()
    })
    return undefined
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

          <div className="flex items-center gap-1.5 shrink-0">
            {mensagens.length > 0 && !processando && (
              <button
                type="button"
                onClick={() => void limparConversa('financeiro')}
                title="Limpar conversa"
                aria-label="Limpar conversa"
                className="p-2 rounded-xl text-[#6E6E73] hover:text-rose-600 hover:bg-[#F5F5F7] transition-colors"
              >
                <Trash2 size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={onFechar}
              aria-label="Fechar painel do Bento"
              className="p-2 rounded-xl text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7] transition-colors shrink-0"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="shrink-0 bg-[#FFFDF2] border-b border-[#F4D03F]/50 px-5 py-2.5 flex items-center gap-2 text-[11px] font-medium text-[#6E6E73]">
          <ShieldCheck size={14} className="text-[#9B7413] shrink-0" />
          <span>Leitura segura isolada por loja • Números auditados diretamente no banco</span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {erroHistorico && !carregandoHistorico && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span>{erroHistorico}</span>
              <button
                type="button"
                onClick={() => void carregarConversa('financeiro', { force: true })}
                className="font-bold underline shrink-0 cursor-pointer"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {carregandoHistorico ? (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <Loader2 size={22} className="animate-spin text-[#9B7413] mb-2" />
              <p className="text-xs text-[#6E6E73]">Carregando sua conversa com o Bento...</p>
            </div>
          ) : mensagens.length === 0 ? (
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
            mensagens.map((msg) => {
              if (msg.role === 'system') {
                return (
                  <div key={msg.id} className="flex justify-center">
                    <span className="inline-flex items-center rounded-full bg-black/[0.06] px-3 py-1 text-[11px] font-medium text-[#6E6E73]">
                      {msg.text}
                    </span>
                  </div>
                )
              }

              return (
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
                  </div>
                </div>
              )
            })
          )}

          {erroEnvio && (
            <div className="flex flex-col items-start">
              <div className="max-w-[92%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed bg-rose-50 text-rose-900 border border-rose-200">
                <p>{erroEnvio.text}</p>
                {erroEnvio.showPlanLink && (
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
          )}

          {processando && (
            <div className="flex items-start">
              <BentoWorkingScene
                variant="financeiro"
                layout="compact"
                tentativaAtual={tarefaAtiva?.tentativas || 0}
                onStop={tarefaAtiva ? () => void handleInterromper() : null}
                stopLoading={interrompendo}
              />
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (processando) {
              void handleInterromper()
            } else {
              void enviarPergunta()
            }
          }}
          className="shrink-0 p-4 border-t border-black/[0.08] bg-white"
        >
          <div className="flex items-center gap-2 bg-[#F5F5F7] rounded-2xl p-1.5 pl-4 border border-black/[0.08] focus-within:border-[#E6B800] focus-within:bg-white transition-colors">
            <input
              type="text"
              value={entrada}
              onChange={(e) => setEntrada(e.target.value)}
              disabled={processando}
              placeholder={
                processando
                  ? 'Bento analisando em segundo plano...'
                  : 'Pergunte ao Bento sobre os números da loja...'
              }
              className="flex-1 bg-transparent text-xs sm:text-sm text-[#1D1D1F] placeholder-[#86868B] outline-none py-2 disabled:opacity-60"
            />
            {processando ? (
              <button
                type="button"
                onClick={() => void handleInterromper()}
                disabled={!tarefaAtiva || interrompendo}
                aria-label="Interromper análise do Bento"
                title="Interromper solicitação"
                className="w-9 h-9 rounded-xl bg-[#1D1D1F] hover:bg-black text-[#FFD60A] flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
              >
                <Square size={13} fill="currentColor" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!entrada.trim()}
                aria-label="Enviar pergunta para o Bento"
                className="w-9 h-9 rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] text-[#17140A] flex items-center justify-center transition-colors disabled:bg-gray-200 disabled:text-gray-400 shrink-0"
              >
                <ArrowUp size={16} />
              </button>
            )}
          </div>
        </form>
      </aside>
    </div>
  )
}
