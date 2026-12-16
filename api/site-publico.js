import { createClient } from '@supabase/supabase-js'
import { sendModularNotification } from '../lib/onesignalServer.js'
import {
  computeCardInstallmentPlan,
  evaluateSiteCheckoutReadiness,
  evaluateStoreCart,
  getBestVipUnitPriceForProduct,
  getSiteProductEligibility,
  isPromoActiveNow,
  matchDeliveryArea,
} from '../lib/sitePromocoesEngine.js'
import { compareVariantLabels } from '../lib/gradeUtils.js'

const PAID_STATUSES = new Set(['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'])
const CANCELED_STATUSES = new Set(['OVERDUE', 'REFUNDED', 'DELETED'])

function getAsaasBaseUrl(env) {
  if (env.ASAAS_API_URL) return String(env.ASAAS_API_URL).replace(/\/+$/, '')
  return String(env.ASAAS_ENVIRONMENT || 'production').toLowerCase() === 'sandbox'
    ? 'https://api-sandbox.asaas.com/v3'
    : 'https://api.asaas.com/v3'
}

async function asaasRequest({ baseUrl, apiKey, path, method = 'GET', body }) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      access_token: apiKey,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const firstError = Array.isArray(data?.errors) ? data.errors[0]?.description : null
    throw new Error(firstError || data?.message || 'Erro ao processar cobrança no Asaas.')
  }
  return data
}

function cleanDigits(value) {
  return String(value || '').replace(/\D/g, '')
}

function cleanText(value, maxLen = 200) {
  if (value === null || value === undefined) return ''
  return String(value).trim().slice(0, maxLen)
}

function isValidCpf(digits) {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false
  let sum = 0
  for (let i = 0; i < 9; i += 1) sum += Number(digits[i]) * (10 - i)
  let c1 = (sum * 10) % 11
  if (c1 === 10) c1 = 0
  if (c1 !== Number(digits[9])) return false
  sum = 0
  for (let i = 0; i < 10; i += 1) sum += Number(digits[i]) * (11 - i)
  let c2 = (sum * 10) % 11
  if (c2 === 10) c2 = 0
  return c2 === Number(digits[10])
}

function isValidCnpj(digits) {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  let sum = 0
  for (let i = 0; i < 12; i += 1) sum += Number(digits[i]) * w1[i]
  let rem = sum % 11
  if ((rem < 2 ? 0 : 11 - rem) !== Number(digits[12])) return false
  sum = 0
  for (let i = 0; i < 13; i += 1) sum += Number(digits[i]) * w2[i]
  rem = sum % 11
  return (rem < 2 ? 0 : 11 - rem) === Number(digits[13])
}

function isValidCpfCnpj(raw) {
  const digits = cleanDigits(raw)
  if (digits.length === 11) return isValidCpf(digits)
  if (digits.length === 14) return isValidCnpj(digits)
  return false
}

function getSplitPercent(env) {
  const parsed = Number(env.VOLTE_SITE_SPLIT_PERCENT ?? 5)
  if (!Number.isFinite(parsed) || parsed < 0) return 5
  return Math.min(50, Math.round((parsed + Number.EPSILON) * 100) / 100)
}

function formatDueDateBr(daysAhead = 0) {
  const dt = new Date(Date.now() + daysAhead * 86400000)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt)
}

function sanitizePublicPromo(promo) {
  return {
    id: promo.id,
    nome: promo.nome,
    selo_vip: promo.selo_vip,
    descricao: promo.descricao,
    tipo: promo.tipo,
    aplicacao: promo.aplicacao,
    // Nunca expõe código de cupom fechado na resposta pública; o cliente digita o código que recebeu
    tem_cupom: promo.aplicacao === 'cupom',
    valor_beneficio: Number(promo.valor_beneficio || 0),
    valor_minimo_pedido: Number(promo.valor_minimo_pedido || 0),
    produtos_ids: Array.isArray(promo.produtos_ids) ? promo.produtos_ids : [],
    inicio_em: promo.inicio_em || null,
    fim_em: promo.fim_em || null,
  }
}

