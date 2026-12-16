export const VIP_PROMO_TEMPLATES = [
  {
    key: 'cupom_primeira_compra',
    tituloModelo: 'Cupom VIP Primeira Compra',
    resumoModelo: '10% de desconto com código VIP10 em pedidos a partir de R$ 100,00.',
    nome: 'Boas-vindas VIP — 10% OFF',
    selo_vip: 'VIP 1ª COMPRA',
    descricao: 'Benefício especial para novos clientes fecharem o primeiro pedido no site.',
    tipo: 'desconto_percentual',
    aplicacao: 'cupom',
    codigo_cupom: 'VIP10',
    valor_beneficio: 10,
    valor_minimo_pedido: 100,
    limite_usos: 100,
    duracao_horas: null,
  },
  {
    key: 'desconto_progressivo',
    tituloModelo: 'Desconto Progressivo no Carrinho',
    resumoModelo: '15% OFF automático para pedidos acima de R$ 300,00.',
    nome: 'Carrinho VIP acima de R$ 300',
    selo_vip: 'VIP 15% OFF',
    descricao: 'Aplicado automaticamente no carrinho quando o cliente atinge o valor mínimo.',
    tipo: 'desconto_percentual',
    aplicacao: 'automatica',
    codigo_cupom: '',
    valor_beneficio: 15,
    valor_minimo_pedido: 300,
    limite_usos: null,
    duracao_horas: null,
  },
  {
    key: 'frete_gratis_local',
    tituloModelo: 'Entrega Local Grátis acima de R$ X',
    resumoModelo: 'Zera a taxa de entrega regional automaticamente acima de R$ 200,00.',
    nome: 'Entrega Local Grátis VIP',
    selo_vip: 'FRETE GRÁTIS VIP',
    descricao: 'Incentiva pedidos maiores liberando entrega local gratuita na sua região.',
    tipo: 'frete_gratis',
    aplicacao: 'automatica',
    codigo_cupom: '',
    valor_beneficio: 0,
    valor_minimo_pedido: 200,
    limite_usos: null,
    duracao_horas: null,
  },
  {
    key: 'oferta_relampago',
    tituloModelo: 'Oferta Relâmpago VIP com Prazo',
    resumoModelo: 'R$ 25,00 de desconto por 48 horas em compras a partir de R$ 150,00.',
    nome: 'Oferta Relâmpago VIP (48h)',
    selo_vip: 'RELÂMPAGO VIP',
    descricao: 'Desconto direto com contagem de validade para acelerar decisões no mesmo dia.',
    tipo: 'desconto_fixo',
    aplicacao: 'automatica',
    codigo_cupom: '',
    valor_beneficio: 25,
    valor_minimo_pedido: 150,
    limite_usos: 50,
    duracao_horas: 48,
  },
  {
    key: 'selecao_preco_vip',
    tituloModelo: 'Seleção VIP com Preço Especial',
    resumoModelo: 'Preço promocional fixo nos produtos selecionados por tempo determinado.',
    nome: 'Seleção Exclusiva Preço VIP',
    selo_vip: 'PREÇO VIP',
    descricao: 'Escolha produtos específicos do catálogo para ganhar destaque e preço VIP.',
    tipo: 'preco_promocional',
    aplicacao: 'automatica',
    codigo_cupom: '',
    valor_beneficio: 49.9,
    valor_minimo_pedido: 0,
    limite_usos: null,
    duracao_horas: 168,
  },
]

export const MIN_VALID_PRODUCTS_FOR_SITE = 10

const TEST_OR_DRAFT_KEYWORDS_RE =
  /\b(teste|testes|test|testando|exemplo|exemplos|rascunho|rascunhos|demo|ficticio|dummy|sample|placeholder|asdf|qwerty)\b/i
const TEST_OR_DRAFT_REPEAT_RE = /^([a-z0-9])\1{2,}$/i
const TEST_OR_DRAFT_TOKEN_REPEAT_RE = /\b(aaa+|xxx+|zzz+|123456)\b/i

