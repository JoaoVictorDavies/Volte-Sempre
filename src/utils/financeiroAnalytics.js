const WEEKDAY_NAMES = [
  'Domingo',
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
]

export function round2(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100
}

export function formatBRL(value, hidden = false) {
  if (hidden) return 'R$ •••••'
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}

export function getVendaPagamento(venda, metodo) {
  const pagamentos = Array.isArray(venda?.pagamentos) ? venda.pagamentos : []
  if (pagamentos.length > 0) {
    return pagamentos.reduce(
      (total, item) => (item?.method === metodo ? total + Number(item.amount || 0) : total),
      0,
    )
  }
  return String(venda?.metodo_pagamento || '').trim().toLowerCase() === metodo
    ? Number(venda?.total || 0)
    : 0
}

export function computeFinanceiroMetrics({
  vendas = [],
  sessoes = [],
  produtos = [],
  setores = [],
  marcas = [],
  clientes = [],
  fiadoContas = [],
}) {
  const setorPorId = new Map(setores.map((s) => [s.id, s]))
  const marcaPorId = new Map(marcas.map((m) => [m.id, m]))
  const produtoPorId = new Map(produtos.map((p) => [p.id, p]))
  const clientePorId = new Map(clientes.map((c) => [c.id, c]))

  let faturamentoLiquido = 0
  let subtotalBruto = 0
  let totalDescontos = 0
  let qtdVendasComDesconto = 0
  let custoTotal = 0
  let dinheiro = 0
  let pix = 0
  let credito = 0
  let debito = 0
  let ficha = 0

  const weekdayBuckets = WEEKDAY_NAMES.map((nome, idx) => ({
    diaIndex: idx,
    nome,
    faturamento: 0,
    qtdVendas: 0,
  }))
  const dateBuckets = new Map()
  const productAgg = new Map()
  const sectorAgg = new Map()
  const brandAgg = new Map()
  const sessionAgg = new Map()

  for (const venda of vendas) {
    const total = Number(venda.total || 0)
    const desconto = Number(venda.desconto || 0)
    const subtotal = Number(venda.subtotal || 0) > 0
      ? Number(venda.subtotal)
      : round2(total + desconto)

    faturamentoLiquido += total
    subtotalBruto += subtotal
    totalDescontos += desconto
    if (desconto > 0) qtdVendasComDesconto += 1

    const cashRaw = getVendaPagamento(venda, 'dinheiro')
    const cashNet = Math.max(0, cashRaw - Number(venda.troco || 0))
    const pixVal = getVendaPagamento(venda, 'pix')
    const credVal = getVendaPagamento(venda, 'credito')
    const debVal = getVendaPagamento(venda, 'debito')
    const fichaVal = getVendaPagamento(venda, 'ficha')

    dinheiro += cashNet
    pix += pixVal
    credito += credVal
    debito += debVal
    ficha += fichaVal

    if (venda.sessao_id) {
      const prevSess = sessionAgg.get(venda.sessao_id) || { qtdVendas: 0, faturamento: 0 }
      sessionAgg.set(venda.sessao_id, {
        qtdVendas: prevSess.qtdVendas + 1,
        faturamento: prevSess.faturamento + total,
      })
    }

    const dt = new Date(venda.criado_em)
    if (!Number.isNaN(dt.getTime())) {
      const bucket = weekdayBuckets[dt.getDay()]
      bucket.faturamento += total
      bucket.qtdVendas += 1

      const keyIso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
      const prevDate = dateBuckets.get(keyIso) || {
        keyIso,
        labelCurta: dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
        dataLabel: dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        diaSemana: WEEKDAY_NAMES[dt.getDay()],
        faturamento: 0,
        subtotalBruto: 0,
        descontos: 0,
        qtdVendas: 0,
      }
      dateBuckets.set(keyIso, {
        ...prevDate,
        faturamento: prevDate.faturamento + total,
        subtotalBruto: prevDate.subtotalBruto + subtotal,
        descontos: prevDate.descontos + desconto,
        qtdVendas: prevDate.qtdVendas + 1,
      })
    }

    for (const item of venda.vendas_itens || []) {
      const qtd = Number(item.quantidade || 0)
      const rev = Number(item.preco_venda || 0) * qtd
      const cost = Number(item.preco_custo || 0) * qtd
      custoTotal += cost

      const prod = item.produto_id ? produtoPorId.get(item.produto_id) : null
      const marca = prod?.marca_id ? marcaPorId.get(prod.marca_id) : null
      const setor = marca?.setor_id ? setorPorId.get(marca.setor_id) : null
      const setorNome = setor?.nome || 'Sem Setor'
      const marcaNome = marca?.nome || 'Sem Marca'

      const pKey = item.produto_id || item.nome
      const prevP = productAgg.get(pKey) || {
        id: pKey,
        nome: item.nome,
        setorNome,
        marcaNome,
        quantidade: 0,
        faturamento: 0,
        custo: 0,
      }
      productAgg.set(pKey, {
        ...prevP,
        quantidade: prevP.quantidade + qtd,
        faturamento: prevP.faturamento + rev,
        custo: prevP.custo + cost,
      })

      const prevS = sectorAgg.get(setorNome) || {
        nome: setorNome,
        quantidade: 0,
        faturamento: 0,
      }
      sectorAgg.set(setorNome, {
        nome: setorNome,
        quantidade: prevS.quantidade + qtd,
        faturamento: prevS.faturamento + rev,
      })

      const prevM = brandAgg.get(marcaNome) || {
        nome: marcaNome,
        setorNome,
        quantidade: 0,
        faturamento: 0,
      }
      brandAgg.set(marcaNome, {
        nome: marcaNome,
        setorNome,
        quantidade: prevM.quantidade + qtd,
        faturamento: prevM.faturamento + rev,
      })
    }
  }

  const maxWeekdayRev = Math.max(1, ...weekdayBuckets.map((d) => d.faturamento))
  const melhoresDiasSemana = weekdayBuckets.map((d) => ({
    ...d,
    faturamento: round2(d.faturamento),
    ticketMedio: d.qtdVendas > 0 ? round2(d.faturamento / d.qtdVendas) : 0,
    percentualMax: Math.round((d.faturamento / maxWeekdayRev) * 100),
  }))
  const melhorDiaSemana = [...melhoresDiasSemana].sort((a, b) => b.faturamento - a.faturamento)[0] || null

  const melhoresDatas = Array.from(dateBuckets.values())
    .map((d) => ({
      ...d,
      faturamento: round2(d.faturamento),
      subtotalBruto: round2(d.subtotalBruto),
      descontos: round2(d.descontos),
    }))
    .sort((a, b) => b.faturamento - a.faturamento)
    .slice(0, 7)

  const serieDiaria = Array.from(dateBuckets.values())
    .map((d) => ({
      keyIso: d.keyIso,
      labelCurta: d.labelCurta,
      dataLabel: d.dataLabel,
      diaSemana: d.diaSemana,
      faturamentoLiquido: round2(d.faturamento),
      subtotalBruto: round2(d.subtotalBruto),
      descontos: round2(d.descontos),
      qtdVendas: d.qtdVendas,
    }))
    .sort((a, b) => a.keyIso.localeCompare(b.keyIso))

  const totalItensFaturamento = Array.from(sectorAgg.values()).reduce((acc, s) => acc + s.faturamento, 0)

  const rankingProdutos = Array.from(productAgg.values())
    .map((p) => ({
      ...p,
      faturamento: round2(p.faturamento),
      custo: round2(p.custo),
      sharePct: totalItensFaturamento > 0 ? round2((p.faturamento / totalItensFaturamento) * 100) : 0,
    }))
    .sort((a, b) => b.faturamento - a.faturamento || b.quantidade - a.quantidade)

  const rankingSetores = Array.from(sectorAgg.values())
    .map((s) => ({
      ...s,
      faturamento: round2(s.faturamento),
      sharePct: totalItensFaturamento > 0 ? round2((s.faturamento / totalItensFaturamento) * 100) : 0,
    }))
    .sort((a, b) => b.faturamento - a.faturamento)

  const rankingMarcas = Array.from(brandAgg.values())
    .map((m) => ({
      ...m,
      faturamento: round2(m.faturamento),
      sharePct: totalItensFaturamento > 0 ? round2((m.faturamento / totalItensFaturamento) * 100) : 0,
    }))
    .sort((a, b) => b.faturamento - a.faturamento)

  // Capital em estoque
  let valorVenda = 0
  let valorCusto = 0
  let unidadesAtivas = 0
  let produtosComEstoque = 0
  let produtosSemCusto = 0
  const estoqueSetorMap = new Map()
  const estoqueMarcaMap = new Map()

  for (const prod of produtos) {
    const marca = prod.marca_id ? marcaPorId.get(prod.marca_id) : null
    const setor = marca?.setor_id ? setorPorId.get(marca.setor_id) : null
    const setorNome = setor?.nome || 'Sem Setor'
    const marcaNome = marca?.nome || 'Sem Marca'

    let qtdProd = 0
    let custoProd = 0
    let temCustoZero = false
    for (const lote of prod.estoque_lotes || []) {
      if (Number(lote.quantidade_atual || 0) > 0 && lote.status !== 'inativo') {
        const q = Number(lote.quantidade_atual)
        const c = Number(lote.preco_custo || 0)
        if (c === 0) temCustoZero = true
        qtdProd += q
        custoProd += q * c
      }
    }

    if (qtdProd > 0) {
      produtosComEstoque += 1
      if (temCustoZero) produtosSemCusto += 1
    }

    const vendaProd = qtdProd * Number(prod.preco_venda || 0)
    unidadesAtivas += qtdProd
    valorCusto += custoProd
    valorVenda += vendaProd

    const prevES = estoqueSetorMap.get(setorNome) || { nome: setorNome, unidades: 0, valorCusto: 0, valorVenda: 0 }
    estoqueSetorMap.set(setorNome, {
      nome: setorNome,
      unidades: prevES.unidades + qtdProd,
      valorCusto: prevES.valorCusto + custoProd,
      valorVenda: prevES.valorVenda + vendaProd,
    })

    const prevEM = estoqueMarcaMap.get(marcaNome) || { nome: marcaNome, setorNome, unidades: 0, valorCusto: 0, valorVenda: 0 }
    estoqueMarcaMap.set(marcaNome, {
      nome: marcaNome,
      setorNome,
      unidades: prevEM.unidades + qtdProd,
      valorCusto: prevEM.valorCusto + custoProd,
      valorVenda: prevEM.valorVenda + vendaProd,
    })
  }

  // Devedores (Fiado / Fichas)
  const cutoff30dMs = Date.now() - (30 * 86400000)
  let totalAReceber = 0
  let totalVencido = 0
  let totalAVencer = 0
  const devedoresMap = new Map()

  for (const conta of fiadoContas) {
    if (conta.status !== 'aberta') continue
    const saldo = Math.max(0, Number(conta.valor_total || 0) - Number(conta.valor_pago || 0))
    if (saldo <= 0) continue

    const isVencido = conta.criado_em && new Date(conta.criado_em).getTime() <= cutoff30dMs
    totalAReceber += saldo
    if (isVencido) totalVencido += saldo
    else totalAVencer += saldo

    const cli = clientePorId.get(conta.cliente_id)
    const prev = devedoresMap.get(conta.cliente_id) || {
      clienteId: conta.cliente_id,
      nome: cli?.nome || 'Cliente',
      telefone: cli?.telefone || '',
      saldoDevido: 0,
      valorVencido: 0,
      valorRecente: 0,
      contasAbertas: 0,
      contaMaisAntiga: conta.criado_em,
    }
    const maisAntiga = prev.contaMaisAntiga && conta.criado_em && new Date(conta.criado_em) < new Date(prev.contaMaisAntiga)
      ? conta.criado_em
      : prev.contaMaisAntiga

    devedoresMap.set(conta.cliente_id, {
      ...prev,
      saldoDevido: prev.saldoDevido + saldo,
      valorVencido: prev.valorVencido + (isVencido ? saldo : 0),
      valorRecente: prev.valorRecente + (isVencido ? 0 : saldo),
      contasAbertas: prev.contasAbertas + 1,
      contaMaisAntiga: maisAntiga,
    })
  }

  const listaDevedores = Array.from(devedoresMap.values())
    .map((d) => ({
      ...d,
      saldoDevido: round2(d.saldoDevido),
      valorVencido: round2(d.valorVencido),
      valorRecente: round2(d.valorRecente),
    }))
    .sort((a, b) => b.saldoDevido - a.saldoDevido)

  const caixasAoVivo = sessoes
    .filter((s) => s.status === 'aberto')
    .map((s) => {
      const info = sessionAgg.get(s.id) || { qtdVendas: 0, faturamento: 0 }
      return {
        ...s,
        qtdVendas: info.qtdVendas,
        faturamentoAtual: round2(info.faturamento),
      }
    })

  const qtdVendas = vendas.length
  const lucroBruto = round2(faturamentoLiquido - custoTotal)

  return {
    resumo: {
      faturamentoLiquido: round2(faturamentoLiquido),
      subtotalBruto: round2(subtotalBruto),
      totalDescontos: round2(totalDescontos),
      descontoPctSobreBruto: subtotalBruto > 0 ? round2((totalDescontos / subtotalBruto) * 100) : 0,
      qtdVendasComDesconto,
      qtdVendas,
      ticketMedio: qtdVendas > 0 ? round2(faturamentoLiquido / qtdVendas) : 0,
      custoTotal: round2(custoTotal),
      lucroBruto,
      margemBrutaPct: faturamentoLiquido > 0 ? round2((lucroBruto / faturamentoLiquido) * 100) : 0,
      pagamentos: {
        dinheiro: round2(dinheiro),
        pix: round2(pix),
        credito: round2(credito),
        debito: round2(debito),
        ficha: round2(ficha),
      },
    },
    caixasAoVivo,
    melhoresDiasSemana,
    melhorDiaSemana,
    melhoresDatas,
    serieDiaria,
    rankingProdutos,
    rankingSetores,
    rankingMarcas,
    estoque: {
      valorVenda: round2(valorVenda),
      valorCusto: round2(valorCusto),
      lucroPotencial: round2(valorVenda - valorCusto),
      margemPct: valorVenda > 0 ? round2(((valorVenda - valorCusto) / valorVenda) * 100) : 0,
      unidadesAtivas,
      produtosAtivos: produtos.length,
      produtosComEstoque,
      produtosSemCusto,
      porSetor: Array.from(estoqueSetorMap.values())
        .map((s) => ({ ...s, valorCusto: round2(s.valorCusto), valorVenda: round2(s.valorVenda) }))
        .sort((a, b) => b.valorVenda - a.valorVenda),
      porMarca: Array.from(estoqueMarcaMap.values())
        .map((m) => ({ ...m, valorCusto: round2(m.valorCusto), valorVenda: round2(m.valorVenda) }))
        .sort((a, b) => b.valorVenda - a.valorVenda),
    },
    devedores: {
      totalAReceber: round2(totalAReceber),
      totalVencido: round2(totalVencido),
      totalAVencer: round2(totalAVencer),
      qtdClientes: listaDevedores.length,
      lista: listaDevedores,
    },
  }
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function gerarRelatorioMensalPdf({
  lojaNome,
  periodoLabel,
  metrics,
  sessoesPeriodo = [],
  taxasSimulador = { debito: 1.99, creditoVista: 3.49, creditoParcelado: 6.99, pctParcelado: 30 },
}) {
  const { resumo, rankingProdutos, rankingSetores, rankingMarcas, estoque, devedores, melhoresDiasSemana } = metrics
  const taxaDeb = Number(taxasSimulador.debito || 0)
  const taxaCredVista = Number(taxasSimulador.creditoVista || 0)
  const taxaCredParc = Number(taxasSimulador.creditoParcelado || 0)
  const pctParc = Math.min(100, Math.max(0, Number(taxasSimulador.pctParcelado || 0))) / 100
  const taxaCredMedia = taxaCredVista * (1 - pctParc) + taxaCredParc * pctParc
  const taxaEstimadaDeb = round2(resumo.pagamentos.debito * (taxaDeb / 100))
  const taxaEstimadaCred = round2(resumo.pagamentos.credito * (taxaCredMedia / 100))
  const taxaTotalCartao = round2(taxaEstimadaDeb + taxaEstimadaCred)
  const liquidoCartao = round2(resumo.pagamentos.debito + resumo.pagamentos.credito - taxaTotalCartao)

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório Financeiro — ${escapeHtml(lojaNome)} — ${escapeHtml(periodoLabel)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { margin: 0; color: #1D1D1F; font-size: 11px; line-height: 1.45; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #1D1D1F; padding-bottom: 10px; margin-bottom: 16px; }
    .brand { font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #9B7413; }
    h1 { font-size: 19px; margin: 2px 0 0; font-weight: 800; }
    .meta { text-align: right; color: #6E6E73; font-size: 10px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 16px; }
    .kpi { border: 1px solid #E5E5EA; border-radius: 8px; padding: 10px; background: #FAFAFA; }
    .kpi-label { font-size: 9px; text-transform: uppercase; font-weight: 700; color: #6E6E73; }
    .kpi-val { font-size: 15px; font-weight: 800; margin-top: 3px; }
    .kpi-sub { font-size: 9px; color: #6E6E73; margin-top: 2px; }
    h2 { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #1D1D1F; margin: 16px 0 6px; padding-bottom: 4px; border-bottom: 1px solid #E5E5EA; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 10px; }
    th, td { padding: 6px 8px; border-bottom: 1px solid #F0F0F3; text-align: left; }
    th { font-size: 9px; text-transform: uppercase; color: #6E6E73; background: #F7F7F9; }
    .num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .avoid-break { break-inside: avoid; }
    footer { margin-top: 18px; border-top: 1px solid #E5E5EA; padding-top: 8px; font-size: 9px; color: #86868B; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <header>
    <div>
      <div class="brand">Volte!Sempre · Relatório Executivo</div>
      <h1>${escapeHtml(lojaNome)} — Financeiro</h1>
    </div>
    <div class="meta">
      <div><strong>Período:</strong> ${escapeHtml(periodoLabel)}</div>
      <div>Emitido em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
    </div>
  </header>

  <section class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">Faturamento Líquido</div>
      <div class="kpi-val">${formatBRL(resumo.faturamentoLiquido)}</div>
      <div class="kpi-sub">${resumo.qtdVendas} venda(s) • Margem ${resumo.margemBrutaPct}%</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Descontos Concedidos</div>
      <div class="kpi-val">${formatBRL(resumo.totalDescontos)}</div>
      <div class="kpi-sub">${resumo.qtdVendasComDesconto} venda(s) • ${resumo.descontoPctSobreBruto}% do bruto</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Ticket Médio</div>
      <div class="kpi-val">${formatBRL(resumo.ticketMedio)}</div>
      <div class="kpi-sub">Lucro bruto est.: ${formatBRL(resumo.lucroBruto)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Fiado a Receber</div>
      <div class="kpi-val">${formatBRL(devedores.totalAReceber)}</div>
      <div class="kpi-sub">${devedores.qtdClientes} cliente(s) • +30d: ${formatBRL(devedores.totalVencido)}</div>
    </div>
  </section>

  <div class="two-col avoid-break">
    <div>
      <h2>Formas de Pagamento</h2>
      <table>
        <thead><tr><th>Meio</th><th class="num">Total</th></tr></thead>
        <tbody>
          <tr><td>Dinheiro (líq. troco)</td><td class="num">${formatBRL(resumo.pagamentos.dinheiro)}</td></tr>
          <tr><td>Pix</td><td class="num">${formatBRL(resumo.pagamentos.pix)}</td></tr>
          <tr><td>Cartão de Crédito</td><td class="num">${formatBRL(resumo.pagamentos.credito)}</td></tr>
          <tr><td>Cartão de Débito</td><td class="num">${formatBRL(resumo.pagamentos.debito)}</td></tr>
          <tr><td>Ficha / Venda a Prazo</td><td class="num">${formatBRL(resumo.pagamentos.ficha)}</td></tr>
        </tbody>
      </table>
    </div>
    <div>
      <h2>Taxas de Cartão (Estimativa do Período)</h2>
      <table>
        <thead><tr><th>Item</th><th class="num">Valor</th></tr></thead>
        <tbody>
          <tr><td>Bruto em Cartões</td><td class="num">${formatBRL(resumo.pagamentos.debito + resumo.pagamentos.credito)}</td></tr>
          <tr><td>Taxa Débito (${taxaDeb.toFixed(2)}%)</td><td class="num">- ${formatBRL(taxaEstimadaDeb)}</td></tr>
          <tr><td>Taxa Crédito (média ${taxaCredMedia.toFixed(2)}%)</td><td class="num">- ${formatBRL(taxaEstimadaCred)}</td></tr>
          <tr><td><strong>Líquido Estimado Cartões</strong></td><td class="num"><strong>${formatBRL(liquidoCartao)}</strong></td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <div class="two-col avoid-break">
    <div>
      <h2>Melhores Dias da Semana</h2>
      <table>
        <thead><tr><th>Dia</th><th class="num">Vendas</th><th class="num">Faturamento</th></tr></thead>
        <tbody>
          ${melhoresDiasSemana.map((d) => `<tr><td>${escapeHtml(d.nome)}</td><td class="num">${d.qtdVendas}</td><td class="num">${formatBRL(d.faturamento)}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div>
      <h2>Posição Atual de Estoque</h2>
      <table>
        <thead><tr><th>Indicador</th><th class="num">Valor</th></tr></thead>
        <tbody>
          <tr><td>Valor a Preço de Venda</td><td class="num">${formatBRL(estoque.valorVenda)}</td></tr>
          <tr><td>Valor a Preço de Custo</td><td class="num">${formatBRL(estoque.valorCusto)}</td></tr>
          <tr><td>Margem Potencial</td><td class="num">${formatBRL(estoque.lucroPotencial)} (${estoque.margemPct}%)</td></tr>
          <tr><td>Unidades Ativas em Loja</td><td class="num">${estoque.unidadesAtivas} un. (${estoque.produtosAtivos} prod.)</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <div class="two-col avoid-break">
    <div>
      <h2>Top 10 Produtos Vendidos</h2>
      <table>
        <thead><tr><th>Produto</th><th class="num">Qtd</th><th class="num">Faturamento</th></tr></thead>
        <tbody>
          ${rankingProdutos.slice(0, 10).map((p) => `<tr><td>${escapeHtml(p.nome)}</td><td class="num">${p.quantidade}</td><td class="num">${formatBRL(p.faturamento)}</td></tr>`).join('') || '<tr><td colspan="3">Sem vendas detalhadas no período.</td></tr>'}
        </tbody>
      </table>
    </div>
    <div>
      <h2>Desempenho por Setor e Marca</h2>
      <table>
        <thead><tr><th>Setor</th><th class="num">Qtd</th><th class="num">Faturamento</th></tr></thead>
        <tbody>
          ${rankingSetores.slice(0, 6).map((s) => `<tr><td>${escapeHtml(s.nome)}</td><td class="num">${s.quantidade}</td><td class="num">${formatBRL(s.faturamento)}</td></tr>`).join('') || '<tr><td colspan="3">Sem setores vendidos.</td></tr>'}
        </tbody>
      </table>
      <table>
        <thead><tr><th>Marca</th><th class="num">Qtd</th><th class="num">Faturamento</th></tr></thead>
        <tbody>
          ${rankingMarcas.slice(0, 6).map((m) => `<tr><td>${escapeHtml(m.nome)}</td><td class="num">${m.quantidade}</td><td class="num">${formatBRL(m.faturamento)}</td></tr>`).join('') || '<tr><td colspan="3">Sem marcas vendidas.</td></tr>'}
        </tbody>
      </table>
    </div>
  </div>

  <div class="avoid-break">
    <h2>Resumo de Devedores (Fichas / Fiado em Aberto)</h2>
    <table>
      <thead><tr><th>Cliente</th><th class="num">+30 dias</th><th class="num">Recente</th><th class="num">Saldo Total</th></tr></thead>
      <tbody>
        ${devedores.lista.slice(0, 15).map((d) => `<tr><td>${escapeHtml(d.nome)}</td><td class="num">${formatBRL(d.valorVencido)}</td><td class="num">${formatBRL(d.valorRecente)}</td><td class="num">${formatBRL(d.saldoDevido)}</td></tr>`).join('') || '<tr><td colspan="4">Nenhum saldo pendente em fichas.</td></tr>'}
      </tbody>
    </table>
  </div>

  <div class="avoid-break">
    <h2>Extratos de Caixa (${sessoesPeriodo.length} sessões)</h2>
    <table>
      <thead><tr><th>Operador</th><th>Abertura</th><th>Fechamento</th><th class="num">Status</th></tr></thead>
      <tbody>
        ${sessoesPeriodo.slice(0, 20).map((s) => `<tr><td>${escapeHtml(s.operador)}</td><td>${new Date(s.aberto_em).toLocaleString('pt-BR')}</td><td>${s.fechado_em ? new Date(s.fechado_em).toLocaleString('pt-BR') : 'Em aberto'}</td><td class="num">${escapeHtml(s.status)}</td></tr>`).join('') || '<tr><td colspan="4">Nenhuma sessão de caixa no período.</td></tr>'}
      </tbody>
    </table>
  </div>

  <footer>
    <span>© 2024 Volte!Sempre — Relatório Gerencial</span>
    <span>Documento gerado diretamente dos registros da loja</span>
  </footer>
</body>
</html>`

  const win = window.open('', '_blank', 'width=960,height=720')
  if (!win) return false
  win.document.open()
  win.document.write(html)
  win.document.close()
  win.focus()
  window.setTimeout(() => {
    win.print()
  }, 300)
  return true
}
