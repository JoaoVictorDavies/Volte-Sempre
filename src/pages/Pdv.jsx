import { useState, useEffect, useRef, useCallback, useId, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  Minus,
  MinusCircle,
  NotepadText,
  Percent,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { supabase } from '../services/supabase'
import { authorizedFetch } from '../services/apiAuth'
import { dispararNotificacao } from '../services/notificacoes'
import LeitorInterativo from '../components/LeitorInterativo'
import BrandWordmark from '../components/BrandWordmark'
import ProductThumbnail from '../components/ProductThumbnail'
import QrCodeBox from '../components/QrCodeBox'
import {
  MIN_COBRANCA_LINK_VALOR,
  buildWhatsappChargeUrl,
  calculateLinkPricing,
} from '../../lib/cobrancaLinkEngine'
import { compareVariantLabels } from '../../lib/gradeUtils'
import { useAuth } from '../context/useAuth'

const normalizarBusca = (str) => {
  if (typeof str !== 'string') return ''
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

const toCents = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100)
const fromCents = (cents) => Math.round(cents) / 100
const roundCurrency = (value) => fromCents(toCents(value))

function calcularCotasDivisao(totalReais, numPessoas) {
  if (!Number.isFinite(numPessoas) || numPessoas < 2 || totalReais <= 0) return []
  const totalCentavos = toCents(totalReais)
  if (totalCentavos < numPessoas) return []
  const baseCentavos = Math.floor(totalCentavos / numPessoas)
  const restoCentavos = totalCentavos - (baseCentavos * numPessoas)
  return Array.from({ length: numPessoas }, (_, idx) =>
    fromCents(idx === numPessoas - 1 ? baseCentavos + restoCentavos : baseCentavos),
  )
}

const formatBRL = (value) =>
  Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const METODOS_PAGAMENTO = [
  { id: 'dinheiro', label: 'Dinheiro', shortLabel: 'Dinheiro', Icon: Banknote },
  { id: 'pix', label: 'Pix', shortLabel: 'Pix', Icon: QrCode },
  { id: 'credito', label: 'Crédito', shortLabel: 'Crédito', Icon: CreditCard },
  { id: 'debito', label: 'Débito', shortLabel: 'Débito', Icon: CreditCard },
  { id: 'ficha', label: 'Ficha (Prazo)', shortLabel: 'Ficha', Icon: FileText },
]

export default function Pdv() {
  const navigate = useNavigate()
  const { user, profile } = useAuth()

  // Estados do Estoque e Carrinho
  const [busca, setBusca] = useState('')
  const [carrinho, setCarrinho] = useState([])
  const [estoqueCompleto, setEstoqueCompleto] = useState([])

  // Estados do PDV e Telas
  const [ultimoProduto, setUltimoProduto] = useState(null)
  const [modoRemocao, setModoRemocao] = useState(false)
  const [avisoEstoque, setAvisoEstoque] = useState('')
  const [toastSucesso, setToastSucesso] = useState('')

  // Estados dos Modals, Pagamentos, Divisão e Extrato
  const [modalAberto, setModalAberto] = useState(false)
  const [pagamentos, setPagamentos] = useState([])
  const [descontoAberto, setDescontoAberto] = useState(false)
  const [tipoDesconto, setTipoDesconto] = useState('valor')
  const [valorDescontoInput, setValorDescontoInput] = useState('')
  const [divisaoPessoas, setDivisaoPessoas] = useState('')
  const [usarCotaDivisao, setUsarCotaDivisao] = useState(false)
  const [alertaDescontoBloqueado, setAlertaDescontoBloqueado] = useState('')
  const [erroPagamentoModal, setErroPagamentoModal] = useState('')
  const [processandoVenda, setProcessandoVenda] = useState(false)
  const [tentativaPendente, setTentativaPendente] = useState(null)
  const [sessaoAtiva, setSessaoAtiva] = useState(null)
  const [sessaoValidada, setSessaoValidada] = useState(false)
  const [cameraAtiva, setCameraAtiva] = useState(false)
  const [produtoGradeModal, setProdutoGradeModal] = useState(null)

  // Estados do Extrato (Comprovante)
  const [vendasDaSessao, setVendasDaSessao] = useState([])
  const [modalExtratoAberto, setModalExtratoAberto] = useState(false)

  // Estados de Cobrança por Link (PDV)
  const [cobrancaLinkAtiva, setCobrancaLinkAtiva] = useState(false)
  const [splitPercentualLink, setSplitPercentualLink] = useState(5)
  const [modoLinkPdv, setModoLinkPdv] = useState(false)
  const [repassarTaxaLinkPdv, setRepassarTaxaLinkPdv] = useState(() => {
    try {
      return localStorage.getItem('volte_pdv_repassar_taxa_link') === '1'
    } catch {
      return false
    }
  })
  const [gerandoLinkPdv, setGerandoLinkPdv] = useState(false)
  const [erroLinkPdv, setErroLinkPdv] = useState('')
  const [linkPdv, setLinkPdv] = useState(null)
  const [whatsappLinkPdv, setWhatsappLinkPdv] = useState('')
  const [copiadoLinkPdv, setCopiadoLinkPdv] = useState(false)
  const [cancelandoLinkPdv, setCancelandoLinkPdv] = useState(false)
  const [verificandoLinkPdv, setVerificandoLinkPdv] = useState(false)

  // Sync em tempo real e leitor
  const clientId = useId()
  const channelRef = useRef(null)
  const bloquearBroadcast = useRef(false)
  const carrinhoRef = useRef(carrinho)
  const ultimoProdutoRef = useRef(ultimoProduto)

  const bufferLeitor = useRef('')
  const ultimoTempoDigitação = useRef(0)
  const paymentId = useRef(0)

  // Cálculos Financeiros Base
  const subtotal = roundCurrency(
    carrinho.reduce((acc, item) => acc + (item.qtd * Number(item.preco_venda || 0)), 0),
  )

  const { descontoAplicado, descontoErro } = useMemo(() => {
    const raw = String(valorDescontoInput ?? '').trim().replace(',', '.')
    if (!raw) return { descontoAplicado: 0, descontoErro: '' }

    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) {
      return { descontoAplicado: 0, descontoErro: 'Informe um valor de desconto válido.' }
    }
    if (parsed < 0) {
      return { descontoAplicado: 0, descontoErro: 'O desconto não pode ser negativo.' }
    }

    if (tipoDesconto === 'percentual') {
      if (parsed > 100) {
        return { descontoAplicado: 0, descontoErro: 'O desconto percentual não pode ser maior que 100%.' }
      }
      const calculado = roundCurrency(subtotal * (parsed / 100))
      if (calculado > subtotal) {
        return { descontoAplicado: 0, descontoErro: 'O desconto não pode ser maior que o subtotal da venda.' }
      }
      return { descontoAplicado: calculado, descontoErro: '' }
    }

    const calculado = roundCurrency(parsed)
    if (calculado > subtotal) {
      return {
        descontoAplicado: 0,
        descontoErro: `O desconto não pode ser maior que o subtotal da venda (${formatBRL(subtotal)}).`,
      }
    }
    return { descontoAplicado: calculado, descontoErro: '' }
  }, [subtotal, tipoDesconto, valorDescontoInput])

  const isDescontoInvalido = Boolean(descontoErro)
  const total = roundCurrency(Math.max(0, subtotal - descontoAplicado))
  const percentualEquivalente = subtotal > 0 ? roundCurrency((descontoAplicado / subtotal) * 100) : 0

  const estoqueVendavel = useMemo(
    () => estoqueCompleto.filter((produto) => !produto.eh_produto_pai),
    [estoqueCompleto],
  )

  const resultadosBusca = useMemo(() => {
    if (busca.trim() === '') return []
    const termo = normalizarBusca(busca)
    const parentMatches = estoqueCompleto.filter(
      (produto) => produto.eh_produto_pai && (
        normalizarBusca(produto.nome).includes(termo)
        || (produto.sku && normalizarBusca(produto.sku).includes(termo))
        || (produto.codigo_barras && normalizarBusca(produto.codigo_barras).includes(termo))
      ),
    )
    const matchedParentIds = new Set(parentMatches.map((produto) => produto.id))

    return estoqueCompleto.filter((produto) => {
      if (produto.eh_produto_pai) return matchedParentIds.has(produto.id)
      if (produto.produto_pai_id && matchedParentIds.has(produto.produto_pai_id)) {
        return Boolean(produto.codigo_barras && normalizarBusca(produto.codigo_barras).includes(termo))
      }
      return (
        normalizarBusca(produto.nome).includes(termo)
        || (produto.codigo_barras && normalizarBusca(produto.codigo_barras).includes(termo))
        || (produto.sku && normalizarBusca(produto.sku).includes(termo))
        || (produto.variacao_label && normalizarBusca(produto.variacao_label).includes(termo))
      )
    })
  }, [busca, estoqueCompleto])

  const ultimoProdutoVisivel = ultimoProduto && carrinho.some((item) => item.id === ultimoProduto.id)
    ? ultimoProduto
    : null

  const itensSemEstoque = useMemo(
    () => carrinho.filter((item) => !item.isNew && item.qtd > Number(item.estoqueTotal || 0)),
    [carrinho],
  )

  // Separação de valores recebidos em centavos inteiros para evitar erro residual de R$ 0,01
  const totalCentavos = toCents(total)
  const totalDinheiroCentavos = pagamentos
    .filter((p) => p.metodo === 'dinheiro')
    .reduce((acc, p) => acc + toCents(parseFloat(p.valor) || 0), 0)
  const totalNaoDinheiroCentavos = pagamentos
    .filter((p) => p.metodo !== 'dinheiro')
    .reduce((acc, p) => acc + toCents(parseFloat(p.valor) || 0), 0)
  const totalRecebidoCentavos = totalDinheiroCentavos + totalNaoDinheiroCentavos
  const faltaPagarCentavos = Math.max(0, totalCentavos - totalRecebidoCentavos)
  const trocoCentavos = Math.max(0, totalRecebidoCentavos - totalCentavos)

  const totalDinheiro = fromCents(totalDinheiroCentavos)
  const totalRecebido = fromCents(totalRecebidoCentavos)
  const faltaPagar = fromCents(faltaPagarCentavos)
  const troco = fromCents(trocoCentavos)

  const parsedPessoasDivisao = Number.parseInt(String(divisaoPessoas || '').trim(), 10)
  const numeroPessoasDivisao = Number.isFinite(parsedPessoasDivisao) && parsedPessoasDivisao >= 2
    ? Math.min(parsedPessoasDivisao, 50)
    : 0

  const cotasDivisao = calcularCotasDivisao(total, numeroPessoasDivisao)
  const divisaoAtiva = Boolean(usarCotaDivisao && numeroPessoasDivisao >= 2)
  const isContaDividida = Boolean(divisaoAtiva || pagamentos.length > 0)
  const valorProximaCota = (() => {
    if (!divisaoAtiva || cotasDivisao.length < 2) return 0
    const idx = pagamentos.length
    if (idx >= cotasDivisao.length - 1) return faltaPagar
    return roundCurrency(Math.min(faltaPagar, cotasDivisao[idx]))
  })()

  const isPagamentoInvalido = totalNaoDinheiroCentavos > totalCentavos
  const hasPagamentoValorInvalido = pagamentos.some((p) => (parseFloat(p.valor) || 0) <= 0)
  const canConfirmarPagamento = !processandoVenda
    && !isDescontoInvalido
    && faltaPagar === 0
    && !isPagamentoInvalido
    && !hasPagamentoValorInvalido
    && (total === 0 || pagamentos.length > 0)

  useEffect(() => { carrinhoRef.current = carrinho }, [carrinho])
  useEffect(() => { ultimoProdutoRef.current = ultimoProdutoVisivel }, [ultimoProdutoVisivel])

  useEffect(() => {
    if (!toastSucesso) return undefined
    const timer = window.setTimeout(() => setToastSucesso(''), 4000)
    return () => window.clearTimeout(timer)
  }, [toastSucesso])

  const carregarEstoque = useCallback(async () => {
    if (!profile) return
    try {
      const { data, error } = await supabase
        .from('produtos')
        .select('*, estoque_lotes(*)')
        .eq('loja_id', profile.loja_id)
        .eq('ativo', true)
      if (error) throw error

      const baseProcessada = (data || []).map((p) => {
        const lotesValidos = (p.estoque_lotes || []).filter(
          (l) => l.quantidade_atual > 0 && l.status !== 'inativo',
        )
        const estoqueTotal = lotesValidos.reduce((acc, l) => acc + l.quantidade_atual, 0)
        return { ...p, estoqueTotal }
      })

      const variacoesPorPai = new Map()
      const nomesPais = new Map()
      for (const item of baseProcessada) {
        if (item.eh_produto_pai) {
          nomesPais.set(item.id, item.nome)
        } else if (item.produto_pai_id) {
          const lista = variacoesPorPai.get(item.produto_pai_id) || []
          lista.push(item)
          variacoesPorPai.set(item.produto_pai_id, lista)
        }
      }

      const estoqueProcessado = baseProcessada.map((item) => {
        if (item.eh_produto_pai) {
          const variacoes = [...(variacoesPorPai.get(item.id) || [])].sort((a, b) =>
            compareVariantLabels(a.variacao_label || a.nome, b.variacao_label || b.nome),
          )
          const estoqueConsolidado = variacoes.reduce((acc, v) => acc + Number(v.estoqueTotal || 0), 0)
          const precos = variacoes.map((v) => Number(v.preco_venda || 0)).filter((v) => v > 0)
          const precoMin = precos.length > 0 ? Math.min(...precos) : Number(item.preco_venda || 0)
          const precoMax = precos.length > 0 ? Math.max(...precos) : Number(item.preco_venda || 0)
          return {
            ...item,
            variacoes,
            estoqueTotal: estoqueConsolidado,
            precoMin,
            precoMax,
          }
        }
        return {
          ...item,
          produtoPaiNome: item.produto_pai_id ? nomesPais.get(item.produto_pai_id) || '' : '',
        }
      })

      setEstoqueCompleto(estoqueProcessado)
    } catch (error) {
      console.error('Erro ao carregar estoque:', error)
    }
  }, [profile])

  const carregarHistoricoSessao = useCallback(async (sessaoId) => {
    try {
      const { data, error } = await supabase
        .from('vendas')
        .select('*, vendas_itens(*)')
        .eq('sessao_id', sessaoId)
        .eq('loja_id', profile.loja_id)
        .order('criado_em', { ascending: false })

      if (error) throw error

      const vendasRows = data || []
      const vendaIds = vendasRows.map((v) => v.id).filter(Boolean)
      const vinculoPorVendaId = new Map()

      if (vendaIds.length > 0) {
        const { data: contasVinculadas, error: erroVinculos } = await supabase
          .from('fiado_contas')
          .select('venda_id, cliente_id')
          .eq('loja_id', profile.loja_id)
          .in('venda_id', vendaIds)

        if (!erroVinculos && Array.isArray(contasVinculadas) && contasVinculadas.length > 0) {
          const clienteIds = Array.from(
            new Set(contasVinculadas.map((c) => c.cliente_id).filter(Boolean)),
          )
          let clientesMap = new Map()
          if (clienteIds.length > 0) {
            const { data: clientesRows } = await supabase
              .from('clientes')
              .select('id, nome')
              .eq('loja_id', profile.loja_id)
              .in('id', clienteIds)
            clientesMap = new Map((clientesRows || []).map((c) => [c.id, c.nome]))
          }

          contasVinculadas.forEach((conta) => {
            if (!conta.venda_id) return
            vinculoPorVendaId.set(
              conta.venda_id,
              clientesMap.get(conta.cliente_id) || 'Ficha vinculada',
            )
          })
        }
      }

      const historicoFormatado = vendasRows.map((v) => {
        const totalVenda = Number(v.total)
        const descontoVenda = Number(v.desconto || 0)
        const subtotalVenda = Number(v.subtotal || 0) > 0
          ? Number(v.subtotal)
          : roundCurrency(totalVenda + descontoVenda)
        return {
          id: v.id,
          subtotal: subtotalVenda,
          desconto: descontoVenda,
          total: totalVenda,
          valor_recebido: Number(v.valor_recebido || 0),
          troco: Number(v.troco || 0),
          metodo_pagamento: v.metodo_pagamento,
          ficha_vinculada: vinculoPorVendaId.has(v.id),
          ficha_cliente_nome: vinculoPorVendaId.get(v.id) || null,
          itens: v.vendas_itens.map((i) => ({
            nome: i.nome,
            qtd: i.quantidade,
            preco_venda: Number(i.preco_venda),
          })),
          data: new Date(v.criado_em),
        }
      })
      setVendasDaSessao(historicoFormatado)
    } catch (error) {
      console.error('Erro ao carregar histórico da sessão:', error)
    }
  }, [profile])

  // Desativa rolagem acidental em inputs numéricos
  useEffect(() => {
    const disableWheelOnNumberInputs = (e) => {
      if (document.activeElement?.type === 'number') e.preventDefault()
    }
    document.addEventListener('wheel', disableWheelOnNumberInputs, { passive: false })
    return () => document.removeEventListener('wheel', disableWheelOnNumberInputs)
  }, [])

  // Verifica se a loja possui Cobrança por Link ativa (subconta Asaas aprovada)
  useEffect(() => {
    if (!profile?.loja_id) return undefined
    let active = true
    void Promise.resolve().then(async () => {
      try {
        const res = await authorizedFetch('/api/cobranca-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'obter_status_ativacao' }),
        })
        const data = await res.json().catch(() => ({}))
        if (!active || !res.ok) return
        setCobrancaLinkAtiva(Boolean(data?.ativa))
        if (Number(data?.split_percentual) > 0) {
          setSplitPercentualLink(Number(data.split_percentual))
        }
      } catch {
        // verificação não bloqueante
      }
    })
    return () => { active = false }
  }, [profile?.loja_id])

  const finalizarVendaPorLinkConfirmada = useCallback(async (confirmedLink) => {
    setLinkPdv(confirmedLink)
    setCarrinho([])
    setUltimoProduto(null)
    setValorDescontoInput('')
    setDescontoAberto(false)
    setPagamentos([])
    setToastSucesso(`Pagamento de ${formatBRL(confirmedLink?.valor_base || 0)} via link confirmado! Venda registrada.`)
    await carregarEstoque()
    if (sessaoAtiva?.id) {
      await carregarHistoricoSessao(sessaoAtiva.id)
    }
  }, [carregarEstoque, carregarHistoricoSessao, sessaoAtiva])

  const verificarLinkPdv = useCallback(async ({ manual = false } = {}) => {
    if (!linkPdv?.id) return
    if (manual) setVerificandoLinkPdv(true)
    try {
      const res = await authorizedFetch('/api/cobranca-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'consultar_link_lojista', link_id: linkPdv.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data?.link) {
        if (data.link.status === 'pago') {
          await finalizarVendaPorLinkConfirmada(data.link)
        } else {
          setLinkPdv(data.link)
        }
      }
    } catch {
      // ignora oscilação transitória no polling
    } finally {
      if (manual) setVerificandoLinkPdv(false)
    }
  }, [finalizarVendaPorLinkConfirmada, linkPdv])

  useEffect(() => {
    if (
      !modalAberto
      || !modoLinkPdv
      || !linkPdv?.id
      || linkPdv.status === 'pago'
      || linkPdv.status === 'cancelado'
      || linkPdv.status === 'expirado'
    ) {
      return undefined
    }
    const timer = window.setInterval(() => {
      void verificarLinkPdv({ manual: false })
    }, 4000)
    return () => window.clearInterval(timer)
  }, [linkPdv?.id, linkPdv?.status, modalAberto, modoLinkPdv, verificarLinkPdv])

  // Validação da sessão de caixa e sync realtime
  useEffect(() => {
    let active = true
    let currentChannel

    const iniciarSessao = async () => {
      if (!user || !profile) return

      try {
        setSessaoValidada(false)
        const sessaoSalva = localStorage.getItem('volte_sessao_caixa')
        const sessaoId = sessaoSalva ? JSON.parse(sessaoSalva)?.id : null
        if (!sessaoId) {
          navigate('/caixa', { replace: true })
          return
        }

        const { data: sessao, error } = await supabase
          .from('caixa_sessoes')
          .select('*')
          .eq('id', sessaoId)
          .eq('usuario_id', user.id)
          .eq('loja_id', profile.loja_id)
          .eq('status', 'aberto')
          .maybeSingle()

        if (error) throw error
        if (!sessao) {
          localStorage.removeItem('volte_sessao_caixa')
          navigate('/caixa', { replace: true })
          return
        }

        if (!active) return
        setSessaoAtiva(sessao)

        const carrinhoKey = `volte_pdv_carrinho_${user.id}`
        const ultimoProdutoKey = `volte_pdv_ultimo_${user.id}`
        const carrinhoSalvo = localStorage.getItem(carrinhoKey)
        const ultimoProdutoSalvo = localStorage.getItem(ultimoProdutoKey)
        if (carrinhoSalvo) setCarrinho(JSON.parse(carrinhoSalvo))
        if (ultimoProdutoSalvo) setUltimoProduto(JSON.parse(ultimoProdutoSalvo))

        const pendingKey = `volte_pdv_venda_pendente_${sessao.id}`
        const tentativaSalva = localStorage.getItem(pendingKey)
        if (tentativaSalva) {
          try {
            const tentativa = JSON.parse(tentativaSalva)
            setTentativaPendente(tentativa)
            const descontoSalvo = Number(tentativa.payload?.discount || 0)
            if (descontoSalvo > 0) {
              setTipoDesconto('valor')
              setValorDescontoInput(descontoSalvo.toFixed(2))
              setDescontoAberto(true)
            }
            setPagamentos((tentativa.payload.payments || []).map((pagamento, index) => ({
              id: index + 1,
              metodo: pagamento.method,
              valor: Number(pagamento.amount).toFixed(2),
            })))
            setModalAberto(true)
          } catch (err) {
            console.error('Tentativa de venda pendente inválida:', err)
            localStorage.removeItem(pendingKey)
          }
        }
        setSessaoValidada(true)

        await Promise.all([carregarEstoque(), carregarHistoricoSessao(sessao.id)])
        if (!active) return

        const myChannel = supabase.channel(`pdv_sync_${sessao.id}`)
        myChannel.on('broadcast', { event: 'sync_cart' }, (payload) => {
          if (payload.payload.clientId !== clientId) {
            bloquearBroadcast.current = true
            setCarrinho(payload.payload.carrinho)
            setUltimoProduto(payload.payload.ultimoProduto)
          }
        })

        myChannel.on('broadcast', { event: 'request_sync' }, (payload) => {
          if (payload.payload.clientId !== clientId && carrinhoRef.current.length > 0) {
            myChannel.send({
              type: 'broadcast',
              event: 'sync_cart',
              payload: { clientId, carrinho: carrinhoRef.current, ultimoProduto: ultimoProdutoRef.current },
            })
          }
        })
        myChannel.on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'fiado_contas',
            filter: `loja_id=eq.${profile.loja_id}`,
          },
          () => {
            if (active) {
              void carregarHistoricoSessao(sessao.id)
            }
          },
        )
        myChannel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            myChannel.send({ type: 'broadcast', event: 'request_sync', payload: { clientId } })
          }
        })

        currentChannel = myChannel
        channelRef.current = myChannel
      } catch (error) {
        console.error('Erro ao validar sessão do caixa:', error)
        localStorage.removeItem('volte_sessao_caixa')
        navigate('/caixa', { replace: true })
      }
    }

    iniciarSessao()
    return () => {
      active = false
      if (currentChannel) supabase.removeChannel(currentChannel)
    }
  }, [carregarEstoque, carregarHistoricoSessao, clientId, navigate, profile, user])

  // Atualiza status de vínculos de fichas ao voltar para o PDV
  useEffect(() => {
    if (!sessaoValidada || !sessaoAtiva?.id) return undefined
    const atualizarVinculos = () => {
      if (document.visibilityState === 'hidden') return
      void carregarHistoricoSessao(sessaoAtiva.id)
    }
    window.addEventListener('focus', atualizarVinculos)
    document.addEventListener('visibilitychange', atualizarVinculos)
    return () => {
      window.removeEventListener('focus', atualizarVinculos)
      document.removeEventListener('visibilitychange', atualizarVinculos)
    }
  }, [carregarHistoricoSessao, sessaoAtiva?.id, sessaoValidada])

  useEffect(() => {
    if (!user || !sessaoValidada) return
    const carrinhoKey = `volte_pdv_carrinho_${user.id}`
    const ultimoProdutoKey = `volte_pdv_ultimo_${user.id}`
    localStorage.setItem(carrinhoKey, JSON.stringify(carrinho))
    if (ultimoProdutoVisivel) localStorage.setItem(ultimoProdutoKey, JSON.stringify(ultimoProdutoVisivel))
    else localStorage.removeItem(ultimoProdutoKey)

    if (bloquearBroadcast.current) {
      bloquearBroadcast.current = false
      return
    }

    if (channelRef.current && channelRef.current.state === 'joined') {
      channelRef.current.send({
        type: 'broadcast',
        event: 'sync_cart',
        payload: { clientId, carrinho, ultimoProduto: ultimoProdutoVisivel },
      }).catch((err) => console.error('Erro no broadcast:', err))
    }
  }, [carrinho, clientId, ultimoProdutoVisivel, sessaoValidada, user])

  const emitirAvisoSeSemEstoque = useCallback((produto, novaQtd) => {
    if (!produto || produto.isNew) return
    const saldo = Number(produto.estoqueTotal || 0)
    if (saldo <= 0) {
      setAvisoEstoque(
        `Aviso: "${produto.nome}" está com estoque zerado. O item foi adicionado e a venda pode ser concluída normalmente.`,
      )
    } else if (novaQtd > saldo) {
      setAvisoEstoque(
        `Aviso: "${produto.nome}" tem apenas ${saldo} un. em estoque (vendendo ${novaQtd} un.). A venda pode ser concluída normalmente.`,
      )
    }
  }, [])

  const processarBipProduto = useCallback((produto, forcarRemocao = false) => {
    if (!produto) return
    if (produto.eh_produto_pai) {
      if (Array.isArray(produto.variacoes) && produto.variacoes.length > 0) {
        setProdutoGradeModal(produto)
      } else {
        setAvisoEstoque(`"${produto.nome}" é um produto com grade, mas ainda não possui variações cadastradas.`)
      }
      setBusca('')
      return
    }

    setUltimoProduto(produto)
    const estaEmModoRemocao = forcarRemocao || modoRemocao

    if (estaEmModoRemocao) {
      setCarrinho((prev) => {
        const itemExistente = prev.find((item) => item.id === produto.id)
        if (!itemExistente) return prev
        if (itemExistente.qtd > 1) {
          return prev.map((item) => (item.id === produto.id ? { ...item, qtd: item.qtd - 1 } : item))
        }
        return prev.filter((item) => item.id !== produto.id)
      })
      setModoRemocao(false)
    } else {
      const atualNoCarrinho = carrinhoRef.current.find((item) => item.id === produto.id)
      const novaQtd = (atualNoCarrinho?.qtd || 0) + 1
      emitirAvisoSeSemEstoque(produto, novaQtd)

      setCarrinho((prev) => {
        const itemExistente = prev.find((item) => item.id === produto.id)
        if (itemExistente) {
          return prev.map((item) => (item.id === produto.id ? { ...item, qtd: item.qtd + 1 } : item))
        }
        return [...prev, { ...produto, qtd: 1 }]
      })
    }
    setBusca('')
  }, [emitirAvisoSeSemEstoque, modoRemocao])

  const lidarComProdutoNaoEncontrado = useCallback((codigo) => {
    setTimeout(() => {
      const criarProdutoRapido = window.confirm(
        `Produto "${codigo}" não encontrado no catálogo. Deseja adicioná-lo manualmente informando o preço?`,
      )
      if (criarProdutoRapido) {
        const valorDigitado = window.prompt('Informe o preço de venda (R$) deste item:')
        if (valorDigitado && !Number.isNaN(parseFloat(valorDigitado.replace(',', '.')))) {
          const precoVendaNovo = parseFloat(valorDigitado.replace(',', '.'))
          const produtoTemporario = {
            id: `temp_${Date.now()}`,
            nome: `Item avulso (${codigo})`,
            codigo_barras: codigo,
            preco_venda: precoVendaNovo,
            preco_custo: precoVendaNovo * 0.5,
            estoqueTotal: 0,
            isNew: true,
          }
          processarBipProduto(produtoTemporario)
        }
      }
      setBusca('')
    }, 100)
  }, [processarBipProduto])

  const adicionarAoCarrinho = (produto) => processarBipProduto(produto, false)

  const alterarQuantidade = (id, delta) => {
    const itemAlvo = carrinho.find((item) => item.id === id)
    if (itemAlvo && delta > 0) {
      emitirAvisoSeSemEstoque(itemAlvo, itemAlvo.qtd + delta)
    }
    setCarrinho((prev) => prev.map((item) => {
      if (item.id === id) {
        const novaQtd = item.qtd + delta
        if (novaQtd > 0) return { ...item, qtd: novaQtd }
      }
      return item
    }))
  }

  const removerDoCarrinho = (id) => {
    setCarrinho((prev) => prev.filter((item) => item.id !== id))
  }

  // Listener global de leitor de barras e barra de espaço (remoção)
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if (modalAberto || modalExtratoAberto) return
      if (document.activeElement?.tagName === 'INPUT') return

      if (e.code === 'Space') {
        e.preventDefault()
        setModoRemocao((prev) => !prev)
        return
      }

      const agora = Date.now()
      if (agora - ultimoTempoDigitação.current > 200) bufferLeitor.current = ''
      ultimoTempoDigitação.current = agora

      if (e.key === 'Enter') {
        const codigoFormatado = bufferLeitor.current.trim()
        if (codigoFormatado.length > 2) {
          e.preventDefault()
          const produtoEncontrado = estoqueVendavel.find(
            (p) => p.codigo_barras && p.codigo_barras === codigoFormatado,
          )
          if (produtoEncontrado) {
            processarBipProduto(produtoEncontrado)
          } else {
            lidarComProdutoNaoEncontrado(codigoFormatado)
          }
          bufferLeitor.current = ''
        }
      } else if (e.key.length === 1) {
        bufferLeitor.current += e.key
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [estoqueVendavel, lidarComProdutoNaoEncontrado, modoRemocao, modalAberto, modalExtratoAberto, processarBipProduto])

  const handleInputKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      const termo = busca.trim()
      if (!termo) return

      const termoNorm = normalizarBusca(termo)
      const exatoCodigo = estoqueVendavel.find(
        (p) => p.codigo_barras && normalizarBusca(p.codigo_barras) === termoNorm,
      )
      if (exatoCodigo) return processarBipProduto(exatoCodigo)

      const exatoNomeVendavel = estoqueVendavel.find((p) => normalizarBusca(p.nome) === termoNorm)
      if (exatoNomeVendavel) return processarBipProduto(exatoNomeVendavel)

      const exatoNomeGeral = estoqueCompleto.find((p) => normalizarBusca(p.nome) === termoNorm)
      if (exatoNomeGeral) return processarBipProduto(exatoNomeGeral)

      if (resultadosBusca.length === 1) return processarBipProduto(resultadosBusca[0])

      lidarComProdutoNaoEncontrado(termo)
    }
  }

  // Pagamentos e divisão
  const adicionarPagamento = (tipo, valorExplicito = null) => {
    if (faltaPagar <= 0 || isDescontoInvalido) return
    setErroPagamentoModal('')
    setAlertaDescontoBloqueado('')
    setDescontoAberto(false)

    let valorBase
    if (valorExplicito !== null) {
      valorBase = roundCurrency(valorExplicito)
    } else if (divisaoAtiva && cotasDivisao.length >= 2) {
      valorBase = pagamentos.length >= cotasDivisao.length - 1
        ? faltaPagar
        : roundCurrency(Math.min(faltaPagar, cotasDivisao[pagamentos.length]))
    } else {
      valorBase = faltaPagar
    }

    if (tipo !== 'dinheiro') {
      const faltaPermitida = fromCents(Math.max(0, totalCentavos - totalNaoDinheiroCentavos))
      valorBase = roundCurrency(Math.min(valorBase, faltaPermitida))
    }

    if (valorBase <= 0) return

    paymentId.current += 1
    setPagamentos((prev) => [
      ...prev,
      { id: paymentId.current, metodo: tipo, valor: valorBase.toFixed(2) },
    ])
  }

  const atualizarValorPagamento = (id, novoValor) => {
    setErroPagamentoModal('')
    setPagamentos((prev) => prev.map((p) => (p.id === id ? { ...p, valor: novoValor } : p)))
  }

  const completarRestanteNoPagamento = (id) => {
    setErroPagamentoModal('')
    setPagamentos((prev) => prev.map((p) => {
      if (p.id !== id) return p
      const valorAtual = parseFloat(p.valor) || 0
      const novoValor = fromCents(toCents(valorAtual) + faltaPagarCentavos)
      return { ...p, valor: novoValor.toFixed(2) }
    }))
  }

  const removerPagamento = (id) => {
    setErroPagamentoModal('')
    setPagamentos((prev) => prev.filter((p) => p.id !== id))
  }

  const cancelarDivisao = () => {
    if (tentativaPendente) return
    setUsarCotaDivisao(false)
    setDivisaoPessoas('')
    setPagamentos([])
    setAlertaDescontoBloqueado('')
    setErroPagamentoModal('')
  }

  const handleAcionarDesconto = () => {
    if (tentativaPendente) return
    if (isContaDividida) {
      setDescontoAberto(false)
      setAlertaDescontoBloqueado(
        'Não é possível aplicar ou alterar desconto depois de dividir a conta. Cancele a divisão e comece novamente para aplicar desconto.',
      )
      return
    }
    setAlertaDescontoBloqueado('')
    setDescontoAberto((prev) => !prev)
  }

  const limparDesconto = () => {
    if (isContaDividida) {
      setAlertaDescontoBloqueado(
        'Para remover ou alterar o desconto, cancele a divisão da conta e comece novamente.',
      )
      return
    }
    setValorDescontoInput('')
    setDescontoAberto(false)
    setAlertaDescontoBloqueado('')
  }

  const abrirModalPagamento = () => {
    setPagamentos([])
    setTipoDesconto('valor')
    setValorDescontoInput('')
    setDescontoAberto(false)
    setDivisaoPessoas('')
    setUsarCotaDivisao(false)
    setAlertaDescontoBloqueado('')
    setErroPagamentoModal('')
    setModoLinkPdv(false)
    setLinkPdv(null)
    setErroLinkPdv('')
    setWhatsappLinkPdv('')
    setCopiadoLinkPdv(false)
    setModalAberto(true)
  }

  const toggleRepassarTaxaLinkPdv = () => {
    setRepassarTaxaLinkPdv((prev) => {
      const next = !prev
      try {
        localStorage.setItem('volte_pdv_repassar_taxa_link', next ? '1' : '0')
      } catch {
        // ignora
      }
      return next
    })
  }

  const gerarLinkVendaPdv = async () => {
    if (gerandoLinkPdv || !sessaoAtiva) return
    setErroLinkPdv('')

    if (carrinho.some((item) => item.isNew)) {
      setErroLinkPdv('Para gerar link de pagamento, utilize apenas produtos cadastrados no catálogo.')
      return
    }
    if (total < MIN_COBRANCA_LINK_VALOR) {
      setErroLinkPdv(`O valor mínimo para cobrar por link é ${formatBRL(MIN_COBRANCA_LINK_VALOR)}.`)
      return
    }

    setGerandoLinkPdv(true)
    try {
      const res = await authorizedFetch('/api/cobranca-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'criar_link_pdv',
          sessao_id: sessaoAtiva.id,
          itens: carrinho.map((item) => ({
            produto_id: item.id,
            quantidade: item.qtd,
          })),
          desconto: Number(descontoAplicado.toFixed(2)),
          repassar_taxa: repassarTaxaLinkPdv,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data?.precisa_ativacao) setCobrancaLinkAtiva(false)
        throw new Error(data?.error || 'Não foi possível gerar o link da venda.')
      }
      setLinkPdv(data.link)
      void carregarEstoque()
    } catch (error) {
      setErroLinkPdv(error?.message || 'Erro ao gerar link de pagamento.')
    } finally {
      setGerandoLinkPdv(false)
    }
  }

  const cancelarLinkVendaPdv = async () => {
    if (!linkPdv?.id || linkPdv.status === 'pago' || cancelandoLinkPdv) {
      setModoLinkPdv(false)
      setLinkPdv(null)
      setErroLinkPdv('')
      return
    }
    setCancelandoLinkPdv(true)
    setErroLinkPdv('')
    try {
      const res = await authorizedFetch('/api/cobranca-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancelar_link', link_id: linkPdv.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Não foi possível cancelar o link.')
      setLinkPdv(null)
      setModoLinkPdv(false)
      void carregarEstoque()
    } catch (error) {
      setErroLinkPdv(error?.message || 'Erro ao cancelar link.')
    } finally {
      setCancelandoLinkPdv(false)
    }
  }

  const copiarLinkPdv = async () => {
    if (!linkPdv?.url_pagamento) return
    try {
      await navigator.clipboard.writeText(linkPdv.url_pagamento)
      setCopiadoLinkPdv(true)
      window.setTimeout(() => setCopiadoLinkPdv(false), 2200)
    } catch {
      // ignora
    }
  }

  const linkPdvPricingPreview = calculateLinkPricing({
    valorBase: total,
    repassarTaxa: repassarTaxaLinkPdv,
    splitPercent: splitPercentualLink,
  })

  const selecionarDivisaoRapida = (qtdPessoas) => {
    setDivisaoPessoas(String(qtdPessoas))
    setUsarCotaDivisao(true)
    setDescontoAberto(false)
    setAlertaDescontoBloqueado('')
    setErroPagamentoModal('')
  }

  // Finalização da venda (com idempotência)
  const finalizarCompra = async () => {
    if (!user || !profile || !sessaoAtiva) {
      alert('Seu acesso ao caixa expirou. Entre novamente para registrar a venda.')
      navigate('/caixa', { replace: true })
      return
    }

    if (isDescontoInvalido) {
      setErroPagamentoModal(descontoErro)
      return
    }

    if (totalRecebido < total) {
      setErroPagamentoModal('O valor recebido ainda não cobre o total da venda.')
      return
    }

    if (isPagamentoInvalido) {
      setErroPagamentoModal('Pagamentos via Pix, Cartão ou Ficha não podem gerar troco. Ajuste os valores.')
      return
    }

    if (hasPagamentoValorInvalido || (total > 0 && pagamentos.length === 0)) {
      setErroPagamentoModal('Informe ao menos uma forma de pagamento com valor maior que zero.')
      return
    }

    setErroPagamentoModal('')
    setProcessandoVenda(true)
    let attempt = tentativaPendente

    try {
      if (!attempt) {
        attempt = {
          key: crypto.randomUUID(),
          payload: {
            sessao_id: sessaoAtiva.id,
            subtotal: Number(subtotal.toFixed(2)),
            discount: Number(descontoAplicado.toFixed(2)),
            total: Number(total.toFixed(2)),
            payments: pagamentos.map((pagamento) => ({
              method: pagamento.metodo,
              amount: Number((parseFloat(pagamento.valor) || 0).toFixed(2)),
            })),
            items: carrinho.map((item) => ({
              id: item.isNew ? null : item.id,
              is_new: Boolean(item.isNew),
              name: item.nome,
              tipo: item.tipo || 'solo',
              codigo_barras: item.codigo_barras || null,
              quantity: item.qtd,
              unit_price: Number(Number(item.preco_venda).toFixed(2)),
              unit_cost: Number(Number(item.preco_custo || 0).toFixed(2)),
            })),
          },
        }
      }

      const pendingKey = `volte_pdv_venda_pendente_${sessaoAtiva.id}`
      setTentativaPendente(attempt)
      localStorage.setItem(pendingKey, JSON.stringify(attempt))

      const { data: resultado, error: erroVenda } = await supabase.rpc('registrar_venda', {
        p_chave: attempt.key,
        p_payload: attempt.payload,
      })
      if (erroVenda) {
        if (erroVenda.code) {
          localStorage.removeItem(pendingKey)
          setTentativaPendente(null)
        }
        throw erroVenda
      }

      const { data: vendaCadastrada, error: erroLeitura } = await supabase
        .from('vendas')
        .select('*, vendas_itens(*)')
        .eq('id', resultado.venda_id)
        .eq('loja_id', profile.loja_id)
        .single()
      if (erroLeitura) throw erroLeitura

      const nomesMetodos = vendaCadastrada.metodo_pagamento
      const vendaItens = vendaCadastrada.vendas_itens || []
      const itensEsgotados = new Map()
      const itensEstoqueBaixo = []
      for (const item of carrinho) {
        const produtoAtual = estoqueCompleto.find((produto) => produto.id === item.id)
        if (!produtoAtual) continue
        const saldoAnterior = Number(produtoAtual.estoqueTotal || 0)
        const restante = saldoAnterior - Number(item.qtd || 0)
        if (restante <= 0) {
          itensEsgotados.set(item.nome, saldoAnterior > 0 ? 'zerou_agora' : 'ja_zerado')
        } else if (restante >= 1 && restante <= 3) {
          itensEstoqueBaixo.push({ nome: item.nome, restante })
        }
      }
      const totalVenda = Number(vendaCadastrada.total)
      const descontoVenda = Number(vendaCadastrada.desconto || 0)
      const subtotalVenda = Number(vendaCadastrada.subtotal || 0) > 0
        ? Number(vendaCadastrada.subtotal)
        : roundCurrency(totalVenda + descontoVenda)
      const novaVendaRegistrada = {
        id: vendaCadastrada.id,
        subtotal: subtotalVenda,
        desconto: descontoVenda,
        total: totalVenda,
        valor_recebido: Number(vendaCadastrada.valor_recebido || 0),
        troco: Number(vendaCadastrada.troco || 0),
        metodo_pagamento: nomesMetodos,
        ficha_vinculada: false,
        ficha_cliente_nome: null,
        itens: vendaItens.map((item) => ({
          nome: item.nome,
          qtd: item.quantidade,
          preco_venda: Number(item.preco_venda),
        })),
        data: new Date(vendaCadastrada.criado_em),
      }
      setVendasDaSessao((previous) => [
        novaVendaRegistrada,
        ...previous.filter((venda) => venda.id !== novaVendaRegistrada.id),
      ])

      for (const [nome, motivo] of itensEsgotados.entries()) {
        void dispararNotificacao({
          modulo: 'estoque',
          broadcastAll: true,
          categoria: 'estoque_esgotado',
          tone: 'alerta',
          subtitulo: 'Produto esgotado na loja',
          titulo: `Estoque zerado: ${nome}`,
          mensagem: motivo === 'zerou_agora'
            ? `O produto "${nome}" acabou de esgotar após venda no caixa. Avise para reposição.`
            : `Venda registrada para "${nome}", que segue com estoque zerado na loja.`,
          url: '/estoque',
        })
      }
      for (const itemBaixo of itensEstoqueBaixo) {
        void dispararNotificacao({
          modulo: 'estoque',
          categoria: 'cadastro',
          tone: 'alerta',
          subtitulo: 'Estoque baixo',
          titulo: `Atenção no estoque: ${itemBaixo.nome}`,
          mensagem: `O produto "${itemBaixo.nome}" ficou com apenas ${itemBaixo.restante} un. em estoque.`,
          url: '/estoque',
        })
      }
      void dispararNotificacao({
        modulo: 'pdv',
        categoria: 'venda',
        tone: 'venda',
        subtitulo: 'Venda no caixa',
        titulo: `Venda concluída — ${formatBRL(totalVenda)}`,
        mensagem: `${sessaoAtiva.operador} finalizou ${vendaItens.length} item(ns) no ${nomesMetodos}${descontoVenda > 0 ? ` (desc. ${formatBRL(descontoVenda)})` : ''}.`,
        url: '/financeiro',
      })

      setCarrinho([])
      setUltimoProduto(null)
      setAvisoEstoque('')
      setTipoDesconto('valor')
      setValorDescontoInput('')
      setDescontoAberto(false)
      setDivisaoPessoas('')
      setUsarCotaDivisao(false)
      setErroPagamentoModal('')
      setModalAberto(false)
      localStorage.removeItem(pendingKey)
      setTentativaPendente(null)
      setToastSucesso(`Venda concluída (${formatBRL(totalVenda)})`)
      await Promise.all([carregarEstoque(), carregarHistoricoSessao(sessaoAtiva.id)])
    } catch (error) {
      console.error('Erro ao finalizar venda:', error)
      setErroPagamentoModal(
        attempt && !error.code
          ? `Não foi possível confirmar a venda. Os itens foram preservados; tente novamente para reenviar com segurança. (${error.message})`
          : `Erro ao finalizar venda: ${error.message}`,
      )
    } finally {
      setProcessandoVenda(false)
    }
  }

  return (
    <div
      className={`flex flex-col md:flex-row h-screen bg-[#F5F5F7] text-[#1D1D1F] font-sans relative transition-colors ${
        modoRemocao ? 'ring-4 ring-rose-600 ring-inset' : ''
      }`}
    >
      {/* Banner do modo remoção */}
      {modoRemocao && (
        <div className="absolute top-0 left-0 right-0 bg-rose-600 text-white text-xs sm:text-sm font-semibold py-2.5 px-4 text-center z-50 flex items-center justify-center gap-2 shadow-md">
          <MinusCircle size={17} />
          <span>
            Modo remoção ativo: o próximo bipe ou clique subtrai 1 unidade. Pressione ESPAÇO para cancelar.
          </span>
        </div>
      )}

      {/* Toast discreto de venda concluída */}
      {toastSucesso && (
        <div className="fixed top-4 right-4 z-[90] flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-800 shadow-lg">
          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
          <span>{toastSucesso}</span>
        </div>
      )}

      {/* COLUNA ESQUERDA: LEITOR + CARRINHO */}
      <div className="flex-1 flex flex-col min-h-0 md:h-full relative">
        <header className="bg-white border-b border-black/[0.08] px-4 sm:px-6 py-3.5 flex justify-between items-center z-10 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/caixa')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F] bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.08] px-3 py-2 rounded-xl transition-colors shrink-0"
            >
              <ArrowLeft size={15} />
              <span>Painel do Caixa</span>
            </button>
            <div className="hidden sm:block truncate">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">Frente de Caixa</p>
              <h1 className="text-sm font-bold text-[#1D1D1F] truncate">
                Operador: {sessaoAtiva?.operador || '...'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={carrinho.length === 0}
              onClick={() => {
                if (window.confirm('Deseja limpar todos os itens do carrinho atual?')) {
                  setCarrinho([])
                  setUltimoProduto(null)
                  setAvisoEstoque('')
                  limparDesconto()
                }
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 px-3 py-2 rounded-xl transition-colors border border-rose-200 bg-white disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 size={14} />
              <span>Limpar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setModalExtratoAberto(true)
                if (sessaoAtiva?.id) {
                  void carregarHistoricoSessao(sessaoAtiva.id)
                }
              }}
              disabled={vendasDaSessao.length === 0}
              className={`inline-flex items-center gap-1.5 font-semibold px-3.5 py-2 rounded-xl transition-colors text-xs ${
                vendasDaSessao.length > 0
                  ? 'bg-[#1D1D1F] text-white hover:bg-black'
                  : 'bg-black/[0.06] text-[#86868B] cursor-not-allowed'
              }`}
            >
              <Receipt size={15} />
              <span>Extrato ({vendasDaSessao.length})</span>
            </button>
          </div>
        </header>

        {/* Campo de busca / código de barras */}
        <div className="p-4 sm:px-6 bg-white border-b border-black/[0.06] z-20 relative">
          <div className="flex gap-2.5">
            <div className="relative flex-1">
              <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6E73]" />
              <input
                type="text"
                autoFocus
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="Bipe o código de barras ou digite o nome do produto..."
                className="w-full pl-11 pr-4 py-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] focus:bg-white focus:border-[#1D1D1F] outline-none text-sm sm:text-base font-medium text-[#1D1D1F] placeholder:text-[#86868B] transition-colors"
              />
            </div>
            <button
              type="button"
              onClick={() => setCameraAtiva(true)}
              aria-label="Abrir leitor por câmera"
              className="bg-[#1D1D1F] hover:bg-black text-white px-4 rounded-xl flex items-center justify-center transition-colors shrink-0"
            >
              <Camera size={20} />
            </button>
          </div>

          {resultadosBusca.length > 0 && (
            <div className="absolute left-4 right-4 sm:left-6 sm:right-6 top-[74px] bg-white border border-black/[0.1] shadow-xl rounded-2xl max-h-72 overflow-y-auto z-50 divide-y divide-black/[0.05]">
              {resultadosBusca.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => adicionarAoCarrinho(p)}
                  className="w-full text-left px-4 py-3 hover:bg-[#F5F5F7] flex justify-between items-center gap-3 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <ProductThumbnail
                      src={p.imagem_url}
                      alt={p.nome}
                      className="w-10 h-10 rounded-lg"
                      logoClassName="w-6 h-6"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-sm text-[#1D1D1F] truncate">{p.nome}</span>
                        {p.eh_produto_pai && (
                          <span className="inline-flex items-center rounded-md bg-[#1D1D1F] text-white px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0">
                            Grade · {p.variacoes?.length || 0}
                          </span>
                        )}
                        {!p.eh_produto_pai && p.variacao_label && (
                          <span className="inline-flex items-center rounded-md bg-black/[0.06] text-[#1D1D1F] px-1.5 py-0.5 text-[10px] font-semibold shrink-0">
                            {p.variacao_label}
                          </span>
                        )}
                      </div>
                      <div className="text-xs flex flex-wrap items-center gap-2 mt-0.5">
                        {p.estoqueTotal > 0 ? (
                          <span className="text-[#6E6E73]">
                            {p.eh_produto_pai ? `Estoque total: ${p.estoqueTotal} un.` : `Estoque: ${p.estoqueTotal} un.`}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            Sem estoque (0 un.)
                          </span>
                        )}
                        {!p.eh_produto_pai && (
                          <span className="text-[#86868B] font-mono">Cód: {p.codigo_barras || '—'}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="font-bold text-sm text-[#1D1D1F] tabular-nums shrink-0 text-right">
                    {p.eh_produto_pai && p.precoMin !== undefined && p.precoMax !== undefined && p.precoMin !== p.precoMax
                      ? `${formatBRL(p.precoMin)} – ${formatBRL(p.precoMax)}`
                      : formatBRL(p.eh_produto_pai && p.precoMin > 0 ? p.precoMin : p.preco_venda)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Aviso não bloqueante de estoque zerado/insuficiente */}
        {avisoEstoque && (
          <div className="mx-4 sm:mx-6 mt-3 flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <div className="flex items-start gap-2">
              <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{avisoEstoque}</span>
            </div>
            <button
              type="button"
              onClick={() => setAvisoEstoque('')}
              aria-label="Fechar aviso"
              className="text-amber-700 hover:text-amber-950 p-0.5 shrink-0"
            >
              <X size={15} />
            </button>
          </div>
        )}

        {/* Lista de itens do carrinho */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-2.5 z-10" onClick={() => setBusca('')}>
          {carrinho.map((item) => {
            const saldo = Number(item.estoqueTotal || 0)
            const semEstoqueSuficiente = !item.isNew && item.qtd > saldo
            return (
              <div
                key={item.id}
                className="bg-white px-4 py-3.5 rounded-2xl border border-black/[0.08] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3"
              >
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <ProductThumbnail
                    src={item.imagem_url}
                    alt={item.nome}
                    className="w-11 h-11 rounded-xl"
                    logoClassName="w-6 h-6"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-sm sm:text-base text-[#1D1D1F] truncate">
                        {item.nome}
                      </h3>
                      {item.variacao_label && (
                        <span className="inline-flex items-center rounded-md bg-[#F5F5F7] border border-black/[0.08] px-2 py-0.5 text-[11px] font-semibold text-[#1D1D1F]">
                          {item.variacao_label}
                        </span>
                      )}
                      {semEstoqueSuficiente && (
                        <span
                          className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
                          title="Venda permitida mesmo sem estoque disponível."
                        >
                          <AlertTriangle size={11} />
                          {saldo <= 0 ? 'Sem estoque' : `Acima do estoque (disp.: ${saldo})`}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#6E6E73] mt-0.5 tabular-nums">
                      {formatBRL(item.preco_venda)} / un.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => removerDoCarrinho(item.id)}
                    aria-label={`Remover ${item.nome}`}
                    className="p-2 text-[#6E6E73] hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                  >
                    <Trash2 size={16} />
                  </button>

                  <div className="flex items-center rounded-xl border border-black/[0.1] bg-[#F5F5F7] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => alterarQuantidade(item.id, -1)}
                      aria-label="Diminuir quantidade"
                      className="px-2.5 py-1.5 hover:bg-black/[0.06] text-[#1D1D1F] transition-colors"
                    >
                      <Minus size={14} />
                    </button>
                    <span className="px-3.5 py-1 font-bold text-sm bg-white text-[#1D1D1F] tabular-nums">
                      {item.qtd}
                    </span>
                    <button
                      type="button"
                      onClick={() => alterarQuantidade(item.id, 1)}
                      aria-label="Aumentar quantidade"
                      className="px-2.5 py-1.5 hover:bg-black/[0.06] text-[#1D1D1F] transition-colors"
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  <div className="font-bold text-base text-[#1D1D1F] w-24 text-right tabular-nums">
                    {formatBRL(item.qtd * Number(item.preco_venda || 0))}
                  </div>
                </div>
              </div>
            )
          })}

          {carrinho.length === 0 && (
            <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-[#86868B] gap-2.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-black/[0.06]">
                <ShoppingBag size={22} className="text-[#86868B]" />
              </div>
              <p className="text-sm font-medium text-[#6E6E73]">Carrinho vazio</p>
              <p className="text-xs text-[#86868B]">Bipe um código de barras ou pesquise pelo nome acima</p>
            </div>
          )}
        </div>
      </div>

      {/* COLUNA DIREITA: RESUMO E COBRANÇA */}
      <aside className="w-full md:w-[400px] lg:w-[430px] bg-white flex flex-col border-t md:border-t-0 md:border-l border-black/[0.08] h-auto md:h-full z-20">
        <div className="p-5 sm:p-6 bg-[#FAFAFA] border-b border-black/[0.06]">
          <p className="text-[11px] font-semibold text-[#6E6E73] uppercase tracking-wider mb-3">
            Último Item Registrado
          </p>
          {ultimoProdutoVisivel ? (
            <div className="flex items-center gap-4 bg-white p-4 rounded-2xl border border-black/[0.08]">
              <ProductThumbnail
                src={ultimoProdutoVisivel.imagem_url}
                alt={ultimoProdutoVisivel.nome}
                className="w-20 h-20 rounded-xl"
                logoClassName="w-11 h-11"
              />
              <div className="flex-1 min-w-0">
                <h4 className="font-bold text-[#1D1D1F] text-base leading-snug line-clamp-2">
                  {ultimoProdutoVisivel.nome}
                </h4>
                <p className="text-[11px] text-[#6E6E73] mt-1 font-mono truncate">
                  {ultimoProdutoVisivel.codigo_barras || 'SEM CÓDIGO'}
                </p>
                <p className="text-[#1D1D1F] font-extrabold text-xl mt-2 tabular-nums">
                  {formatBRL(ultimoProdutoVisivel.preco_venda)}
                </p>
              </div>
            </div>
          ) : (
            <div className="h-28 bg-white rounded-2xl border border-dashed border-black/[0.12] flex flex-col items-center justify-center text-[#86868B] text-xs font-medium gap-2">
              <ShoppingBag size={22} />
              <span>Aguardando leitura de item</span>
            </div>
          )}
        </div>

        <div className="p-5 sm:p-6 flex-1 flex flex-col justify-end gap-2">
          {itensSemEstoque.length > 0 && (
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              <AlertTriangle size={15} className="shrink-0 text-amber-700" />
              <span>
                {itensSemEstoque.length} {itensSemEstoque.length === 1 ? 'item' : 'itens'} sem estoque disponível (venda liberada)
              </span>
            </div>
          )}

          <div className="flex justify-between text-sm text-[#6E6E73]">
            <span>Itens no carrinho</span>
            <span className="font-semibold text-[#1D1D1F] tabular-nums">
              {carrinho.reduce((acc, item) => acc + item.qtd, 0)} un.
            </span>
          </div>
          <div className="flex justify-between text-sm text-[#6E6E73]">
            <span>Subtotal</span>
            <span className="font-semibold text-[#1D1D1F] tabular-nums">{formatBRL(subtotal)}</span>
          </div>
          <div className="flex justify-between items-baseline border-t border-black/[0.08] pt-4 mt-2">
            <span className="text-lg font-bold text-[#1D1D1F]">Total</span>
            <span className="text-4xl font-extrabold text-[#1D1D1F] tracking-tight tabular-nums">
              {formatBRL(subtotal)}
            </span>
          </div>
        </div>

        <div className="p-5 sm:p-6 bg-[#FAFAFA] border-t border-black/[0.08]">
          <button
            type="button"
            disabled={carrinho.length === 0}
            onClick={abrirModalPagamento}
            className={`w-full py-4 rounded-xl text-base font-bold transition-colors ${
              carrinho.length === 0
                ? 'bg-black/[0.08] text-[#86868B] cursor-not-allowed'
                : 'bg-[#1D1D1F] hover:bg-black text-white shadow-sm'
            }`}
          >
            Ir para Pagamento
          </button>
          <p className="mt-2.5 text-center text-[11px] text-[#86868B]">
            Atalho: pressione ESPAÇO para alternar modo de remoção por bipe
          </p>
        </div>
      </aside>

      {cameraAtiva && (
        <LeitorInterativo
          catalogo={estoqueVendavel}
          aoConfirmar={(produto) => adicionarAoCarrinho(produto)}
          aoFechar={() => setCameraAtiva(false)}
        />
      )}

      {produtoGradeModal && (
        <div
          className="fixed inset-0 bg-black/55 z-[95] flex items-center justify-center p-4 backdrop-blur-xs"
          onClick={() => setProdutoGradeModal(null)}
        >
          <div
            className="bg-white rounded-2xl border border-black/[0.1] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="px-5 py-4 border-b border-black/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <ProductThumbnail
                  src={produtoGradeModal.imagem_url}
                  alt={produtoGradeModal.nome}
                  className="w-11 h-11 rounded-xl shrink-0"
                  logoClassName="w-6 h-6"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                    Selecione a variação
                  </p>
                  <h3 className="text-base font-bold text-[#1D1D1F] truncate">
                    {produtoGradeModal.nome}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProdutoGradeModal(null)}
                aria-label="Fechar seleção de grade"
                className="p-1.5 text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7] rounded-lg transition-colors"
              >
                <X size={19} />
              </button>
            </header>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-2">
              {(produtoGradeModal.variacoes || []).map((variacao) => {
                const saldoVar = Number(variacao.estoqueTotal || 0)
                return (
                  <button
                    key={variacao.id}
                    type="button"
                    onClick={() => {
                      processarBipProduto(variacao)
                      setProdutoGradeModal(null)
                    }}
                    className="w-full text-left px-4 py-3 rounded-xl border border-black/[0.08] bg-[#FAFAFA] hover:bg-[#F5F5F7] hover:border-black/20 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-[#1D1D1F]">
                          {variacao.variacao_label || variacao.nome}
                        </span>
                        {saldoVar > 0 ? (
                          <span className="inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            {saldoVar} un.
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            Sem estoque (liberado)
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6E6E73] font-mono mt-0.5 truncate">
                        Cód: {variacao.codigo_barras || '—'}
                        {variacao.sku ? ` · SKU ${variacao.sku}` : ''}
                      </p>
                    </div>
                    <span className="font-extrabold text-sm text-[#1D1D1F] tabular-nums shrink-0">
                      {formatBRL(variacao.preco_venda)}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE PAGAMENTO E DIVISÃO DE CONTAS */}
      {modalAberto && (
        <div className="fixed inset-0 bg-black/55 z-[100] flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-black/[0.1] shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[92vh]">
            <header className="px-6 py-4 border-b border-black/[0.08] flex justify-between items-center bg-white">
              <div>
                <h2 className="text-lg font-bold text-[#1D1D1F]">Finalizar Venda</h2>
                <p className="text-xs text-[#6E6E73]">
                  Confira valores, aplique descontos ou divida o pagamento entre métodos e pessoas
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(tentativaPendente) || processandoVenda || Boolean(linkPdv && linkPdv.status !== 'pago')}
                onClick={() => setModalAberto(false)}
                className="p-1.5 text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7] rounded-lg transition-colors disabled:opacity-40"
              >
                <X size={20} />
              </button>
            </header>

            {modoLinkPdv ? (
              <div className="p-5 sm:p-6 flex-1 overflow-y-auto space-y-5">
                {erroLinkPdv && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-start gap-2 text-xs font-semibold">
                    <AlertCircle size={16} className="shrink-0 mt-0.5" />
                    <span>{erroLinkPdv}</span>
                  </div>
                )}

                {!linkPdv ? (
                  <div className="space-y-4">
                    <div className="rounded-xl bg-[#F5F5F7] border border-black/[0.08] p-4 space-y-1.5 text-xs">
                      <div className="flex justify-between text-[#6E6E73]">
                        <span>Subtotal da venda ({carrinho.length} {carrinho.length === 1 ? 'item' : 'itens'})</span>
                        <span className="font-semibold text-[#1D1D1F] tabular-nums">{formatBRL(subtotal)}</span>
                      </div>
                      {descontoAplicado > 0 && (
                        <div className="flex justify-between text-emerald-700 font-semibold">
                          <span>Desconto aplicado</span>
                          <span className="tabular-nums">- {formatBRL(descontoAplicado)}</span>
                        </div>
                      )}
                      <div className="flex justify-between pt-2 border-t border-black/[0.08] text-sm font-bold text-[#1D1D1F]">
                        <span>Valor líquido da venda</span>
                        <span className="tabular-nums">{formatBRL(total)}</span>
                      </div>
                    </div>

                    <label className="flex items-start gap-3 rounded-xl border border-black/[0.1] bg-white p-4 cursor-pointer hover:bg-[#FAFAFA] transition-colors">
                      <input
                        type="checkbox"
                        checked={repassarTaxaLinkPdv}
                        onChange={toggleRepassarTaxaLinkPdv}
                        className="mt-0.5 h-4 w-4 rounded accent-[#1D1D1F]"
                      />
                      <div className="text-xs space-y-1">
                        <span className="font-bold text-[#1D1D1F] block">
                          Repassar taxa de {splitPercentualLink}% ao cliente
                        </span>
                        <span className="text-[#6E6E73] leading-relaxed block">
                          {repassarTaxaLinkPdv
                            ? `Cliente paga ${formatBRL(linkPdvPricingPreview.valorCobrado)} e sua loja recebe ${formatBRL(linkPdvPricingPreview.valorLiquidoLojista)} líquidos.`
                            : `Sua loja absorve a taxa: cliente paga ${formatBRL(linkPdvPricingPreview.valorCobrado)} e sua loja recebe ${formatBRL(linkPdvPricingPreview.valorLiquidoLojista)} líquidos.`}
                        </span>
                      </div>
                    </label>

                    <div className="rounded-xl bg-[#FFFDF2] border border-[#F4D03F] p-3.5 text-xs text-[#6E6E73]">
                      Ao gerar o link, o estoque disponível é reservado automaticamente para evitar venda duplicada. Sem necessidade de CPF ou cadastro no caixa.
                    </div>

                    <div className="flex gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={gerandoLinkPdv}
                        onClick={() => setModoLinkPdv(false)}
                        className="px-4 py-3 rounded-xl border border-black/[0.12] bg-white text-xs font-semibold text-[#1D1D1F] hover:bg-[#F5F5F7] cursor-pointer"
                      >
                        Voltar ao caixa
                      </button>
                      <button
                        type="button"
                        disabled={gerandoLinkPdv}
                        onClick={() => void gerarLinkVendaPdv()}
                        className="flex-1 py-3 rounded-xl bg-[#1D1D1F] hover:bg-black text-xs font-bold text-[#FFD60A] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        {gerandoLinkPdv ? (
                          <>
                            <Loader2 size={15} className="animate-spin" />
                            <span>Gerando link...</span>
                          </>
                        ) : (
                          <>
                            <Link2 size={15} />
                            <span>Gerar link de {formatBRL(linkPdvPricingPreview.valorCobrado)}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : linkPdv.status === 'pago' ? (
                  <div className="py-6 text-center space-y-4">
                    <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                      <CheckCircle2 size={34} />
                    </div>
                    <div className="space-y-1">
                      <span className="inline-flex items-center rounded-full bg-emerald-100 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                        Pagamento confirmado
                      </span>
                      <h3 className="text-xl font-bold text-[#1D1D1F]">
                        Venda {linkPdv.codigo} concluída!
                      </h3>
                      <p className="text-xs text-[#6E6E73]">
                        Pagamento de <strong>{formatBRL(linkPdv.valor_base)}</strong> confirmado e lançado automaticamente no caixa e estoque.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setModoLinkPdv(false)
                        setLinkPdv(null)
                        setModalAberto(false)
                      }}
                      className="w-full py-3.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-xs font-bold text-[#FFD60A] cursor-pointer"
                    >
                      Iniciar nova venda
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] px-4 py-3">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#86868B] block">
                          Link pronto • {linkPdv.codigo}
                        </span>
                        <span className="text-base font-extrabold text-[#1D1D1F] tabular-nums">
                          {formatBRL(linkPdv.valor_cobrado)}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-[11px] font-bold text-amber-800">
                        <Loader2 size={12} className="animate-spin" /> Aguardando pagamento
                      </span>
                    </div>

                    {/* QR Code na tela para o cliente escanear no balcão */}
                    <div className="flex flex-col items-center rounded-2xl border border-black/[0.08] bg-white p-4">
                      <QrCodeBox
                        value={linkPdv.url_pagamento}
                        size={186}
                        label="QR Code para pagamento no balcão"
                      />
                      <p className="text-[11px] text-[#6E6E73] mt-2 text-center">
                        Peça para o cliente apontar a câmera do celular ou envie o link abaixo.
                      </p>
                    </div>

                    {/* Copiar Link + Enviar no WhatsApp */}
                    <div className="space-y-2.5">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void copiarLinkPdv()}
                          className="flex-1 py-3 rounded-xl border border-black/[0.12] bg-white hover:bg-[#F5F5F7] text-xs font-bold text-[#1D1D1F] flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          {copiadoLinkPdv ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                          <span>{copiadoLinkPdv ? 'Link copiado!' : 'Copiar link'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={verificandoLinkPdv}
                          onClick={() => void verificarLinkPdv({ manual: true })}
                          className="px-4 py-3 rounded-xl border border-black/[0.12] bg-[#F5F5F7] hover:bg-gray-200 text-xs font-bold text-[#1D1D1F] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw size={13} className={verificandoLinkPdv ? 'animate-spin' : ''} />
                          <span>Verificar</span>
                        </button>
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={whatsappLinkPdv}
                          onChange={(e) => setWhatsappLinkPdv(e.target.value)}
                          placeholder="WhatsApp (opcional): DDD + número"
                          className="flex-1 rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2.5 text-xs text-[#1D1D1F] outline-none focus:bg-white"
                        />
                        <a
                          href={buildWhatsappChargeUrl({
                            telefone: whatsappLinkPdv,
                            lojaNome: profile?.lojas?.nome || 'nossa loja',
                            valorCobrado: linkPdv.valor_cobrado,
                            linkUrl: linkPdv.url_pagamento,
                            origem: 'pdv',
                          })}
                          target="_blank"
                          rel="noreferrer"
                          className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white inline-flex items-center gap-1.5 shrink-0 transition-colors"
                        >
                          <MessageCircle size={14} />
                          <span>Enviar WhatsApp</span>
                        </a>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          disabled={cancelandoLinkPdv}
                          onClick={() => void cancelarLinkVendaPdv()}
                          className="text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer disabled:opacity-50"
                        >
                          {cancelandoLinkPdv ? 'Cancelando e devolvendo estoque...' : 'Cancelar link e voltar'}
                        </button>

                        <a
                          href={linkPdv.url_pagamento}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F]"
                        >
                          <span>Abrir link</span>
                          <ExternalLink size={12} />
                        </a>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
            <div className="p-5 sm:p-6 flex-1 overflow-y-auto space-y-5">
              {/* Aviso de itens com estoque zerado ou insuficiente */}
              {itensSemEstoque.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-amber-900">
                    <AlertTriangle size={15} className="text-amber-700 shrink-0" />
                    <span>Atenção: venda com estoque zerado ou insuficiente</span>
                  </div>
                  <p className="text-amber-800 leading-relaxed">
                    Os itens abaixo estão sem saldo suficiente, mas você pode finalizar a venda normalmente. O estoque permanecerá zerado até a reposição:
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5 font-medium">
                    {itensSemEstoque.map((item) => (
                      <li key={item.id}>
                        {item.nome} — vendendo {item.qtd} un. (disponível: {Number(item.estoqueTotal || 0)} un.)
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {erroPagamentoModal && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-start gap-2 text-xs font-semibold">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>{erroPagamentoModal}</span>
                </div>
              )}

              {isPagamentoInvalido && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-start gap-2 text-xs font-semibold">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>
                    Pagamentos via Pix, Cartão ou Ficha não podem ultrapassar o total líquido da compra (apenas dinheiro gera troco).
                  </span>
                </div>
              )}

              {/* Controle de Desconto (bloqueado após divisão da conta) */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={Boolean(tentativaPendente)}
                    aria-disabled={isContaDividida}
                    onClick={handleAcionarDesconto}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl font-semibold text-xs border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      isContaDividida
                        ? 'bg-[#F5F5F7] border-black/[0.08] text-[#86868B] cursor-not-allowed'
                        : descontoAplicado > 0 || descontoAberto
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-white border-black/[0.12] text-[#1D1D1F] hover:bg-[#F5F5F7]'
                    }`}
                  >
                    {isContaDividida ? <Lock size={14} /> : <Tag size={14} />}
                    <span>
                      {descontoAplicado > 0
                        ? `Desconto aplicado (-${formatBRL(descontoAplicado)})`
                        : isContaDividida
                          ? 'Desconto bloqueado (conta dividida)'
                          : 'Aplicar Desconto'}
                    </span>
                  </button>

                  {(descontoAplicado > 0 || valorDescontoInput !== '') && !tentativaPendente && !isContaDividida && (
                    <button
                      type="button"
                      onClick={limparDesconto}
                      className="text-xs font-semibold text-rose-600 hover:text-rose-800 px-2.5 py-1.5 rounded-lg hover:bg-rose-50 transition-colors"
                    >
                      Remover desconto
                    </button>
                  )}
                </div>

                {alertaDescontoBloqueado && (
                  <div className="mt-2.5 p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl space-y-2">
                    <div className="flex items-start gap-2 text-xs font-semibold leading-relaxed">
                      <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
                      <span>{alertaDescontoBloqueado}</span>
                    </div>
                    {!tentativaPendente && (
                      <button
                        type="button"
                        onClick={cancelarDivisao}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 text-[11px] font-bold transition-colors"
                      >
                        <RotateCcw size={12} />
                        Cancelar divisão e recomeçar
                      </button>
                    )}
                  </div>
                )}

                {descontoAberto && !isContaDividida && (
                  <div className="mt-2.5 p-3.5 bg-[#F5F5F7] border border-black/[0.08] rounded-xl space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={Boolean(tentativaPendente)}
                        onClick={() => { setTipoDesconto('valor'); setValorDescontoInput('') }}
                        className={`py-2 px-3 rounded-lg font-semibold text-xs border transition-colors ${
                          tipoDesconto === 'valor'
                            ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                            : 'bg-white text-[#6E6E73] border-black/[0.08] hover:text-[#1D1D1F]'
                        }`}
                      >
                        Valor fixo (R$)
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(tentativaPendente)}
                        onClick={() => { setTipoDesconto('percentual'); setValorDescontoInput('') }}
                        className={`py-2 px-3 rounded-lg font-semibold text-xs inline-flex items-center justify-center gap-1.5 border transition-colors ${
                          tipoDesconto === 'percentual'
                            ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                            : 'bg-white text-[#6E6E73] border-black/[0.08] hover:text-[#1D1D1F]'
                        }`}
                      >
                        <Percent size={13} />
                        <span>Percentual (%)</span>
                      </button>
                    </div>

                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6E6E73] font-semibold text-xs">
                        {tipoDesconto === 'valor' ? 'R$' : '%'}
                      </span>
                      <input
                        type="number"
                        min="0"
                        max={tipoDesconto === 'percentual' ? 100 : subtotal}
                        step="0.01"
                        value={valorDescontoInput}
                        disabled={Boolean(tentativaPendente)}
                        onChange={(e) => setValorDescontoInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === '-') e.preventDefault()
                        }}
                        placeholder={tipoDesconto === 'valor' ? '0,00' : '0'}
                        className="w-full bg-white border border-black/[0.12] py-2.5 pr-3 pl-9 rounded-lg font-bold text-base text-[#1D1D1F] outline-none focus:border-[#1D1D1F] tabular-nums"
                      />
                    </div>

                    {isDescontoInvalido ? (
                      <p className="text-xs font-semibold text-rose-700">{descontoErro}</p>
                    ) : descontoAplicado > 0 ? (
                      <p className="text-xs font-medium text-emerald-700">
                        {tipoDesconto === 'percentual'
                          ? `Equivalente a -${formatBRL(descontoAplicado)} sobre ${formatBRL(subtotal)}.`
                          : `Equivale a ${percentualEquivalente.toFixed(1)}% de desconto sobre o subtotal.`}
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#6E6E73]">
                        Informe um desconto válido até o valor do subtotal.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Resumo de valores */}
              <div className="bg-[#F5F5F7] p-4 rounded-xl border border-black/[0.08] space-y-2">
                <div className="flex justify-between text-xs text-[#6E6E73]">
                  <span>Subtotal</span>
                  <span className="font-semibold text-[#1D1D1F] tabular-nums">{formatBRL(subtotal)}</span>
                </div>
                <div className={`flex justify-between text-xs ${descontoAplicado > 0 ? 'text-emerald-700 font-semibold' : 'text-[#6E6E73]'}`}>
                  <span>Desconto{descontoAplicado > 0 ? ` (${percentualEquivalente.toFixed(1)}%)` : ''}</span>
                  <span className="tabular-nums">
                    {descontoAplicado > 0 ? `- ${formatBRL(descontoAplicado)}` : formatBRL(0)}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-black/[0.08] text-sm">
                  <span className="font-bold text-[#1D1D1F]">Total Líquido</span>
                  <span className="font-extrabold text-lg text-[#1D1D1F] tabular-nums">{formatBRL(total)}</span>
                </div>
                <div className="flex justify-between items-center text-xs text-[#6E6E73]">
                  <span>Total Recebido</span>
                  <span className="font-bold text-[#1D1D1F] tabular-nums">{formatBRL(totalRecebido)}</span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-black/[0.08]">
                  <span className={`text-xs font-bold uppercase tracking-wider ${faltaPagar > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {faltaPagar > 0 ? 'Falta Pagar' : totalDinheiro > 0 && troco > 0 ? 'Troco (Dinheiro)' : 'Pagamento Quitado'}
                  </span>
                  <span className={`text-2xl font-extrabold tabular-nums ${faltaPagar > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {faltaPagar > 0 ? formatBRL(faltaPagar) : formatBRL(troco)}
                  </span>
                </div>
              </div>

              {total === 0 && !isDescontoInvalido && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-semibold text-center">
                  Desconto integral aplicado. Nenhum valor restante a cobrar.
                </div>
              )}

              {/* Divisão de conta + Seleção de formas de pagamento */}
              {faltaPagar > 0 && !isDescontoInvalido && (
                <div className="space-y-3">
                  {/* Helper de Divisão por Pessoas */}
                  <div className="rounded-xl border border-black/[0.08] bg-white p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F]">
                        <Users size={14} className="text-[#6E6E73]" />
                        Dividir conta entre pessoas
                      </span>

                      <div className="flex items-center gap-1.5">
                        {[2, 3, 4].map((qtd) => (
                          <button
                            key={qtd}
                            type="button"
                            disabled={Boolean(tentativaPendente)}
                            onClick={() => selecionarDivisaoRapida(qtd)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                              numeroPessoasDivisao === qtd && usarCotaDivisao
                                ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                                : 'bg-[#F5F5F7] text-[#1D1D1F] border-black/[0.08] hover:bg-[#EBEBED]'
                            }`}
                          >
                            {qtd}x
                          </button>
                        ))}
                        <input
                          type="number"
                          min="2"
                          max="50"
                          value={divisaoPessoas}
                          disabled={Boolean(tentativaPendente)}
                          onChange={(e) => {
                            const val = e.target.value
                            setDivisaoPessoas(val)
                            const ativa = Number(val) >= 2
                            setUsarCotaDivisao(ativa)
                            if (ativa) {
                              setDescontoAberto(false)
                              setAlertaDescontoBloqueado('')
                            }
                          }}
                          placeholder="Nº"
                          aria-label="Número de pessoas para dividir a conta"
                          className="w-14 px-2 py-1 rounded-lg border border-black/[0.12] bg-white text-xs font-semibold text-center text-[#1D1D1F] outline-none focus:border-[#1D1D1F] tabular-nums"
                        />
                        {usarCotaDivisao && !tentativaPendente && (
                          <button
                            type="button"
                            onClick={cancelarDivisao}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-800 px-2 py-1 rounded-lg hover:bg-rose-50 transition-colors"
                          >
                            <RotateCcw size={11} />
                            Cancelar divisão
                          </button>
                        )}
                      </div>
                    </div>

                    {divisaoAtiva && cotasDivisao.length >= 2 && (
                      <div className="space-y-1 text-[11px] text-[#6E6E73]">
                        <p>
                          {cotasDivisao[0] !== cotasDivisao[cotasDivisao.length - 1] ? (
                            <>
                              Divisão exata:{' '}
                              <strong className="text-[#1D1D1F] tabular-nums">
                                {cotasDivisao.length - 1}x de {formatBRL(cotasDivisao[0])}
                              </strong>{' '}
                              + última de{' '}
                              <strong className="text-[#1D1D1F] tabular-nums">
                                {formatBRL(cotasDivisao[cotasDivisao.length - 1])}
                              </strong>{' '}
                              (soma exata: {formatBRL(total)}).
                            </>
                          ) : (
                            <>
                              Divisão exata:{' '}
                              <strong className="text-[#1D1D1F] tabular-nums">
                                {cotasDivisao.length}x de {formatBRL(cotasDivisao[0])}
                              </strong>{' '}
                              (soma exata: {formatBRL(total)}).
                            </>
                          )}
                        </p>
                        {faltaPagar > 0 && (
                          <p className="font-semibold text-[#1D1D1F] tabular-nums">
                            Próxima cota ({Math.min(pagamentos.length + 1, cotasDivisao.length)}/{cotasDivisao.length}): {formatBRL(valorProximaCota)}
                          </p>
                        )}
                      </div>
                    )}
                    {divisaoAtiva && cotasDivisao.length === 0 && total > 0 && (
                      <p className="text-[11px] font-medium text-amber-700">
                        O valor total é inferior a {numeroPessoasDivisao} centavos para dividir entre {numeroPessoasDivisao} pessoas.
                      </p>
                    )}
                  </div>

                  <div>
                    <h3 className="text-[11px] font-bold text-[#6E6E73] uppercase tracking-wider mb-2">
                      Adicionar Forma de Pagamento
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {METODOS_PAGAMENTO.map((metodo) => {
                        const Icone = metodo.Icon
                        return (
                          <button
                            key={metodo.id}
                            type="button"
                            disabled={Boolean(tentativaPendente)}
                            onClick={() => adicionarPagamento(metodo.id)}
                            className="px-3 py-2.5 rounded-xl font-semibold border border-black/[0.1] text-[#1D1D1F] bg-white hover:bg-[#F5F5F7] hover:border-black/25 transition-colors flex items-center justify-center gap-2 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Icone size={15} className="text-[#6E6E73] shrink-0" />
                            <span>{metodo.label}</span>
                          </button>
                        )
                      })}
                    </div>

                    {cobrancaLinkAtiva && !tentativaPendente && total > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPagamentos([])
                          setErroLinkPdv('')
                          setModoLinkPdv(true)
                        }}
                        className="mt-2.5 w-full px-4 py-3 rounded-xl bg-[#1D1D1F] hover:bg-black text-[#FFD60A] font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Link2 size={15} />
                        <span>Cobrar com link de pagamento</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Lista de pagamentos inseridos */}
              {pagamentos.length > 0 && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h3 className="text-[11px] font-bold text-[#6E6E73] uppercase tracking-wider">
                      Pagamentos Lançados ({pagamentos.length})
                    </h3>
                    <div className="flex items-center gap-2">
                      {faltaPagar > 0 && (
                        <span className="text-[11px] font-medium text-[#6E6E73]">
                          Você pode ajustar qualquer valor abaixo
                        </span>
                      )}
                      {isContaDividida && !tentativaPendente && (
                        <button
                          type="button"
                          onClick={cancelarDivisao}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-800 px-2 py-1 rounded-lg hover:bg-rose-50 transition-colors"
                        >
                          <RotateCcw size={11} />
                          Cancelar divisão
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {pagamentos.map((pag, index) => {
                      const infoMetodo = METODOS_PAGAMENTO.find((m) => m.id === pag.metodo)
                      const IconeMetodo = infoMetodo?.Icon || Banknote
                      return (
                        <div
                          key={pag.id}
                          className="flex items-center gap-2.5 bg-white px-3 py-2.5 rounded-xl border border-black/[0.1]"
                        >
                          <div className="inline-flex items-center gap-1.5 bg-[#F5F5F7] text-[#1D1D1F] font-semibold px-2.5 py-1.5 rounded-lg text-xs min-w-[92px] justify-center shrink-0">
                            <IconeMetodo size={13} className="text-[#6E6E73]" />
                            <span>{infoMetodo?.shortLabel || pag.metodo}</span>
                          </div>

                          <div className="flex-1 relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6E6E73] font-semibold text-xs">
                              R$
                            </span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              autoFocus={index === pagamentos.length - 1}
                              value={pag.valor}
                              onChange={(e) => atualizarValorPagamento(pag.id, e.target.value)}
                              disabled={Boolean(tentativaPendente)}
                              onKeyDown={(e) => {
                                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault()
                              }}
                              className="w-full bg-[#F5F5F7] border border-black/[0.08] py-2 pr-3 pl-8 rounded-lg font-bold text-sm text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                            />
                          </div>

                          {faltaPagar > 0 && !tentativaPendente && (
                            <button
                              type="button"
                              onClick={() => completarRestanteNoPagamento(pag.id)}
                              title="Somar saldo restante a esta parcela"
                              className="px-2.5 py-1.5 rounded-lg bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.08] text-[11px] font-semibold text-[#1D1D1F] shrink-0"
                            >
                              + Restante
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={Boolean(tentativaPendente)}
                            onClick={() => removerPagamento(pag.id)}
                            aria-label="Remover pagamento"
                            className="p-2 text-[#6E6E73] hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-40"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
            )}

            {!modoLinkPdv && (
            <footer className="px-6 py-4 bg-[#FAFAFA] border-t border-black/[0.08] flex gap-3">
              <button
                type="button"
                disabled={Boolean(tentativaPendente) || processandoVenda}
                onClick={() => setModalAberto(false)}
                className="px-5 py-3 font-semibold text-sm text-[#1D1D1F] bg-white border border-black/[0.12] rounded-xl hover:bg-[#F5F5F7] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={!canConfirmarPagamento}
                onClick={finalizarCompra}
                className={`flex-1 py-3 font-bold text-sm text-white rounded-xl transition-colors ${
                  !canConfirmarPagamento
                    ? 'bg-black/[0.2] text-white/80 cursor-not-allowed'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {processandoVenda
                  ? 'Registrando venda...'
                  : tentativaPendente
                    ? 'Reenviar venda com segurança'
                    : 'Confirmar Venda'}
              </button>
            </footer>
            )}
          </div>
        </div>
      )}

      {/* MODAL DE EXTRATO DA SESSÃO */}
      {modalExtratoAberto && (
        <div className="fixed inset-0 bg-black/55 z-[100] flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-black/[0.1] shadow-2xl w-full max-w-md overflow-hidden flex flex-col font-mono text-[#1D1D1F]">
            <header className="px-6 py-5 text-center border-b border-dashed border-black/[0.15] bg-[#FAFAFA]">
              <h2 className="text-base font-extrabold uppercase tracking-widest">
                <BrandWordmark variant="light" />
              </h2>
              <h3 className="text-xs font-bold text-[#6E6E73] uppercase mt-0.5">Extrato do Caixa Atual</h3>
              <p className="text-[11px] text-[#86868B] mt-1.5">
                {vendasDaSessao.length} venda(s) registrada(s) nesta sessão
              </p>
            </header>

            <div className="p-6 overflow-y-auto max-h-[58vh] space-y-6">
              {vendasDaSessao.map((venda) => (
                <div
                  key={venda.id}
                  className="border-b border-dashed border-black/[0.15] pb-6 last:border-0 last:pb-0"
                >
                  <div className="text-center mb-3">
                    <p className="text-[11px] text-[#6E6E73] font-bold">
                      COMPROVANTE #{venda.id.split('-')[0].toUpperCase()}
                    </p>
                    <p className="text-[11px] text-[#86868B]">
                      {venda.data.toLocaleDateString('pt-BR')} às {venda.data.toLocaleTimeString('pt-BR')}
                    </p>
                  </div>

                  <div className="space-y-2 mb-4">
                    {venda.itens.map((item, idx) => (
                      <div key={idx} className="flex justify-between items-start text-xs">
                        <span className="flex-1 pr-2 truncate">
                          {item.qtd}x {item.nome}
                        </span>
                        <span className="font-bold tabular-nums">
                          {formatBRL(item.qtd * item.preco_venda)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-dashed border-black/[0.15] pt-3 space-y-1">
                    <div className="flex justify-between text-xs text-[#6E6E73]">
                      <span>SUBTOTAL</span>
                      <span className="tabular-nums">{formatBRL(venda.subtotal)}</span>
                    </div>
                    <div
                      className={`flex justify-between text-xs ${
                        venda.desconto > 0 ? 'text-emerald-700 font-bold' : 'text-[#86868B]'
                      }`}
                    >
                      <span>DESCONTO</span>
                      <span className="tabular-nums">
                        {venda.desconto > 0 ? `- ${formatBRL(venda.desconto)}` : formatBRL(0)}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-base pt-1.5 border-t border-dashed border-black/[0.1]">
                      <span>TOTAL FINAL</span>
                      <span className="tabular-nums">{formatBRL(venda.total)}</span>
                    </div>

                    <div className="flex justify-between text-xs text-[#6E6E73] pt-1">
                      <span className="uppercase font-bold">
                        {venda.metodo_pagamento === 'desconto'
                          ? 'DESCONTO INTEGRAL'
                          : `PAGO VIA ${venda.metodo_pagamento}`}
                      </span>
                      <span className="tabular-nums">{formatBRL(venda.valor_recebido)}</span>
                    </div>

                    {venda.troco > 0 && (
                      <div className="flex justify-between text-xs font-bold text-[#1D1D1F] pt-1.5 border-t border-dashed border-black/[0.1]">
                        <span>TROCO DEVOLVIDO</span>
                        <span className="tabular-nums">{formatBRL(venda.troco)}</span>
                      </div>
                    )}

                    {String(venda.metodo_pagamento || '').toLowerCase().includes('ficha') && (
                      venda.ficha_vinculada ? (
                        <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-800 bg-emerald-50 px-3 py-2 rounded-lg mt-2.5 border border-emerald-200 font-sans">
                          <span className="flex items-center gap-1.5 shrink-0">
                            <CheckCircle2 size={14} /> Ficha vinculada
                          </span>
                          <span className="text-[11px] font-semibold truncate">
                            {venda.ficha_cliente_nome || 'Vinculada'}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between text-xs font-bold text-amber-800 bg-amber-50 px-3 py-2 rounded-lg mt-2.5 border border-amber-200 font-sans">
                          <span className="flex items-center gap-1.5">
                            <NotepadText size={14} /> Ficha / Venda a Prazo
                          </span>
                          <span className="text-[11px] uppercase tracking-wider">Pendente de vínculo</span>
                        </div>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>

            <footer className="p-4 bg-[#FAFAFA] border-t border-black/[0.08] font-sans">
              <button
                type="button"
                onClick={() => setModalExtratoAberto(false)}
                className="w-full bg-[#1D1D1F] text-white text-sm font-semibold py-3 rounded-xl hover:bg-black transition-colors"
              >
                Fechar Extrato
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  )
}