export function normalizeSearchText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function isTestOrDraftProductName(nome) {
  const norm = normalizeSearchText(nome)
  const alnum = norm.replace(/[^a-z0-9]/g, '')
  if (alnum.length < 2) return true
  if (TEST_OR_DRAFT_KEYWORDS_RE.test(norm)) return true
  if (TEST_OR_DRAFT_REPEAT_RE.test(alnum)) return true
  if (TEST_OR_DRAFT_TOKEN_REPEAT_RE.test(norm)) return true
  return false
}

export function isValidProductForSiteCreation(prod) {
  if (!prod || prod.ativo === false) return false
  if (prod.eh_produto_pai) return false
  if (Number(prod.preco_venda || 0) <= 0) return false
  if (isTestOrDraftProductName(prod.nome)) return false
  return true
}

export function getSiteProductEligibility(prod, margemSeguranca = 0) {
  const margem = Math.max(0, Number.parseInt(String(margemSeguranca || 0), 10) || 0)
  const estoqueBruto = Math.max(0, Number(prod?.estoque || 0))
  const estoqueDisponivelSite = Math.max(0, estoqueBruto - margem)

  if (!prod || prod.ativo === false) {
    return {
      eligible: false,
      estoqueDisponivelSite: 0,
      motivoBloqueio: 'inativo',
      motivoLabel: 'Produto inativo',
    }
  }
  if (prod.eh_produto_pai) {
    return {
      eligible: false,
      estoqueDisponivelSite: 0,
      motivoBloqueio: 'produto_pai',
      motivoLabel: 'Container de grade',
    }
  }
  if (Number(prod.preco_venda || 0) <= 0) {
    return {
      eligible: false,
      estoqueDisponivelSite: 0,
      motivoBloqueio: 'sem_preco',
      motivoLabel: 'Sem preço de venda válido',
    }
  }
  if (isTestOrDraftProductName(prod.nome)) {
    return {
      eligible: false,
      estoqueDisponivelSite: 0,
      motivoBloqueio: 'cadastro_teste',
      motivoLabel: 'Cadastro de teste/rascunho',
    }
  }
  if (estoqueDisponivelSite <= 0) {
    return {
      eligible: false,
      estoqueDisponivelSite: 0,
      motivoBloqueio: 'sem_estoque_ou_margem',
      motivoLabel: estoqueBruto <= 0 ? 'Esgotado' : 'Reservado na margem do balcão',
    }
  }
  return {
    eligible: true,
    estoqueDisponivelSite,
    motivoBloqueio: null,
    motivoLabel: null,
  }
}

export function evaluateSiteCheckoutReadiness({ site, asaasConta, areasEntrega = [] }) {
  const asaasStatus = asaasConta?.status_aprovacao || 'nao_configurada'
  const temCredencialAsaas = Boolean(asaasConta && (asaasConta.asaas_wallet_id || asaasConta.asaas_api_key))
  const pagamentosLiberados = Boolean(temCredencialAsaas && asaasStatus === 'aprovada')

  const retiradaValida = Boolean(
    site?.retirada_ativa
    && String(site?.endereco_retirada || '').trim().length >= 5,
  )
  const entregaValida = (Array.isArray(areasEntrega) ? areasEntrega : []).some(
    (a) => a && a.ativa !== false && String(a.cidade || '').trim().length >= 2,
  )
  const logisticaConfigurada = retiradaValida || entregaValida
  const comprasLiberadas = pagamentosLiberados && logisticaConfigurada

  let motivoBloqueioPublico = ''
  if (!pagamentosLiberados) {
    motivoBloqueioPublico =
      'Esta loja está concluindo a ativação dos pagamentos online e será liberada para compras em breve.'
  } else if (!logisticaConfigurada) {
    motivoBloqueioPublico =
      'Esta loja está finalizando as opções de retirada no local e entrega regional. As compras serão liberadas em breve.'
  }

  const pendenciasLojista = []
  if (!pagamentosLiberados) {
    let titulo = 'Configure sua conta de recebimentos Asaas'
    let descricao =
      'Crie sua subconta Asaas ou vincule seu Wallet ID para liberar Pix e Cartão de Crédito na vitrine. Taxa única de 5% por venda paga, sem mensalidade extra.'
    if (temCredencialAsaas && asaasStatus === 'em_analise') {
      titulo = 'Subconta Asaas aguardando aprovação'
      descricao =
        'Sua subconta Asaas está em análise cadastral. Por segurança, o checkout público fica bloqueado até a liberação e você pode acompanhar o status na aba Recebimentos.'
    } else if (temCredencialAsaas && asaasStatus === 'rejeitada') {
      titulo = 'Pendência cadastral na subconta Asaas'
      descricao =
        'O Asaas retornou pendência na aprovação da subconta. Revise os dados na aba Recebimentos para liberar as vendas online.'
    }
    pendenciasLojista.push({
      tipo: 'asaas',
      status: asaasStatus,
      titulo,
      descricao,
      aba: 'recebimentos',
      cta: 'Ir para Recebimentos',
    })
  }

  if (!logisticaConfigurada) {
    pendenciasLojista.push({
      tipo: 'logistica',
      status: 'pendente',
      titulo: 'Defina Retirada no Local ou Área de Entrega',
      descricao:
        'Para liberar o checkout aos compradores, informe um endereço de Retirada no Local ou cadastre ao menos uma cidade de Entrega Regional.',
      aba: 'entrega',
      cta: 'Configurar Retirada & Entrega',
    })
  }

  return {
    asaasStatus,
    temCredencialAsaas,
    pagamentosLiberados,
    retiradaValida,
    entregaValida,
    logisticaConfigurada,
    comprasLiberadas,
    motivoBloqueioPublico,
    pendenciasLojista,
  }
}

