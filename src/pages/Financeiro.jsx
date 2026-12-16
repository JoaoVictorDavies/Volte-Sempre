import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  DollarSign,
  Eye,
  EyeOff,
  FileDown,
  Filter,
  Lock,
  NotepadText,
  Percent,
  Receipt,
  Search,
  ShoppingBag,
  Tag,
  TrendingUp,
  Unlock,
  Wallet,
  X,
} from 'lucide-react'
import { supabase } from '../services/supabase'
import { useAuth } from '../context/useAuth'
import { callIdempotentRpc } from '../services/idempotentRpc'
import { dispararNotificacao } from '../services/notificacoes'
import { BentoAvatar, BentoBadge, BentoButton } from '../components/BentoIdentity'
import BentoFinanceiroDrawer from '../components/BentoFinanceiroDrawer'
import FinanceiroCharts from '../components/FinanceiroCharts'
import {
  computeFinanceiroMetrics,
  formatBRL,
  gerarRelatorioMensalPdf,
  getVendaPagamento,
  round2,
} from '../utils/financeiroAnalytics'

const STORAGE_PRIVACY_KEY = 'volte_financeiro_privacidade'
const STORAGE_FEES_KEY = 'volte_financeiro_taxas_cartao'

const DEFAULT_FEES = {
  debito: '1.99',
  creditoVista: '3.49',
  creditoParcelado: '6.99',
  pctParcelado: '30',
}

function getMonthInputValue(date = new Date()) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

function computePeriodBounds(preset, mesSelecionado) {
  const agora = new Date()

  if (preset === '7d') {
    const inicio = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 6, 0, 0, 0, 0)
    const fim = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), 23, 59, 59, 999)
    return {
      inicioIso: inicio.toISOString(),
      fimIso: fim.toISOString(),
      label: 'Últimos 7 dias',
    }
  }

  if (preset === '30d') {
    const inicio = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 29, 0, 0, 0, 0)
    const fim = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), 23, 59, 59, 999)
    return {
      inicioIso: inicio.toISOString(),
      fimIso: fim.toISOString(),
      label: 'Últimos 30 dias',
    }
  }

  if (preset === 'mes_anterior') {
    const inicio = new Date(agora.getFullYear(), agora.getMonth() - 1, 1, 0, 0, 0, 0)
    const fim = new Date(agora.getFullYear(), agora.getMonth(), 0, 23, 59, 59, 999)
    const labelRaw = inicio.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    return {
      inicioIso: inicio.toISOString(),
      fimIso: fim.toISOString(),
      label: labelRaw.charAt(0).toUpperCase() + labelRaw.slice(1),
    }
  }

  // 'mes_atual' ou mês específico YYYY-MM
  const [yearStr, monthStr] = String(mesSelecionado || getMonthInputValue(agora)).split('-')
  const y = Number(yearStr) || agora.getFullYear()
  const m = (Number(monthStr) || (agora.getMonth() + 1)) - 1
  const inicio = new Date(y, m, 1, 0, 0, 0, 0)
  const fim = new Date(y, m + 1, 0, 23, 59, 59, 999)
  const labelRaw = inicio.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return {
    inicioIso: inicio.toISOString(),
    fimIso: fim.toISOString(),
    label: labelRaw.charAt(0).toUpperCase() + labelRaw.slice(1),
  }
}

