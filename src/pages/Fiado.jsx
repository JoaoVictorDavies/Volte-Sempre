import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { dispararAlertaDiarioUnico, dispararNotificacao } from '../services/notificacoes'
import { useAuth } from '../context/useAuth'
import { callIdempotentRpc } from '../services/idempotentRpc'
import { authorizedFetch } from '../services/apiAuth'
import {
  MIN_COBRANCA_LINK_VALOR,
  buildWhatsappChargeUrl,
  calculateLinkPricing,
  formatBRL,
} from '../../lib/cobrancaLinkEngine'
import {
  UserPlus, Search, DollarSign, PlusCircle, CreditCard,
  ArrowLeft, Calendar, CheckCircle2, History, X, User, Edit3, Trash2, ShoppingBag, AlertCircle,
  Check, Copy, ExternalLink, Link2, Loader2, MessageCircle, RefreshCw, ShieldCheck
} from 'lucide-react'

function getValorFicha(venda) {
  const pagamentos = Array.isArray(venda.pagamentos) ? venda.pagamentos : []
  if (pagamentos.length > 0) {
    return pagamentos.reduce((total, pagamento) => (
      pagamento.method === 'ficha' ? total + Number(pagamento.amount) : total
    ), 0)
  }
  return venda.metodo_pagamento?.trim().toLowerCase() === 'ficha' ? Number(venda.total) : 0
}

