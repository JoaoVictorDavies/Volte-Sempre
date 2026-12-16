import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { motion } from 'framer-motion'
import {
  ArrowLeft, ArrowUp, Camera, Database, FileSpreadsheet, Loader2, Mic, ShieldCheck, Sparkles, RefreshCw, Square, Trash2, X,
} from 'lucide-react'
import RegistroIALote from '../components/RegistroIALote'
import CadastroPorFoto from '../components/CadastroPorFoto'
import ImportarSistemaExterno from '../components/ImportarSistemaExterno'
import AgenteVolteActionCard from '../components/AgenteVolteActionCard'
import { BentoAvatar, BentoBadge } from '../components/BentoIdentity'
import BentoWorkingScene from '../components/BentoWorkingScene'
import { useAuth } from '../context/useAuth'
import { useBentoJobs } from '../context/useBentoJobs'
import { callIdempotentRpc } from '../services/idempotentRpc'
import { getDefaultHomeRoute } from '../constants/permissions'
import { dispararNotificacao } from '../services/notificacoes'
import { buildVariantFullName } from '../../lib/gradeUtils'

const QUICK_PROMPTS = [
  'Bermuda preta Volte Moda do P ao GG por 89,90',
  'Tênis Volte Street 38, 39 e 40 por 199,90',
  'Cadastrar marca Volte Essências no setor Perfumaria',
  'Alterar preço de um produto',
]

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function resolveAbaFromParam(param) {
  if (param === 'foto') return 'foto'
  if (param === 'sistema') return 'sistema'
  if (param === 'lote' || param === 'importar') return 'lote'
  return 'agente'
}

