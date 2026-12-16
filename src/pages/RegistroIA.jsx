import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { motion } from 'framer-motion'
import {
  ArrowLeft, ArrowUp, Camera, FileSpreadsheet, Loader2, ShieldCheck, Sparkles, RefreshCw, Square, Trash2,
} from 'lucide-react'
import RegistroIALote from '../components/RegistroIALote'
import CadastroPorFoto from '../components/CadastroPorFoto'
import AgenteVolteActionCard from '../components/AgenteVolteActionCard'
import { BentoAvatar, BentoBadge } from '../components/BentoIdentity'
import BentoWorkingScene from '../components/BentoWorkingScene'
import { useAuth } from '../context/useAuth'
import { useBentoJobs } from '../context/useBentoJobs'
import { callIdempotentRpc } from '../services/idempotentRpc'
import { getDefaultHomeRoute } from '../constants/permissions'
import { dispararNotificacao } from '../services/notificacoes'

const QUICK_PROMPTS = [
  'Cadastrar marca Volte Essências no setor Perfumaria',
  'Criar setor Cosméticos Árabes',
  'Cadastrar produto novo com preço e validade',
  'Alterar preço de um produto',
]

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export default function RegistroIA() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { profile, user } = useAuth()
  const userId = user?.id || null
  const profileAtivo = Boolean(profile?.ativo)
  const {
    mensagensPorContexto,
    conversasCarregadas,
    carregandoContexto: carregandoChats,
    erroContexto,
    carregarConversa,
    enviarMensagemBento,
    cancelarTarefa,
    atualizarStatusAcaoMensagem,
    limparConversa,
    getTarefaAtivaPorTipo,
    setViewActive,
  } = useBentoJobs()

  const abaParam = searchParams.get('aba')
  const origemOnboarding = searchParams.get('origem') === 'onboarding'
  const [abaAtiva, setAbaAtiva] = useState(() => {
    if (abaParam === 'foto') return 'foto'
    if (abaParam === 'lote' || abaParam === 'importar') return 'lote'
    return 'agente'
  })
  const [setores, setSetores] = useState([])
  const [marcas, setMarcas] = useState([])
  const [produtosAtivos, setProdutosAtivos] = useState([])
  const [carregandoContexto, setCarregandoContexto] = useState(true)

  const [entrada, setEntrada] = useState('')
  const [enviandoLocal, setEnviandoLocal] = useState(false)
  const [interrompendo, setInterrompendo] = useState(false)
  const [erroEnvio, setErroEnvio] = useState(null)
  const [actionApplyingMap, setActionApplyingMap] = useState({})
  const [actionErrorMap, setActionErrorMap] = useState({})
  const chatEndRef = useRef(null)

  const mensagens = useMemo(
    () => mensagensPorContexto.agente || [],
    [mensagensPorContexto.agente],
  )
  const tarefaAtiva = getTarefaAtivaPorTipo('agente')
  const processando = enviandoLocal || Boolean(tarefaAtiva)
  const carregandoHistorico = Boolean(
    carregandoChats.agente && !conversasCarregadas.agente && mensagens.length === 0,
  )
  const erroHistorico = erroContexto?.agente || ''

  const carregarContextoLoja = useCallback(async () => {
    if (!profile) return
    setCarregandoContexto(true)
    try {
      const [resSetores, resMarcas, resProdutos] = await Promise.all([
        supabase.from('setores').select('id, nome').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('marcas').select('id, nome, setor_id').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('produtos').select('id, nome, codigo_barras').eq('loja_id', profile.loja_id).eq('ativo', true),
      ])
      if (resSetores.error) throw resSetores.error
      if (resMarcas.error) throw resMarcas.error
      if (resProdutos.error) throw resProdutos.error
      setSetores(resSetores.data || [])
      setMarcas(resMarcas.data || [])
      setProdutosAtivos(resProdutos.data || [])
    } catch (error) {
      console.error('Erro ao carregar contexto do catálogo:', error)
    } finally {
      setCarregandoContexto(false)
    }
  }, [profile])

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (abaParam === 'foto') setAbaAtiva('foto')
      else if (abaParam === 'lote' || abaParam === 'importar') setAbaAtiva('lote')
      else if (abaParam === 'agente') setAbaAtiva('agente')
    })
  }, [abaParam])

  useEffect(() => {
    void carregarContextoLoja()
  }, [carregarContextoLoja])

  useEffect(() => {
    setViewActive('agente', abaAtiva === 'agente')
    return () => setViewActive('agente', false)
  }, [abaAtiva, setViewActive])

  useEffect(() => {
    if (!userId || !profileAtivo || abaAtiva !== 'agente') return undefined
    void Promise.resolve().then(() => {
      void carregarConversa('agente', { force: true })
    })
    return undefined
  }, [abaAtiva, carregarConversa, profileAtivo, userId])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [mensagens, processando])

  const enviarMensagem = async (textoOpcional) => {
    const texto = (typeof textoOpcional === 'string' ? textoOpcional : entrada).trim()
    if (!texto || processando || !profile || !user) return

    if (typeof textoOpcional !== 'string') setEntrada('')
    setErroEnvio(null)
    setEnviandoLocal(true)

    try {
      await enviarMensagemBento({ contexto: 'agente', texto })
    } catch (error) {
      setErroEnvio({
        text: error?.message || 'Não foi possível enviar sua solicitação para o Bento.',
        showPlanLink: profile.role === 'dono'
          && (error?.motivo === 'cota_mensal_esgotada' || error?.motivo === 'assinatura_bloqueada'),
      })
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

  const ensureSetor = async (setorId, novoSetorNome) => {
    if (setorId) return setorId
    const nomeLimpo = (novoSetorNome || '').trim()
    if (!nomeLimpo) throw new Error('Informe o setor de destino.')

    const existente = setores.find((s) => normalizeText(s.nome) === normalizeText(nomeLimpo))
    if (existente) return existente.id

    const { data, error } = await supabase
      .from('setores')
      .insert([{ nome: nomeLimpo, loja_id: profile.loja_id }])
      .select('id, nome')
      .single()
    if (error) throw error
    return data.id
  }

  const ensureMarca = async (marcaId, novaMarcaNome, setorId) => {
    if (marcaId) return marcaId
    const nomeLimpo = (novaMarcaNome || '').trim()
    if (!nomeLimpo) throw new Error('Informe a marca do produto.')
    if (!setorId) throw new Error('Selecione ou informe um setor para vincular a nova marca.')

    const existente = marcas.find(
      (m) => m.setor_id === setorId && normalizeText(m.nome) === normalizeText(nomeLimpo),
    )
    if (existente) return existente.id

    const { data, error } = await supabase
      .from('marcas')
      .insert([{ nome: nomeLimpo, setor_id: setorId, loja_id: profile.loja_id }])
      .select('id, nome, setor_id')
      .single()
    if (error) throw error
    return data.id
  }

  const executarAcaoAprovada = async (messageId, editedAction) => {
    if (!profile || !user) return

    setActionApplyingMap((prev) => ({ ...prev, [messageId]: true }))
    setActionErrorMap((prev) => ({ ...prev, [messageId]: null }))

    try {
      const { type, data } = editedAction

      if (type === 'criar_setor') {
        const nomeSetor = (data.nome || '').trim()
        if (!nomeSetor) throw new Error('O nome do setor é obrigatório.')
        if (setores.some((s) => normalizeText(s.nome) === normalizeText(nomeSetor))) {
          throw new Error(`O setor "${nomeSetor}" já existe nesta loja.`)
        }
        const { error } = await supabase
          .from('setores')
          .insert([{ nome: nomeSetor, loja_id: profile.loja_id }])
        if (error) throw error
      } else if (type === 'criar_marca') {
        const nomeMarca = (data.nome || '').trim()
        if (!nomeMarca) throw new Error('O nome da marca é obrigatório.')
        if (marcas.some((m) => normalizeText(m.nome) === normalizeText(nomeMarca))) {
          throw new Error(`A marca "${nomeMarca}" já está cadastrada nesta loja.`)
        }
        const setorId = await ensureSetor(data.setor_id, data.novo_setor_nome)
        const { error } = await supabase
          .from('marcas')
          .insert([{ nome: nomeMarca, setor_id: setorId, loja_id: profile.loja_id }])
        if (error) throw error
      } else if (type === 'cadastrar_produto') {
        const nomeProduto = (data.nome || '').trim()
        const codigoLimpo = (data.codigo_barras || '').trim()
        if (produtosAtivos.some((p) => normalizeText(p.nome) === normalizeText(nomeProduto))) {
          throw new Error(`O produto "${nomeProduto}" já está cadastrado na loja.`)
        }
        if (codigoLimpo && produtosAtivos.some((p) => p.codigo_barras && normalizeText(p.codigo_barras) === normalizeText(codigoLimpo))) {
          throw new Error(`Já existe um produto cadastrado com o código de barras "${codigoLimpo}".`)
        }
        const precoVenda = Number(String(data.preco_venda ?? '').replace(',', '.'))
        const precoCusto = data.preco_custo !== '' && data.preco_custo !== null && data.preco_custo !== undefined
          ? Number(String(data.preco_custo).replace(',', '.'))
          : Number((precoVenda * 0.5).toFixed(2))
        const quantidade = Number.parseInt(String(data.quantidade_inicial ?? '0'), 10) || 0

        if (!nomeProduto) throw new Error('O nome do produto é obrigatório.')
        if (!Number.isFinite(precoVenda) || precoVenda < 0) throw new Error('Preço de venda inválido.')
        if (!Number.isFinite(precoCusto) || precoCusto < 0) throw new Error('Preço de custo inválido.')
        if (quantidade < 0) throw new Error('Quantidade inicial inválida.')

        const setorId = data.setor_id || data.novo_setor_nome
          ? await ensureSetor(data.setor_id, data.novo_setor_nome)
          : null
        const marcaId = await ensureMarca(data.marca_id, data.nova_marca_nome, setorId)

        await callIdempotentRpc({
          userId: user.id,
          operation: `agente_produto_${messageId}`,
          functionName: 'registrar_entrada_estoque',
          payload: {
            product_id: null,
            name: nomeProduto,
            tipo: data.tipo === 'kit_fixo' ? 'kit_fixo' : 'solo',
            codigo_barras: (data.codigo_barras || '').trim() || null,
            marca_id: marcaId,
            quantity: quantidade,
            unit_cost: Number(precoCusto.toFixed(2)),
            unit_price: Number(precoVenda.toFixed(2)),
            data_validade: data.data_validade || null,
          },
        })
      } else if (type === 'atualizar_produto') {
        if (!data.produto_id) throw new Error('Produto alvo não identificado.')
        const nomeProduto = (data.nome || '').trim()
        const precoVenda = Number(String(data.preco_venda ?? '').replace(',', '.'))
        const precoCusto = Number(String(data.preco_custo ?? '').replace(',', '.'))

        if (!nomeProduto) throw new Error('O nome do produto não pode ficar vazio.')
        if (!Number.isFinite(precoVenda) || precoVenda < 0) throw new Error('Preço de venda inválido.')
        if (!Number.isFinite(precoCusto) || precoCusto < 0) throw new Error('Preço de custo inválido.')

        let marcaId = data.marca_id || null
        if (data.nova_marca_nome) {
          const setorId = data.setor_id || data.novo_setor_nome
            ? await ensureSetor(data.setor_id, data.novo_setor_nome)
            : null
          marcaId = await ensureMarca(null, data.nova_marca_nome, setorId)
        }

        const updatePayload = {
          nome: nomeProduto,
          codigo_barras: (data.codigo_barras || '').trim() || null,
          preco_venda: Number(precoVenda.toFixed(2)),
          preco_custo: Number(precoCusto.toFixed(2)),
        }
        if (marcaId) updatePayload.marca_id = marcaId

        const { error } = await supabase
          .from('produtos')
          .update(updatePayload)
          .eq('id', data.produto_id)
          .eq('loja_id', profile.loja_id)
        if (error) throw error
      }

      await carregarContextoLoja()
      await atualizarStatusAcaoMensagem('agente', messageId, 'confirmed')

      const acaoTituloMap = {
        criar_setor: `Setor cadastrado pelo Bento: ${data.nome || ''}`,
        criar_marca: `Marca cadastrada pelo Bento: ${data.nome || ''}`,
        cadastrar_produto: `Produto cadastrado pelo Bento: ${data.nome || ''}`,
        atualizar_produto: `Produto atualizado pelo Bento: ${data.nome || ''}`,
      }
      void dispararNotificacao({
        modulo: 'agente_ia',
        categoria: 'bento',
        tone: 'bento',
        subtitulo: 'Bento IA • Alteração aplicada',
        titulo: (acaoTituloMap[type] || 'Ação concluída pelo Bento').slice(0, 110),
        mensagem: `${profile?.nome?.split(' ')[0] || 'Operador'} confirmou a alteração assistida pelo Bento.`,
        url: type === 'cadastrar_produto' || type === 'atualizar_produto' ? '/estoque' : '/registro-ia',
      })
    } catch (error) {
      setActionErrorMap((prev) => ({
        ...prev,
        [messageId]: error.message || 'Não foi possível aplicar a alteração.',
      }))
    } finally {
      setActionApplyingMap((prev) => ({ ...prev, [messageId]: false }))
    }
  }

  const cancelarAcao = (messageId) => {
    setActionErrorMap((prev) => ({ ...prev, [messageId]: null }))
    void atualizarStatusAcaoMensagem('agente', messageId, 'cancelled')
  }

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[#F5F5F7] px-4 py-3 sm:py-4">
      <div className="max-w-3xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-3.5 overflow-hidden">

        {/* CABEÇALHO EDITORIAL + ALTERNÂNCIA DE ABAS FIXOS NO TOPO */}
        <header className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(getDefaultHomeRoute(profile))}
              className="w-10 h-10 rounded-full bg-white border border-black/[0.06] shadow-sm flex items-center justify-center text-[#6E6E73] hover:text-[#1D1D1F] transition-colors shrink-0"
              aria-label="Voltar ao Painel"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <BentoAvatar size="sm" />
                <h1 className="text-xl sm:text-2xl font-bold text-[#1D1D1F] tracking-tight">
                  O Bento cadastra! (Cadastro com IA)
                </h1>
                <BentoBadge>Pede para o Bento</BentoBadge>
              </div>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                {carregandoContexto
                  ? 'Sincronizando estrutura da loja...'
                  : `${setores.length} ${setores.length === 1 ? 'setor' : 'setores'} e ${marcas.length} ${marcas.length === 1 ? 'marca' : 'marcas'} carregados`}
              </p>
            </div>
          </div>

          <div className="inline-flex flex-wrap p-1 rounded-2xl bg-black/[0.05] self-start sm:self-auto gap-0.5">
            <button
              type="button"
              onClick={() => setAbaAtiva('agente')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                abaAtiva === 'agente'
                  ? 'bg-[#FFD60A] text-[#17140A] shadow-sm font-bold'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <Sparkles size={14} /> Cadastre por mensagem
            </button>
            <button
              type="button"
              onClick={() => setAbaAtiva('foto')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                abaAtiva === 'foto'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <Camera size={14} /> Cadastro por foto
            </button>
            <button
              type="button"
              onClick={() => setAbaAtiva('lote')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                abaAtiva === 'lote'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <FileSpreadsheet size={14} /> Importar nota / PDF
            </button>
          </div>
        </header>

        {abaAtiva === 'lote' ? (
          <div className="flex-1 min-h-0 overflow-y-auto pt-1 pb-4 pr-0.5">
            <RegistroIALote onVoltar={() => { setAbaAtiva('agente'); void carregarContextoLoja() }} />
          </div>
        ) : abaAtiva === 'foto' ? (
          <div className="flex-1 min-h-0 overflow-y-auto pt-1 pb-4 pr-0.5">
            <CadastroPorFoto
              lojaId={profile?.loja_id}
              setores={setores}
              marcas={marcas}
              origemOnboarding={origemOnboarding}
              onProdutoCadastrado={() => void carregarContextoLoja()}
            />
          </div>
        ) : (
          <div className="flex-1 min-h-0 bg-white rounded-3xl border border-black/[0.06] shadow-sm flex flex-col overflow-hidden">

            {/* BARRA DISCRETA DE GUARDRAIL */}
            <div className="shrink-0 px-5 py-3 border-b border-black/[0.05] bg-[#FBFBFD] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[11px] font-medium text-[#6E6E73]">
                <ShieldCheck size={14} className="text-[#1D1D1F] shrink-0" />
                <span>
                  Operações pontuais assistidas • Nenhuma alteração é gravada sem sua confirmação inline.
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {mensagens.length > 0 && !processando && (
                  <button
                    type="button"
                    onClick={() => void limparConversa('agente')}
                    title="Limpar histórico da conversa"
                    className="text-[#86868B] hover:text-red-600 p-1.5 rounded-lg transition-colors"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void carregarContextoLoja()}
                  disabled={carregandoContexto}
                  title="Atualizar setores e marcas"
                  className="text-[#86868B] hover:text-[#1D1D1F] p-1.5 rounded-lg transition-colors disabled:opacity-40"
                >
                  <RefreshCw size={14} className={carregandoContexto ? 'animate-spin' : ''} />
                </button>
              </div>
            </div>

            {/* ÁREA DA CONVERSA */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
              {erroHistorico && !carregandoHistorico && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-center justify-between gap-3">
                  <span>{erroHistorico}</span>
                  <button
                    type="button"
                    onClick={() => void carregarConversa('agente', { force: true })}
                    className="font-bold underline shrink-0 cursor-pointer"
                  >
                    Tentar novamente
                  </button>
                </div>
              )}

              {carregandoHistorico ? (
                <div className="h-full flex flex-col justify-center items-center py-8 text-center">
                  <Loader2 size={22} className="animate-spin text-[#9B7413] mb-2" />
                  <p className="text-xs text-[#6E6E73]">Carregando sua conversa com o Bento...</p>
                </div>
              ) : mensagens.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="h-full flex flex-col justify-center items-center text-center max-w-lg mx-auto py-8"
                >
                  <BentoAvatar size="xl" mood="happy" animated className="mb-4" />
                  <h2 className="text-lg sm:text-xl font-bold text-[#1D1D1F] tracking-tight">
                    Pede para o Bento
                  </h2>
                  <p className="text-sm text-[#6E6E73] mt-2 leading-relaxed">
                    Peça para o Bento criar setores, vincular marcas ao setor certo, cadastrar um produto com estoque e validade ou ajustar um item específico.
                  </p>

                  <div className="flex flex-wrap justify-center gap-2 mt-6">
                    {QUICK_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void enviarMensagem(prompt)}
                        className="px-3.5 py-2 rounded-full text-xs font-medium text-[#1D1D1F] bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.05] transition-colors cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </motion.div>
              ) : (
                mensagens.map((msg) => {
                  const mappedStatus = actionApplyingMap[msg.id]
                    ? 'aplicando'
                    : msg.actionStatus === 'confirmed'
                      ? 'aplicado'
                      : msg.actionStatus === 'cancelled'
                        ? 'cancelado'
                        : 'pendente'

                  if (msg.role === 'system') {
                    return (
                      <div key={msg.id} className="flex justify-center">
                        <span className="inline-flex items-center rounded-full bg-black/[0.05] px-3 py-1 text-[11px] font-medium text-[#6E6E73]">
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
                        className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                          msg.role === 'user'
                            ? 'bg-[#1D1D1F] text-white'
                            : 'bg-[#F5F5F7] text-[#1D1D1F] border border-black/[0.04]'
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{msg.text}</p>

                        {msg.proposedAction && (
                          <AgenteVolteActionCard
                            key={`${msg.id}-${msg.proposedAction.type}`}
                            action={msg.proposedAction}
                            status={mappedStatus}
                            errorMessage={actionErrorMap[msg.id] || null}
                            setores={setores}
                            marcas={marcas}
                            onConfirm={(editedAction) => void executarAcaoAprovada(msg.id, editedAction)}
                            onCancel={() => cancelarAcao(msg.id)}
                          />
                        )}
                      </div>
                    </div>
                  )
                })
              )}

              {erroEnvio && (
                <div className="flex flex-col items-start">
                  <div className="max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed bg-red-50 text-red-900 border border-red-200">
                    <p>{erroEnvio.text}</p>
                    {erroEnvio.showPlanLink && (
                      <button
                        type="button"
                        onClick={() => navigate('/planos')}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-black transition-colors"
                      >
                        Gerenciar Planos e Assinaturas
                      </button>
                    )}
                  </div>
                </div>
              )}

              {processando && (
                <div className="flex items-start">
                  <BentoWorkingScene
                    variant="agente"
                    layout="compact"
                    tentativaAtual={tarefaAtiva?.tentativas || 0}
                    onStop={tarefaAtiva ? () => void handleInterromper() : null}
                    stopLoading={interrompendo}
                  />
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            {/* INPUT DE MENSAGEM */}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (processando) {
                  void handleInterromper()
                } else {
                  void enviarMensagem()
                }
              }}
              className="p-4 border-t border-black/[0.06] bg-white"
            >
              <div className="flex items-center gap-2 bg-[#F5F5F7] rounded-2xl p-1.5 pl-4 border border-black/[0.06] focus-within:border-[#E6B800] focus-within:bg-white transition-all">
                <input
                  type="text"
                  value={entrada}
                  onChange={(e) => setEntrada(e.target.value)}
                  disabled={processando}
                  placeholder={
                    processando
                      ? 'Bento trabalhando em segundo plano...'
                      : 'Pede para o Bento: ex. adicione a marca Volte Essências ou cadastre um produto...'
                  }
                  className="flex-1 bg-transparent text-sm text-[#1D1D1F] placeholder-[#86868B] outline-none py-2 disabled:opacity-60"
                />
                {processando ? (
                  <button
                    type="button"
                    onClick={() => void handleInterromper()}
                    disabled={!tarefaAtiva || interrompendo}
                    className="w-10 h-10 rounded-xl bg-[#1D1D1F] hover:bg-black text-[#FFD60A] flex items-center justify-center transition-colors disabled:opacity-60 shrink-0"
                    aria-label="Interromper solicitação do Bento"
                    title="Interromper solicitação"
                  >
                    <Square size={14} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!entrada.trim()}
                    className="w-10 h-10 rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] text-[#17140A] flex items-center justify-center transition-colors disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed shrink-0"
                    aria-label="Enviar mensagem para o Bento"
                  >
                    <ArrowUp size={18} />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#86868B] mt-2 text-center">
                Para cadastros em lote por foto ou PDF, use a aba <strong>Importar nota / PDF</strong> acima.
              </p>
            </form>
          </div>
        )}
      </div>
    </div>
  )
}