function sanitizePublicPedido(pedido) {
  if (!pedido) return null
  return {
    id: pedido.id,
    codigo_pedido: pedido.codigo_pedido,
    token_acesso: pedido.token_acesso,
    modalidade_entrega: pedido.modalidade_entrega,
    itens: pedido.itens,
    subtotal: Number(pedido.subtotal || 0),
    desconto_vip: Number(pedido.desconto_vip || 0),
    taxa_entrega: Number(pedido.taxa_entrega || 0),
    total: Number(pedido.total || 0),
    promocao_nome: pedido.promocao_nome || null,
    cupom_codigo: pedido.cupom_codigo || null,
    metodo_pagamento: pedido.metodo_pagamento,
    status_pagamento: pedido.status_pagamento,
    status_pedido: pedido.status_pedido,
    asaas_invoice_url: pedido.asaas_invoice_url || null,
    asaas_bank_slip_url: pedido.asaas_bank_slip_url || null,
    pix_qr_code: pedido.pix_qr_code || null,
    pix_copia_cola: pedido.pix_copia_cola || null,
    pix_expiracao: pedido.pix_expiracao || null,
    reserva_expira_em: pedido.reserva_expira_em || null,
    pago_em: pedido.pago_em || null,
  }
}

async function resolvePublicStore(supabaseAdmin, rawSlug) {
  const slug = cleanText(rawSlug, 80).toLowerCase()
  if (!slug) return null

  let siteRes = await supabaseAdmin
    .from('site_lojas')
    .select('id, loja_id, slug, nome_exibicao, bio, banner_url, logo_url, whatsapp, instagram, retirada_ativa, endereco_retirada, instrucoes_retirada, publicado, cor_destaque, margem_seguranca_estoque, lojas!inner(ativa)')
    .eq('slug', slug)
    .eq('publicado', true)
    .maybeSingle()

  if (siteRes.error && siteRes.error.code === '42703') {
    siteRes = await supabaseAdmin
      .from('site_lojas')
      .select('id, loja_id, slug, nome_exibicao, bio, banner_url, logo_url, whatsapp, instagram, retirada_ativa, endereco_retirada, instrucoes_retirada, publicado, cor_destaque, lojas!inner(ativa)')
      .eq('slug', slug)
      .eq('publicado', true)
      .maybeSingle()
  }

  if (siteRes.error) throw siteRes.error
  const site = siteRes.data
  if (!site || !site.lojas?.ativa) return null
  return {
    ...site,
    margem_seguranca_estoque: Math.max(0, Number(site.margem_seguranca_estoque || 0)),
  }
}