export default function Fiado() {
  const navigate = useNavigate()
  const { user, profile } = useAuth()

  // Estados dos Dados
  const [clientes, setClientes] = useState([])
  const [clienteSelecionado, setClienteSelecionado] = useState(null)
  const [extratoContas, setExtratoContas] = useState([])
  const [extratoPagamentos, setExtratoPagamentos] = useState([])
  const [busca, setBusca] = useState('')
  const [carregando, setCarregando] = useState(true)

  // Modais
  const [modalCliente, setModalCliente] = useState({ aberto: false, modo: 'novo', dados: {} })
  const [modalNovoDebito, setModalNovoDebito] = useState(false)
  const [modalPagamento, setModalPagamento] = useState(false)
  const [modalVincularVenda, setModalVincularVenda] = useState(false)

  // Cobrança por Link (WhatsApp)
  const [cobrancaLinkAtiva, setCobrancaLinkAtiva] = useState(false)
  const [splitPercentualLink, setSplitPercentualLink] = useState(5)
  const [modalLinkAtivacao, setModalLinkAtivacao] = useState(false)
  const [modalCobrancaLink, setModalCobrancaLink] = useState(false)
  const [linkValor, setLinkValor] = useState('')
  const [linkRepassarTaxa, setLinkRepassarTaxa] = useState(() => {
    try {
      return localStorage.getItem('volte_fiado_repassar_taxa_link') === '1'
    } catch {
      return false
    }
  })
  const [linkDescricao, setLinkDescricao] = useState('')
  const [gerandoLink, setGerandoLink] = useState(false)
  const [erroLink, setErroLink] = useState('')
  const [linkGerado, setLinkGerado] = useState(null)
  const [linkCopiado, setLinkCopiado] = useState(false)
  const [verificandoLink, setVerificandoLink] = useState(false)

  // Vendas do PDV
  const [vendasPdv, setVendasPdv] = useState([])
  const [carregandoVendas, setCarregandoVendas] = useState(false)

  // Formulários
  const [novoDebito, setNovoDebito] = useState({ valor_total: '', descricao: '', valor_pago_inicial: '' })
  const [novoPagamento, setNovoPagamento] = useState({ valor: '', metodo_pagamento: 'pix', observacao: '' })

  // ==========================================
  // 1. CARREGAR CLIENTES E SOMA DOS SALDOS
  // ==========================================
  const buscarClientes = useCallback(async () => {
    const { data: listaClientes, error: erroClientes } = await supabase
      .from('clientes')
      .select('*')
      .eq('loja_id', profile.loja_id)
      .order('nome')
    if (erroClientes) throw erroClientes

    const { data: contas, error: erroContas } = await supabase
      .from('fiado_contas')
      .select('*')
      .eq('loja_id', profile.loja_id)
      .eq('status', 'aberta')
    if (erroContas) throw erroContas

    const limiteAtraso = Date.now() - (30 * 86400000)
    const contasEmAtraso = (contas || []).filter(
      (conta) => (Number(conta.valor_total) - Number(conta.valor_pago)) > 0
        && conta.criado_em
        && new Date(conta.criado_em).getTime() <= limiteAtraso,
    )
    if (contasEmAtraso.length > 0) {
      void dispararAlertaDiarioUnico('fiado_atrasadas', {
        modulo: 'fiado',
        categoria: 'fiado',
        tone: 'alerta',
        subtitulo: 'Fichas em atraso',
        titulo: 'Fichas em acompanhamento',
        mensagem: `${contasEmAtraso.length} ficha(s) a prazo estão em aberto há mais de 30 dias.`,
        url: '/fiado',
      })
    }

    return (listaClientes || []).map((cliente) => {
      const contasDoCliente = (contas || []).filter(conta => conta.cliente_id === cliente.id)
      const saldoDevido = contasDoCliente.reduce(
        (total, conta) => total + (Number(conta.valor_total) - Number(conta.valor_pago)),
        0
      )
      return { ...cliente, saldoDevido }
    })
  }, [profile])

  const carregarClientes = useCallback(async () => {
    setCarregando(true)
    try {
      const clientesCarregados = await buscarClientes()
      setClientes(clientesCarregados)
      setClienteSelecionado((atual) => (
        atual ? clientesCarregados.find(cliente => cliente.id === atual.id) || atual : atual
      ))
    } catch (error) {
      console.error('Erro ao carregar clientes:', error)
      alert('Erro ao carregar clientes: ' + error.message)
    } finally {
      setCarregando(false)
    }
  }, [buscarClientes])

  // ==========================================
  // 2. CARREGAR EXTRATO DA FICHA
  // ==========================================
  const buscarFichaCliente = useCallback(async (clienteId) => {
    const [resContas, resPagamentos] = await Promise.all([
      supabase.from('fiado_contas').select('*').eq('loja_id', profile.loja_id).eq('cliente_id', clienteId).order('criado_em', { ascending: false }),
      supabase.from('fiado_pagamentos').select('*').eq('loja_id', profile.loja_id).eq('cliente_id', clienteId).order('criado_em', { ascending: false })
    ])
    if (resContas.error) throw resContas.error
    if (resPagamentos.error) throw resPagamentos.error
    return {
      contas: resContas.data || [],
      pagamentos: resPagamentos.data || [],
    }
  }, [profile])

  const carregarFichaCliente = useCallback(async (clienteId) => {
    try {
      const ficha = await buscarFichaCliente(clienteId)
      setExtratoContas(ficha.contas)
      setExtratoPagamentos(ficha.pagamentos)
    } catch (error) {
      console.error('Erro ao carregar ficha do cliente:', error)
      alert('Erro ao carregar ficha: ' + error.message)
    }
  }, [buscarFichaCliente])

  useEffect(() => {
    let active = true
    buscarClientes()
      .then((clientesCarregados) => {
        if (!active) return
        setClientes(clientesCarregados)
        setClienteSelecionado((atual) => (
          atual ? clientesCarregados.find(cliente => cliente.id === atual.id) || atual : atual
        ))
      })
      .catch((error) => {
        console.error('Erro ao carregar clientes:', error)
      })
      .finally(() => {
        if (active) setCarregando(false)
      })
    return () => { active = false }
  }, [buscarClientes])

  useEffect(() => {
    if (!clienteSelecionado) return undefined
    let active = true
    buscarFichaCliente(clienteSelecionado.id)
      .then((ficha) => {
        if (!active) return
        setExtratoContas(ficha.contas)
        setExtratoPagamentos(ficha.pagamentos)
      })
      .catch((error) => {
        console.error('Erro ao carregar ficha do cliente:', error)
      })
    return () => { active = false }
  }, [buscarFichaCliente, clienteSelecionado])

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
        // não bloqueante
      }
    })
    return () => { active = false }
  }, [profile?.loja_id])

  const verificarLinkFiado = useCallback(async ({ manual = false } = {}) => {
    if (!linkGerado?.id) return
    if (manual) setVerificandoLink(true)
    try {
      const res = await authorizedFetch('/api/cobranca-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'consultar_link_lojista', link_id: linkGerado.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data?.link) {
        setLinkGerado(data.link)
        if (data.link.status === 'pago') {
          await carregarClientes()
          if (clienteSelecionado?.id) {
            await carregarFichaCliente(clienteSelecionado.id)
          }
        }
      }
    } catch {
      // ignora oscilação em polling
    } finally {
      if (manual) setVerificandoLink(false)
    }
  }, [carregarClientes, carregarFichaCliente, clienteSelecionado, linkGerado])

  useEffect(() => {
    if (!modalCobrancaLink || !linkGerado?.id || linkGerado.status === 'pago' || linkGerado.status === 'cancelado') {
      return undefined
    }
    const timer = window.setInterval(() => {
      void verificarLinkFiado({ manual: false })
    }, 5000)
    return () => window.clearInterval(timer)
  }, [linkGerado?.id, linkGerado?.status, modalCobrancaLink, verificarLinkFiado])

  const abrirFluxoLinkFiado = () => {
    if (!clienteSelecionado || clienteSelecionado.saldoDevido <= 0) return
    if (!cobrancaLinkAtiva) {
      setModalLinkAtivacao(true)
      return
    }
    setLinkValor(Number(clienteSelecionado.saldoDevido).toFixed(2))
    setLinkDescricao('')
    setErroLink('')
    setLinkGerado(null)
    setLinkCopiado(false)
    setModalCobrancaLink(true)
  }

  const toggleRepassarTaxaFiado = () => {
    setLinkRepassarTaxa((prev) => {
      const next = !prev
      try {
        localStorage.setItem('volte_fiado_repassar_taxa_link', next ? '1' : '0')
      } catch {
        // ignora
      }
      return next
    })
  }

  const gerarLinkFiado = async (e) => {
    if (e) e.preventDefault()
    if (gerandoLink || !clienteSelecionado) return
    setErroLink('')

    const valorNum = Number(String(linkValor || '').replace(',', '.'))
    if (!Number.isFinite(valorNum) || valorNum < MIN_COBRANCA_LINK_VALOR) {
      setErroLink(`O valor mínimo para gerar link é ${formatBRL(MIN_COBRANCA_LINK_VALOR)}.`)
      return
    }
    if (valorNum > Number(clienteSelecionado.saldoDevido || 0) + 0.001) {
      setErroLink(`O valor não pode ultrapassar a dívida atual (${formatBRL(clienteSelecionado.saldoDevido)}).`)
      return
    }

    setGerandoLink(true)
    try {
      const res = await authorizedFetch('/api/cobranca-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'criar_link_fiado',
          cliente_id: clienteSelecionado.id,
          valor: valorNum,
          repassar_taxa: linkRepassarTaxa,
          descricao: linkDescricao,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data?.precisa_ativacao) {
          setModalCobrancaLink(false)
          setCobrancaLinkAtiva(false)
          setModalLinkAtivacao(true)
          return
        }
        throw new Error(data?.error || 'Não foi possível gerar o link de cobrança.')
      }
      setLinkGerado(data.link)
    } catch (error) {
      setErroLink(error?.message || 'Erro ao gerar link.')
    } finally {
      setGerandoLink(false)
    }
  }

  const copiarLinkFiado = async () => {
    if (!linkGerado?.url_pagamento) return
    try {
      await navigator.clipboard.writeText(linkGerado.url_pagamento)
      setLinkCopiado(true)
      window.setTimeout(() => setLinkCopiado(false), 2200)
    } catch {
      // ignora
    }
  }

  const linkPricingPreview = calculateLinkPricing({
    valorBase: Number(String(linkValor || '0').replace(',', '.')) || 0,
    repassarTaxa: linkRepassarTaxa,
    splitPercent: splitPercentualLink,
  })

  // ==========================================
  // 3. CRUD: SALVAR (NOVO/EDITAR) E EXCLUIR CLIENTE
  // ==========================================
  const salvarCliente = async () => {
    const dados = modalCliente.dados
    if (!dados.nome || dados.nome.trim() === '') return alert("Por favor, digite o nome do cliente.")

    try {
      const payload = {
        nome: dados.nome.trim(),
        telefone: dados.telefone || '',
        limite_credito: parseFloat(dados.limite_credito) || 0,
        observacoes: dados.observacoes || '',
        loja_id: profile.loja_id,
      }

      let dataCli;
      if (modalCliente.modo === 'novo') {
        const { data, error } = await supabase.from('clientes').insert([payload]).select().single()
        if (error) throw error
        dataCli = data
        alert("Cliente cadastrado com sucesso!")
      } else {
        const { data, error } = await supabase.from('clientes').update(payload)
          .eq('id', dados.id).eq('loja_id', profile.loja_id).select().single()
        if (error) throw error
        dataCli = data
        alert("Ficha atualizada com sucesso!")
      }

      // CORREÇÃO: Limpa o estado corretamente e força atualização do cliente com saldo zerado temporário
      setModalCliente({ aberto: false, modo: 'novo', dados: {} })
      
      // Se for novo, garante que ele não dê erro de null pointer no saldoDevido
      const clienteAtualizadoSeguro = { ...dataCli, saldoDevido: dataCli.saldoDevido || 0 }
      
      setClienteSelecionado(clienteAtualizadoSeguro)
      await carregarClientes()

    } catch (err) {
      alert("Erro ao salvar cliente: " + err.message)
    }
  }

  const excluirCliente = async (cliente) => {
    if (cliente.saldoDevido > 0) {
      alert(`Não é possível excluir! O cliente possui uma dívida pendente de R$ ${cliente.saldoDevido.toFixed(2)}`)
      return
    }

    if (!window.confirm(`Tem certeza que deseja excluir a ficha de ${cliente.nome}?`)) return

    try {
      const { error } = await supabase.from('clientes').delete()
        .eq('id', cliente.id).eq('loja_id', profile.loja_id)
      if (error) throw error
      alert("Ficha excluída com sucesso!")
      setClienteSelecionado(null)
      carregarClientes()
    } catch (err) {
      console.error("Erro ao excluir cliente:", err)
      alert("Erro ao excluir cliente: " + err.message)
    }
  }

  // ==========================================
  // 4. VINCULAR VENDA DO PDV (Apenas Fichas)
  // ==========================================
  const abrirModalVincular = async () => {
    setCarregandoVendas(true)
    setModalVincularVenda(true)
    try {
      // MODIFICAÇÃO: Busca apenas vendas que contém 'ficha' no método de pagamento
      const { data: vendas, error: errVendas } = await supabase
        .from('vendas')
        .select('id, total, criado_em, metodo_pagamento, pagamentos, vendas_itens(nome, quantidade)')
        .eq('loja_id', profile.loja_id)
        .ilike('metodo_pagamento', '%ficha%') 
        .order('criado_em', { ascending: false })
        .limit(50)

      if (errVendas) throw errVendas

      // Busca quais vendas já foram vinculadas ao fiado (para não duplicar)
      const { data: jaVinculadas, error: erroVinculadas } = await supabase
        .from('fiado_contas')
        .select('venda_id')
        .eq('loja_id', profile.loja_id)
        .not('venda_id', 'is', null)
      if (erroVinculadas) throw erroVinculadas
      const idsVinculados = (jaVinculadas || []).map(v => v.venda_id)

      // Filtra mostrando apenas vendas marcadas como ficha que AINDA NÃO FORAM vinculadas
      const disponiveis = (vendas || []).filter(v => !idsVinculados.includes(v.id))
      setVendasPdv(disponiveis)
    } catch (err) {
      console.error("Erro ao buscar vendas do PDV:", err)
      alert("Erro ao buscar vendas do PDV: " + err.message)
    } finally {
      setCarregandoVendas(false)
    }
  }

  const confirmarVinculoVenda = async (venda) => {
    const valorFicha = getValorFicha(venda)
    if (valorFicha <= 0) {
      alert('Esta venda não possui um valor válido pago em ficha.')
      return
    }
    if (!window.confirm(`Lançar esta compra de R$ ${valorFicha.toFixed(2)} para ${clienteSelecionado.nome}?`)) return

    const itensDesc = venda.vendas_itens.map(i => `${i.quantidade}x ${i.nome}`).join(', ')

    try {
      await callIdempotentRpc({
        userId: user.id,
        operation: `vincular_venda_${venda.id}`,
        functionName: 'vincular_venda_fiado',
        payload: {
          venda_id: venda.id,
          cliente_id: clienteSelecionado.id,
          descricao: `Ficha PDV: ${itensDesc}`,
        },
      })

      // Dispara a notificação de nova dívida
      void dispararNotificacao({
        modulo: 'fiado',
        categoria: 'fiado',
        tone: 'info',
        subtitulo: 'Nova ficha vinculada',
        titulo: `Ficha vinculada — R$ ${valorFicha.toFixed(2)}`,
        mensagem: `Compra do caixa vinculada à ficha de ${clienteSelecionado.nome}.`,
        url: '/fiado',
      })

      alert("Compra vinculada com sucesso!")
      setModalVincularVenda(false)
      carregarClientes()
      carregarFichaCliente(clienteSelecionado.id)
    } catch (err) {
      console.error("Erro ao vincular venda:", err)
      alert("Erro ao vincular venda: " + err.message)
    }
  }

  // ==========================================
  // 5. LANÇAR DÉBITO MANUAL
  // ==========================================
  const salvarDebitoManual = async () => {
    const valor = Math.round((parseFloat(novoDebito.valor_total) || 0) * 100) / 100
    if (!valor || valor <= 0) return alert("Informe um valor válido.")

    const entrada = Math.round((parseFloat(novoDebito.valor_pago_inicial) || 0) * 100) / 100
    if (entrada < 0 || entrada > valor) return alert('A entrada deve estar entre zero e o valor da compra.')

    try {
      await callIdempotentRpc({
        userId: user.id,
        operation: `criar_debito_${clienteSelecionado.id}`,
        functionName: 'criar_debito_fiado',
        payload: {
          cliente_id: clienteSelecionado.id,
          total: valor,
          entrada,
          descricao: novoDebito.descricao || 'Compra manual sem descrição',
          metodo_entrada: 'dinheiro',
        },
      })

      // Dispara a notificação
      void dispararNotificacao({
        modulo: 'fiado',
        categoria: 'fiado',
        tone: 'info',
        subtitulo: 'Venda a prazo',
        titulo: `Lançamento em ficha — R$ ${valor.toFixed(2)}`,
        mensagem: `Lançamento adicionado à ficha de ${clienteSelecionado.nome}.`,
        url: '/fiado',
      })

      alert("Débito manual lançado!")
      setModalNovoDebito(false)
      setNovoDebito({ valor_total: '', descricao: '', valor_pago_inicial: '' })
      carregarClientes()
      carregarFichaCliente(clienteSelecionado.id)
    } catch (err) {
      console.error("Erro ao lançar débito:", err)
      alert("Erro ao lançar débito: " + err.message)
    }
  }

  // ==========================================
  // 6. REGISTRAR PAGAMENTO / ABATIMENTO
  // ==========================================
  const salvarPagamento = async () => {
    const valorAbater = Math.round((parseFloat(novoPagamento.valor) || 0) * 100) / 100
    if (!valorAbater || valorAbater <= 0) return alert("Informe um valor válido.")
    
    if (valorAbater > clienteSelecionado.saldoDevido) {
      alert(`Você não pode abater mais do que o cliente deve (Máx: R$ ${clienteSelecionado.saldoDevido.toFixed(2)})`)
      return
    }

    try {
      await callIdempotentRpc({
        userId: user.id,
        operation: `registrar_pagamento_${clienteSelecionado.id}`,
        functionName: 'registrar_pagamento_fiado',
        payload: {
          cliente_id: clienteSelecionado.id,
          valor: valorAbater,
          metodo_pagamento: novoPagamento.metodo_pagamento,
          observacao: novoPagamento.observacao || 'Abatimento de dívida',
        },
      })

      const saldoRestante = Math.max(0, Number(clienteSelecionado.saldoDevido || 0) - valorAbater)
      const quitada = saldoRestante <= 0.009
      void dispararNotificacao({
        modulo: 'fiado',
        categoria: 'venda',
        tone: 'venda',
        subtitulo: quitada ? 'Ficha quitada' : 'Pagamento em ficha',
        titulo: quitada ? `Ficha quitada — ${clienteSelecionado.nome}` : `Pagamento recebido — R$ ${valorAbater.toFixed(2)}`,
        mensagem: quitada
          ? `${clienteSelecionado.nome} quitou integralmente o saldo com R$ ${valorAbater.toFixed(2)}.`
          : `${clienteSelecionado.nome} abateu R$ ${valorAbater.toFixed(2)}. Saldo restante: R$ ${saldoRestante.toFixed(2)}.`,
        url: '/fiado',
      })

      alert("Pagamento registrado com sucesso!")
      setModalPagamento(false)
      setNovoPagamento({ valor: '', metodo_pagamento: 'pix', observacao: '' })
      carregarClientes()
      carregarFichaCliente(clienteSelecionado.id)
    } catch (err) {
      console.error("Erro ao registrar pagamento:", err)
      alert("Erro ao registrar pagamento: " + err.message)
    }
  }

  // Filtros de busca e separação por devedores e em dia
  const clientesFiltrados = clientes.filter(c => 
    c.nome.toLowerCase().includes(busca.toLowerCase()) || 
    (c.telefone && c.telefone.includes(busca))
  )

  const devedores = clientesFiltrados.filter(c => c.saldoDevido > 0).sort((a, b) => b.saldoDevido - a.saldoDevido)
  const emDia = clientesFiltrados.filter(c => c.saldoDevido <= 0).sort((a, b) => a.nome.localeCompare(b.nome))

  return (
    /* CONTAINER PRINCIPAL CORRIGIDO: h-screen sem dividir no meio, overflow-hidden para travar a rolagem geral */
    <div className="flex h-screen bg-[#F5F5F7] font-sans overflow-hidden">
      
      {/* =========================================
          LADO ESQUERDO: LISTA DE CLIENTES
          NO MOBILE: Esconde se tiver cliente selecionado, vira tela cheia.
          ========================================= */}
      <div className={`bg-white border-r border-gray-200 flex-col h-full z-10 shadow-sm shrink-0 transition-all ${clienteSelecionado ? 'hidden md:flex md:w-[400px]' : 'flex w-full md:w-[400px]'}`}>
        <header className="p-4 border-b border-gray-200 flex justify-between items-center bg-white sticky top-0">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/caixa')} className="p-2 text-gray-400 hover:text-gray-800 rounded-xl hover:bg-gray-100 transition-colors">
              <ArrowLeft size={20} />
            </button>
            <h1 className="font-black text-gray-800 text-lg tracking-tight">Fiados</h1>
          </div>
          <button 
            onClick={() => setModalCliente({ aberto: true, modo: 'novo', dados: {} })}
            className="p-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-transform active:scale-95 shadow-md flex items-center justify-center"
          >
            <UserPlus size={20} />
          </button>
        </header>

        <div className="p-4 border-b border-gray-100 bg-gray-50">
          <div className="relative">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input 
              type="text" 
              placeholder="Buscar cliente..." 
              value={busca} 
              onChange={e => setBusca(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-blue-500 shadow-inner"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-gray-100 pb-20">
          
          {/* SEÇÃO DE DEVEDORES */}
          {devedores.length > 0 && (
            <div>
              <div className="bg-red-50 text-red-700 text-xs font-bold uppercase tracking-widest py-2 px-4 sticky top-0 flex items-center gap-2">
                <AlertCircle size={14} /> Em Aberto ({devedores.length})
              </div>
              {devedores.map(cli => (
                <button
                  key={cli.id}
                  onClick={() => setClienteSelecionado(cli)}
                  className={`w-full text-left p-4 hover:bg-blue-50 transition-colors flex justify-between items-center group ${clienteSelecionado?.id === cli.id ? 'bg-blue-50 border-l-4 border-blue-600' : 'border-l-4 border-transparent'}`}
                >
                  <div>
                    <h3 className="font-bold text-gray-800">{cli.nome}</h3>
                    <p className="text-xs text-gray-400 mt-1">{cli.telefone || 'Sem telefone'}</p>
                  </div>
                  <div className="text-right">
                    <span className="text-sm font-black block text-red-600">
                      R$ {cli.saldoDevido.toFixed(2)}
                    </span>
                    <span className="text-[10px] text-red-400 uppercase font-bold tracking-wider">
                      Pendente
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* SEÇÃO EM DIA */}
          {emDia.length > 0 && (
            <div>
              <div className="bg-green-50 text-green-700 text-xs font-bold uppercase tracking-widest py-2 px-4 sticky top-0 flex items-center gap-2 border-t border-gray-200">
                <CheckCircle2 size={14} /> Em Dia ({emDia.length})
              </div>
              {emDia.map(cli => (
                <button
                  key={cli.id}
                  onClick={() => setClienteSelecionado(cli)}
                  className={`w-full text-left p-4 hover:bg-blue-50 transition-colors flex justify-between items-center group ${clienteSelecionado?.id === cli.id ? 'bg-blue-50 border-l-4 border-blue-600' : 'border-l-4 border-transparent'}`}
                >
                  <div>
                    <h3 className="font-bold text-gray-800">{cli.nome}</h3>
                    <p className="text-xs text-gray-400 mt-1">{cli.telefone || 'Sem telefone'}</p>
                  </div>
                  <div className="text-right">
                    <span className="text-sm font-black block text-green-600">
                      R$ 0.00
                    </span>
                    <span className="text-[10px] text-green-500 uppercase font-bold tracking-wider">
                      Limpo
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {clientesFiltrados.length === 0 && !carregando && (
            <div className="p-8 text-center text-gray-400 text-sm font-medium">Nenhum cliente encontrado.</div>
          )}
        </div>
      </div>

      {/* =========================================
          LADO DIREITO: FICHA DO DEVEDOR
          NO MOBILE: Esconde se NÃO tiver cliente selecionado. Vira tela cheia quando selecionado.
          ========================================= */}
      <div className={`flex-1 flex-col h-full overflow-y-auto bg-[#F5F5F7] relative w-full ${!clienteSelecionado ? 'hidden md:flex' : 'flex'}`}>
        {clienteSelecionado ? (
          <div className="p-4 md:p-8 max-w-5xl mx-auto w-full space-y-6 animate-in slide-in-from-right-4 pb-20">
            
            {/* CABEÇALHO DA FICHA */}
            <div className="bg-white p-4 md:p-6 rounded-3xl shadow-sm border border-gray-200 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
              <div className="flex items-center gap-3 md:gap-5">
                
                {/* NOVO: Botão de voltar exclusivo para celular */}
                <button 
                  onClick={() => setClienteSelecionado(null)}
                  className="md:hidden p-3 text-gray-500 hover:text-gray-800 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors shrink-0"
                >
                  <ArrowLeft size={24} />
                </button>
                
                <div className="w-12 h-12 md:w-16 md:h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center shadow-inner shrink-0">
                  <User size={28} className="md:w-8 md:h-8" />
                </div>
                
                <div>
                  <h2 className="text-xl md:text-2xl font-black text-gray-800 line-clamp-1">{clienteSelecionado.nome}</h2>
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button onClick={() => setModalCliente({ aberto: true, modo: 'editar', dados: clienteSelecionado })} className="text-xs bg-gray-100 hover:bg-gray-200 text-gray-600 font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors">
                      <Edit3 size={14} /> Editar
                    </button>
                    <button onClick={() => excluirCliente(clienteSelecionado)} className="text-xs bg-red-50 hover:bg-red-100 text-red-600 font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors">
                      <Trash2 size={14} /> Excluir
                    </button>
                  </div>
                </div>
              </div>

              <div className={`${clienteSelecionado.saldoDevido > 0 ? 'bg-red-50 border-red-100' : 'bg-green-50 border-green-100'} border p-5 rounded-2xl w-full md:w-auto text-right shadow-inner`}>
                <span className={`text-xs font-bold uppercase tracking-widest block mb-1 ${clienteSelecionado.saldoDevido > 0 ? 'text-red-400' : 'text-green-500'}`}>
                  {clienteSelecionado.saldoDevido > 0 ? 'Dívida Total' : 'Tudo Certo'}
                </span>
                <span className={`text-3xl md:text-4xl font-black ${clienteSelecionado.saldoDevido > 0 ? 'text-red-600' : 'text-green-600'}`}>
                  R$ {clienteSelecionado.saldoDevido.toFixed(2)}
                </span>
              </div>
            </div>

            {/* BOTÕES DE AÇÃO */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <button
                onClick={abrirModalVincular}
                className="py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl shadow-lg shadow-blue-500/30 transition-transform active:scale-95 flex flex-col items-center justify-center gap-1"
              >
                <ShoppingBag size={22} /> <span className="text-sm">Puxar do PDV</span>
              </button>

              <button
                onClick={() => setModalNovoDebito(true)}
                className="py-4 bg-white border-2 border-red-100 hover:bg-red-50 text-red-600 font-bold rounded-2xl shadow-sm transition-transform active:scale-95 flex flex-col items-center justify-center gap-1"
              >
                <PlusCircle size={22} /> <span className="text-sm">Lançamento Manual</span>
              </button>

              <button
                disabled={clienteSelecionado.saldoDevido <= 0}
                onClick={() => setModalPagamento(true)}
                className={`py-4 font-bold text-white rounded-2xl shadow-lg transition-transform active:scale-95 flex flex-col items-center justify-center gap-1 ${clienteSelecionado.saldoDevido <= 0 ? 'bg-gray-300 cursor-not-allowed shadow-none' : 'bg-green-500 hover:bg-green-600 shadow-green-500/30'}`}
              >
                <DollarSign size={22} /> <span className="text-sm">Abater Dívida</span>
              </button>

              <button
                type="button"
                disabled={clienteSelecionado.saldoDevido <= 0}
                onClick={abrirFluxoLinkFiado}
                className={`py-4 px-3 font-bold rounded-2xl transition-transform active:scale-95 flex flex-col items-center justify-center gap-1 text-center ${
                  clienteSelecionado.saldoDevido <= 0
                    ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                    : 'bg-[#1D1D1F] hover:bg-black text-[#FFD60A] shadow-lg'
                }`}
              >
                <MessageCircle size={22} />
                <span className="text-xs leading-tight">Cobrar com link de pagamento no WhatsApp</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* TABELA DE COMPRAS */}
              <div className="bg-white rounded-3xl shadow-sm border border-gray-200 overflow-hidden">
                <header className="p-5 bg-gray-50 border-b border-gray-200 font-bold text-gray-700 flex items-center gap-2">
                  <History size={18} className="text-blue-500" /> Extrato de Compras
                </header>
                <div className="divide-y divide-gray-100 max-h-[500px] overflow-y-auto">
                  {extratoContas.map(c => {
                    const saldoFalta = Number(c.valor_total) - Number(c.valor_pago)
                    return (
                      <div key={c.id} className="p-5 hover:bg-gray-50 transition-colors">
                        <div className="flex justify-between items-start mb-2">
                          <span className={`text-[10px] font-black px-2 py-1 rounded-md uppercase tracking-wider ${c.status === 'paga' ? 'bg-green-100 text-green-700' : Number(c.valor_pago) > 0 ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-700'}`}>
                            {c.status}
                          </span>
                          <span className="text-xs font-bold text-gray-400">
                            {new Date(c.criado_em).toLocaleDateString('pt-BR')}
                          </span>
                        </div>
                        <p className="font-bold text-gray-800 text-sm mb-3">{c.descricao}</p>
                        <div className="flex justify-between items-center bg-gray-50 p-2 rounded-lg border border-gray-100">
                          <div className="text-xs font-bold text-gray-500">Total: R$ {Number(c.valor_total).toFixed(2)}</div>
                          {saldoFalta > 0 ? (
                            <div className="text-sm font-black text-red-600">Falta: R$ {saldoFalta.toFixed(2)}</div>
                          ) : (
                            <div className="text-sm font-black text-green-600 flex items-center gap-1">
                              <CheckCircle2 size={16} /> Quitado
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                  {extratoContas.length === 0 && (
                    <div className="p-10 text-center text-gray-400 text-sm font-medium">Nenhum débito registrado.</div>
                  )}
                </div>
              </div>

              {/* HISTÓRICO DE PAGAMENTOS */}
              <div className="bg-white rounded-3xl shadow-sm border border-gray-200 overflow-hidden">
                <header className="p-5 bg-gray-50 border-b border-gray-200 font-bold text-gray-700 flex items-center gap-2">
                  <CreditCard size={18} className="text-green-500" /> Pagamentos Realizados
                </header>
                <div className="divide-y divide-gray-100 max-h-[500px] overflow-y-auto">
                  {extratoPagamentos.map(p => (
                    <div key={p.id} className="p-5 flex justify-between items-center hover:bg-gray-50 transition-colors">
                      <div>
                        <div className="font-bold text-gray-800 text-sm capitalize mb-1">Via {p.metodo_pagamento}</div>
                        <div className="text-xs text-gray-400 flex items-center gap-1">
                          <Calendar size={12} /> {new Date(p.criado_em).toLocaleDateString('pt-BR')}
                        </div>
                        {p.observacao && <p className="text-xs text-gray-500 mt-2 bg-white px-2 py-1 rounded border border-gray-100">{p.observacao}</p>}
                      </div>
                      <div className="font-black text-green-600 text-xl bg-green-50 px-3 py-1 rounded-xl">
                        + R$ {Number(p.valor).toFixed(2)}
                      </div>
                    </div>
                  ))}
                  {extratoPagamentos.length === 0 && (
                    <div className="p-10 text-center text-gray-400 text-sm font-medium">Nenhum pagamento registrado.</div>
                  )}
                </div>
              </div>
            </div>

          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-gray-400 p-8 text-center animate-in fade-in">
            <div className="w-24 h-24 bg-white rounded-full flex items-center justify-center shadow-sm border border-gray-200 mb-6">
              <User size={40} className="text-gray-300" />
            </div>
            <h3 className="text-2xl font-black text-gray-600 mb-2">Selecione um Cliente</h3>
            <p className="text-gray-500 max-w-sm">Escolha uma ficha na lista ao lado para ver extratos, vincular compras do caixa ou abater dívidas.</p>
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* MODAIS (Lógica inalterada, mesmo funcionamento)           */}
      {/* ========================================================= */}
      {modalCliente.aberto && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
            <header className="bg-gray-50 border-b p-5 flex justify-between items-center">
              <h3 className="font-black text-xl text-gray-800">{modalCliente.modo === 'novo' ? 'Novo Cliente' : 'Editar Ficha'}</h3>
              <button onClick={() => setModalCliente({ aberto: false, dados: {} })} className="text-gray-400 hover:text-gray-800 bg-gray-100 p-2 rounded-xl"><X size={20} /></button>
            </header>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">Nome Completo</label>
                <input type="text" autoFocus value={modalCliente.dados.nome || ''} onChange={e => setModalCliente(p => ({...p, dados: {...p.dados, nome: e.target.value}}))} className="w-full bg-gray-50 border border-gray-200 p-4 rounded-xl font-bold text-gray-800 outline-none focus:bg-white focus:border-blue-500" placeholder="Nome do cliente..." />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">Telefone</label>
                  <input type="text" value={modalCliente.dados.telefone || ''} onChange={e => setModalCliente(p => ({...p, dados: {...p.dados, telefone: e.target.value}}))} className="w-full bg-gray-50 border border-gray-200 p-4 rounded-xl font-medium outline-none focus:bg-white focus:border-blue-500" placeholder="(00) 00000-0000" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">Limite (R$)</label>
                  <input type="number" value={modalCliente.dados.limite_credito || ''} onChange={e => setModalCliente(p => ({...p, dados: {...p.dados, limite_credito: e.target.value}}))} className="w-full bg-gray-50 border border-gray-200 p-4 rounded-xl font-black text-blue-600 outline-none focus:bg-white focus:border-blue-500" placeholder="0.00" />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">Observações</label>
                <textarea value={modalCliente.dados.observacoes || ''} onChange={e => setModalCliente(p => ({...p, dados: {...p.dados, observacoes: e.target.value}}))} className="w-full bg-gray-50 border border-gray-200 p-4 rounded-xl font-medium outline-none focus:bg-white focus:border-blue-500" rows={2} />
              </div>
              <button onClick={salvarCliente} className="w-full mt-4 py-4 bg-blue-600 text-white font-bold rounded-2xl hover:bg-blue-700 active:scale-95 transition-transform shadow-lg shadow-blue-500/30">Salvar Cadastro</button>
            </div>
          </div>
        </div>
      )}

      {modalVincularVenda && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
            <header className="bg-blue-600 p-6 text-white flex justify-between items-center">
              <div>
                <h3 className="font-black text-xl">Vincular Compra via Ficha</h3>
                <p className="text-blue-200 text-sm mt-1">Selecione a venda do PDV para lançar na ficha de {clienteSelecionado?.nome}</p>
              </div>
              <button onClick={() => setModalVincularVenda(false)} className="text-blue-200 hover:text-white bg-blue-700/50 p-2 rounded-xl"><X size={24} /></button>
            </header>
            
            <div className="flex-1 overflow-y-auto p-4 bg-gray-50 space-y-3">
              {carregandoVendas ? (
                <p className="text-center py-10 font-bold text-gray-400 animate-pulse">Buscando vendas na ficha no caixa...</p>
              ) : vendasPdv.length === 0 ? (
                <div className="text-center py-10 text-gray-500">
                  <ShoppingBag size={48} className="mx-auto text-gray-300 mb-4" />
                  <p className="font-bold text-lg">Nenhuma ficha pendente.</p>
                  <p className="text-sm">Não há vendas finalizadas como "Ficha" esperando vínculo.</p>
                </div>
              ) : (
                vendasPdv.map(v => (
                  <div key={v.id} className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex flex-col md:flex-row justify-between md:items-center gap-4 hover:border-blue-300 transition-colors">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-xs font-bold text-white bg-gray-400 px-2 py-1 rounded inline-block">
                          {new Date(v.criado_em).toLocaleTimeString('pt-BR')}
                        </span>
                        <span className="text-[10px] font-black text-orange-600 bg-orange-100 border border-orange-200 px-2 py-0.5 rounded uppercase tracking-wider">
                          Venda Ficha
                        </span>
                      </div>
                      <p className="text-sm font-bold text-gray-700 line-clamp-2">
                        {v.vendas_itens?.map(i => `${i.quantidade}x ${i.nome}`).join(', ')}
                      </p>
                    </div>
                    <div className="flex items-center justify-between md:justify-end gap-4 w-full md:w-auto mt-2 md:mt-0 pt-2 md:pt-0 border-t border-dashed md:border-0 border-gray-200">
                      <span className="text-2xl font-black text-gray-800">R$ {getValorFicha(v).toFixed(2)}</span>
                      <button onClick={() => confirmarVinculoVenda(v)} className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-5 rounded-xl active:scale-95 transition-transform shadow-md">
                        Vincular a {clienteSelecionado?.nome.split(' ')[0]}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {modalNovoDebito && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden">
            <header className="bg-red-50 border-b border-red-100 p-5 flex justify-between items-center">
              <h3 className="font-black text-xl text-red-600">Compra Avulsa</h3>
              <button onClick={() => setModalNovoDebito(false)} className="text-red-400 hover:text-red-600 bg-red-100 p-2 rounded-xl"><X size={20} /></button>
            </header>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">Valor da Compra (R$) *</label>
                <input type="number" autoFocus value={novoDebito.valor_total} onChange={e => setNovoDebito({...novoDebito, valor_total: e.target.value})} className="w-full bg-gray-50 border border-gray-200 p-4 rounded-xl font-black text-2xl text-red-600 outline-none focus:bg-white focus:border-red-400" placeholder="0.00" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">Descrição da Compra</label>
                <textarea value={novoDebito.descricao} onChange={e => setNovoDebito({...novoDebito, descricao: e.target.value})} className="w-full bg-gray-50 border border-gray-200 p-4 rounded-xl font-medium outline-none focus:bg-white focus:border-red-400" placeholder="Ex: Cerveja, Carvão e Carne..." rows={2} />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">Entrada Inicial (R$)</label>
                <input type="number" value={novoDebito.valor_pago_inicial} onChange={e => setNovoDebito({...novoDebito, valor_pago_inicial: e.target.value})} className="w-full bg-gray-50 border border-gray-200 p-4 rounded-xl font-bold text-gray-700 outline-none focus:bg-white focus:border-red-400" placeholder="Se ele pagou algo na hora..." />
              </div>
              <button onClick={salvarDebitoManual} className="w-full mt-2 py-4 bg-red-600 text-white font-bold rounded-2xl hover:bg-red-700 shadow-lg shadow-red-500/30 active:scale-95 transition-transform">Lançar Dívida</button>
            </div>
          </div>
        </div>
      )}

      {modalPagamento && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden">
            <header className="bg-green-50 border-b border-green-100 p-6 text-center relative">
              <button onClick={() => setModalPagamento(false)} className="absolute right-4 top-4 text-green-600 hover:text-green-800 bg-green-200/50 p-2 rounded-xl"><X size={20} /></button>
              <h3 className="font-black text-xl text-green-700 mb-1">Receber Pagamento</h3>
              <p className="text-sm font-bold text-gray-500">Dívida de R$ {clienteSelecionado?.saldoDevido.toFixed(2)}</p>
            </header>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1 block">Valor Recebido (R$) *</label>
                <input type="number" autoFocus value={novoPagamento.valor} onChange={e => setNovoPagamento({...novoPagamento, valor: e.target.value})} className="w-full bg-gray-50 border border-gray-200 p-4 rounded-xl font-black text-3xl text-center text-green-600 outline-none focus:bg-white focus:border-green-400" placeholder="0.00" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <button onClick={() => setNovoPagamento({...novoPagamento, metodo_pagamento: 'dinheiro'})} className={`py-3 rounded-xl font-bold border-2 transition-colors ${novoPagamento.metodo_pagamento === 'dinheiro' ? 'border-green-500 bg-green-50 text-green-700' : 'border-gray-200 text-gray-500 bg-white'}`}>💵 Dinheiro</button>
                <button onClick={() => setNovoPagamento({...novoPagamento, metodo_pagamento: 'pix'})} className={`py-3 rounded-xl font-bold border-2 transition-colors ${novoPagamento.metodo_pagamento === 'pix' ? 'border-green-500 bg-green-50 text-green-700' : 'border-gray-200 text-gray-500 bg-white'}`}>💠 Pix</button>
                <button onClick={() => setNovoPagamento({...novoPagamento, metodo_pagamento: 'credito'})} className={`py-3 rounded-xl font-bold border-2 transition-colors ${novoPagamento.metodo_pagamento === 'credito' ? 'border-green-500 bg-green-50 text-green-700' : 'border-gray-200 text-gray-500 bg-white'}`}>💳 Crédito</button>
                <button onClick={() => setNovoPagamento({...novoPagamento, metodo_pagamento: 'debito'})} className={`py-3 rounded-xl font-bold border-2 transition-colors ${novoPagamento.metodo_pagamento === 'debito' ? 'border-green-500 bg-green-50 text-green-700' : 'border-gray-200 text-gray-500 bg-white'}`}>💳 Débito</button>
              </div>
              <button onClick={salvarPagamento} className="w-full mt-4 py-4 bg-green-500 text-white font-bold rounded-2xl hover:bg-green-600 shadow-lg shadow-green-500/30 active:scale-95 transition-transform">Confirmar Abatimento</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ESTÍMULO QUANDO COBRANÇA POR LINK AINDA NÃO ESTÁ ATIVA */}
      {modalLinkAtivacao && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl border border-black/[0.08] shadow-2xl w-full max-w-md overflow-hidden p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center shrink-0">
                <MessageCircle size={22} />
              </div>
              <button
                type="button"
                onClick={() => setModalLinkAtivacao(false)}
                className="p-2 rounded-xl bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2">
              <span className="inline-flex items-center rounded-full bg-[#FFFDF2] border border-[#F4D03F] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#9B7413]">
                Liberação necessária
              </span>
              <h3 className="text-xl font-bold text-[#1D1D1F]">
                Cobre clientes devedores direto no WhatsApp
              </h3>
              <p className="text-sm text-[#6E6E73] leading-relaxed">
                Para enviar links de pagamento (Pix ou Cartão) com baixa automática na ficha do cliente, essa função precisa ser liberada em{' '}
                <strong className="text-[#1D1D1F]">Gerenciar → Cobre cliente por link</strong>.
              </p>
            </div>

            <div className="rounded-2xl bg-[#F5F5F7] p-4 text-xs text-[#6E6E73] space-y-1">
              <p className="font-bold text-[#1D1D1F]">Sem mensalidade extra</p>
              <p>Apenas {splitPercentualLink}% por link pago (e você pode repassar essa taxa para o cliente se preferir).</p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => setModalLinkAtivacao(false)}
                className="px-4 py-3 rounded-2xl border border-black/[0.1] bg-white text-xs font-bold text-[#1D1D1F] hover:bg-[#F5F5F7] cursor-pointer"
              >
                Agora não
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalLinkAtivacao(false)
                  navigate('/cobrar-link')
                }}
                className="flex-1 px-5 py-3 rounded-2xl bg-[#1D1D1F] hover:bg-black text-xs font-bold text-[#FFD60A] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Link2 size={14} />
                <span>Ir para Cobre cliente por link</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAVETA / MODAL DE COBRANÇA POR LINK NO FIADO */}
      {modalCobrancaLink && clienteSelecionado && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl border border-black/[0.08] shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[92vh]">
            <header className="px-6 py-5 border-b border-black/[0.06] bg-[#FAFAFA] flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#86868B]">
                  Cobrança por Link • WhatsApp
                </p>
                <h3 className="text-lg font-bold text-[#1D1D1F] truncate">
                  {clienteSelecionado.nome}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalCobrancaLink(false)}
                className="p-2 rounded-xl bg-white border border-black/[0.08] text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer"
              >
                <X size={18} />
              </button>
            </header>

            <div className="p-6 overflow-y-auto space-y-4">
              {erroLink && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
                  {erroLink}
                </div>
              )}

              {!linkGerado ? (
                <form onSubmit={gerarLinkFiado} className="space-y-4">
                  <div className="rounded-2xl bg-[#F5F5F7] p-3.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#6E6E73]">Dívida em aberto</span>
                    <span className="font-extrabold text-[#1D1D1F] tabular-nums">
                      {formatBRL(clienteSelecionado.saldoDevido)}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                      Valor para cobrar no link (R$) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={MIN_COBRANCA_LINK_VALOR}
                      max={clienteSelecionado.saldoDevido}
                      required
                      value={linkValor}
                      onChange={(e) => setLinkValor(e.target.value)}
                      className="w-full rounded-2xl border border-black/[0.1] bg-[#F5F5F7] px-4 py-3.5 text-xl font-extrabold text-[#1D1D1F] tabular-nums outline-none focus:bg-white focus:border-[#1D1D1F]"
                    />
                    <p className="text-[11px] text-[#86868B] mt-1">
                      Você pode cobrar o saldo total ou digitar um valor parcial para abatimento.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                      Observação (opcional)
                    </label>
                    <input
                      type="text"
                      value={linkDescricao}
                      onChange={(e) => setLinkDescricao(e.target.value)}
                      placeholder="Ex: Parcela combinada da ficha"
                      className="w-full rounded-2xl border border-black/[0.1] bg-[#F5F5F7] px-4 py-2.5 text-sm text-[#1D1D1F] outline-none focus:bg-white"
                    />
                  </div>

                  {/* Escolha Absorver vs Repassar 5% */}
                  <div className="rounded-2xl border border-black/[0.08] p-4 space-y-3">
                    <p className="text-xs font-bold text-[#1D1D1F]">
                      Taxa de pagamento online ({splitPercentualLink}%)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (linkRepassarTaxa) toggleRepassarTaxaFiado()
                        }}
                        className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                          !linkRepassarTaxa
                            ? 'bg-[#1D1D1F] text-[#FFD60A] border-[#1D1D1F]'
                            : 'bg-[#F5F5F7] text-[#6E6E73] border-transparent hover:text-[#1D1D1F]'
                        }`}
                      >
                        Absorver taxa
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!linkRepassarTaxa) toggleRepassarTaxaFiado()
                        }}
                        className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                          linkRepassarTaxa
                            ? 'bg-[#1D1D1F] text-[#FFD60A] border-[#1D1D1F]'
                            : 'bg-[#F5F5F7] text-[#6E6E73] border-transparent hover:text-[#1D1D1F]'
                        }`}
                      >
                        Repassar ao cliente
                      </button>
                    </div>

                    <div className="rounded-xl bg-[#F5F5F7] p-3 text-xs space-y-1 tabular-nums">
                      <div className="flex justify-between text-[#6E6E73]">
                        <span>Abatimento na ficha</span>
                        <span className="font-bold text-[#1D1D1F]">{formatBRL(linkPricingPreview.valorBase)}</span>
                      </div>
                      <div className="flex justify-between text-[#6E6E73]">
                        <span>Valor pago pelo cliente</span>
                        <span className="font-bold text-[#1D1D1F]">{formatBRL(linkPricingPreview.valorCobrado)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700 font-semibold pt-1 border-t border-black/[0.06]">
                        <span>Você recebe líquido</span>
                        <span>{formatBRL(linkPricingPreview.valorLiquidoLojista)}</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={gerandoLink}
                    className="w-full py-3.5 rounded-2xl bg-[#1D1D1F] hover:bg-black text-xs font-bold text-[#FFD60A] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {gerandoLink ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        <span>Gerando link seguro...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck size={15} />
                        <span>Gerar link de pagamento</span>
                      </>
                    )}
                  </button>
                </form>
              ) : linkGerado.status === 'pago' ? (
                <div className="text-center space-y-4 py-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                    <CheckCircle2 size={30} />
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-[#1D1D1F]">Pagamento confirmado!</h4>
                    <p className="text-xs text-[#6E6E73] mt-1">
                      O valor de <strong>{formatBRL(linkGerado.valor_base)}</strong> já foi abatido automaticamente na ficha de {clienteSelecionado.nome}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalCobrancaLink(false)}
                    className="w-full py-3 rounded-2xl bg-[#1D1D1F] text-xs font-bold text-white cursor-pointer"
                  >
                    Concluir
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-1">
                    <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                      Link pronto • {linkGerado.codigo}
                    </span>
                    <p className="text-sm font-bold text-[#1D1D1F]">
                      Cobrança de {formatBRL(linkGerado.valor_cobrado)} pronta para envio
                    </p>
                    <p className="text-xs text-emerald-900/80">
                      Assim que o cliente pagar, a dívida no Fiado é abatida automaticamente.
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#F5F5F7] p-3 text-xs font-mono text-[#1D1D1F] break-all">
                    {linkGerado.url_pagamento}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5">
                    <a
                      href={buildWhatsappChargeUrl({
                        telefone: clienteSelecionado.telefone || '',
                        lojaNome: profile?.lojas?.nome || 'nossa loja',
                        clienteNome: clienteSelecionado.nome,
                        valorCobrado: linkGerado.valor_cobrado,
                        linkUrl: linkGerado.url_pagamento,
                        origem: 'fiado',
                      })}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white flex items-center justify-center gap-2 transition-colors"
                    >
                      <MessageCircle size={15} />
                      <span>
                        Enviar no WhatsApp
                        {clienteSelecionado.telefone ? ` (${clienteSelecionado.telefone})` : ''}
                      </span>
                    </a>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void copiarLinkFiado()}
                        className="py-3 rounded-2xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] text-xs font-bold text-[#1D1D1F] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {linkCopiado ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                        <span>{linkCopiado ? 'Copiado!' : 'Copiar link'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={verificandoLink}
                        onClick={() => void verificarLinkFiado({ manual: true })}
                        className="py-3 rounded-2xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200 text-xs font-bold text-[#1D1D1F] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw size={13} className={verificandoLink ? 'animate-spin' : ''} />
                        <span>{verificandoLink ? 'Checando...' : 'Verificar pagamento'}</span>
                      </button>
                    </div>

                    <a
                      href={linkGerado.url_pagamento}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-1 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] py-1"
                    >
                      <span>Visualizar página do link</span>
                      <ExternalLink size={12} />
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  )
}