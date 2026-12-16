import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Check, Layers, Loader2, ShieldCheck, Square, Tags, Trash2, X } from 'lucide-react'
import { supabase } from '../services/supabase'
import { dispararNotificacao } from '../services/notificacoes'
import { useAuth } from '../context/useAuth'
import { useBentoJobs } from '../context/useBentoJobs'
import { BentoAvatar, BentoBadge } from './BentoIdentity'
import BentoWorkingScene from './BentoWorkingScene'

function normalizeKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

const MENSAGEM_INICIAL_BENTO = {
  id: 'bento-catalogo-welcome',
  role: 'assistant',
  text:
    'Setores são as grandes categorias da sua loja, e as Marcas são as linhas que ficam dentro de cada setor. Com tudo organizado assim, a busca no PDV fica instantânea e o Financeiro mostra exatamente o que mais dá resultado.\n\nDeixa que eu cadastro para você agora: me diga os nomes de várias marcas que a sua loja trabalha (separados por vírgula ou um em cada linha). Eu vou encaixar cada marca nos setores que você já tem ou sugerir novos setores onde precisar.',
}

const CHIPS_RAPIDOS = [
  'Volte Essências, Volte Botanica, Volte Casa, Volte Saúde',
  'Quais setores você recomenda criar para organizar minha loja?',
]