export function slugifyStoreName(name) {
  const clean = normalizeSearchText(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 50)
    .replace(/-+$/g, '')
  if (clean.length >= 3) return clean
  return `${clean || 'loja'}-volte`.slice(0, 50)
}

export function toCents(value) {
  const num = Number(value || 0)
  if (!Number.isFinite(num)) return 0
  return Math.round((num + Number.EPSILON) * 100)
}

export function fromCents(cents) {
  return Math.round(Number(cents || 0)) / 100
}

export const CARD_MAX_INSTALLMENTS = 12
export const CARD_INTEREST_FREE_MAX = 2
export const CARD_MIN_INSTALLMENT_VALUE = 15

export const CARD_INSTALLMENT_SURCHARGE_PERCENT = {
  1: 0,
  2: 0,
  3: 4.5,
  4: 5.9,
  5: 7.3,
  6: 8.7,
  7: 10.2,
  8: 11.7,
  9: 13.2,
  10: 14.7,
  11: 16.2,
  12: 17.8,
}

export function computeCardInstallmentOptions(baseTotal) {
  const baseCents = Math.max(0, toCents(baseTotal))
  if (baseCents <= 0) return []

  const options = []
  for (let n = 1; n <= CARD_MAX_INSTALLMENTS; n += 1) {
    if (n > 1 && fromCents(baseCents) / n < CARD_MIN_INSTALLMENT_VALUE) break

    const taxaJurosPercent = Number(CARD_INSTALLMENT_SURCHARGE_PERCENT[n] || 0)
    const semJuros = n <= CARD_INTEREST_FREE_MAX
    const valorJurosCents = semJuros ? 0 : Math.round((baseCents * taxaJurosPercent) / 100)
    const totalComJurosCents = baseCents + valorJurosCents
    const valorParcelaCents = Math.round(totalComJurosCents / n)

    options.push({
      parcelas: n,
      semJuros,
      taxaJurosPercent: semJuros ? 0 : taxaJurosPercent,
      valorJuros: fromCents(valorJurosCents),
      totalComJuros: fromCents(totalComJurosCents),
      valorParcela: fromCents(valorParcelaCents),
    })
  }
  return options
}

export function computeCardInstallmentPlan(baseTotal, requestedInstallments = 1) {
  const options = computeCardInstallmentOptions(baseTotal)
  if (options.length === 0) {
    return {
      parcelas: 1,
      semJuros: true,
      taxaJurosPercent: 0,
      valorJuros: 0,
      totalComJuros: Math.max(0, fromCents(toCents(baseTotal))),
      valorParcela: Math.max(0, fromCents(toCents(baseTotal))),
    }
  }
  const reqNum = Number.parseInt(String(requestedInstallments || 1), 10)
  const target = Number.isFinite(reqNum) && reqNum >= 1 ? reqNum : 1
  return options.find((opt) => opt.parcelas === target) || options[options.length - 1]
}