export default function Financeiro() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { user, profile } = useAuth()

  // Preferência de privacidade (ocultar/mostrar valores R$)
  const [ocultarValores, setOcultarValores] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_PRIVACY_KEY) === '1'
    } catch {
      return false
    }
  })

  // Período ativo
  const [presetPeriodo, setPresetPeriodo] = useState('mes_atual')
  const [mesSelecionado, setMesSelecionado] = useState(() => getMonthInputValue())
  const periodo = useMemo(
    () => computePeriodBounds(presetPeriodo, mesSelecionado),
    [mesSelecionado, presetPeriodo],
  )

  // Abas internas organizadas
  // 'geral' | 'rankings' | 'estoque' | 'devedores' | 'taxas' | 'extratos'
  const [abaAtiva, setAbaAtiva] = useState('geral')
  const bentoParam = searchParams.get('bento') === '1'
  const [bentoAberto, setBentoAberto] = useState(() => bentoParam)
  const [bentoPromptInicial, setBentoPromptInicial] = useState('')
  const [melhoresDiasAberto, setMelhoresDiasAberto] = useState(false)

  useEffect(() => {
    if (!bentoParam) return undefined
    void Promise.resolve().then(() => setBentoAberto(true))
    return undefined
  }, [bentoParam])

  // Dados carregados
  const [carregando, setCarregando] = useState(true)
  const [nomeLoja, setNomeLoja] = useState('')
  const [vendasPeriodo, setVendasPeriodo] = useState([])
  const [sessoes, setSessoes] = useState([])
  const [produtos, setProdutos] = useState([])
  const [setores, setSetores] = useState([])
  const [marcas, setMarcas] = useState([])
  const [clientes, setClientes] = useState([])
  const [fiadoContas, setFiadoContas] = useState([])

  // Subfiltros de Rankings
  const [rankingTipo, setRankingTipo] = useState('produtos') // 'produtos' | 'setores' | 'marcas'
  const [rankingBusca, setRankingBusca] = useState('')
  const [rankingSetorFiltro, setRankingSetorFiltro] = useState('todos')

  // Filtros de Devedores e modal de pagamento rápido
  const [buscaDevedor, setBuscaDevedor] = useState('')
  const [devedorPagamentoModal, setDevedorPagamentoModal] = useState(null)
  const [pagamentoFiadoForm, setPagamentoFiadoForm] = useState({ valor: '', metodo: 'pix', observacao: '' })
  const [salvandoPagamentoFiado, setSalvandoPagamentoFiado] = useState(false)

  // Simulador de Taxas de Cartão
  const [taxasForm, setTaxasForm] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_FEES_KEY)
      return saved ? { ...DEFAULT_FEES, ...JSON.parse(saved) } : DEFAULT_FEES
    } catch {
      return DEFAULT_FEES
    }
  })
  const [valorSimulacao, setValorSimulacao] = useState('100')

  // Filtros de Extratos de Caixa & Modal Raio-X
  const [filtroOperador, setFiltroOperador] = useState('')
  const [filtroStatusCaixa, setFiltroStatusCaixa] = useState('todos')
  const [filtroDataCaixa, setFiltroDataCaixa] = useState('')
  const [caixaSelecionado, setCaixaSelecionado] = useState(null)
  const [detalhesCaixa, setDetalhesCaixa] = useState(null)
  const [carregandoDetalhes, setCarregandoDetalhes] = useState(false)

  const [hoje] = useState(() => new Date())
  const isDiaUm = hoje.getDate() === 1

  const togglePrivacidade = () => {
    setOcultarValores((prev) => {
      const next = !prev
      try {
        localStorage.setItem(STORAGE_PRIVACY_KEY, next ? '1' : '0')
      } catch {
        // ignora erro de storage
      }
      return next
    })
  }

  const atualizarTaxa = (campo, valor) => {
    setTaxasForm((prev) => {
      const next = { ...prev, [campo]: valor }
      try {
        localStorage.setItem(STORAGE_FEES_KEY, JSON.stringify(next))
      } catch {
        // ignora erro de storage
      }
      return next
    })
  }

  const carregarDadosFinanceiros = useCallback(async () => {
    if (!profile?.loja_id) return
    setCarregando(true)
    try {
      const [
        resLoja,
        resVendas,
        resSessoes,
        resProdutos,
        resSetores,
        resMarcas,
        resClientes,
        resFiado,
      ] = await Promise.all([
        supabase.from('lojas').select('nome').eq('id', profile.loja_id).maybeSingle(),
        supabase
          .from('vendas')
          .select('id, sessao_id, subtotal, desconto, total, troco, metodo_pagamento, pagamentos, criado_em, vendas_itens(id, produto_id, nome, quantidade, preco_custo, preco_venda)')
          .eq('loja_id', profile.loja_id)
          .eq('status', 'concluida')
          .gte('criado_em', periodo.inicioIso)
          .lte('criado_em', periodo.fimIso)
          .order('criado_em', { ascending: false }),
        supabase
          .from('caixa_sessoes')
          .select('*')
          .eq('loja_id', profile.loja_id)
          .order('aberto_em', { ascending: false })
          .limit(200),
        supabase
          .from('produtos')
          .select('id, nome, marca_id, preco_venda, preco_custo, eh_produto_pai, estoque_lotes(quantidade_atual, preco_custo, status)')
          .eq('loja_id', profile.loja_id)
          .eq('ativo', true),
        supabase.from('setores').select('id, nome').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('marcas').select('id, nome, setor_id').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('clientes').select('id, nome, telefone').eq('loja_id', profile.loja_id).order('nome'),
        supabase
          .from('fiado_contas')
          .select('*')
          .eq('loja_id', profile.loja_id)
          .eq('status', 'aberta'),
      ])

      if (resVendas.error) throw resVendas.error
      if (resSessoes.error) throw resSessoes.error
      if (resProdutos.error) throw resProdutos.error
      if (resSetores.error) throw resSetores.error
      if (resMarcas.error) throw resMarcas.error
      if (resClientes.error) throw resClientes.error
      if (resFiado.error) throw resFiado.error

      setNomeLoja(resLoja.data?.nome || 'Sua loja')
      setVendasPeriodo(resVendas.data || [])
      setSessoes(resSessoes.data || [])
      setProdutos((resProdutos.data || []).filter((p) => !p.eh_produto_pai))
      setSetores(resSetores.data || [])
      setMarcas(resMarcas.data || [])
      setClientes(resClientes.data || [])
      setFiadoContas(resFiado.data || [])
    } catch (error) {
      console.error('Erro ao carregar painel financeiro:', error)
    } finally {
      setCarregando(false)
    }
  }, [periodo.fimIso, periodo.inicioIso, profile])

  useEffect(() => {
    if (!profile) return
    void Promise.resolve().then(carregarDadosFinanceiros)

    if (isDiaUm) {
      const mesPassado = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)
        .toLocaleDateString('pt-BR', { month: 'long' })
      const flagRelatorio = `relatorio_gerado_${profile.loja_id}_${hoje.getFullYear()}_${hoje.getMonth()}`
      if (!localStorage.getItem(flagRelatorio)) {
        dispararNotificacao({
          modulo: 'financeiro',
          categoria: 'relatorio',
          tone: 'info',
          subtitulo: 'Fechamento mensal',
          titulo: 'Fechamento mensal disponível',
          mensagem: `O relatório financeiro de ${mesPassado.toUpperCase()} já está pronto para consulta.`,
          url: '/financeiro',
        })
          .then(() => localStorage.setItem(flagRelatorio, 'true'))
          .catch((err) => console.error('Erro ao enviar fechamento mensal:', err))
      }
    }
  }, [carregarDadosFinanceiros, hoje, isDiaUm, profile])

  const metrics = useMemo(
    () => computeFinanceiroMetrics({
      vendas: vendasPeriodo,
      sessoes,
      produtos,
      setores,
      marcas,
      clientes,
      fiadoContas,
    }),
    [clientes, fiadoContas, marcas, produtos, sessoes, setores, vendasPeriodo],
  )

  const taxasNumericas = useMemo(() => ({
    debito: Math.max(0, Number(String(taxasForm.debito).replace(',', '.')) || 0),
    creditoVista: Math.max(0, Number(String(taxasForm.creditoVista).replace(',', '.')) || 0),
    creditoParcelado: Math.max(0, Number(String(taxasForm.creditoParcelado).replace(',', '.')) || 0),
    pctParcelado: Math.min(100, Math.max(0, Number(String(taxasForm.pctParcelado).replace(',', '.')) || 0)),
  }), [taxasForm])

  const impactoCartaoPeriodo = useMemo(() => {
    const brutoDebito = metrics.resumo.pagamentos.debito
    const brutoCredito = metrics.resumo.pagamentos.credito
    const pctParc = taxasNumericas.pctParcelado / 100
    const taxaMediaCred = taxasNumericas.creditoVista * (1 - pctParc) + taxasNumericas.creditoParcelado * pctParc
    const descontoDeb = round2(brutoDebito * (taxasNumericas.debito / 100))
    const descontoCred = round2(brutoCredito * (taxaMediaCred / 100))
    const totalBruto = round2(brutoDebito + brutoCredito)
    const totalTaxas = round2(descontoDeb + descontoCred)
    return {
      brutoDebito,
      brutoCredito,
      totalBruto,
      descontoDeb,
      descontoCred,
      totalTaxas,
      liquidoTotal: round2(totalBruto - totalTaxas),
    }
  }, [metrics.resumo.pagamentos.credito, metrics.resumo.pagamentos.debito, taxasNumericas])

  const simulacaoAvulsa = useMemo(() => {
    const bruto = Math.max(0, Number(String(valorSimulacao).replace(',', '.')) || 0)
    const calc = (taxaPct) => {
      const taxaValor = round2(bruto * (taxaPct / 100))
      return { taxaPct, taxaValor, liquido: round2(bruto - taxaValor) }
    }
    return {
      bruto,
      debito: calc(taxasNumericas.debito),
      creditoVista: calc(taxasNumericas.creditoVista),
      creditoParcelado: calc(taxasNumericas.creditoParcelado),
    }
  }, [taxasNumericas, valorSimulacao])

  const abrirDetalhesCaixa = async (caixa) => {
    setCaixaSelecionado(caixa)
    setCarregandoDetalhes(true)
    try {
      const { data: vendas, error } = await supabase
        .from('vendas')
        .select('*, vendas_itens(*)')
        .eq('loja_id', profile.loja_id)
        .eq('sessao_id', caixa.id)
        .eq('status', 'concluida')
        .order('criado_em', { ascending: false })

      if (error) throw error

      let totalDinheiro = 0
      let totalPix = 0
      let totalCredito = 0
      let totalDebito = 0
      let totalFiado = 0
      let faturamentoTotal = 0
      let custoTotal = 0
      let totalDescontos = 0
      let totalTrocos = 0

      const vendasRows = vendas || []
      const vendaIds = vendasRows.map((v) => v.id).filter(Boolean)
      const vinculoPorVendaId = new Map()

      if (vendaIds.length > 0) {
        const { data: contasVinculadas } = await supabase
          .from('fiado_contas')
          .select('venda_id, cliente_id')
          .eq('loja_id', profile.loja_id)
          .in('venda_id', vendaIds)

        if (Array.isArray(contasVinculadas) && contasVinculadas.length > 0) {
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

      const vendasProcessadas = vendasRows.map((venda) => ({
        ...venda,
        ficha_vinculada: vinculoPorVendaId.has(venda.id),
        ficha_cliente_nome: vinculoPorVendaId.get(venda.id) || null,
      }))
      vendasProcessadas.forEach((venda) => {
        faturamentoTotal += Number(venda.total || 0)
        totalDescontos += Number(venda.desconto || 0)
        totalTrocos += Number(venda.troco || 0)
        totalDinheiro += Math.max(0, getVendaPagamento(venda, 'dinheiro') - Number(venda.troco || 0))
        totalPix += getVendaPagamento(venda, 'pix')
        totalCredito += getVendaPagamento(venda, 'credito')
        totalDebito += getVendaPagamento(venda, 'debito')
        totalFiado += getVendaPagamento(venda, 'ficha')

        ;(venda.vendas_itens || []).forEach((item) => {
          custoTotal += Number(item.preco_custo || 0) * Number(item.quantidade || 0)
        })
      })

      setDetalhesCaixa({
        vendas: vendasProcessadas,
        resumo: {
          faturamentoTotal: round2(faturamentoTotal),
          custoTotal: round2(custoTotal),
          lucroBruto: round2(faturamentoTotal - custoTotal),
          totalDescontos: round2(totalDescontos),
          totalTrocos: round2(totalTrocos),
          totalDinheiro: round2(totalDinheiro),
          totalPix: round2(totalPix),
          totalCartao: round2(totalCredito + totalDebito),
          totalCredito: round2(totalCredito),
          totalDebito: round2(totalDebito),
          totalFiado: round2(totalFiado),
          qtdVendas: vendasProcessadas.length,
        },
      })
    } catch (error) {
      console.error('Erro ao buscar detalhes do caixa:', error)
      alert(`Erro ao buscar detalhes do caixa: ${error.message}`)
    } finally {
      setCarregandoDetalhes(false)
    }
  }

  const registrarPagamentoDevedor = async (event) => {
    event.preventDefault()
    if (!devedorPagamentoModal || !user || !profile || salvandoPagamentoFiado) return
    const valorNum = round2(Number(String(pagamentoFiadoForm.valor).replace(',', '.')))
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
      alert('Informe um valor válido maior que zero.')
      return
    }
    if (valorNum > devedorPagamentoModal.saldoDevido) {
      alert(`O valor não pode exceder o saldo devedor (${formatBRL(devedorPagamentoModal.saldoDevido)}).`)
      return
    }

    setSalvandoPagamentoFiado(true)
    try {
      await callIdempotentRpc({
        userId: user.id,
        operation: `fin_pag_fiado_${devedorPagamentoModal.clienteId}_${Date.now()}`,
        functionName: 'registrar_pagamento_fiado',
        payload: {
          cliente_id: devedorPagamentoModal.clienteId,
          valor: valorNum,
          metodo_pagamento: pagamentoFiadoForm.metodo,
          observacao: pagamentoFiadoForm.observacao.trim() || 'Recebimento registrado pelo Financeiro',
        },
      })

      const saldoRestante = Math.max(0, devedorPagamentoModal.saldoDevido - valorNum)
      const quitada = saldoRestante <= 0.009
      void dispararNotificacao({
        modulo: 'financeiro',
        categoria: 'venda',
        tone: 'venda',
        subtitulo: quitada ? 'Ficha quitada' : 'Recebimento de ficha',
        titulo: quitada
          ? `Ficha quitada — ${devedorPagamentoModal.nome}`
          : `Pagamento recebido — ${formatBRL(valorNum)}`,
        mensagem: quitada
          ? `${devedorPagamentoModal.nome} quitou o saldo de ${formatBRL(valorNum)}.`
          : `${devedorPagamentoModal.nome} abateu ${formatBRL(valorNum)}. Saldo restante: ${formatBRL(saldoRestante)}.`,
        url: '/fiado',
      })

      setDevedorPagamentoModal(null)
      setPagamentoFiadoForm({ valor: '', metodo: 'pix', observacao: '' })
      await carregarDadosFinanceiros()
    } catch (error) {
      alert(`Erro ao registrar pagamento: ${error.message}`)
    } finally {
      setSalvandoPagamentoFiado(false)
    }
  }

  const exportarPdf = () => {
    const sessoesNoPeriodo = sessoes.filter((s) => {
      const ts = new Date(s.aberto_em).toISOString()
      return ts >= periodo.inicioIso && ts <= periodo.fimIso
    })
    const ok = gerarRelatorioMensalPdf({
      lojaNome: nomeLoja || 'Sua loja',
      periodoLabel: periodo.label,
      metrics,
      sessoesPeriodo: sessoesNoPeriodo.length > 0 ? sessoesNoPeriodo : sessoes.slice(0, 20),
      taxasSimulador: taxasNumericas,
    })
    if (!ok) {
      alert('Permita janelas pop-up no navegador para abrir e baixar o Relatório em PDF.')
      return
    }
    void dispararNotificacao({
      modulo: 'financeiro',
      categoria: 'relatorio',
      tone: 'info',
      subtitulo: 'Relatório exportado',
      titulo: `Relatório PDF gerado — ${periodo.label}`,
      mensagem: `${profile?.nome?.split(' ')[0] || 'Gestor'} gerou o relatório gerencial de ${periodo.label} (${nomeLoja || 'loja'}).`,
      url: '/financeiro',
    })
  }

  const rankingsFiltrados = useMemo(() => {
    const termo = rankingBusca.trim().toLowerCase()
    const base = rankingTipo === 'produtos'
      ? metrics.rankingProdutos
      : rankingTipo === 'setores'
        ? metrics.rankingSetores
        : metrics.rankingMarcas

    return base.filter((item) => {
      const matchTermo = !termo
        || item.nome.toLowerCase().includes(termo)
        || (item.setorNome && item.setorNome.toLowerCase().includes(termo))
        || (item.marcaNome && item.marcaNome.toLowerCase().includes(termo))
      const matchSetor = rankingSetorFiltro === 'todos'
        || rankingTipo === 'setores'
        || item.setorNome === rankingSetorFiltro
      return matchTermo && matchSetor
    })
  }, [metrics.rankingMarcas, metrics.rankingProdutos, metrics.rankingSetores, rankingBusca, rankingSetorFiltro, rankingTipo])

  const devedoresFiltrados = useMemo(() => {
    const termo = buscaDevedor.trim().toLowerCase()
    if (!termo) return metrics.devedores.lista
    return metrics.devedores.lista.filter(
      (d) => d.nome.toLowerCase().includes(termo) || (d.telefone && d.telefone.includes(termo)),
    )
  }, [buscaDevedor, metrics.devedores.lista])

  const sessoesFiltradas = useMemo(() => {
    return sessoes.filter((caixa) => {
      if (filtroStatusCaixa !== 'todos' && caixa.status !== filtroStatusCaixa) return false
      if (filtroOperador && !caixa.operador?.toLowerCase().includes(filtroOperador.toLowerCase())) {
        return false
      }
      if (filtroDataCaixa) {
        const dt = new Date(caixa.aberto_em)
        const isoLocal = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
        if (isoLocal !== filtroDataCaixa) return false
      }
      return true
    })
  }, [filtroDataCaixa, filtroOperador, filtroStatusCaixa, sessoes])

  const { resumo, estoque, devedores, melhoresDiasSemana, melhorDiaSemana, melhoresDatas, serieDiaria } = metrics

  const abrirBentoComPergunta = (pergunta = '') => {
    setBentoPromptInicial(pergunta)
    setBentoAberto(true)
  }

  const meiosPagamentoLista = [
    { label: 'Dinheiro', valor: resumo.pagamentos.dinheiro, barClass: 'bg-emerald-600' },
    { label: 'Pix', valor: resumo.pagamentos.pix, barClass: 'bg-teal-600' },
    { label: 'Crédito', valor: resumo.pagamentos.credito, barClass: 'bg-[#1D1D1F]' },
    { label: 'Débito', valor: resumo.pagamentos.debito, barClass: 'bg-[#6E6E73]' },
    { label: 'Ficha (Prazo)', valor: resumo.pagamentos.ficha, barClass: 'bg-amber-500' },
  ]

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] px-4 py-5 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto space-y-5">

        {/* CABEÇALHO + CONTROLES PRINCIPAIS */}
        <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <button
              type="button"
              onClick={() => navigate('/admin-home')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] bg-white border border-black/[0.08] px-3 py-1.5 rounded-xl mb-3 transition-colors"
            >
              <ArrowLeft size={14} /> Voltar ao Painel
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1D1D1F]">Financeiro</h1>
              <span className="rounded-full bg-white border border-black/[0.08] px-3 py-1 text-xs font-semibold text-[#6E6E73]">
                {periodo.label}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#6E6E73] mt-1">
              Visão gerencial completa de {nomeLoja || 'sua loja'}: vendas, descontos, estoque, devedores e caixas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Botão de privacidade (Ocultar/Mostrar valores) */}
            <button
              type="button"
              onClick={togglePrivacidade}
              title={ocultarValores ? 'Mostrar valores em reais' : 'Ocultar valores em reais'}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-[#EBEBED] border border-black/[0.1] px-3 py-2.5 text-xs font-semibold text-[#1D1D1F] transition-colors"
            >
              {ocultarValores ? <EyeOff size={15} /> : <Eye size={15} />}
              <span>{ocultarValores ? 'Valores ocultos' : 'Ocultar valores'}</span>
            </button>

            {/* Gerar Relatório Mensal em PDF */}
            <button
              type="button"
              onClick={exportarPdf}
              disabled={carregando}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-white px-3.5 py-2.5 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <FileDown size={15} />
              <span>Relatório PDF</span>
            </button>

            {/* Chamada oficial do Bento */}
            <BentoButton onClick={() => abrirBentoComPergunta('')} />
          </div>
        </header>

        {/* BARRA DE PERÍODO + FAIXA COMPACTA DE CAIXAS AO VIVO */}
        <section className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-3">
          {/* Seletor de Período */}
          <div className="bg-white rounded-2xl border border-black/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'mes_atual', label: 'Mês selecionado' },
                { id: 'mes_anterior', label: 'Mês anterior' },
                { id: '7d', label: '7 dias' },
                { id: '30d', label: '30 dias' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPresetPeriodo(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    presetPeriodo === opt.id
                      ? 'bg-[#1D1D1F] text-white'
                      : 'bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <Calendar size={14} className="text-[#6E6E73]" />
              <input
                type="month"
                value={mesSelecionado}
                onChange={(e) => {
                  setMesSelecionado(e.target.value)
                  setPresetPeriodo('mes_atual')
                }}
                aria-label="Selecionar mês"
                className="rounded-lg border border-black/[0.1] bg-[#F5F5F7] px-2.5 py-1 text-xs font-semibold text-[#1D1D1F] outline-none focus:border-[#1D1D1F]"
              />
            </div>
          </div>

          {/* Caixas ao Vivo (Compacto e sutil) */}
          <div className="bg-white rounded-2xl border border-black/[0.08] px-4 py-3 flex items-center justify-between gap-3 overflow-x-auto">
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`h-2 w-2 rounded-full ${
                  metrics.caixasAoVivo.length > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-gray-300'
                }`}
              />
              <span className="text-xs font-bold text-[#1D1D1F] whitespace-nowrap">
                Caixas ao vivo ({metrics.caixasAoVivo.length})
              </span>
            </div>

            {metrics.caixasAoVivo.length === 0 ? (
              <span className="text-xs text-[#86868B] whitespace-nowrap">Nenhum caixa aberto agora</span>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto">
                {metrics.caixasAoVivo.map((cx) => (
                  <button
                    key={cx.id}
                    type="button"
                    onClick={() => void abrirDetalhesCaixa(cx)}
                    className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/70 px-3 py-1.5 text-left transition-colors shrink-0"
                  >
                    <Unlock size={12} className="text-emerald-700 shrink-0" />
                    <span className="text-xs font-bold text-[#1D1D1F]">{cx.operador}</span>
                    <span className="text-[11px] text-[#6E6E73]">
                      {new Date(cx.aberto_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="text-xs font-extrabold text-emerald-800 tabular-nums">
                      {formatBRL(cx.faturamentoAtual, ocultarValores)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* ABAS DE NAVEGAÇÃO INTERNA */}
        <nav className="flex items-center gap-1.5 overflow-x-auto bg-white p-1.5 rounded-2xl border border-black/[0.08]">
          {[
            { id: 'geral', label: 'Resumo' },
            { id: 'rankings', label: 'Produtos e Marcas' },
            { id: 'estoque', label: 'Reais em Estoque' },
            { id: 'devedores', label: `Devedores (${devedores.qtdClientes})` },
            { id: 'taxas', label: 'Taxas de Cartão' },
            { id: 'extratos', label: 'Extratos de Caixa' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAbaAtiva(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                abaAtiva === tab.id
                  ? 'bg-[#1D1D1F] text-white'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {carregando ? (
          <div className="bg-white rounded-2xl border border-black/[0.08] py-16 text-center text-sm font-semibold text-[#6E6E73]">
            Carregando indicadores financeiros da loja...
          </div>
        ) : (
          <>
            {/* ABA 1: RESUMO (KPIS + BENTO DESTACADO + GRÁFICOS + MELHORES DIAS RECOLHÍVEL) */}
            {abaAtiva === 'geral' && (
              <div className="space-y-5">
                {/* 4 Indicadores Principais */}
                <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="bg-white rounded-2xl border border-black/[0.08] p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Faturamento Líquido</p>
                    <p className="text-2xl font-extrabold text-[#1D1D1F] mt-1.5 tabular-nums">
                      {formatBRL(resumo.faturamentoLiquido, ocultarValores)}
                    </p>
                    <p className="text-xs text-[#6E6E73] mt-1.5 tabular-nums">
                      {resumo.qtdVendas} venda(s) • Margem {resumo.margemBrutaPct}%
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl border border-black/[0.08] p-5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Descontos Concedidos</p>
                      <Tag size={14} className="text-amber-700" />
                    </div>
                    <p className="text-2xl font-extrabold text-amber-800 mt-1.5 tabular-nums">
                      {formatBRL(resumo.totalDescontos, ocultarValores)}
                    </p>
                    <p className="text-xs text-[#6E6E73] mt-1.5 tabular-nums">
                      {resumo.qtdVendasComDesconto} venda(s) ({resumo.descontoPctSobreBruto}% do bruto)
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl border border-black/[0.08] p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Ticket Médio</p>
                    <p className="text-2xl font-extrabold text-[#1D1D1F] mt-1.5 tabular-nums">
                      {formatBRL(resumo.ticketMedio, ocultarValores)}
                    </p>
                    <p className="text-xs text-[#6E6E73] mt-1.5 tabular-nums">
                      Lucro bruto: <strong className="text-emerald-700">{formatBRL(resumo.lucroBruto, ocultarValores)}</strong>
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl border border-black/[0.08] p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">A Receber (Fiado)</p>
                    <p className="text-2xl font-extrabold text-[#1D1D1F] mt-1.5 tabular-nums">
                      {formatBRL(devedores.totalAReceber, ocultarValores)}
                    </p>
                    <p className="text-xs text-[#6E6E73] mt-1.5 tabular-nums">
                      +30 dias: <strong className="text-rose-700">{formatBRL(devedores.totalVencido, ocultarValores)}</strong> • {devedores.qtdClientes} cliente(s)
                    </p>
                  </div>
                </section>

                {/* Card em destaque do Bento integrado ao Financeiro */}
                <section className="rounded-3xl border border-[#E6B800]/50 bg-[#1D1D1F] p-5 sm:p-6 text-white shadow-sm">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                    <div className="flex items-start gap-3.5">
                      <BentoAvatar size="lg" />
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">
                            Consultoria Financeira do Bento
                          </h2>
                          <BentoBadge dark>Pede para o Bento</BentoBadge>
                        </div>
                        <p className="text-xs sm:text-sm text-white/75 leading-relaxed max-w-2xl">
                          Pergunte sobre margens, impacto dos descontos, giro de produtos, fiado a receber ou saúde do caixa em{' '}
                          <strong className="text-white">{periodo.label}</strong> usando os números reais da loja.
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-1.5">
                          {[
                            'Resuma o desempenho financeiro do período',
                            'Quanto dei de desconto e qual o impacto no faturamento?',
                            'Quais produtos, setores e marcas mais venderam?',
                          ].map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              onClick={() => abrirBentoComPergunta(prompt)}
                              className="rounded-full border border-white/15 bg-white/8 hover:bg-white/15 px-3 py-1 text-[11px] font-semibold text-white/90 transition-colors cursor-pointer"
                            >
                              {prompt}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => abrirBentoComPergunta('')}
                      className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#FFD60A] hover:bg-[#f5ca00] border border-[#E6B800] px-5 py-3.5 text-xs sm:text-sm font-extrabold text-[#17140A] shadow-sm transition-colors cursor-pointer"
                    >
                      <BentoAvatar size="xs" className="ring-0 bg-[#17140A] text-[#FFD60A]" />
                      Pede para o Bento
                    </button>
                  </div>
                </section>

                {/* Gráficos Responsivos (Evolução, Pagamentos e Comparativo Bruto x Lucro) */}
                <FinanceiroCharts
                  serieDiaria={serieDiaria}
                  meiosPagamentoLista={meiosPagamentoLista}
                  resumo={resumo}
                  ocultarValores={ocultarValores}
                />

                {/* Seção Recolhível: Melhores Dias da Semana e Datas de Pico */}
                <section className="bg-white rounded-2xl border border-black/[0.08] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setMelhoresDiasAberto((prev) => !prev)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#FAFAFA] transition-colors cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-bold text-[#1D1D1F]">
                        Melhores dias da semana e datas de pico
                      </span>
                      {melhorDiaSemana && melhorDiaSemana.faturamento > 0 && (
                        <span className="rounded-full bg-[#FFF8D6] border border-[#F4D03F] px-2.5 py-0.5 text-[11px] font-bold text-[#7A5D00]">
                          Pico: {melhorDiaSemana.nome}
                        </span>
                      )}
                    </div>
                    <ChevronDown
                      size={18}
                      className={`text-[#6E6E73] transition-transform duration-200 ${melhoresDiasAberto ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {melhoresDiasAberto && (
                    <div className="border-t border-black/[0.06] p-5 grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-5">
                      <div className="space-y-3">
                        <p className="text-xs font-semibold text-[#6E6E73]">
                          Faturamento por dia da semana para orientar compras, promoções e escala
                        </p>
                        <div className="space-y-2.5">
                          {melhoresDiasSemana.map((dia) => {
                            const ehPico = melhorDiaSemana && dia.diaIndex === melhorDiaSemana.diaIndex && dia.faturamento > 0
                            return (
                              <div key={dia.nome} className="space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className={`font-semibold ${ehPico ? 'text-[#1D1D1F]' : 'text-[#6E6E73]'}`}>
                                    {dia.nome} <span className="text-[11px] text-[#86868B]">({dia.qtdVendas} vendas)</span>
                                  </span>
                                  <span className="font-bold text-[#1D1D1F] tabular-nums">
                                    {formatBRL(dia.faturamento, ocultarValores)}
                                  </span>
                                </div>
                                <div className="h-2 rounded-full bg-[#F5F5F7] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${ehPico ? 'bg-[#FFD60A]' : 'bg-[#1D1D1F]'}`}
                                    style={{ width: `${dia.percentualMax}%` }}
                                  />
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>

                      <div className="space-y-3">
                        <p className="text-xs font-semibold text-[#6E6E73]">
                          Datas de maior faturamento no período
                        </p>
                        {melhoresDatas.length === 0 ? (
                          <p className="text-xs text-[#86868B] py-6 text-center">Nenhuma venda registrada no período.</p>
                        ) : (
                          <div className="divide-y divide-black/[0.06]">
                            {melhoresDatas.slice(0, 6).map((d, idx) => (
                              <div key={d.keyIso} className="py-2 flex items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2.5">
                                  <span className="w-5 h-5 rounded-md bg-[#F5F5F7] font-bold text-[#6E6E73] flex items-center justify-center text-[11px]">
                                    {idx + 1}
                                  </span>
                                  <div>
                                    <p className="font-bold text-[#1D1D1F]">{d.dataLabel}</p>
                                    <p className="text-[11px] text-[#6E6E73]">{d.diaSemana} • {d.qtdVendas} venda(s)</p>
                                  </div>
                                </div>
                                <span className="font-extrabold text-[#1D1D1F] tabular-nums">
                                  {formatBRL(d.faturamento, ocultarValores)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </section>

                {/* Atalhos rápidos para abas detalhadas */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <button
                    type="button"
                    onClick={() => setAbaAtiva('rankings')}
                    className="bg-white rounded-2xl border border-black/[0.08] p-5 text-left hover:border-black/25 transition-colors space-y-2 cursor-pointer"
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Top Produto do Período</p>
                    <p className="text-sm font-bold text-[#1D1D1F] truncate">
                      {metrics.rankingProdutos[0]?.nome || 'Sem vendas no período'}
                    </p>
                    <p className="text-xs text-[#6E6E73] tabular-nums">
                      {metrics.rankingProdutos[0]
                        ? `${metrics.rankingProdutos[0].quantidade} un. • ${formatBRL(metrics.rankingProdutos[0].faturamento, ocultarValores)}`
                        : 'Clique para ver produtos, setores e marcas'}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAbaAtiva('estoque')}
                    className="bg-white rounded-2xl border border-black/[0.08] p-5 text-left hover:border-black/25 transition-colors space-y-2 cursor-pointer"
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Capital em Estoque (Venda)</p>
                    <p className="text-lg font-extrabold text-[#1D1D1F] tabular-nums">
                      {formatBRL(estoque.valorVenda, ocultarValores)}
                    </p>
                    <p className="text-xs text-[#6E6E73] tabular-nums">
                      Custo: {formatBRL(estoque.valorCusto, ocultarValores)} • {estoque.unidadesAtivas} un. ativas
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAbaAtiva('taxas')}
                    className="bg-white rounded-2xl border border-black/[0.08] p-5 text-left hover:border-black/25 transition-colors space-y-2 cursor-pointer"
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Líquido Estimado em Cartão</p>
                    <p className="text-lg font-extrabold text-[#1D1D1F] tabular-nums">
                      {formatBRL(impactoCartaoPeriodo.liquidoTotal, ocultarValores)}
                    </p>
                    <p className="text-xs text-[#6E6E73] tabular-nums">
                      Taxas est.: - {formatBRL(impactoCartaoPeriodo.totalTaxas, ocultarValores)} sobre {formatBRL(impactoCartaoPeriodo.totalBruto, ocultarValores)}
                    </p>
                  </button>
                </div>
              </div>
            )}

            {/* ABA 2: PRODUTOS MAIS VENDIDOS POR SETOR E POR MARCA */}
            {abaAtiva === 'rankings' && (
              <section className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="inline-flex p-1 rounded-xl bg-[#F5F5F7] self-start">
                    {[
                      { id: 'produtos', label: 'Produtos' },
                      { id: 'setores', label: 'Por Setor' },
                      { id: 'marcas', label: 'Por Marca' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRankingTipo(opt.id)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          rankingTipo === opt.id ? 'bg-white text-[#1D1D1F] shadow-2xs' : 'text-[#6E6E73]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6E6E73]" />
                      <input
                        type="text"
                        value={rankingBusca}
                        onChange={(e) => setRankingBusca(e.target.value)}
                        placeholder="Filtrar ranking..."
                        className="pl-8 pr-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-medium outline-none focus:bg-white focus:border-[#1D1D1F]"
                      />
                    </div>
                    {rankingTipo !== 'setores' && (
                      <select
                        value={rankingSetorFiltro}
                        onChange={(e) => setRankingSetorFiltro(e.target.value)}
                        className="rounded-xl bg-[#F5F5F7] border border-black/[0.08] px-3 py-2 text-xs font-semibold text-[#1D1D1F] outline-none"
                      >
                        <option value="todos">Todos os setores</option>
                        {setores.map((s) => (
                          <option key={s.id} value={s.nome}>{s.nome}</option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                {rankingsFiltrados.length === 0 ? (
                  <p className="text-center text-xs text-[#86868B] py-12">
                    Nenhum item encontrado para o período ou filtro selecionado.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-black/[0.08] text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                          <th className="py-2.5 pr-3">#</th>
                          <th className="py-2.5 pr-3">Nome</th>
                          {rankingTipo !== 'setores' && <th className="py-2.5 pr-3">Setor</th>}
                          {rankingTipo === 'produtos' && <th className="py-2.5 pr-3">Marca</th>}
                          <th className="py-2.5 pr-3 text-right">Unidades</th>
                          <th className="py-2.5 pr-3 text-right">Faturamento</th>
                          <th className="py-2.5 text-right">Participação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.05] text-xs">
                        {rankingsFiltrados.slice(0, 50).map((item, idx) => (
                          <tr key={`${item.nome}-${idx}`} className="hover:bg-[#FAFAFA]">
                            <td className="py-3 pr-3 font-bold text-[#86868B]">{idx + 1}</td>
                            <td className="py-3 pr-3 font-bold text-[#1D1D1F]">{item.nome}</td>
                            {rankingTipo !== 'setores' && (
                              <td className="py-3 pr-3 text-[#6E6E73]">{item.setorNome}</td>
                            )}
                            {rankingTipo === 'produtos' && (
                              <td className="py-3 pr-3 text-[#6E6E73]">{item.marcaNome}</td>
                            )}
                            <td className="py-3 pr-3 text-right font-semibold tabular-nums">{item.quantidade} un.</td>
                            <td className="py-3 pr-3 text-right font-bold text-[#1D1D1F] tabular-nums">
                              {formatBRL(item.faturamento, ocultarValores)}
                            </td>
                            <td className="py-3 text-right font-semibold text-[#6E6E73] tabular-nums">
                              {item.sharePct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* ABA 3: REAIS EM ESTOQUE DETALHADO */}
            {abaAtiva === 'estoque' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="bg-white rounded-2xl border border-black/[0.08] p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Valor a Preço de Venda</p>
                    <p className="text-2xl font-extrabold text-[#1D1D1F] mt-1.5 tabular-nums">
                      {formatBRL(estoque.valorVenda, ocultarValores)}
                    </p>
                    <p className="text-xs text-[#6E6E73] mt-1">Potencial bruto do inventário ativo</p>
                  </div>
                  <div className="bg-white rounded-2xl border border-black/[0.08] p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Valor a Preço de Custo</p>
                    <p className="text-2xl font-extrabold text-[#1D1D1F] mt-1.5 tabular-nums">
                      {formatBRL(estoque.valorCusto, ocultarValores)}
                    </p>
                    <p className="text-xs text-[#6E6E73] mt-1">Capital imobilizado informado nos lotes</p>
                  </div>
                  <div className="bg-[#1D1D1F] text-white rounded-2xl p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-white/65">Margem Potencial</p>
                    <p className="text-2xl font-extrabold text-[#FFD60A] mt-1.5 tabular-nums">
                      {formatBRL(estoque.lucroPotencial, ocultarValores)}
                    </p>
                    <p className="text-xs text-white/70 mt-1 tabular-nums">{estoque.margemPct}% sobre valor de venda</p>
                  </div>
                  <div className="bg-white rounded-2xl border border-black/[0.08] p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Itens Ativos</p>
                    <p className="text-2xl font-extrabold text-[#1D1D1F] mt-1.5 tabular-nums">
                      {estoque.unidadesAtivas} un.
                    </p>
                    <p className="text-xs text-[#6E6E73] mt-1">
                      {estoque.produtosComEstoque} produto(s) com saldo ativo
                    </p>
                  </div>
                </div>

                {estoque.produtosSemCusto > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
                    <AlertTriangle size={15} className="text-amber-700 shrink-0" />
                    <span>
                      {estoque.produtosSemCusto} produto(s) com estoque possuem lotes com custo R$ 0,00; preencha o custo para maior precisão da margem.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <section className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-3">
                    <h3 className="text-sm font-bold text-[#1D1D1F]">Distribuição por Setor</h3>
                    <div className="divide-y divide-black/[0.06] max-h-80 overflow-y-auto">
                      {estoque.porSetor.map((s) => (
                        <div key={s.nome} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-bold text-[#1D1D1F]">{s.nome}</p>
                            <p className="text-[11px] text-[#6E6E73]">{s.unidades} un.</p>
                          </div>
                          <div className="text-right tabular-nums">
                            <p className="font-bold text-[#1D1D1F]">{formatBRL(s.valorVenda, ocultarValores)}</p>
                            <p className="text-[11px] text-[#6E6E73]">Custo: {formatBRL(s.valorCusto, ocultarValores)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-3">
                    <h3 className="text-sm font-bold text-[#1D1D1F]">Distribuição por Marca</h3>
                    <div className="divide-y divide-black/[0.06] max-h-80 overflow-y-auto">
                      {estoque.porMarca.slice(0, 15).map((m) => (
                        <div key={m.nome} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-bold text-[#1D1D1F]">{m.nome}</p>
                            <p className="text-[11px] text-[#6E6E73]">{m.setorNome} • {m.unidades} un.</p>
                          </div>
                          <div className="text-right tabular-nums">
                            <p className="font-bold text-[#1D1D1F]">{formatBRL(m.valorVenda, ocultarValores)}</p>
                            <p className="text-[11px] text-[#6E6E73]">Custo: {formatBRL(m.valorCusto, ocultarValores)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </div>
            )}

            {/* ABA 4: DEVEDORES (FICHAS / FIADO) */}
            {abaAtiva === 'devedores' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="bg-white rounded-2xl border border-black/[0.08] p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Total a Receber</p>
                    <p className="text-2xl font-extrabold text-[#1D1D1F] mt-1 tabular-nums">
                      {formatBRL(devedores.totalAReceber, ocultarValores)}
                    </p>
                  </div>
                  <div className="bg-white rounded-2xl border border-rose-200 p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Vencido (+30 dias)</p>
                    <p className="text-2xl font-extrabold text-rose-700 mt-1 tabular-nums">
                      {formatBRL(devedores.totalVencido, ocultarValores)}
                    </p>
                  </div>
                  <div className="bg-white rounded-2xl border border-black/[0.08] p-5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">Recente (até 30 dias)</p>
                    <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                      {formatBRL(devedores.totalAVencer, ocultarValores)}
                    </p>
                  </div>
                </div>

                <section className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h2 className="text-sm font-bold text-[#1D1D1F]">Clientes com Saldo Pendente</h2>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1 sm:w-64">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6E6E73]" />
                        <input
                          type="text"
                          value={buscaDevedor}
                          onChange={(e) => setBuscaDevedor(e.target.value)}
                          placeholder="Buscar cliente ou telefone..."
                          className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-medium outline-none focus:bg-white focus:border-[#1D1D1F]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('/fiado')}
                        className="px-3.5 py-2 rounded-xl bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.08] text-xs font-semibold text-[#1D1D1F] shrink-0"
                      >
                        Abrir Fichas Completas
                      </button>
                    </div>
                  </div>

                  {devedoresFiltrados.length === 0 ? (
                    <p className="text-center text-xs text-[#86868B] py-10">
                      Nenhum cliente com saldo pendente encontrado.
                    </p>
                  ) : (
                    <div className="divide-y divide-black/[0.06]">
                      {devedoresFiltrados.map((dev) => (
                        <div
                          key={dev.clienteId}
                          className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-bold text-[#1D1D1F]">{dev.nome}</p>
                              {dev.valorVencido > 0 ? (
                                <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                  +30 dias: {formatBRL(dev.valorVencido, ocultarValores)}
                                </span>
                              ) : (
                                <span className="rounded-md bg-[#F5F5F7] border border-black/[0.08] px-2 py-0.5 text-[10px] font-semibold text-[#6E6E73]">
                                  Dentro de 30 dias
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#6E6E73]">
                              {dev.contasAbertas} lançamento(s) • Desde{' '}
                              {dev.contaMaisAntiga ? new Date(dev.contaMaisAntiga).toLocaleDateString('pt-BR') : '—'}
                              {dev.telefone ? ` • ${dev.telefone}` : ''}
                            </p>
                          </div>

                          <div className="flex items-center gap-3 self-end sm:self-center">
                            <span className="text-base font-extrabold text-[#1D1D1F] tabular-nums">
                              {formatBRL(dev.saldoDevido, ocultarValores)}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setDevedorPagamentoModal(dev)
                                setPagamentoFiadoForm({
                                  valor: dev.saldoDevido.toFixed(2),
                                  metodo: 'pix',
                                  observacao: '',
                                })
                              }}
                              className="px-3 py-2 rounded-xl bg-[#1D1D1F] hover:bg-black text-white text-xs font-semibold transition-colors"
                            >
                              Registrar Pagamento
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* ABA 5: SIMULADOR DE TAXAS DE CARTÃO */}
            {abaAtiva === 'taxas' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <section className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#F5F5F7] flex items-center justify-center text-[#1D1D1F]">
                      <Percent size={17} />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-[#1D1D1F]">Suas Taxas da Maquininha</h2>
                      <p className="text-xs text-[#6E6E73]">Salvas automaticamente neste navegador</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#1D1D1F] mb-1">Débito (%)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={taxasForm.debito}
                        onChange={(e) => atualizarTaxa('debito', e.target.value)}
                        className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.1] px-3 py-2.5 text-sm font-bold outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1D1D1F] mb-1">Crédito à vista (%)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={taxasForm.creditoVista}
                        onChange={(e) => atualizarTaxa('creditoVista', e.target.value)}
                        className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.1] px-3 py-2.5 text-sm font-bold outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1D1D1F] mb-1">Crédito parcelado (%)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={taxasForm.creditoParcelado}
                        onChange={(e) => atualizarTaxa('creditoParcelado', e.target.value)}
                        className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.1] px-3 py-2.5 text-sm font-bold outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1D1D1F] mb-1">% Crédito parcelado</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="100"
                        value={taxasForm.pctParcelado}
                        onChange={(e) => atualizarTaxa('pctParcelado', e.target.value)}
                        className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.1] px-3 py-2.5 text-sm font-bold outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#F5F5F7] border border-black/[0.06] p-4 space-y-2 text-xs">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                      Impacto sobre o Faturamento Real ({periodo.label})
                    </p>
                    <div className="flex justify-between">
                      <span>Vendas brutas em Cartão (Débito + Crédito)</span>
                      <strong className="tabular-nums">{formatBRL(impactoCartaoPeriodo.totalBruto, ocultarValores)}</strong>
                    </div>
                    <div className="flex justify-between text-rose-700">
                      <span>Taxas estimadas descontadas</span>
                      <strong className="tabular-nums">- {formatBRL(impactoCartaoPeriodo.totalTaxas, ocultarValores)}</strong>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-black/[0.08] text-sm font-extrabold text-emerald-700">
                      <span>Líquido real estimado</span>
                      <span className="tabular-nums">{formatBRL(impactoCartaoPeriodo.liquidoTotal, ocultarValores)}</span>
                    </div>
                  </div>
                </section>

                <section className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#F5F5F7] flex items-center justify-center text-[#1D1D1F]">
                      <CreditCard size={17} />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-[#1D1D1F]">Simulador de Valor Avulso</h2>
                      <p className="text-xs text-[#6E6E73]">Compare quanto cai na conta antes de cobrar no balcão</p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#1D1D1F] mb-1">Valor da venda (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={valorSimulacao}
                      onChange={(e) => setValorSimulacao(e.target.value)}
                      className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.1] px-3.5 py-3 text-lg font-extrabold outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                    />
                  </div>

                  <div className="space-y-2.5">
                    {[
                      { titulo: 'Cartão de Débito', info: simulacaoAvulsa.debito },
                      { titulo: 'Crédito à vista', info: simulacaoAvulsa.creditoVista },
                      { titulo: 'Crédito parcelado', info: simulacaoAvulsa.creditoParcelado },
                    ].map((linha) => (
                      <div
                        key={linha.titulo}
                        className="rounded-xl border border-black/[0.08] p-3.5 flex items-center justify-between gap-2"
                      >
                        <div>
                          <p className="text-xs font-bold text-[#1D1D1F]">{linha.titulo}</p>
                          <p className="text-[11px] text-[#6E6E73] tabular-nums">
                            Taxa {linha.info.taxaPct.toFixed(2)}% (- {formatBRL(linha.info.taxaValor, ocultarValores)})
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] uppercase font-bold text-[#6E6E73]">Líquido</p>
                          <p className="text-base font-extrabold text-emerald-700 tabular-nums">
                            {formatBRL(linha.info.liquido, ocultarValores)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* ABA 6: EXTRATOS COMPLETOS DE CAIXA */}
            {abaAtiva === 'extratos' && (
              <section className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6E6E73]" />
                    <input
                      type="text"
                      value={filtroOperador}
                      onChange={(e) => setFiltroOperador(e.target.value)}
                      placeholder="Filtrar por operador..."
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-medium outline-none focus:bg-white focus:border-[#1D1D1F]"
                    />
                  </div>
                  <select
                    value={filtroStatusCaixa}
                    onChange={(e) => setFiltroStatusCaixa(e.target.value)}
                    className="rounded-xl bg-[#F5F5F7] border border-black/[0.08] px-3 py-2.5 text-xs font-semibold text-[#1D1D1F] outline-none"
                  >
                    <option value="todos">Todos os status</option>
                    <option value="aberto">Somente abertos</option>
                    <option value="fechado">Somente fechados</option>
                  </select>
                  <div className="relative">
                    <Filter size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6E6E73]" />
                    <input
                      type="date"
                      value={filtroDataCaixa}
                      onChange={(e) => setFiltroDataCaixa(e.target.value)}
                      className="pl-8 pr-3 py-2.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-semibold outline-none focus:bg-white focus:border-[#1D1D1F]"
                    />
                  </div>
                  {(filtroOperador || filtroStatusCaixa !== 'todos' || filtroDataCaixa) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFiltroOperador('')
                        setFiltroStatusCaixa('todos')
                        setFiltroDataCaixa('')
                      }}
                      className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100"
                    >
                      Limpar
                    </button>
                  )}
                </div>

                {sessoesFiltradas.length === 0 ? (
                  <p className="text-center text-xs text-[#86868B] py-12">
                    Nenhuma sessão de caixa encontrada com esses filtros.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {sessoesFiltradas.map((caixa) => {
                      const aberto = caixa.status === 'aberto'
                      return (
                        <button
                          key={caixa.id}
                          type="button"
                          onClick={() => void abrirDetalhesCaixa(caixa)}
                          className="rounded-2xl border border-black/[0.08] bg-[#FAFAFA] hover:bg-white hover:border-black/25 p-4 text-left transition-colors space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-sm text-[#1D1D1F] truncate">{caixa.operador}</span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                aberto
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-white text-[#6E6E73] border border-black/[0.08]'
                              }`}
                            >
                              {aberto ? <Unlock size={10} /> : <Lock size={10} />}
                              {aberto ? 'Aberto' : 'Fechado'}
                            </span>
                          </div>

                          <div className="space-y-1 text-xs text-[#6E6E73]">
                            <div className="flex justify-between">
                              <span>Abertura</span>
                              <span className="font-medium text-[#1D1D1F]">
                                {new Date(caixa.aberto_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span>Fechamento</span>
                              <span className="font-medium text-[#1D1D1F]">
                                {caixa.fechado_em
                                  ? new Date(caixa.fechado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
                                  : 'Em operação'}
                              </span>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-black/[0.06] flex items-center justify-between text-xs font-bold text-[#1D1D1F]">
                            <span className="inline-flex items-center gap-1.5">
                              <Wallet size={14} className="text-[#6E6E73]" /> Ver extrato completo
                            </span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>

      {/* DRAWER DO ASSISTENTE FINANCEIRO BENTO */}
      <BentoFinanceiroDrawer
        aberto={bentoAberto}
        onFechar={() => {
          setBentoAberto(false)
          setBentoPromptInicial('')
        }}
        periodoInicio={periodo.inicioIso}
        periodoFim={periodo.fimIso}
        periodoLabel={periodo.label}
        taxasCartao={taxasNumericas}
        promptInicial={bentoPromptInicial}
        onPromptConsumido={() => setBentoPromptInicial('')}
      />

      {/* MODAL DE PAGAMENTO RÁPIDO DO DEVEDOR */}
      {devedorPagamentoModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
          <form
            onSubmit={registrarPagamentoDevedor}
            className="bg-white rounded-2xl border border-black/[0.1] shadow-2xl w-full max-w-md overflow-hidden"
          >
            <header className="px-5 py-4 border-b border-black/[0.08] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#1D1D1F]">Registrar Pagamento</h3>
                <p className="text-xs text-[#6E6E73]">
                  {devedorPagamentoModal.nome} • Saldo: {formatBRL(devedorPagamentoModal.saldoDevido, ocultarValores)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDevedorPagamentoModal(null)}
                className="p-1.5 text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                <X size={18} />
              </button>
            </header>

            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#1D1D1F] mb-1">Valor recebido (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={devedorPagamentoModal.saldoDevido}
                  required
                  value={pagamentoFiadoForm.valor}
                  onChange={(e) => setPagamentoFiadoForm((p) => ({ ...p, valor: e.target.value }))}
                  className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.1] px-3.5 py-2.5 text-base font-bold outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1D1F] mb-1">Forma de pagamento</label>
                <select
                  value={pagamentoFiadoForm.metodo}
                  onChange={(e) => setPagamentoFiadoForm((p) => ({ ...p, metodo: e.target.value }))}
                  className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.1] px-3 py-2.5 text-xs font-semibold outline-none focus:bg-white focus:border-[#1D1D1F]"
                >
                  <option value="pix">Pix</option>
                  <option value="dinheiro">Dinheiro</option>
                  <option value="credito">Cartão de Crédito</option>
                  <option value="debito">Cartão de Débito</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1D1F] mb-1">Observação (opcional)</label>
                <input
                  type="text"
                  value={pagamentoFiadoForm.observacao}
                  onChange={(e) => setPagamentoFiadoForm((p) => ({ ...p, observacao: e.target.value }))}
                  placeholder="Ex.: Abatimento no balcão"
                  className="w-full rounded-xl bg-[#F5F5F7] border border-black/[0.1] px-3.5 py-2.5 text-xs outline-none focus:bg-white focus:border-[#1D1D1F]"
                />
              </div>
            </div>

            <footer className="px-5 py-3.5 bg-[#FAFAFA] border-t border-black/[0.08] flex justify-end gap-2">
              <button
                type="button"
                disabled={salvandoPagamentoFiado}
                onClick={() => setDevedorPagamentoModal(null)}
                className="px-4 py-2 rounded-xl border border-black/[0.1] bg-white text-xs font-semibold text-[#6E6E73]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvandoPagamentoFiado}
                className="px-5 py-2 rounded-xl bg-[#1D1D1F] hover:bg-black text-white text-xs font-bold disabled:opacity-50"
              >
                {salvandoPagamentoFiado ? 'Registrando...' : 'Confirmar Pagamento'}
              </button>
            </footer>
          </form>
        </div>
      )}

      {/* MODAL GLOBAL: RAIO-X / EXTRATO COMPLETO DO CAIXA */}
      {caixaSelecionado && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
          <div
            onClick={() => setCaixaSelecionado(null)}
            className="absolute inset-0 bg-black/55 backdrop-blur-xs"
          />

          <div className="relative bg-white w-full max-w-2xl max-h-[90vh] rounded-2xl border border-black/[0.1] shadow-2xl overflow-hidden flex flex-col">
            <header className="bg-[#FAFAFA] border-b border-black/[0.08] px-6 py-4 flex justify-between items-center">
              <div>
                <h2 className="text-lg font-bold text-[#1D1D1F]">Extrato Completo do Caixa</h2>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  Operador: <strong className="text-[#1D1D1F]">{caixaSelecionado.operador}</strong> • Abertura{' '}
                  {new Date(caixaSelecionado.aberto_em).toLocaleString('pt-BR')}
                  {caixaSelecionado.fechado_em
                    ? ` • Fechamento ${new Date(caixaSelecionado.fechado_em).toLocaleString('pt-BR')}`
                    : ' • Sessão em aberto'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCaixaSelecionado(null)}
                className="p-2 rounded-xl border border-black/[0.08] bg-white text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                <X size={18} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-6 bg-[#F5F5F7] space-y-5">
              {carregandoDetalhes ? (
                <div className="py-16 text-center text-xs font-semibold text-[#6E6E73]">
                  Carregando movimentações do caixa...
                </div>
              ) : detalhesCaixa && (
                <>
                  <div className="bg-[#1D1D1F] rounded-2xl p-6 text-white space-y-5">
                    <div className="flex items-center gap-2 text-white/60 text-[11px] font-bold uppercase tracking-wider">
                      <TrendingUp size={15} /> Resumo Financeiro da Sessão
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <div>
                        <p className="text-white/60 text-[10px] font-bold uppercase">Entradas Líq.</p>
                        <p className="font-extrabold text-lg tabular-nums mt-0.5">
                          {formatBRL(detalhesCaixa.resumo.faturamentoTotal, ocultarValores)}
                        </p>
                      </div>
                      <div>
                        <p className="text-white/60 text-[10px] font-bold uppercase">Custos</p>
                        <p className="font-extrabold text-lg text-rose-300 tabular-nums mt-0.5">
                          - {formatBRL(detalhesCaixa.resumo.custoTotal, ocultarValores)}
                        </p>
                      </div>
                      <div>
                        <p className="text-white/60 text-[10px] font-bold uppercase">Descontos</p>
                        <p className="font-extrabold text-lg text-[#FFD60A] tabular-nums mt-0.5">
                          - {formatBRL(detalhesCaixa.resumo.totalDescontos, ocultarValores)}
                        </p>
                      </div>
                      <div>
                        <p className="text-white/60 text-[10px] font-bold uppercase">Lucro Bruto</p>
                        <p className="font-extrabold text-lg text-emerald-400 tabular-nums mt-0.5">
                          {formatBRL(detalhesCaixa.resumo.lucroBruto, ocultarValores)}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-4 border-t border-white/10 text-center">
                      <div className="bg-white/8 rounded-xl p-2.5">
                        <p className="text-[10px] text-white/60 font-bold uppercase">Dinheiro</p>
                        <p className="font-bold text-xs tabular-nums mt-1">
                          {formatBRL(detalhesCaixa.resumo.totalDinheiro, ocultarValores)}
                        </p>
                      </div>
                      <div className="bg-white/8 rounded-xl p-2.5">
                        <p className="text-[10px] text-white/60 font-bold uppercase">Pix</p>
                        <p className="font-bold text-xs tabular-nums mt-1">
                          {formatBRL(detalhesCaixa.resumo.totalPix, ocultarValores)}
                        </p>
                      </div>
                      <div className="bg-white/8 rounded-xl p-2.5">
                        <p className="text-[10px] text-white/60 font-bold uppercase">Crédito</p>
                        <p className="font-bold text-xs tabular-nums mt-1">
                          {formatBRL(detalhesCaixa.resumo.totalCredito, ocultarValores)}
                        </p>
                      </div>
                      <div className="bg-white/8 rounded-xl p-2.5">
                        <p className="text-[10px] text-white/60 font-bold uppercase">Débito</p>
                        <p className="font-bold text-xs tabular-nums mt-1">
                          {formatBRL(detalhesCaixa.resumo.totalDebito, ocultarValores)}
                        </p>
                      </div>
                      <div className="bg-amber-500/20 border border-amber-400/30 rounded-xl p-2.5">
                        <p className="text-[10px] text-amber-200 font-bold uppercase">Fiado</p>
                        <p className="font-bold text-xs text-amber-300 tabular-nums mt-1">
                          {formatBRL(detalhesCaixa.resumo.totalFiado, ocultarValores)}
                        </p>
                      </div>
                    </div>

                    {detalhesCaixa.resumo.totalTrocos > 0 && (
                      <p className="text-[11px] text-white/65 tabular-nums">
                        Troco total devolvido em espécie nesta sessão: {formatBRL(detalhesCaixa.resumo.totalTrocos, ocultarValores)}
                      </p>
                    )}
                  </div>

                  <div className="bg-white rounded-2xl p-5 border border-black/[0.08] space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-[#1D1D1F] flex items-center gap-2">
                        <Receipt size={16} className="text-[#6E6E73]" />
                        Vendas da Sessão ({detalhesCaixa.resumo.qtdVendas})
                      </h3>
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#6E6E73]">
                        <DollarSign size={12} /> Valores líquidos de desconto
                      </span>
                    </div>

                    {detalhesCaixa.vendas.length === 0 ? (
                      <p className="text-center text-xs text-[#86868B] py-6">Nenhuma venda registrada nesta sessão.</p>
                    ) : (
                      <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                        {detalhesCaixa.vendas.map((venda) => (
                          <div key={venda.id} className="rounded-xl bg-[#F5F5F7] border border-black/[0.06] p-3.5 space-y-2">
                            <div className="flex justify-between items-center text-xs">
                              <span className="font-semibold text-[#6E6E73]">
                                {new Date(venda.criado_em).toLocaleTimeString('pt-BR')} • {venda.metodo_pagamento}
                              </span>
                              <span className="font-extrabold text-[#1D1D1F] tabular-nums">
                                {formatBRL(venda.total, ocultarValores)}
                              </span>
                            </div>
                            {Number(venda.desconto || 0) > 0 && (
                              <p className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                                Desconto aplicado: - {formatBRL(venda.desconto, ocultarValores)}
                              </p>
                            )}
                            {String(venda.metodo_pagamento || '').toLowerCase().includes('ficha') && (
                              venda.ficha_vinculada ? (
                                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200">
                                  <span className="inline-flex items-center gap-1 shrink-0">
                                    <CheckCircle2 size={12} /> Ficha vinculada
                                  </span>
                                  <span className="font-semibold truncate">
                                    {venda.ficha_cliente_nome || 'Vinculada'}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-amber-800 bg-amber-50 px-2.5 py-1.5 rounded-lg border border-amber-200">
                                  <span className="inline-flex items-center gap-1">
                                    <NotepadText size={12} /> Ficha / Venda a Prazo
                                  </span>
                                  <span className="uppercase tracking-wider">Pendente de vínculo</span>
                                </div>
                              )
                            )}
                            <div className="border-t border-black/[0.06] pt-2 space-y-1">
                              {(venda.vendas_itens || []).map((item) => (
                                <div key={item.id} className="flex justify-between text-xs text-[#6E6E73]">
                                  <span className="flex items-center gap-1.5 truncate">
                                    <ShoppingBag size={12} className="shrink-0" />
                                    {item.quantidade}x {item.nome}
                                  </span>
                                  <span className="tabular-nums shrink-0">
                                    Custo: {formatBRL(item.preco_custo, ocultarValores)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-white border border-black/[0.06] p-3.5 text-[11px] text-[#6E6E73] flex items-center gap-2">
                    <NotepadText size={14} className="shrink-0" />
                    <span>Este extrato consolida abertura, entradas por meio de pagamento, trocos, descontos e fechamento da sessão.</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