function CatalogoBatchReviewCard({
  action,
  setoresExistentes,
  status,
  erroMsg,
  onConfirm,
  onCancel,
}) {
  const [itens, setItens] = useState(() => (
    (action?.data?.itens || []).map((item, idx) => ({
      key: `${item.marca_nome}-${idx}`,
      marca_nome: item.marca_nome,
      setor_id: item.setor_id || '',
      novo_setor_nome: item.novo_setor_nome || '',
      motivo: item.motivo || '',
    }))
  ))

  const confirmado = status === 'confirmed'
  const cancelado = status === 'cancelled'
  const salvando = status === 'confirming'

  const alterarSetorItem = (idx, value) => {
    setItens((prev) => prev.map((it, i) => {
      if (i !== idx) return it
      if (value.startsWith('NEW::')) {
        const novoNome = value.slice(5)
        return { ...it, setor_id: '', novo_setor_nome: novoNome }
      }
      return { ...it, setor_id: value, novo_setor_nome: '' }
    }))
  }

  const removerItem = (idx) => {
    setItens((prev) => prev.filter((_, i) => i !== idx))
  }

  return (
    <div className="mt-2.5 rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] p-4 text-[#1D1D1F] shadow-2xs space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#FFD60A] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#17140A]">
            <Tags size={11} /> Organização sugerida pelo Bento
          </span>
          <p className="mt-1.5 text-xs font-semibold text-[#1D1D1F]">
            {action.summary}
          </p>
        </div>
      </div>

      {itens.length > 0 && (
        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
          {itens.map((item, idx) => {
            const selectValue = item.setor_id
              ? item.setor_id
              : `NEW::${item.novo_setor_nome || 'Geral'}`

            return (
              <div
                key={item.key}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-black/[0.08] bg-white p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-[#1D1D1F] truncate">
                      {item.marca_nome}
                    </span>
                    {!item.setor_id && (
                      <span className="rounded-md bg-[#FFF3C4] px-1.5 py-0.5 text-[10px] font-bold text-[#8A6708] shrink-0">
                        + Novo setor
                      </span>
                    )}
                  </div>
                  {item.motivo && (
                    <p className="text-[11px] text-[#6E6E73] truncate mt-0.5">
                      {item.motivo}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <select
                    aria-label={`Setor da marca ${item.marca_nome}`}
                    disabled={confirmado || cancelado || salvando}
                    value={selectValue}
                    onChange={(e) => alterarSetorItem(idx, e.target.value)}
                    className="rounded-lg border border-black/[0.12] bg-[#F5F5F7] px-2.5 py-1.5 text-xs font-semibold text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:opacity-60 max-w-[175px]"
                  >
                    {item.novo_setor_nome && (
                      <option value={`NEW::${item.novo_setor_nome}`}>
                        Criar setor: {item.novo_setor_nome}
                      </option>
                    )}
                    {(setoresExistentes || []).map((s) => (
                      <option key={s.id} value={s.id}>
                        Setor: {s.nome}
                      </option>
                    ))}
                  </select>

                  {!confirmado && !cancelado && itens.length > 1 && (
                    <button
                      type="button"
                      disabled={salvando}
                      onClick={() => removerItem(idx)}
                      aria-label={`Remover ${item.marca_nome}`}
                      className="rounded-lg p-1.5 text-[#6E6E73] hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {erroMsg && (
        <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
          {erroMsg}
        </p>
      )}

      {confirmado ? (
        <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-800">
          <Check size={14} /> Aplicado ao catálogo com sucesso!
        </div>
      ) : cancelado ? (
        <div className="text-xs font-semibold text-[#6E6E73]">
          Proposta descartada. Envie outro ajuste se desejar.
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={salvando || itens.length === 0}
            onClick={() => onConfirm(itens)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-[#FFD60A] px-4 py-2.5 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
          >
            {salvando ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Cadastrando...
              </>
            ) : (
              <>
                <Check size={14} /> Confirmar e cadastrar ({itens.length})
              </>
            )}
          </button>
          <button
            type="button"
            disabled={salvando}
            onClick={onCancel}
            className="rounded-xl border border-black/[0.12] bg-white hover:bg-[#F5F5F7] px-3.5 py-2.5 text-xs font-semibold text-[#6E6E73] cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      )}
    </div>
  )
}

export default function BentoCatalogoAssistant({
  aberto,
  onFechar,
  setores,
  onCatalogoAtualizado,
}) {
  const { profile } = useAuth()
  const {
    mensagensPorContexto,
    conversasCarregadas,
    carregandoContexto,
    erroContexto,
    carregarConversa,
    enviarMensagemBento,
    cancelarTarefa,
    atualizarStatusAcaoMensagem,
    limparConversa,
    getTarefaAtivaPorTipo,
    setViewActive,
  } = useBentoJobs()

  const [entrada, setEntrada] = useState('')
  const [enviandoLocal, setEnviandoLocal] = useState(false)
  const [interrompendo, setInterrompendo] = useState(false)
  const [erroEnvio, setErroEnvio] = useState('')
  const [cardConfirming, setCardConfirming] = useState({})
  const [cardErrors, setCardErrors] = useState({})
  const chatEndRef = useRef(null)

  const mensagensPersistidas = mensagensPorContexto.catalogo || []
  const mensagens = [MENSAGEM_INICIAL_BENTO, ...mensagensPersistidas]
  const tarefaAtiva = getTarefaAtivaPorTipo('catalogo')
  const processando = enviandoLocal || Boolean(tarefaAtiva)
  const carregandoHistorico = Boolean(
    carregandoContexto.catalogo && !conversasCarregadas.catalogo && mensagensPersistidas.length === 0,
  )
  const erroHistorico = erroContexto?.catalogo || ''

  useEffect(() => {
    setViewActive('catalogo', aberto)
    return () => setViewActive('catalogo', false)
  }, [aberto, setViewActive])

  useEffect(() => {
    if (!aberto) return undefined
    void Promise.resolve().then(() => {
      void carregarConversa('catalogo', { force: true })
    })
    return undefined
  }, [aberto, carregarConversa])

  useEffect(() => {
    if (!aberto) return undefined
    const handleKey = (e) => {
      if (e.key === 'Escape') onFechar()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [aberto, onFechar])

  useEffect(() => {
    if (aberto) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [aberto, processando, mensagensPersistidas.length])

  if (!aberto) return null

  const enviarMensagem = async (textoOpcional) => {
    const texto = (typeof textoOpcional === 'string' ? textoOpcional : entrada).trim()
    if (!texto || processando) return

    if (typeof textoOpcional !== 'string') setEntrada('')
    setErroEnvio('')
    setEnviandoLocal(true)

    try {
      await enviarMensagemBento({ contexto: 'catalogo', texto })
    } catch (error) {
      setErroEnvio(error?.message || 'Ocorreu uma instabilidade ao falar com o Bento. Tente novamente.')
    } finally {
      setEnviandoLocal(false)
    }
  }

  const handleInterromper = async () => {
    if (!tarefaAtiva?.id || interrompendo) return
    setInterrompendo(true)
    try {
      await cancelarTarefa(tarefaAtiva.id)
    } finally {
      setInterrompendo(false)
    }
  }

  const aplicarLoteCatalogo = async (msgId, itens) => {
    if (!profile?.loja_id || !Array.isArray(itens) || itens.length === 0) return

    setCardConfirming((prev) => ({ ...prev, [msgId]: true }))
    setCardErrors((prev) => ({ ...prev, [msgId]: '' }))

    try {
      const { data: setoresAtuaisDb, error: errSet } = await supabase
        .from('setores')
        .select('id, nome')
        .eq('loja_id', profile.loja_id)
      if (errSet) throw errSet

      const setorIdPorNome = new Map(
        (setoresAtuaisDb || []).map((s) => [normalizeKey(s.nome), s.id]),
      )
      const { data: marcasAtuaisDb, error: errMar } = await supabase
        .from('marcas')
        .select('id, nome')
        .eq('loja_id', profile.loja_id)
      if (errMar) throw errMar

      const marcasExistentesSet = new Set(
        (marcasAtuaisDb || []).map((m) => normalizeKey(m.nome)),
      )

      let marcasCriadas = 0
      const marcasResumo = []

      for (const item of itens) {
        const nomeMarca = String(item.marca_nome || '').trim()
        if (!nomeMarca) continue
        if (marcasExistentesSet.has(normalizeKey(nomeMarca))) continue

        let setorIdFinal = item.setor_id || null
        if (!setorIdFinal) {
          const nomeSetor = String(item.novo_setor_nome || 'Geral').trim() || 'Geral'
          const normSetor = normalizeKey(nomeSetor)
          if (setorIdPorNome.has(normSetor)) {
            setorIdFinal = setorIdPorNome.get(normSetor)
          } else {
            const { data: novoSetorRow, error: errInsSetor } = await supabase
              .from('setores')
              .insert([{ nome: nomeSetor, loja_id: profile.loja_id }])
              .select('id, nome')
              .single()
            if (errInsSetor) throw errInsSetor
            setorIdFinal = novoSetorRow.id
            setorIdPorNome.set(normSetor, novoSetorRow.id)
          }
        }

        const { error: errInsMarca } = await supabase
          .from('marcas')
          .insert([{
            nome: nomeMarca,
            setor_id: setorIdFinal,
            loja_id: profile.loja_id,
          }])
        if (errInsMarca) throw errInsMarca

        marcasExistentesSet.add(normalizeKey(nomeMarca))
        marcasCriadas += 1
        marcasResumo.push(nomeMarca)
      }

      if (marcasCriadas > 0) {
        void dispararNotificacao({
          modulo: 'organizacao_catalogo',
          categoria: 'bento',
          tone: 'bento',
          subtitulo: 'Catálogo organizado pelo Bento',
          titulo: `${marcasCriadas} marca(s) cadastrada(s)`,
          mensagem: `${marcasResumo.slice(0, 4).join(', ')}${marcasResumo.length > 4 ? '...' : ''} vinculada(s) aos setores da loja.`,
          url: '/organizacao-catalogo',
        })
      }

      await atualizarStatusAcaoMensagem('catalogo', msgId, 'confirmed')
      await onCatalogoAtualizado?.()
    } catch (error) {
      setCardErrors((prev) => ({
        ...prev,
        [msgId]: error?.message || 'Não foi possível concluir o cadastro agora.',
      }))
    } finally {
      setCardConfirming((prev) => ({ ...prev, [msgId]: false }))
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bento-catalogo-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onFechar()
      }}
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
    >
      <section className="flex h-[90dvh] sm:h-[82vh] w-full max-w-2xl flex-col rounded-t-3xl sm:rounded-3xl border border-black/[0.1] bg-white text-[#1D1D1F] shadow-2xl overflow-hidden">
        <header className="flex items-center justify-between gap-3 border-b border-black/[0.08] bg-[#FFFDF2] px-5 py-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <BentoAvatar size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="bento-catalogo-title" className="text-base font-bold text-[#1D1D1F]">
                  Bento · Organizador do Catálogo
                </h2>
                <BentoBadge>Pede para o Bento</BentoBadge>
              </div>
              <p className="text-xs text-[#6E6E73] truncate">
                Explique sua operação ou liste as marcas — eu encaixo tudo nos setores certos.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {mensagensPersistidas.length > 0 && !processando && (
              <button
                type="button"
                onClick={() => void limparConversa('catalogo')}
                title="Limpar conversa"
                aria-label="Limpar conversa"
                className="rounded-xl border border-black/[0.08] bg-white p-2 text-[#6E6E73] hover:text-rose-600 cursor-pointer"
              >
                <Trash2 size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={onFechar}
              aria-label="Fechar assistente Bento"
              className="rounded-xl border border-black/[0.08] bg-white p-2 text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* Faixa resumo do catálogo atual */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] bg-[#FAFAFA] px-5 py-2.5 text-[11px] text-[#6E6E73] shrink-0">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#1D1D1F]">
            <Layers size={13} className="text-[#9B7413]" />
            {setores.length} setor(es) cadastrado(s) na loja
          </span>
          <span className="inline-flex items-center gap-1">
            <ShieldCheck size={12} className="text-emerald-600" />
            Você revisa antes de salvar
          </span>
        </div>

        {/* Conversa */}
        <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 py-4 sm:px-5 space-y-3.5">
          {erroHistorico && !carregandoHistorico && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span>{erroHistorico}</span>
              <button
                type="button"
                onClick={() => void carregarConversa('catalogo', { force: true })}
                className="font-bold underline shrink-0 cursor-pointer"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {carregandoHistorico && (
            <div className="flex items-center gap-2 text-xs text-[#6E6E73] py-1">
              <Loader2 size={14} className="animate-spin text-[#9B7413]" />
              <span>Carregando histórico com o Bento...</span>
            </div>
          )}

          {mensagens.map((msg) => {
            if (msg.role === 'system') {
              return (
                <div key={msg.id} className="flex justify-center">
                  <span className="inline-flex items-center rounded-full bg-black/[0.06] px-3 py-1 text-[11px] font-medium text-[#6E6E73]">
                    {msg.text}
                  </span>
                </div>
              )
            }

            const statusAtual = cardConfirming[msg.id]
              ? 'confirming'
              : msg.actionStatus || 'pending'

            return (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`max-w-[92%] sm:max-w-[85%] ${msg.role === 'user' ? '' : 'space-y-1'}`}>
                  <div
                    className={`rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
                      msg.role === 'user'
                        ? 'bg-[#1D1D1F] text-white'
                        : 'bg-white border border-black/[0.08] text-[#1D1D1F] shadow-2xs'
                    }`}
                  >
                    {msg.text}
                  </div>

                  {msg.proposedAction?.type === 'organizar_catalogo_marcas' && (
                    <CatalogoBatchReviewCard
                      action={msg.proposedAction}
                      setoresExistentes={setores}
                      status={statusAtual}
                      erroMsg={cardErrors[msg.id] || ''}
                      onConfirm={(itensEditados) => void aplicarLoteCatalogo(msg.id, itensEditados)}
                      onCancel={() => void atualizarStatusAcaoMensagem('catalogo', msg.id, 'cancelled')}
                    />
                  )}
                </div>
              </div>
            )
          })}

          {erroEnvio && (
            <div className="flex justify-start">
              <div className="max-w-[92%] sm:max-w-[85%] rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
                {erroEnvio}
              </div>
            </div>
          )}

          {processando && (
            <div className="flex justify-start">
              <BentoWorkingScene
                variant="catalogo"
                layout="compact"
                tentativaAtual={tarefaAtiva?.tentativas || 0}
                onStop={tarefaAtiva ? () => void handleInterromper() : null}
                stopLoading={interrompendo}
              />
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Chips rápidos */}
        {mensagensPersistidas.length === 0 && !processando && (
          <div className="flex flex-wrap gap-1.5 border-t border-black/[0.06] bg-white px-4 py-2.5 shrink-0">
            {CHIPS_RAPIDOS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={processando}
                onClick={() => void enviarMensagem(chip)}
                className="rounded-full border border-[#F4D03F] bg-[#FFFDF2] hover:bg-[#FFF8D6] px-3 py-1 text-[11px] font-semibold text-[#7A5D00] transition-colors cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>
        )}

        {/* Campo de envio */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (processando) {
              void handleInterromper()
            } else {
              void enviarMensagem()
            }
          }}
          className="flex items-center gap-2 border-t border-black/[0.08] bg-white p-3.5 sm:px-5 shrink-0"
        >
          <input
            type="text"
            value={entrada}
            onChange={(e) => setEntrada(e.target.value)}
            disabled={processando}
            placeholder={
              processando
                ? 'Bento organizando em segundo plano...'
                : 'Digite as marcas da sua loja (ex: Marca A, Marca B, Marca C)...'
            }
            className="flex-1 rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3.5 py-2.5 text-xs sm:text-sm text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F] transition-colors disabled:opacity-60"
          />
          {processando ? (
            <button
              type="button"
              onClick={() => void handleInterromper()}
              disabled={!tarefaAtiva || interrompendo}
              aria-label="Interromper solicitação"
              title="Interromper solicitação"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#1D1D1F] hover:bg-black text-[#FFD60A] disabled:opacity-50 cursor-pointer transition-colors shrink-0"
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!entrada.trim()}
              aria-label="Enviar mensagem para o Bento"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] border border-[#E6B800] text-[#17140A] disabled:opacity-45 cursor-pointer transition-colors shrink-0"
            >
              <ArrowUp size={17} />
            </button>
          )}
        </form>
      </section>
    </div>
  )
}
