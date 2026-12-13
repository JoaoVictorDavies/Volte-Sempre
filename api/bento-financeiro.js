import { createClient } from '@supabase/supabase-js'
import { GoogleGenerativeAI } from '@google/generative-ai'
import { sendModularNotification } from '../lib/onesignalServer.js'

const WEEKDAYS_PT = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
]

function round2(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100
}

function getVendaPagamento(venda, metodo) {
  const pagamentos = Array.isArray(venda.pagamentos) ? venda.pagamentos : []
  if (pagamentos.length > 0) {
    return pagamentos.reduce(
      (sum, item) => (item?.method === metodo ? sum + Number(item.amount || 0) : sum),
      0,
    )
  }
  return String(venda.metodo_pagamento || '').trim().toLowerCase() === metodo
    ? Number(venda.total || 0)
    : 0
}

function buildSnapshot({
  lojaNome,
  lojaNicho,
  periodoLabel,
  periodoInicio,
  periodoFim,
  vendas,
  sessoes,
  produtos,
  setores,
  marcas,
  clientes,
  fiadoContas,
  taxasCartao,
}) {
  const setorPorId = new Map((setores || []).map((s) => [s.id, s]))
  const marcaPorId = new Map((marcas || []).map((m) => [m.id, m]))
  const produtoPorId = new Map((produtos || []).map((p) => [p.id, p]))
  const clientePorId = new Map((clientes || []).map((c) => [c.id, c]))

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

  const weekdayMap = Array.from({ length: 7 }, (_, i) => ({
    dia: WEEKDAYS_PT[i],
    faturamento: 0,
    qtd_vendas: 0,
  }))
  const dateMap = new Map()
  const produtoAgg = new Map()
  const setorAgg = new Map()
  const marcaAgg = new Map()
  const liveBySessao = new Map()

  for (const venda of vendas || []) {
    const total = Number(venda.total || 0)
    const desconto = Number(venda.desconto || 0)
    const subtotal = Number(venda.subtotal || 0) > 0 ? Number(venda.subtotal) : total + desconto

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
      const prevLive = liveBySessao.get(venda.sessao_id) || { qtd: 0, total: 0 }
      liveBySessao.set(venda.sessao_id, {
        qtd: prevLive.qtd + 1,
        total: prevLive.total + total,
      })
    }

    const dt = new Date(venda.criado_em)
    if (!Number.isNaN(dt.getTime())) {
      const wd = weekdayMap[dt.getDay()]
      wd.faturamento += total
      wd.qtd_vendas += 1

      const dateKey = dt.toLocaleDateString('pt-BR')
      const prevDate = dateMap.get(dateKey) || { data: dateKey, faturamento: 0, qtd_vendas: 0 }
      dateMap.set(dateKey, {
        data: dateKey,
        faturamento: prevDate.faturamento + total,
        qtd_vendas: prevDate.qtd_vendas + 1,
      })
    }

    for (const item of venda.vendas_itens || []) {
      const qtd = Number(item.quantidade || 0)
      const itemRev = Number(item.preco_venda || 0) * qtd
      const itemCost = Number(item.preco_custo || 0) * qtd
      custoTotal += itemCost

      const prod = item.produto_id ? produtoPorId.get(item.produto_id) : null
      const marca = prod?.marca_id ? marcaPorId.get(prod.marca_id) : null
      const setor = marca?.setor_id ? setorPorId.get(marca.setor_id) : null
      const setorNome = setor?.nome || 'Sem Setor'
      const marcaNome = marca?.nome || 'Sem Marca'

      const pKey = item.produto_id || item.nome
      const prevP = produtoAgg.get(pKey) || {
        nome: item.nome,
        setor: setorNome,
        marca: marcaNome,
        unidades: 0,
        faturamento: 0,
      }
      produtoAgg.set(pKey, {
        ...prevP,
        unidades: prevP.unidades + qtd,
        faturamento: prevP.faturamento + itemRev,
      })

      const prevS = setorAgg.get(setorNome) || { setor: setorNome, unidades: 0, faturamento: 0 }
      setorAgg.set(setorNome, {
        setor: setorNome,
        unidades: prevS.unidades + qtd,
        faturamento: prevS.faturamento + itemRev,
      })

      const prevM = marcaAgg.get(marcaNome) || { marca: marcaNome, setor: setorNome, unidades: 0, faturamento: 0 }
      marcaAgg.set(marcaNome, {
        marca: marcaNome,
        setor: setorNome,
        unidades: prevM.unidades + qtd,
        faturamento: prevM.faturamento + itemRev,
      })
    }
  }

  let estoqueVenda = 0
  let estoqueCusto = 0
  let unidadesAtivas = 0
  let produtosZerados = 0
  const estoquePorSetor = new Map()

  for (const prod of produtos || []) {
    const marca = prod.marca_id ? marcaPorId.get(prod.marca_id) : null
    const setor = marca?.setor_id ? setorPorId.get(marca.setor_id) : null
    const setorNome = setor?.nome || 'Sem Setor'

    let qtdProd = 0
    let custoProd = 0
    for (const lote of prod.estoque_lotes || []) {
      if (Number(lote.quantidade_atual || 0) > 0 && lote.status !== 'inativo') {
        const q = Number(lote.quantidade_atual)
        qtdProd += q
        custoProd += q * Number(lote.preco_custo || 0)
      }
    }
    if (qtdProd === 0) produtosZerados += 1
    const vendaProd = qtdProd * Number(prod.preco_venda || 0)
    unidadesAtivas += qtdProd
    estoqueCusto += custoProd
    estoqueVenda += vendaProd

    const prevES = estoquePorSetor.get(setorNome) || { setor: setorNome, unidades: 0, valor_venda: 0, valor_custo: 0 }
    estoquePorSetor.set(setorNome, {
      setor: setorNome,
      unidades: prevES.unidades + qtdProd,
      valor_venda: prevES.valor_venda + vendaProd,
      valor_custo: prevES.valor_custo + custoProd,
    })
  }

  const nowMs = Date.now()
  const cutoff30dMs = nowMs - (30 * 86400000)
  let fiadoTotal = 0
  let fiadoVencido = 0
  let fiadoRecente = 0
  const devedoresMap = new Map()

  for (const conta of fiadoContas || []) {
    const saldo = Math.max(0, Number(conta.valor_total || 0) - Number(conta.valor_pago || 0))
    if (saldo <= 0) continue
    fiadoTotal += saldo
    const isVencida = conta.criado_em && new Date(conta.criado_em).getTime() <= cutoff30dMs
    if (isVencida) fiadoVencido += saldo
    else fiadoRecente += saldo

    const cli = clientePorId.get(conta.cliente_id)
    const nomeCli = cli?.nome || 'Cliente'
    const prevD = devedoresMap.get(conta.cliente_id) || {
      nome: nomeCli,
      saldo: 0,
      vencido: 0,
      recente: 0,
    }
    devedoresMap.set(conta.cliente_id, {
      nome: nomeCli,
      saldo: prevD.saldo + saldo,
      vencido: prevD.vencido + (isVencida ? saldo : 0),
      recente: prevD.recente + (isVencida ? 0 : saldo),
    })
  }

  const taxaDebito = Number(taxasCartao?.debito ?? 1.99)
  const taxaCredVista = Number(taxasCartao?.creditoVista ?? 3.49)
  const taxaCredParc = Number(taxasCartao?.creditoParcelado ?? 6.99)
  const pctParc = Math.min(100, Math.max(0, Number(taxasCartao?.pctParcelado ?? 30))) / 100
  const taxaCredMedia = taxaCredVista * (1 - pctParc) + taxaCredParc * pctParc
  const descontoTaxaDebito = round2(debito * (taxaDebito / 100))
  const descontoTaxaCredito = round2(credito * (taxaCredMedia / 100))

  const caixasAbertos = (sessoes || [])
    .filter((s) => s.status === 'aberto')
    .map((s) => {
      const live = liveBySessao.get(s.id) || { qtd: 0, total: 0 }
      return {
        operador: s.operador,
        aberto_em: s.aberto_em,
        vendas_na_sessao: live.qtd,
        faturamento_atual: round2(live.total),
      }
    })

  const qtdVendas = (vendas || []).length

  return {
    loja: { nome: lojaNome, nicho: lojaNicho || null },
    periodo: { label: periodoLabel, inicio: periodoInicio, fim: periodoFim },
    resumo_vendas: {
      faturamento_liquido: round2(faturamentoLiquido),
      subtotal_bruto: round2(subtotalBruto),
      total_descontos: round2(totalDescontos),
      qtd_vendas_com_desconto: qtdVendasComDesconto,
      qtd_vendas: qtdVendas,
      ticket_medio: qtdVendas > 0 ? round2(faturamentoLiquido / qtdVendas) : 0,
      custo_mercadorias: round2(custoTotal),
      lucro_bruto_estimado: round2(faturamentoLiquido - custoTotal),
      margem_bruta_pct: faturamentoLiquido > 0 ? round2(((faturamentoLiquido - custoTotal) / faturamentoLiquido) * 100) : 0,
    },
    formas_pagamento: {
      dinheiro: round2(dinheiro),
      pix: round2(pix),
      credito: round2(credito),
      debito: round2(debito),
      ficha_fiado: round2(ficha),
    },
    impacto_taxas_cartao: {
      total_cartao_bruto: round2(debito + credito),
      taxa_debito_pct: taxaDebito,
      taxa_credito_vista_pct: taxaCredVista,
      taxa_credito_parcelado_pct: taxaCredParc,
      taxa_estimada_total: round2(descontoTaxaDebito + descontoTaxaCredito),
      liquido_estimado_cartao: round2(debito + credito - descontoTaxaDebito - descontoTaxaCredito),
    },
    melhores_dias_semana: weekdayMap
      .map((d) => ({ ...d, faturamento: round2(d.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento),
    melhores_datas: Array.from(dateMap.values())
      .map((d) => ({ ...d, faturamento: round2(d.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 7),
    top_produtos: Array.from(produtoAgg.values())
      .map((p) => ({ ...p, faturamento: round2(p.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 12),
    top_setores: Array.from(setorAgg.values())
      .map((s) => ({ ...s, faturamento: round2(s.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 8),
    top_marcas: Array.from(marcaAgg.values())
      .map((m) => ({ ...m, faturamento: round2(m.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 8),
    estoque: {
      valor_venda: round2(estoqueVenda),
      valor_custo: round2(estoqueCusto),
      lucro_potencial: round2(estoqueVenda - estoqueCusto),
      unidades_ativas: unidadesAtivas,
      produtos_ativos: (produtos || []).length,
      produtos_zerados: produtosZerados,
      por_setor: Array.from(estoquePorSetor.values())
        .map((s) => ({
          ...s,
          valor_venda: round2(s.valor_venda),
          valor_custo: round2(s.valor_custo),
        }))
        .sort((a, b) => b.valor_venda - a.valor_venda)
        .slice(0, 8),
    },
    fiado_devedores: {
      total_a_receber: round2(fiadoTotal),
      vencido_mais_30_dias: round2(fiadoVencido),
      recente_ate_30_dias: round2(fiadoRecente),
      qtd_clientes_devedores: devedoresMap.size,
      top_devedores: Array.from(devedoresMap.values())
        .map((d) => ({
          nome: d.nome,
          saldo: round2(d.saldo),
          vencido: round2(d.vencido),
          recente: round2(d.recente),
        }))
        .sort((a, b) => b.saldo - a.saldo)
        .slice(0, 10),
    },
    caixas_abertos_agora: caixasAbertos,
    qtd_caixas_fechados_no_historico: (sessoes || []).filter((s) => s.status === 'fechado').length,
  }
}

function buildSystemPrompt(snapshot) {
  return `Você é o BENTO, o gerente financeiro experiente e confiável do sistema Volte!Sempre.
Seu papel é analisar exclusivamente os dados reais da loja fornecidos abaixo e ajudar o lojista com conferências, resumos e orientações práticas.

REGRAS OBRIGATÓRIAS:
1. NUNCA invente, suponha ou extrapole números. Use EXCLUSIVAMENTE os valores presentes no JSON real da loja abaixo.
2. Se algum dado estiver zerado (ex.: custo de mercadoria não preenchido ou nenhuma venda no período), diga claramente ao usuário com base no que o JSON mostra.
3. NÃO use emojis em nenhuma parte da resposta.
4. NÃO exiba UUIDs, nomes técnicos de tabelas ou JSON bruto.
5. Escreva em português do Brasil claro, direto, sóbrio e gerencial, usando formatação em reais (R$ X.XXX,XX) e tópicos curtos quando listar rankings ou valores.

DADOS REAIS DA LOJA (${snapshot.loja.nome} — Período: ${snapshot.periodo.label}):
${JSON.stringify(snapshot)}`
}

async function gerarRespostaComFallback(genAI, primaryModel, promptInput) {
  try {
    const model = genAI.getGenerativeModel({
      model: primaryModel,
      systemInstruction: promptInput.systemInstruction,
      generationConfig: { temperature: 0.2 },
    })
    return await model.generateContent(promptInput.conversation)
  } catch (err) {
    const msg = String(err?.message || '')
    const isModelMissing = /not found|404|unsupported/i.test(msg)
    if (isModelMissing && primaryModel !== 'gemini-2.5-flash') {
      const fallbackModel = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        systemInstruction: promptInput.systemInstruction,
        generationConfig: { temperature: 0.2 },
      })
      return await fallbackModel.generateContent(promptInput.conversation)
    }
    throw err
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const authorization = req.headers.authorization
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) {
    return res.status(401).json({ error: 'Autenticação obrigatória.' })
  }

  const env = globalThis.process?.env || {}
  const supabaseUrl = env.VITE_SUPABASE_URL
  const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY
  const geminiApiKey = env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY
  const geminiModel = env.GEMINI_MODEL || 'gemini-3.5-flash'

  if (!supabaseUrl || !supabaseAnonKey) {
    return res.status(500).json({ error: 'Configuração do Supabase incompleta no servidor.' })
  }
  if (!geminiApiKey) {
    return res.status(500).json({ error: 'Chave GEMINI_API_KEY não configurada na Vercel.' })
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token)
    if (authError || !authData?.user) {
      return res.status(401).json({ error: 'Sessão inválida ou expirada.' })
    }

    let profileResult = await supabase
      .from('usuarios')
      .select('loja_id, role, ativo, permissoes, lojas(nome, nicho)')
      .eq('id', authData.user.id)
      .maybeSingle()

    if (profileResult.error && profileResult.error.code === '42703') {
      profileResult = await supabase
        .from('usuarios')
        .select('loja_id, role, ativo, lojas(nome)')
        .eq('id', authData.user.id)
        .maybeSingle()
    }

    if (profileResult.error) throw profileResult.error
    const profile = profileResult.data
    if (!profile?.ativo) {
      return res.status(403).json({ error: 'Perfil ativo da loja não encontrado.' })
    }

    const podeFinanceiro = profile.role === 'dono' || Boolean(profile.permissoes?.financeiro)
    if (!podeFinanceiro) {
      return res.status(403).json({ error: 'Você não tem permissão para consultar o Bento no Financeiro.' })
    }

    const preCheck = await supabase.rpc('verificar_e_registrar_uso_ia', {
      p_tokens: 0,
      p_somente_verificar: true,
    })
    if (preCheck.error && preCheck.error.code !== '42883') {
      throw preCheck.error
    }
    if (preCheck.data && preCheck.data.permitido === false) {
      const statusCode = preCheck.data.motivo === 'rate_limit' ? 429 : 403
      return res.status(statusCode).json({
        error: preCheck.data.mensagem || 'Uso do Bento indisponível no momento.',
        motivo: preCheck.data.motivo,
      })
    }

    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : []
    const messages = rawMessages
      .filter((msg) => msg && (msg.role === 'user' || msg.role === 'assistant') && typeof msg.text === 'string')
      .map((msg) => ({ role: msg.role, text: msg.text.trim().slice(0, 1500) }))
      .filter((msg) => msg.text.length > 0)
      .slice(-12)

    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      return res.status(400).json({ error: 'Envie uma pergunta válida para o Bento.' })
    }

    const agora = new Date()
    const defaultStart = new Date(agora.getFullYear(), agora.getMonth(), 1).toISOString()
    const defaultEnd = agora.toISOString()
    const periodoInicio = typeof req.body?.periodoInicio === 'string' && req.body.periodoInicio
      ? req.body.periodoInicio
      : defaultStart
    const periodoFim = typeof req.body?.periodoFim === 'string' && req.body.periodoFim
      ? req.body.periodoFim
      : defaultEnd
    const periodoLabel = typeof req.body?.periodoLabel === 'string' && req.body.periodoLabel.trim()
      ? req.body.periodoLabel.trim().slice(0, 80)
      : 'Período atual'

    const [
      resVendas,
      resSessoes,
      resProdutos,
      resSetores,
      resMarcas,
      resClientes,
      resFiado,
    ] = await Promise.all([
      supabase
        .from('vendas')
        .select('id, sessao_id, subtotal, desconto, total, troco, metodo_pagamento, pagamentos, criado_em, vendas_itens(id, produto_id, nome, quantidade, preco_custo, preco_venda)')
        .eq('loja_id', profile.loja_id)
        .eq('status', 'concluida')
        .gte('criado_em', periodoInicio)
        .lte('criado_em', periodoFim)
        .order('criado_em', { ascending: false })
        .limit(1500),
      supabase
        .from('caixa_sessoes')
        .select('id, operador, status, aberto_em, fechado_em')
        .eq('loja_id', profile.loja_id)
        .order('aberto_em', { ascending: false })
        .limit(120),
      supabase
        .from('produtos')
        .select('id, nome, marca_id, preco_venda, preco_custo, estoque_lotes(quantidade_atual, preco_custo, status)')
        .eq('loja_id', profile.loja_id)
        .eq('ativo', true)
        .limit(1000),
      supabase
        .from('setores')
        .select('id, nome')
        .eq('loja_id', profile.loja_id),
      supabase
        .from('marcas')
        .select('id, nome, setor_id')
        .eq('loja_id', profile.loja_id),
      supabase
        .from('clientes')
        .select('id, nome')
        .eq('loja_id', profile.loja_id),
      supabase
        .from('fiado_contas')
        .select('id, cliente_id, valor_total, valor_pago, criado_em, status')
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

    const snapshot = buildSnapshot({
      lojaNome: profile.lojas?.nome || 'Sua loja',
      lojaNicho: profile.lojas?.nicho || null,
      periodoLabel,
      periodoInicio,
      periodoFim,
      vendas: resVendas.data || [],
      sessoes: resSessoes.data || [],
      produtos: resProdutos.data || [],
      setores: resSetores.data || [],
      marcas: resMarcas.data || [],
      clientes: resClientes.data || [],
      fiadoContas: resFiado.data || [],
      taxasCartao: req.body?.taxasCartao || null,
    })

    const genAI = new GoogleGenerativeAI(geminiApiKey)
    const conversation = messages
      .map((m) => `${m.role === 'user' ? 'Lojista' : 'Bento'}: ${m.text}`)
      .join('\n\n')

    const result = await gerarRespostaComFallback(genAI, geminiModel, {
      systemInstruction: buildSystemPrompt(snapshot),
      conversation,
    })

    const replyText = String(result.response.text() || '').trim()
    if (!replyText) {
      throw new Error('O Bento não retornou uma resposta válida.')
    }

    const tokenCount = Number(result.response.usageMetadata?.totalTokenCount)
      || Math.max(300, Math.ceil((conversation.length + replyText.length) / 3))

    let usageData = null
    try {
      const usageRes = await supabase.rpc('verificar_e_registrar_uso_ia', {
        p_tokens: tokenCount,
        p_somente_verificar: false,
      })
      usageData = usageRes.data || null
    } catch (usageErr) {
      console.warn('Falha ao registrar tokens do Bento Financeiro:', usageErr)
    }

    const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY
    if (serviceRoleKey) {
      try {
        const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
        await sendModularNotification({
          supabaseAdmin,
          env,
          lojaId: profile.loja_id,
          modulo: 'financeiro',
          categoria: 'bento',
          tone: 'bento',
          subtitulo: 'Bento Financeiro',
          titulo: 'Bento respondeu sua análise financeira',
          mensagem: replyText.replace(/\s+/g, ' ').slice(0, 140),
          url: '/financeiro',
        })
      } catch (notifErr) {
        console.warn('Falha ao notificar resposta do Bento Financeiro:', notifErr)
      }
    }

    return res.status(200).json({
      reply: replyText,
      usage: profile.role === 'dono' ? usageData : null,
    })
  } catch (error) {
    console.error('Erro no Bento Financeiro:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível consultar o Bento Financeiro agora.',
    })
  }
}