export function isPromoActiveNow(promo, now = new Date()) {
  if (!promo || !promo.ativa) return false
  const nowMs = now.getTime()
  if (promo.inicio_em) {
    const startMs = new Date(promo.inicio_em).getTime()
    if (Number.isFinite(startMs) && nowMs < startMs) return false
  }
  if (promo.fim_em) {
    const endMs = new Date(promo.fim_em).getTime()
    if (Number.isFinite(endMs) && nowMs > endMs) return false
  }
  if (promo.limite_usos !== null && promo.limite_usos !== undefined) {
    const limite = Number(promo.limite_usos)
    const usados = Number(promo.usos_atuais || 0)
    if (Number.isFinite(limite) && limite > 0 && usados >= limite) return false
  }
  return true
}

export function getBestVipUnitPriceForProduct(produto, promocoesAtivas = [], now = new Date()) {
  if (!produto) return { precoOriginal: 0, precoFinal: 0, promoBadge: null, promo: null }
  const precoOriginalCents = toCents(produto.preco_venda)
  let bestCents = precoOriginalCents
  let bestPromo = null

  for (const promo of promocoesAtivas) {
    if (!isPromoActiveNow(promo, now)) continue
    if (promo.aplicacao !== 'automatica') continue
    const ids = Array.isArray(promo.produtos_ids) ? promo.produtos_ids : []
    if (ids.length > 0 && !ids.includes(produto.id)) continue

    let candidateCents = precoOriginalCents
    if (promo.tipo === 'preco_promocional') {
      candidateCents = toCents(promo.valor_beneficio)
    } else if (promo.tipo === 'desconto_percentual' && ids.length > 0 && Number(promo.valor_minimo_pedido || 0) === 0) {
      const desc = Math.round((precoOriginalCents * Number(promo.valor_beneficio || 0)) / 100)
      candidateCents = Math.max(0, precoOriginalCents - desc)
    }

    if (candidateCents > 0 && candidateCents < bestCents) {
      bestCents = candidateCents
      bestPromo = promo
    }
  }

  return {
    precoOriginal: fromCents(precoOriginalCents),
    precoFinal: fromCents(bestCents),
    promoBadge: bestPromo?.selo_vip || null,
    promo: bestPromo,
  }
}

export function matchDeliveryArea(areas = [], cidadeInput = '', bairroInput = '') {
  const ativas = (Array.isArray(areas) ? areas : []).filter((a) => a && a.ativa !== false)
  const cityQuery = normalizeSearchText(cidadeInput)
  const neighborhoodQuery = normalizeSearchText(bairroInput)

  if (!cityQuery) {
    return {
      matched: null,
      candidates: ativas,
    }
  }

  const cityMatches = ativas.filter((area) => {
    const cityArea = normalizeSearchText(area.cidade)
    return cityArea === cityQuery || cityArea.includes(cityQuery) || cityQuery.includes(cityArea)
  })

  if (cityMatches.length === 0) {
    return { matched: null, candidates: [] }
  }

  if (neighborhoodQuery) {
    const specificMatch = cityMatches.find((area) => {
      const rawBairros = normalizeSearchText(area.bairros_regiao)
      if (!rawBairros) return false
      const tokens = rawBairros.split(/[,;/|]+/).map((t) => t.trim()).filter(Boolean)
      return tokens.some((t) => neighborhoodQuery.includes(t) || t.includes(neighborhoodQuery))
    })
    if (specificMatch) {
      return { matched: specificMatch, candidates: cityMatches }
    }
  }

  // Prefere área abrangente (sem restrição específica de bairro) ou a de menor valor mínimo
  const ordered = cityMatches.slice().sort((a, b) => {
    const aGeneral = !String(a.bairros_regiao || '').trim() ? 0 : 1
    const bGeneral = !String(b.bairros_regiao || '').trim() ? 0 : 1
    if (aGeneral !== bGeneral) return aGeneral - bGeneral
    return Number(a.valor_minimo_pedido || 0) - Number(b.valor_minimo_pedido || 0)
  })

  return {
    matched: ordered[0],
    candidates: cityMatches,
  }
}