export default function RegistroIA() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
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
    enviarAudioBento,
    cancelarTarefa,
    atualizarStatusAcaoMensagem,
    limparConversa,
    getTarefaAtivaPorTipo,
    setViewActive,
  } = useBentoJobs()

  const abaParam = searchParams.get('aba')
  const origemOnboarding = searchParams.get('origem') === 'onboarding'
  const abaAtiva = resolveAbaFromParam(abaParam)

  const selecionarAba = useCallback((novaAba) => {
    const cleanAba = resolveAbaFromParam(novaAba)
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('aba', cleanAba)
      return next
    }, { replace: true })
  }, [setSearchParams])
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

  const [gravandoAudio, setGravandoAudio] = useState(false)
  const [segundosAudio, setSegundosAudio] = useState(0)
  const [enviandoAudio, setEnviandoAudio] = useState(false)
  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])
  const audioStreamRef = useRef(null)
  const timerAudioRef = useRef(null)
  const cancelAudioRef = useRef(false)

  const mensagens = useMemo(
    () => mensagensPorContexto.agente || [],
    [mensagensPorContexto.agente],
  )
  const tarefaAtiva = getTarefaAtivaPorTipo('agente')
  const processando = enviandoLocal || enviandoAudio || Boolean(tarefaAtiva)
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

  useEffect(() => () => {
    if (timerAudioRef.current) window.clearInterval(timerAudioRef.current)
    cancelAudioRef.current = true
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop()
      }
    } catch {
      // ignora ao desmontar
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((t) => t.stop())
      audioStreamRef.current = null
    }
  }, [])

  const iniciarGravacaoAudio = async () => {
    if (processando || gravandoAudio || !profile || !user) return
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === 'undefined') {
      setErroEnvio({
        text: 'Este navegador não suporta gravação de áudio direta. Você pode digitar ou usar o microfone do teclado.',
        showPlanLink: false,
      })
      return
    }

    setErroEnvio(null)
    cancelAudioRef.current = false

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      audioStreamRef.current = stream
      audioChunksRef.current = []

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
      ]
      const mimeType = preferredTypes.find((type) => window.MediaRecorder.isTypeSupported(type)) || ''
      const recorder = mimeType
        ? new window.MediaRecorder(stream, { mimeType })
        : new window.MediaRecorder(stream)

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data)
        }
      }

      recorder.onstop = async () => {
        if (timerAudioRef.current) {
          window.clearInterval(timerAudioRef.current)
          timerAudioRef.current = null
        }
        if (audioStreamRef.current) {
          audioStreamRef.current.getTracks().forEach((t) => t.stop())
          audioStreamRef.current = null
        }
        const chunks = audioChunksRef.current
        audioChunksRef.current = []
        setGravandoAudio(false)
        setSegundosAudio(0)

        if (cancelAudioRef.current || chunks.length === 0) return

        const audioBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
        if (audioBlob.size < 400) return

        setEnviandoAudio(true)
        try {
          await enviarAudioBento({ contexto: 'agente', blob: audioBlob })
        } catch (error) {
          setErroEnvio({
            text: error?.message || 'Não foi possível enviar o áudio para o Bento.',
            showPlanLink: profile.role === 'dono'
              && (error?.motivo === 'cota_mensal_esgotada' || error?.motivo === 'assinatura_bloqueada'),
          })
        } finally {
          setEnviandoAudio(false)
        }
      }

      mediaRecorderRef.current = recorder
      recorder.start(250)
      setGravandoAudio(true)
      setSegundosAudio(0)
      timerAudioRef.current = window.setInterval(() => {
        setSegundosAudio((prev) => {
          if (prev >= 119) {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
              mediaRecorderRef.current.stop()
            }
            return prev
          }
          return prev + 1
        })
      }, 1000)
    } catch (error) {
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach((t) => t.stop())
        audioStreamRef.current = null
      }
      const denied = error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError'
      setErroEnvio({
        text: denied
          ? 'Permissão de microfone bloqueada. Libere o microfone nas configurações do navegador para falar com o Bento.'
          : (error?.message || 'Não foi possível acessar o microfone.'),
        showPlanLink: false,
      })
    }
  }

  const pararGravacaoAudio = (cancelar = false) => {
    cancelAudioRef.current = Boolean(cancelar)
    if (timerAudioRef.current) {
      window.clearInterval(timerAudioRef.current)
      timerAudioRef.current = null
    }
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop()
      }
    } catch {
      setGravandoAudio(false)
    }
  }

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
          .select('id, codigo_barras')
          .single()
        if (error) throw error
      } else if (type === 'cadastrar_produto_grade') {
        const nomePai = (data.nome_pai || '').trim()
        const variacoes = Array.isArray(data.variacoes) ? data.variacoes : []
        if (!nomePai) throw new Error('O nome do produto com grade é obrigatório.')
        if (variacoes.length === 0) throw new Error('Adicione pelo menos uma variação na grade.')
        if (produtosAtivos.some((p) => normalizeText(p.nome) === normalizeText(nomePai))) {
          throw new Error(`O produto "${nomePai}" já está cadastrado na loja.`)
        }

        const setorId = data.setor_id || data.novo_setor_nome
          ? await ensureSetor(data.setor_id, data.novo_setor_nome)
          : null
        const marcaId = await ensureMarca(data.marca_id, data.nova_marca_nome, setorId)

        const variacoesPayload = variacoes.map((v) => {
          const label = String(v.variacao_label || '').trim()
          const precoV = Number(String(v.preco_venda ?? '').replace(',', '.'))
          const precoC = Number(String(v.preco_custo ?? '').replace(',', '.'))
          const qtdV = Number.parseInt(String(v.quantidade_inicial ?? 0), 10) || 0
          if (!label) throw new Error('Todas as variações precisam de identificação.')
          if (!Number.isFinite(precoV) || precoV < 0) throw new Error(`Preço inválido na variação "${label}".`)
          if (qtdV < 0) throw new Error(`Quantidade inválida na variação "${label}".`)
          return {
            variacao_label: label,
            nome: buildVariantFullName(nomePai, label),
            atributos_grade: v.atributos_grade || { Variação: label },
            quantity: qtdV,
            unit_cost: Number((Number.isFinite(precoC) && precoC >= 0 ? precoC : precoV * 0.5).toFixed(2)),
            unit_price: Number(precoV.toFixed(2)),
            codigo_barras: (v.codigo_barras || '').trim() || null,
          }
        })

        await callIdempotentRpc({
          userId: user.id,
          operation: `agente_grade_${messageId}`,
          functionName: 'cadastrar_produto_grade',
          payload: {
            name: nomePai,
            marca_id: marcaId,
            unit_cost: variacoesPayload[0]?.unit_cost || 0,
            unit_price: variacoesPayload[0]?.unit_price || 0,
            variacoes: variacoesPayload,
          },
        })
      } else if (type === 'cadastrar_lote_produtos') {
        const itens = Array.isArray(data.itens) ? data.itens : []
        if (itens.length === 0) throw new Error('Nenhum produto válido encontrado no lote.')

        const setoresCache = new Map()
        const marcasCache = new Map()

        const resolveSetorCached = async (sId, sNovo) => {
          if (sId) return sId
          const key = normalizeText(sNovo)
          if (!key) return null
          if (setoresCache.has(key)) return setoresCache.get(key)
          const id = await ensureSetor(null, sNovo)
          setoresCache.set(key, id)
          return id
        }

        const resolveMarcaCached = async (mId, mNovo, sId) => {
          if (mId) return mId
          const key = `${sId || 'none'}::${normalizeText(mNovo)}`
          if (marcasCache.has(key)) return marcasCache.get(key)
          const id = await ensureMarca(null, mNovo, sId)
          marcasCache.set(key, id)
          return id
        }

        const loteItemsPayload = []
        for (let idx = 0; idx < itens.length; idx += 1) {
          const item = itens[idx]
          const nomeItem = (item.nome || '').trim()
          const precoVenda = Number(String(item.preco_venda ?? '').replace(',', '.'))
          const precoCusto = Number(String(item.preco_custo ?? '').replace(',', '.'))
          const quantidade = Number.parseInt(String(item.quantidade_inicial ?? 0), 10) || 0

          if (!nomeItem) throw new Error(`Informe o nome do ${idx + 1}º item do lote.`)
          if (!Number.isFinite(precoVenda) || precoVenda < 0) {
            throw new Error(`Preço de venda inválido em "${nomeItem}".`)
          }

          const setorIdItem = await resolveSetorCached(item.setor_id, item.novo_setor_nome)
          const marcaIdItem = (item.marca_id || item.nova_marca_nome)
            ? await resolveMarcaCached(item.marca_id, item.nova_marca_nome, setorIdItem)
            : null

          loteItemsPayload.push({
            name: nomeItem,
            tipo: item.tipo === 'kit_fixo' ? 'kit_fixo' : 'solo',
            codigo_barras: (item.codigo_barras || '').trim() || null,
            marca_id: marcaIdItem,
            quantity: Math.max(0, quantidade),
            unit_cost: Number((Number.isFinite(precoCusto) && precoCusto >= 0 ? precoCusto : precoVenda * 0.5).toFixed(2)),
            unit_price: Number(precoVenda.toFixed(2)),
            data_validade: item.data_validade || null,
          })
        }

        try {
          await callIdempotentRpc({
            userId: user.id,
            operation: `agente_lote_${messageId}`,
            functionName: 'cadastrar_lote_produtos',
            payload: { itens: loteItemsPayload },
          })
        } catch (loteRpcErr) {
          const msgErr = String(loteRpcErr?.message || '')
          const rpcAusente = loteRpcErr?.code === 'PGRST202'
            || loteRpcErr?.code === '42883'
            || msgErr.includes('Could not find the function')
          if (!rpcAusente) throw loteRpcErr

          for (let idx = 0; idx < loteItemsPayload.length; idx += 1) {
            await callIdempotentRpc({
              userId: user.id,
              operation: `agente_lote_${messageId}_${idx}`,
              functionName: 'registrar_entrada_estoque',
              payload: {
                product_id: null,
                ...loteItemsPayload[idx],
              },
            })
          }
        }
      } else if (type === 'atualizar_grade_produtos') {
        const variacoes = Array.isArray(data.variacoes) ? data.variacoes : []
        if (variacoes.length === 0) {
          throw new Error('Nenhuma variação encontrada para atualizar nesta grade.')
        }

        const codigosNoCard = new Set()
        for (const v of variacoes) {
          if (!v?.produto_id) {
            throw new Error(`Variação "${v?.variacao_label || 'desconhecida'}" sem identificador de produto.`)
          }
          const precoV = Number(String(v.preco_venda ?? '').replace(',', '.'))
          const precoC = Number(String(v.preco_custo ?? '').replace(',', '.'))
          if (!Number.isFinite(precoV) || precoV < 0) {
            throw new Error(`Preço de venda inválido na variação "${v.variacao_label}".`)
          }
          if (!Number.isFinite(precoC) || precoC < 0) {
            throw new Error(`Preço de custo inválido na variação "${v.variacao_label}".`)
          }
          const barcode = (v.codigo_barras || '').trim()
          if (barcode) {
            if (codigosNoCard.has(barcode)) {
              throw new Error(`Código de barras repetido no formulário: ${barcode}`)
            }
            const colisaoLoja = produtosAtivos.find(
              (p) => p.id !== v.produto_id && p.codigo_barras && normalizeText(p.codigo_barras) === normalizeText(barcode),
            )
            if (colisaoLoja) {
              throw new Error(`O código "${barcode}" já pertence a "${colisaoLoja.nome}".`)
            }
            codigosNoCard.add(barcode)
          }
        }

        for (const v of variacoes) {
          const precoV = Number(String(v.preco_venda ?? '').replace(',', '.'))
          const precoC = Number(String(v.preco_custo ?? '').replace(',', '.'))
          const barcode = (v.codigo_barras || '').trim() || null
          const { error } = await supabase
            .from('produtos')
            .update({
              codigo_barras: barcode,
              preco_venda: Number(precoV.toFixed(2)),
              preco_custo: Number(precoC.toFixed(2)),
            })
            .eq('id', v.produto_id)
            .eq('loja_id', profile.loja_id)
            .select('id, codigo_barras')
            .single()
          if (error) throw error
        }
      }

      await carregarContextoLoja()
      await atualizarStatusAcaoMensagem('agente', messageId, 'confirmed')

      const acaoTituloMap = {
        criar_setor: `Setor cadastrado pelo Bento: ${data.nome || ''}`,
        criar_marca: `Marca cadastrada pelo Bento: ${data.nome || ''}`,
        cadastrar_produto: `Produto cadastrado pelo Bento: ${data.nome || ''}`,
        cadastrar_produto_grade: `Grade cadastrada pelo Bento: ${data.nome_pai || ''}`,
        cadastrar_lote_produtos: `Lote cadastrado pelo Bento (${(data.itens || []).length} itens)`,
        atualizar_produto: `Produto atualizado pelo Bento: ${data.nome || ''}`,
        atualizar_grade_produtos: `Grade atualizada pelo Bento: ${data.nome_pai || ''}`,
      }
      void dispararNotificacao({
        modulo: 'agente_ia',
        categoria: 'bento',
        tone: 'bento',
        subtitulo: 'Bento IA • Alteração aplicada',
        titulo: (acaoTituloMap[type] || 'Ação concluída pelo Bento').slice(0, 110),
        mensagem: `${profile?.nome?.split(' ')[0] || 'Operador'} confirmou a alteração assistida pelo Bento.`,
        url: ['cadastrar_produto', 'cadastrar_produto_grade', 'cadastrar_lote_produtos', 'atualizar_produto', 'atualizar_grade_produtos'].includes(type)
          ? '/estoque'
          : '/registro-ia',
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
              onClick={() => selecionarAba('agente')}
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
              onClick={() => selecionarAba('foto')}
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
              onClick={() => selecionarAba('lote')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                abaAtiva === 'lote'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <FileSpreadsheet size={14} /> Importar nota / XML / PDF
            </button>
            <button
              type="button"
              onClick={() => selecionarAba('sistema')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                abaAtiva === 'sistema'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <Database size={14} /> Importar estoque de outro sistema
            </button>
          </div>
        </header>

        {abaAtiva === 'lote' ? (
          <div className="flex-1 min-h-0 overflow-y-auto pt-1 pb-4 pr-0.5">
            <RegistroIALote onVoltar={() => { selecionarAba('agente'); void carregarContextoLoja() }} />
          </div>
        ) : abaAtiva === 'sistema' ? (
          <div className="flex-1 min-h-0 overflow-y-auto pt-1 pb-4 pr-0.5">
            <ImportarSistemaExterno onVoltar={() => { selecionarAba('agente'); void carregarContextoLoja() }} />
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
                {gravandoAudio ? (
                  <>
                    <div className="flex-1 flex items-center gap-2.5 py-2 text-sm font-semibold text-[#1D1D1F]">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                      <span>
                        Gravando áudio ({Math.floor(segundosAudio / 60)}:{String(segundosAudio % 60).padStart(2, '0')})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => pararGravacaoAudio(true)}
                      className="w-10 h-10 rounded-xl bg-white border border-black/10 text-[#6E6E73] hover:text-rose-600 flex items-center justify-center transition-colors shrink-0"
                      aria-label="Cancelar gravação de áudio"
                      title="Cancelar áudio"
                    >
                      <X size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => pararGravacaoAudio(false)}
                      className="w-10 h-10 rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] text-[#17140A] flex items-center justify-center transition-colors shrink-0"
                      aria-label="Enviar áudio para o Bento"
                      title="Enviar áudio"
                    >
                      <ArrowUp size={18} />
                    </button>
                  </>
                ) : (
                  <>
                    <input
                      type="text"
                      value={entrada}
                      onChange={(e) => setEntrada(e.target.value)}
                      disabled={processando}
                      placeholder={
                        processando
                          ? 'Bento trabalhando em segundo plano...'
                          : 'Pede para o Bento: digite ou grave um áudio...'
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
                      <>
                        <button
                          type="button"
                          onClick={() => void iniciarGravacaoAudio()}
                          className="w-10 h-10 rounded-xl bg-white border border-black/[0.08] hover:border-[#1D1D1F] text-[#1D1D1F] flex items-center justify-center transition-colors shrink-0"
                          aria-label="Gravar áudio para o Bento"
                          title="Falar com o Bento"
                        >
                          <Mic size={17} />
                        </button>
                        <button
                          type="submit"
                          disabled={!entrada.trim()}
                          className="w-10 h-10 rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] text-[#17140A] flex items-center justify-center transition-colors disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed shrink-0"
                          aria-label="Enviar mensagem para o Bento"
                        >
                          <ArrowUp size={18} />
                        </button>
                      </>
                    )}
                  </>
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