async function loadPublicStoreCatalogData(supabaseAdmin, lojaId) {
  try {
    await supabaseAdmin.rpc('expirar_pedidos_site_vencidos', { p_loja_id: lojaId })
  } catch {
    // expiração oportunista não bloqueante
  }

  const [
    resProdutos,
    resConfigs,
    resMidias,
    resSetores,
    resMarcas,
    resPromos,
    resAreas,
    resAsaas,
  ] = await Promise.all([
    // Blindagem: nunca projeta preco_custo ou dados financeiros privados
    supabaseAdmin
      .from('produtos')
      .select('id, nome, preco_venda, estoque, imagem_url, marca_id, eh_produto_pai, produto_pai_id, variacao_label, atributos_grade')
      .eq('loja_id', lojaId)
      .eq('ativo', true)
      .or('estoque.gt.0,eh_produto_pai.eq.true')
      .order('nome', { ascending: true }),
    supabaseAdmin
      .from('site_produtos_config')
      .select('produto_id, publicado_site, destaque_vip, descricao_site, ordem')
      .eq('loja_id', lojaId),
    supabaseAdmin
      .from('site_produtos_midias')
      .select('id, produto_id, tipo, url, ordem')
      .eq('loja_id', lojaId)
      .order('ordem', { ascending: true })
      .order('criado_em', { ascending: true }),
    supabaseAdmin
      .from('setores')
      .select('id, nome')
      .eq('loja_id', lojaId)
      .order('nome', { ascending: true }),
    supabaseAdmin
      .from('marcas')
      .select('id, nome, setor_id')
      .eq('loja_id', lojaId)
      .order('nome', { ascending: true }),
    supabaseAdmin
      .from('site_promocoes')
      .select('*')
      .eq('loja_id', lojaId)
      .eq('ativa', true),
    supabaseAdmin
      .from('site_areas_entrega')
      .select('id, cidade, bairros_regiao, taxa_entrega, valor_minimo_pedido, prazo_estimado, ativa')
      .eq('loja_id', lojaId)
      .eq('ativa', true)
      .order('cidade', { ascending: true }),
    supabaseAdmin
      .from('site_asaas_contas')
      .select('asaas_wallet_id, asaas_api_key, status_aprovacao')
      .eq('loja_id', lojaId)
      .maybeSingle(),
  ])

  if (resProdutos.error) throw resProdutos.error
  if (resConfigs.error) throw resConfigs.error
  if (resMidias.error) throw resMidias.error
  if (resSetores.error) throw resSetores.error
  if (resMarcas.error) throw resMarcas.error
  if (resPromos.error) throw resPromos.error
  if (resAreas.error) throw resAreas.error
  if (resAsaas.error) throw resAsaas.error

  return {
    produtosRaw: resProdutos.data || [],
    configs: resConfigs.data || [],
    midias: resMidias.data || [],
    setores: resSetores.data || [],
    marcas: resMarcas.data || [],
    promocoesRaw: resPromos.data || [],
    areasEntrega: resAreas.data || [],
    asaasConta: resAsaas.data || null,
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const env = globalThis.process?.env || {}
  const supabaseUrl = env.VITE_SUPABASE_URL
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ error: 'Configuração pública de vitrine indisponível no servidor.' })
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const action = req.method === 'GET'
    ? cleanText(req.query?.action || 'obter_vitrine', 50)
    : cleanText(req.body?.action || 'obter_vitrine', 50)
  const slug = req.method === 'GET'
    ? cleanText(req.query?.slug, 80)
    : cleanText(req.body?.slug, 80)

  try {
    // ========================================================================
    // 1. CONSULTAR STATUS DE PEDIDO DO COMPRADOR + SYNC ATIVO ASAAS
    // ========================================================================
    if (action === 'consultar_pedido') {
      const pedidoId = cleanText(req.body?.pedido_id || req.query?.pedido_id, 64)
      const tokenAcesso = cleanText(req.body?.token_acesso || req.query?.token_acesso, 64)
      if (!pedidoId || !tokenAcesso) {
        return res.status(400).json({ error: 'Identificação do pedido inválida.' })
      }

      const { data: pedido, error: errPed } = await supabaseAdmin
        .from('site_pedidos')
        .select('*')
        .eq('id', pedidoId)
        .eq('token_acesso', tokenAcesso)
        .maybeSingle()
      if (errPed) throw errPed
      if (!pedido) return res.status(404).json({ error: 'Pedido não encontrado.' })

      if (pedido.status_pagamento === 'pendente' && pedido.asaas_payment_id) {
        const { data: contaAsaas } = await supabaseAdmin
          .from('site_asaas_contas')
          .select('asaas_api_key')
          .eq('loja_id', pedido.loja_id)
          .maybeSingle()

        const checkKey = contaAsaas?.asaas_api_key || String(env.ASAAS_API_KEY || '').trim()
        if (checkKey) {
          try {
            const payment = await asaasRequest({
              baseUrl: getAsaasBaseUrl(env),
              apiKey: checkKey,
              path: `/payments/${pedido.asaas_payment_id}`,
            })
            const status = String(payment?.status || '').toUpperCase()
            if (PAID_STATUSES.has(status)) {
              await supabaseAdmin.rpc('confirmar_pedido_site_venda', { p_pedido_id: pedido.id })
            } else if (CANCELED_STATUSES.has(status)) {
              await supabaseAdmin.rpc('liberar_estoque_pedido_site', {
                p_pedido_id: pedido.id,
                p_novo_status_pagamento: status === 'REFUNDED' ? 'estornado' : 'cancelado',
                p_novo_status_pedido: 'cancelado',
              })
            }
          } catch {
            // mantém estado atual caso Asaas oscile momentaneamente
          }
        }
      }

      const { data: freshPedido } = await supabaseAdmin
        .from('site_pedidos')
        .select('*')
        .eq('id', pedido.id)
        .single()

      return res.status(200).json({
        ok: true,
        pedido: sanitizePublicPedido(freshPedido || pedido),
      })
    }

    const site = await resolvePublicStore(supabaseAdmin, slug)
    if (!site) {
      return res.status(404).json({
        error: 'Loja não encontrada ou vitrine temporariamente pausada.',
      })
    }

    const catalog = await loadPublicStoreCatalogData(supabaseAdmin, site.loja_id)
    const now = new Date()
    const configMap = new Map(catalog.configs.map((c) => [c.produto_id, c]))
    const marcaMap = new Map(catalog.marcas.map((m) => [m.id, m]))
    const setorMap = new Map(catalog.setores.map((s) => [s.id, s]))

    const midiasPorProduto = new Map()
    for (const m of catalog.midias) {
      if (!midiasPorProduto.has(m.produto_id)) midiasPorProduto.set(m.produto_id, [])
      midiasPorProduto.get(m.produto_id).push({
        id: m.id,
        tipo: m.tipo,
        url: m.url,
        ordem: m.ordem,
      })
    }

    const promocoesVigentes = catalog.promocoesRaw.filter((p) => isPromoActiveNow(p, now))
    const margemSeguranca = Math.max(0, Number(site.margem_seguranca_estoque || 0))
    const readiness = evaluateSiteCheckoutReadiness({
      site,
      asaasConta: catalog.asaasConta,
      areasEntrega: catalog.areasEntrega,
    })

    const parentMetaMap = new Map()
    for (const prod of catalog.produtosRaw) {
      if (prod.eh_produto_pai) {
        parentMetaMap.set(prod.id, prod)
      }
    }

    const produtosVisiveis = catalog.produtosRaw
      .reduce((acc, prod) => {
        if (prod.eh_produto_pai) return acc
        const cfg = configMap.get(prod.id)
        if (cfg && cfg.publicado_site === false) return acc

        const eligibility = getSiteProductEligibility({ ...prod, ativo: true }, margemSeguranca)
        if (!eligibility.eligible) return acc

        const parentCfg = prod.produto_pai_id ? configMap.get(prod.produto_pai_id) : null
        if (parentCfg && parentCfg.publicado_site === false) return acc

        const prodComSaldoSite = {
          ...prod,
          estoque: eligibility.estoqueDisponivelSite,
        }
        const marca = prod.marca_id ? marcaMap.get(prod.marca_id) : null
        const setor = marca?.setor_id ? setorMap.get(marca.setor_id) : null
        const precoInfo = getBestVipUnitPriceForProduct(prodComSaldoSite, promocoesVigentes, now)
        const extraMidias = midiasPorProduto.get(prod.id) || []
        const parentMidias = prod.produto_pai_id ? (midiasPorProduto.get(prod.produto_pai_id) || []) : []
        const parentProd = prod.produto_pai_id ? parentMetaMap.get(prod.produto_pai_id) : null
        const galeria = []
        const mainImg = prod.imagem_url || parentProd?.imagem_url || null
        if (mainImg) {
          galeria.push({ id: `main-${prod.id}`, tipo: 'imagem', url: mainImg })
        }
        for (const item of [...extraMidias, ...parentMidias]) {
          if (item.url && !galeria.some((g) => g.url === item.url)) galeria.push(item)
        }

        acc.push({
          id: prod.id,
          nome: prod.nome,
          produto_pai_id: prod.produto_pai_id || null,
          variacao_label: prod.variacao_label || null,
          atributos_grade: prod.atributos_grade || null,
          preco_venda: Number(prod.preco_venda || 0),
          preco_vip: precoInfo.precoFinal < precoInfo.precoOriginal ? precoInfo.precoFinal : null,
          selo_vip: precoInfo.promoBadge || (cfg?.destaque_vip ? 'VIP' : null) || (parentCfg?.destaque_vip ? 'VIP' : null),
          destaque_vip: Boolean(cfg?.destaque_vip || parentCfg?.destaque_vip || precoInfo.promoBadge),
          descricao_site: cfg?.descricao_site || parentCfg?.descricao_site || null,
          estoque: eligibility.estoqueDisponivelSite,
          imagem_url: mainImg,
          galeria,
          marca_id: marca?.id || null,
          marca_nome: marca?.nome || null,
          setor_id: setor?.id || null,
          setor_nome: setor?.nome || 'Outros',
        })
        return acc
      }, [])

    const productsById = new Map(produtosVisiveis.map((p) => [p.id, p]))

    // ========================================================================
    // 2. OBTER VITRINE EXCLUSIVA DA LOJA
    // ========================================================================
    if (action === 'obter_vitrine') {
      const variacoesPorPai = new Map()
      const produtosVitrine = []

      for (const item of produtosVisiveis) {
        if (item.produto_pai_id && parentMetaMap.has(item.produto_pai_id)) {
          const lista = variacoesPorPai.get(item.produto_pai_id) || []
          lista.push(item)
          variacoesPorPai.set(item.produto_pai_id, lista)
        }
      }

      const paisAgrupados = new Set()
      for (const prodPai of parentMetaMap.values()) {
        const variacoes = [...(variacoesPorPai.get(prodPai.id) || [])].sort((a, b) =>
          compareVariantLabels(a.variacao_label || a.nome, b.variacao_label || b.nome),
        )
        if (variacoes.length === 0) continue
        paisAgrupados.add(prodPai.id)

        const cfgPai = configMap.get(prodPai.id)
        const extraMidiasPai = midiasPorProduto.get(prodPai.id) || []
        const galeriaPai = []
        const mainImgPai = prodPai.imagem_url || variacoes[0]?.imagem_url || null
        if (mainImgPai) {
          galeriaPai.push({ id: `main-${prodPai.id}`, tipo: 'imagem', url: mainImgPai })
        }
        for (const item of extraMidiasPai) {
          if (item.url && !galeriaPai.some((g) => g.url === item.url)) galeriaPai.push(item)
        }

        const marca = prodPai.marca_id ? marcaMap.get(prodPai.marca_id) : null
        const setor = marca?.setor_id ? setorMap.get(marca.setor_id) : null
        const precosVenda = variacoes.map((v) => Number(v.preco_venda || 0))
        const precosVip = variacoes.map((v) => v.preco_vip).filter((v) => v !== null && v > 0)
        const promoDestaque = variacoes.find((v) => v.selo_vip)?.selo_vip || null

        produtosVitrine.push({
          id: prodPai.id,
          nome: prodPai.nome,
          eh_grade: true,
          variacoes,
          preco_venda: Math.min(...precosVenda),
          preco_max: Math.max(...precosVenda),
          preco_vip: precosVip.length > 0 ? Math.min(...precosVip) : null,
          selo_vip: promoDestaque || (cfgPai?.destaque_vip ? 'VIP' : null),
          destaque_vip: Boolean(cfgPai?.destaque_vip || promoDestaque),
          descricao_site: cfgPai?.descricao_site || variacoes[0]?.descricao_site || null,
          estoque: variacoes.reduce((acc, v) => acc + Number(v.estoque || 0), 0),
          imagem_url: mainImgPai,
          galeria: galeriaPai.length > 0 ? galeriaPai : (variacoes[0]?.galeria || []),
          marca_id: marca?.id || variacoes[0]?.marca_id || null,
          marca_nome: marca?.nome || variacoes[0]?.marca_nome || null,
          setor_id: setor?.id || variacoes[0]?.setor_id || null,
          setor_nome: setor?.nome || variacoes[0]?.setor_nome || 'Outros',
        })
      }

      for (const item of produtosVisiveis) {
        if (!item.produto_pai_id || !paisAgrupados.has(item.produto_pai_id)) {
          produtosVitrine.push({
            ...item,
            eh_grade: false,
            variacoes: [],
          })
        }
      }

      produtosVitrine.sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'))

      return res.status(200).json({
        ok: true,
        site: {
          slug: site.slug,
          nome_exibicao: site.nome_exibicao,
          bio: site.bio,
          banner_url: site.banner_url,
          logo_url: site.logo_url,
          whatsapp: site.whatsapp,
          instagram: site.instagram,
          retirada_ativa: Boolean(site.retirada_ativa),
          retirada_valida: readiness.retiradaValida,
          endereco_retirada: site.endereco_retirada,
          instrucoes_retirada: site.instrucoes_retirada,
          cor_destaque: site.cor_destaque || '#FFD60A',
          margem_seguranca_estoque: margemSeguranca,
          recebimento_ativo: readiness.pagamentosLiberados,
          pagamentos_liberados: readiness.pagamentosLiberados,
          asaas_status: readiness.asaasStatus,
          logistica_configurada: readiness.logisticaConfigurada,
          entrega_valida: readiness.entregaValida,
          compras_liberadas: readiness.comprasLiberadas,
          motivo_bloqueio_compras: readiness.motivoBloqueioPublico,
        },
        setores: catalog.setores,
        produtos: produtosVitrine,
        promocoes: promocoesVigentes.map(sanitizePublicPromo),
        areas_entrega: catalog.areasEntrega,
      })
    }

    // ========================================================================
    // 3. VALIDAR CARRINHO + CUPOM VIP + ÁREA DE ENTREGA NO SERVIDOR
    // ========================================================================
    if (action === 'validar_carrinho') {
      const modalidade = req.body?.modalidade === 'entrega' ? 'entrega' : 'retirada'
      const areaId = cleanText(req.body?.area_entrega_id, 64)
      const cidade = cleanText(req.body?.cidade, 100)
      const bairro = cleanText(req.body?.bairro, 100)
      const areaMatch = areaId
        ? catalog.areasEntrega.find((a) => a.id === areaId) || null
        : matchDeliveryArea(catalog.areasEntrega, cidade, bairro).matched

      const evalRes = evaluateStoreCart({
        items: req.body?.itens || [],
        productsById,
        promocoes: promocoesVigentes,
        cupomCodigo: req.body?.cupom_codigo || '',
        modalidade,
        areaEntrega: areaMatch,
        now,
      })

      return res.status(200).json({
        ok: true,
        area_entrega: areaMatch,
        resumo: evalRes,
      })
    }

    // ========================================================================
    // 4. CRIAR CHECKOUT ATÔMICO (RESERVA DE ESTOQUE + COBRANÇA ASAAS + SPLIT)
    // ========================================================================
    if (action === 'criar_checkout') {
      if (!readiness.pagamentosLiberados) {
        return res.status(403).json({
          error: readiness.motivoBloqueioPublico
            || 'Esta loja está concluindo a ativação dos pagamentos online e será liberada em breve.',
        })
      }

      if (!readiness.logisticaConfigurada) {
        return res.status(400).json({
          error: readiness.motivoBloqueioPublico
            || 'Esta loja ainda está configurando retirada no local e entrega regional.',
        })
      }

      const modalidade = req.body?.modalidade === 'entrega' ? 'entrega' : 'retirada'
      const metodoPagamento = cleanText(req.body?.metodo_pagamento, 20).toUpperCase()
      if (!['PIX', 'CREDIT_CARD'].includes(metodoPagamento)) {
        return res.status(400).json({ error: 'Selecione Pix ou Cartão de Crédito para concluir o pedido.' })
      }

      if (modalidade === 'retirada' && !readiness.retiradaValida) {
        return res.status(400).json({ error: 'Esta loja não está com retirada no local configurada para pedidos online.' })
      }

      if (modalidade === 'entrega' && !readiness.entregaValida) {
        return res.status(400).json({ error: 'Esta loja não possui áreas de entrega regional ativas no momento.' })
      }

      const clienteNome = cleanText(req.body?.cliente?.nome, 120)
      const clienteCpfCnpj = cleanDigits(req.body?.cliente?.cpf_cnpj)
      const clienteTelefone = cleanDigits(req.body?.cliente?.telefone)
      const clienteEmail = cleanText(req.body?.cliente?.email, 140) || null

      if (!clienteNome || !isValidCpfCnpj(clienteCpfCnpj) || clienteTelefone.length < 10) {
        return res.status(400).json({
          error: 'Informe Nome completo, CPF ou CNPJ válido e WhatsApp com DDD.',
        })
      }

      const enderecoEntrega = req.body?.endereco || {}
      let areaMatch = null
      if (modalidade === 'entrega') {
        const areaId = cleanText(req.body?.area_entrega_id, 64)
        areaMatch = areaId
          ? catalog.areasEntrega.find((a) => a.id === areaId) || null
          : matchDeliveryArea(catalog.areasEntrega, enderecoEntrega.cidade, enderecoEntrega.bairro).matched

        if (!areaMatch) {
          return res.status(400).json({
            error: 'Não encontramos entrega local disponível para a cidade informada.',
          })
        }
        if (!cleanText(enderecoEntrega.logradouro, 140) || !cleanText(enderecoEntrega.numero, 20)) {
          return res.status(400).json({
            error: 'Preencha Rua/Avenida e Número para entrega.',
          })
        }
      }

      const asaasConta = catalog.asaasConta
      if (!asaasConta?.asaas_wallet_id && !asaasConta?.asaas_api_key) {
        return res.status(400).json({
          error: 'Os recebimentos online desta loja ainda estão sendo finalizados. Use o WhatsApp da loja para combinar o pedido.',
        })
      }

      const evalRes = evaluateStoreCart({
        items: req.body?.itens || [],
        productsById,
        promocoes: promocoesVigentes,
        cupomCodigo: req.body?.cupom_codigo || '',
        modalidade,
        areaEntrega: areaMatch,
        now,
      })

      if (evalRes.stockErrors.length > 0) {
        return res.status(409).json({
          error: evalRes.stockErrors[0],
          stock_errors: evalRes.stockErrors,
        })
      }

      if (evalRes.itensCalculados.length === 0) {
        return res.status(400).json({ error: 'Sua sacola está vazia.' })
      }

      if (!evalRes.entregaLiberada && modalidade === 'entrega') {
        return res.status(400).json({
          error: `Falta R$ ${evalRes.faltaParaMinimoEntrega.toFixed(2).replace('.', ',')} para atingir o pedido mínimo de entrega desta região.`,
        })
      }

      if (evalRes.total < 5) {
        return res.status(400).json({
          error: 'O valor final do pedido para cobrança online deve ser de pelo menos R$ 5,00.',
        })
      }

      const cardPlan = metodoPagamento === 'CREDIT_CARD'
        ? computeCardInstallmentPlan(evalRes.total, req.body?.parcelas || 1)
        : null
      const valorFinalCobranca = cardPlan ? cardPlan.totalComJuros : evalRes.total

      const splitPercent = getSplitPercent(env)
      const masterAsaasKey = String(env.ASAAS_API_KEY || '').trim()
      const volteWalletId = String(env.VOLTE_ASAAS_WALLET_ID || '').trim()
      const chargeApiKey = asaasConta.asaas_api_key || masterAsaasKey

      if (!chargeApiKey) {
        return res.status(500).json({ error: 'Gateway Asaas não configurado no servidor.' })
      }

      const splitValor = Math.round(((valorFinalCobranca * splitPercent) / 100 + Number.EPSILON) * 100) / 100
      const codigoPedido = `VS-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Date.now().toString(36).slice(-4).toUpperCase()}`
      const reservaExpiraEm = new Date(Date.now() + 45 * 60000).toISOString()

      const { data: pedidoCriado, error: errInsPed } = await supabaseAdmin
        .from('site_pedidos')
        .insert({
          loja_id: site.loja_id,
          codigo_pedido: codigoPedido,
          cliente_nome: clienteNome,
          cliente_cpf_cnpj: clienteCpfCnpj,
          cliente_telefone: clienteTelefone,
          cliente_email: clienteEmail,
          modalidade_entrega: modalidade,
          area_entrega_id: areaMatch?.id || null,
          endereco_entrega: modalidade === 'entrega'
            ? {
                cidade: cleanText(enderecoEntrega.cidade || areaMatch?.cidade, 100),
                bairro: cleanText(enderecoEntrega.bairro, 100),
                logradouro: cleanText(enderecoEntrega.logradouro, 140),
                numero: cleanText(enderecoEntrega.numero, 20),
                complemento: cleanText(enderecoEntrega.complemento, 80),
                cep: cleanDigits(enderecoEntrega.cep).slice(0, 8),
              }
            : null,
          itens: evalRes.itensCalculados,
          subtotal: evalRes.subtotal,
          desconto_vip: evalRes.descontoVip,
          taxa_entrega: evalRes.taxaEntrega,
          total: valorFinalCobranca,
          promocao_id: evalRes.promocaoAplicada?.id || null,
          promocao_nome: evalRes.promocaoAplicada?.nome || null,
          cupom_codigo: evalRes.cupomAplicado || null,
          metodo_pagamento: metodoPagamento,
          status_pagamento: 'pendente',
          status_pedido: 'aguardando_pagamento',
          split_volte_percentual: volteWalletId ? splitPercent : 0,
          split_volte_valor: volteWalletId ? splitValor : 0,
          reserva_expira_em: reservaExpiraEm,
        })
        .select('*')
        .single()
      if (errInsPed) throw errInsPed

      // Reserva atômica de estoque no banco (zero overselling concorrente)
      const { error: errReserva } = await supabaseAdmin.rpc('reservar_estoque_pedido_site', {
        p_loja_id: site.loja_id,
        p_pedido_id: pedidoCriado.id,
        p_itens: evalRes.itensCalculados.map((i) => ({
          produto_id: i.produto_id,
          quantidade: i.quantidade,
        })),
      })

      if (errReserva) {
        await supabaseAdmin.from('site_pedidos').delete().eq('id', pedidoCriado.id)
        const rawMsg = String(errReserva.message || '')
        const cleanMsg = rawMsg.includes('ESTOQUE_INSUFICIENTE:')
          ? rawMsg.split('ESTOQUE_INSUFICIENTE:')[1].trim()
          : 'Um ou mais itens acabaram de esgotar. Revise sua sacola.'
        return res.status(409).json({ error: cleanMsg })
      }

      // Criação do cliente e cobrança no Asaas (rollback de reserva se falhar)
      try {
        const baseUrl = getAsaasBaseUrl(env)

        const searchCust = await asaasRequest({
          baseUrl,
          apiKey: chargeApiKey,
          path: `/customers?cpfCnpj=${encodeURIComponent(clienteCpfCnpj)}`,
        }).catch(() => ({ data: [] }))

        let customerId = searchCust?.data?.[0]?.id || null
        if (!customerId) {
          const createdCustomer = await asaasRequest({
            baseUrl,
            apiKey: chargeApiKey,
            path: '/customers',
            method: 'POST',
            body: {
              name: clienteNome,
              cpfCnpj: clienteCpfCnpj,
              mobilePhone: clienteTelefone,
              ...(clienteEmail ? { email: clienteEmail } : {}),
            },
          })
          customerId = createdCustomer.id
        }

        const splitList = []
        if (asaasConta.asaas_api_key && volteWalletId && splitPercent > 0) {
          splitList.push({
            walletId: volteWalletId,
            percentualValue: splitPercent,
          })
        } else if (!asaasConta.asaas_api_key && asaasConta.asaas_wallet_id) {
          const lojaShare = Math.max(1, Number((100 - (volteWalletId ? splitPercent : 0)).toFixed(2)))
          splitList.push({
            walletId: asaasConta.asaas_wallet_id,
            percentualValue: lojaShare,
          })
        }

        const paymentPayload = {
          customer: customerId,
          billingType: metodoPagamento,
          dueDate: formatDueDateBr(0),
          description: cardPlan && cardPlan.parcelas > 1
            ? `Pedido ${codigoPedido} (${cardPlan.parcelas}x) — ${site.nome_exibicao}`
            : `Pedido ${codigoPedido} — ${site.nome_exibicao}`,
          externalReference: `SITE|${pedidoCriado.id}|${site.loja_id}`,
          ...(metodoPagamento === 'CREDIT_CARD' && cardPlan && cardPlan.parcelas > 1
            ? {
                installmentCount: cardPlan.parcelas,
                totalValue: cardPlan.totalComJuros,
              }
            : {
                value: valorFinalCobranca,
              }),
          ...(splitList.length > 0 ? { split: splitList } : {}),
        }

        const paymentRes = await asaasRequest({
          baseUrl,
          apiKey: chargeApiKey,
          path: '/payments',
          method: 'POST',
          body: paymentPayload,
        })

        let pixQrCode = null
        let pixCopiaCola = null
        let pixExpiracao = null

        if (metodoPagamento === 'PIX' && paymentRes?.id) {
          try {
            const pixData = await asaasRequest({
              baseUrl,
              apiKey: chargeApiKey,
              path: `/payments/${paymentRes.id}/pixQrCode`,
            })
            pixQrCode = pixData?.encodedImage || null
            pixCopiaCola = pixData?.payload || null
            pixExpiracao = pixData?.expirationDate || null
          } catch {
            // fallback fica disponível pelo invoiceUrl
          }
        }

        const { data: updatedPed, error: errUpdPed } = await supabaseAdmin
          .from('site_pedidos')
          .update({
            asaas_payment_id: paymentRes.id,
            asaas_invoice_url: paymentRes.invoiceUrl || null,
            asaas_bank_slip_url: paymentRes.bankSlipUrl || null,
            pix_qr_code: pixQrCode,
            pix_copia_cola: pixCopiaCola,
            pix_expiracao: pixExpiracao,
            atualizado_em: new Date().toISOString(),
          })
          .eq('id', pedidoCriado.id)
          .select('*')
          .single()
        if (errUpdPed) throw errUpdPed

        try {
          await sendModularNotification({
            supabaseAdmin,
            env,
            lojaId: site.loja_id,
            modulo: 'site_proprio',
            onlyOwner: false,
            categoria: 'venda',
            tone: 'bento',
            subtitulo: 'Novo pedido no site',
            titulo: `Pedido ${codigoPedido} recebido`,
            mensagem: `${clienteNome} reservou R$ ${valorFinalCobranca.toFixed(2).replace('.', ',')} (${metodoPagamento}).`,
            url: '/meu-site?aba=pedidos',
          })
        } catch {
          // notificação não bloqueante
        }

        return res.status(200).json({
          ok: true,
          pedido: sanitizePublicPedido(updatedPed),
        })
      } catch (asaasErr) {
        // Devolve reserva de estoque caso a geração da cobrança falhe
        try {
          await supabaseAdmin.rpc('liberar_estoque_pedido_site', {
            p_pedido_id: pedidoCriado.id,
            p_novo_status_pagamento: 'cancelado',
            p_novo_status_pedido: 'cancelado',
          })
        } catch {
          // garante resposta ao usuário mesmo se liberação falhar
        }
        return res.status(502).json({
          error: asaasErr?.message || 'Não foi possível gerar a cobrança agora. Nenhum item foi cobrado.',
        })
      }
    }

    return res.status(400).json({ error: 'Ação não reconhecida em site-publico.' })
  } catch (error) {
    console.error('Erro em api/site-publico:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível carregar os dados públicos desta loja.',
    })
  }
}