function computeEligibleSubtotalCents(lines, promo) {
  const ids = Array.isArray(promo?.produtos_ids) ? promo.produtos_ids : []
  if (ids.length === 0) {
    return lines.reduce((sum, l) => sum + l.subtotalBaseCents, 0)
  }
  return lines.reduce(
    (sum, l) => (ids.includes(l.produto_id) ? sum + l.subtotalBaseCents : sum),
    0,
  )
}

function computePromoDiscountCents(lines, promo, { usePromocionalUnit = false } = {}) {
  if (!promo) return 0
  const eligibleCents = computeEligibleSubtotalCents(lines, promo)
  if (eligibleCents <= 0) return 0

  const minCents = toCents(promo.valor_minimo_pedido)
  const netCompareCents = usePromocionalUnit
    ? lines.reduce((sum, l) => {
      const ids = Array.isArray(promo.produtos_ids) ? promo.produtos_ids : []
      if (ids.length > 0 && !ids.includes(l.produto_id)) return sum
      return sum + l.subtotalPosPrecoVipCents
    }, 0)
    : eligibleCents

  if (netCompareCents < minCents) return 0

  if (promo.tipo === 'desconto_percentual') {
    const pct = Math.min(100, Math.max(0, Number(promo.valor_beneficio || 0)))
    return Math.min(eligibleCents, Math.round((eligibleCents * pct) / 100))
  }

  if (promo.tipo === 'desconto_fixo') {
    const fixedCents = Math.max(0, toCents(promo.valor_beneficio))
    return Math.min(eligibleCents, fixedCents)
  }

  if (promo.tipo === 'preco_promocional') {
    const targetUnitCents = Math.max(0, toCents(promo.valor_beneficio))
    const ids = Array.isArray(promo.produtos_ids) ? promo.produtos_ids : []
    return lines.reduce((sum, l) => {
      if (ids.length > 0 && !ids.includes(l.produto_id)) return sum
      if (targetUnitCents < l.precoUnitarioCents) {
        return sum + (l.precoUnitarioCents - targetUnitCents) * l.quantidade
      }
      return sum
    }, 0)
  }

  return 0
}

export function evaluateStoreCart({
  items = [],
  productsById = {},
  promocoes = [],
  cupomCodigo = '',
  modalidade = 'retirada',
  areaEntrega = null,
  now = new Date(),
}) {
  const getProd = (id) => (productsById instanceof Map ? productsById.get(id) : productsById?.[id]) || null

  // Agrupa quantidades por produto_id
  const groupedQty = new Map()
  for (const raw of Array.isArray(items) ? items : []) {
    const prodId = String(raw?.produto_id || '').trim()
    const qty = Number.parseInt(String(raw?.quantidade || 0), 10)
    if (!prodId || !Number.isFinite(qty) || qty <= 0) continue
    groupedQty.set(prodId, (groupedQty.get(prodId) || 0) + qty)
  }

  const stockErrors = []
  const lines = []

  for (const [prodId, qty] of groupedQty.entries()) {
    const prod = getProd(prodId)
    if (!prod) {
      stockErrors.push('Um dos produtos da sacola não está mais disponível nesta loja.')
      continue
    }
    if (Number(prod.preco_venda || 0) <= 0 || isTestOrDraftProductName(prod.nome)) {
      stockErrors.push(`${prod.nome || 'Um item'} não está disponível para venda online no momento.`)
      continue
    }
    const estoqueAtual = Number(prod.estoque || 0)
    if (estoqueAtual <= 0) {
      stockErrors.push(`${prod.nome} esgotou no momento.`)
      continue
    }
    if (qty > estoqueAtual) {
      stockErrors.push(`${prod.nome} possui apenas ${estoqueAtual} unidade(s) em estoque.`)
    }

    const precoUnitarioCents = toCents(prod.preco_venda)
    lines.push({
      produto_id: prod.id,
      nome: prod.nome,
      imagem_url: prod.imagem_url || null,
      quantidade: qty,
      estoque_disponivel: estoqueAtual,
      precoUnitarioCents,
      subtotalBaseCents: precoUnitarioCents * qty,
      precoUnitarioFinalCents: precoUnitarioCents,
      subtotalPosPrecoVipCents: precoUnitarioCents * qty,
    })
  }

  const subtotalBaseCents = lines.reduce((sum, l) => sum + l.subtotalBaseCents, 0)
  const ativas = (Array.isArray(promocoes) ? promocoes : []).filter((p) => isPromoActiveNow(p, now))

  // 1. Aplica melhor preço_promocional automático por item primeiro
  let itemVipPromo = null
  for (const line of lines) {
    let bestUnitCents = line.precoUnitarioCents
    let bestPromo = null
    for (const promo of ativas) {
      if (promo.aplicacao !== 'automatica' || promo.tipo !== 'preco_promocional') continue
      const ids = Array.isArray(promo.produtos_ids) ? promo.produtos_ids : []
      if (ids.length > 0 && !ids.includes(line.produto_id)) continue
      const candidateCents = toCents(promo.valor_beneficio)
      if (candidateCents > 0 && candidateCents < bestUnitCents) {
        bestUnitCents = candidateCents
        bestPromo = promo
      }
    }
    line.precoUnitarioFinalCents = bestUnitCents
    line.subtotalPosPrecoVipCents = bestUnitCents * line.quantidade
    if (bestPromo && !itemVipPromo) itemVipPromo = bestPromo
  }

  const descontoItensCents = subtotalBaseCents - lines.reduce((s, l) => s + l.subtotalPosPrecoVipCents, 0)

  // 2. Avalia cupom explícito se informado
  const cupomLimpo = String(cupomCodigo || '').trim().toUpperCase()
  let cupomPromoAplicada = null
  let cupomErro = ''
  let descontoCupomCents = 0

  if (cupomLimpo) {
    const foundPromo = ativas.find(
      (p) => p.aplicacao === 'cupom' && String(p.codigo_cupom || '').trim().toUpperCase() === cupomLimpo,
    )
    if (!foundPromo) {
      cupomErro = 'Cupom VIP inválido, pausado ou expirado.'
    } else {
      const elegivelCents = computeEligibleSubtotalCents(lines, foundPromo)
      const minCents = toCents(foundPromo.valor_minimo_pedido)
      if (elegivelCents <= 0) {
        cupomErro = 'Este cupom VIP não se aplica aos itens atuais da sacola.'
      } else if (elegivelCents < minCents) {
        const falta = fromCents(minCents - elegivelCents)
        cupomErro = `Falta R$ ${falta.toFixed(2).replace('.', ',')} para atingir o mínimo do cupom ${cupomLimpo}.`
      } else if (foundPromo.tipo === 'frete_gratis') {
        cupomPromoAplicada = foundPromo
      } else {
        const disc = computePromoDiscountCents(lines, foundPromo, { usePromocionalUnit: false })
        if (disc > 0) {
          cupomPromoAplicada = foundPromo
          descontoCupomCents = disc
        } else {
          cupomErro = 'Este cupom não gera desconto para os produtos selecionados.'
        }
      }
    }
  }

  // 3. Avalia melhor promoção automática de carrinho (percentual/fixo), caso não tenha desconto de cupom melhor
  let autoCartPromo = null
  let descontoAutoCartCents = 0

  if (!cupomPromoAplicada || cupomPromoAplicada.tipo === 'frete_gratis') {
    for (const promo of ativas) {
      if (promo.aplicacao !== 'automatica') continue
      if (promo.tipo !== 'desconto_percentual' && promo.tipo !== 'desconto_fixo') continue
      const disc = computePromoDiscountCents(
        lines.map((l) => ({
          ...l,
          precoUnitarioCents: l.precoUnitarioFinalCents,
          subtotalBaseCents: l.subtotalPosPrecoVipCents,
        })),
        promo,
      )
      if (disc > descontoAutoCartCents) {
        descontoAutoCartCents = disc
        autoCartPromo = promo
      }
    }
  }

  // Cupom substitui o desconto automático caso gere benefício melhor ou equivalente sobre o carrinho base
  let promocaoPrincipal
  let descontoFinalCents

  if (cupomPromoAplicada && cupomPromoAplicada.tipo !== 'frete_gratis') {
    if (descontoCupomCents >= (descontoItensCents + descontoAutoCartCents)) {
      descontoFinalCents = descontoCupomCents
      promocaoPrincipal = cupomPromoAplicada
    } else {
      descontoFinalCents = descontoItensCents + descontoAutoCartCents
      promocaoPrincipal = autoCartPromo || itemVipPromo
      cupomErro = 'Já aplicamos um desconto automático ainda maior na sua sacola.'
      cupomPromoAplicada = null
    }
  } else {
    descontoFinalCents = Math.min(subtotalBaseCents, descontoItensCents + descontoAutoCartCents)
    promocaoPrincipal = autoCartPromo || itemVipPromo
  }

  const subtotalLiquidoProdutosCents = Math.max(0, subtotalBaseCents - descontoFinalCents)

  // 4. Avalia modalidade de entrega, valor mínimo da região e frete grátis VIP
  let taxaEntregaCents = 0
  let entregaLiberada = true
  let faltaParaMinimoEntrega = 0
  let freteGratisAplicado = false
  let promoFrete = null

  if (modalidade === 'entrega') {
    if (!areaEntrega) {
      entregaLiberada = false
    } else {
      const minAreaCents = toCents(areaEntrega.valor_minimo_pedido)
      if (subtotalLiquidoProdutosCents < minAreaCents) {
        entregaLiberada = false
        faltaParaMinimoEntrega = fromCents(minAreaCents - subtotalLiquidoProdutosCents)
      }
      taxaEntregaCents = toCents(areaEntrega.taxa_entrega)

      if (cupomPromoAplicada?.tipo === 'frete_gratis') {
        freteGratisAplicado = true
        taxaEntregaCents = 0
        promoFrete = cupomPromoAplicada
      } else {
        for (const promo of ativas) {
          if (promo.aplicacao !== 'automatica' || promo.tipo !== 'frete_gratis') continue
          if (subtotalLiquidoProdutosCents >= toCents(promo.valor_minimo_pedido)) {
            freteGratisAplicado = true
            taxaEntregaCents = 0
            promoFrete = promo
            break
          }
        }
      }
    }
  }

  if (!promocaoPrincipal && promoFrete) {
    promocaoPrincipal = promoFrete
  }

  const totalCents = Math.max(0, subtotalLiquidoProdutosCents + taxaEntregaCents)

  const itensCalculados = lines.map((l) => ({
    produto_id: l.produto_id,
    nome: l.nome,
    imagem_url: l.imagem_url,
    quantidade: l.quantidade,
    estoque_disponivel: l.estoque_disponivel,
    preco_unitario: fromCents(l.precoUnitarioCents),
    preco_unitario_final: fromCents(l.precoUnitarioFinalCents),
    subtotal: fromCents(l.subtotalBaseCents),
  }))

  return {
    ok: stockErrors.length === 0 && lines.length > 0 && entregaLiberada,
    itensCalculados,
    subtotal: fromCents(subtotalBaseCents),
    descontoVip: fromCents(descontoFinalCents),
    taxaEntrega: fromCents(taxaEntregaCents),
    freteGratisAplicado,
    total: fromCents(totalCents),
    promocaoAplicada: promocaoPrincipal
      ? {
          id: promocaoPrincipal.id,
          nome: promocaoPrincipal.nome,
          selo_vip: promocaoPrincipal.selo_vip,
          tipo: promocaoPrincipal.tipo,
        }
      : null,
    cupomAplicado: cupomPromoAplicada
      ? String(cupomPromoAplicada.codigo_cupom || cupomLimpo).trim().toUpperCase()
      : null,
    cupomErro,
    entregaLiberada,
    faltaParaMinimoEntrega,
    stockErrors,
  }
}
