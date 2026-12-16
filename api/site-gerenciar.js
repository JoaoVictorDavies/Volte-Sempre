import { authenticateSupabaseRequest } from '../lib/supabaseServerAuth.js'
import { sendModularNotification } from '../lib/onesignalServer.js'
import {
  MIN_VALID_PRODUCTS_FOR_SITE,
  evaluateSiteCheckoutReadiness,
  isValidProductForSiteCreation,
  slugifyStoreName,
} from '../lib/sitePromocoesEngine.js'

const VALID_ORDER_STATUSES = new Set([
  'pago',
  'em_separacao',
  'pronto_para_retirada',
  'saiu_para_entrega',
  'entregue',
  'cancelado',
])

const VALID_PROMO_TYPES = new Set([
  'desconto_percentual',
  'desconto_fixo',
  'frete_gratis',
  'preco_promocional',
])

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
    throw new Error(firstError || data?.message || 'Erro na comunicação com o Asaas.')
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

function getSplitPercent(env) {
  const parsed = Number(env.VOLTE_SITE_SPLIT_PERCENT ?? 5)
  if (!Number.isFinite(parsed) || parsed < 0) return 5
  return Math.min(50, Math.round((parsed + Number.EPSILON) * 100) / 100)
}

function getAppOrigin(req, env) {
  if (env.APP_URL) return String(env.APP_URL).replace(/\/+$/, '')
  const host = req.headers['x-forwarded-host'] || req.headers.host
  const proto = req.headers['x-forwarded-proto'] || 'https'
  return host ? `${proto}://${host}` : 'https://www.usevolte.com.br'
}

function sanitizeAsaasRow(row) {
  if (!row) {
    return {
      tipo_integracao: 'subconta',
      asaas_account_id: null,
      asaas_wallet_id: null,
      status_aprovacao: 'nao_configurada',
      nome_titular: null,
      email_titular: null,
      cpf_cnpj: null,
      telefone: null,
      webhook_configurado: false,
      tem_api_key: false,
      recebimento_pronto: false,
    }
  }
  return {
    tipo_integracao: row.tipo_integracao || 'subconta',
    asaas_account_id: row.asaas_account_id || null,
    asaas_wallet_id: row.asaas_wallet_id || null,
    status_aprovacao: row.status_aprovacao || 'nao_configurada',
    nome_titular: row.nome_titular || null,
    email_titular: row.email_titular || null,
    cpf_cnpj: row.cpf_cnpj || null,
    telefone: row.telefone || null,
    webhook_configurado: Boolean(row.webhook_configurado),
    tem_api_key: Boolean(row.asaas_api_key),
    recebimento_pronto: Boolean(row.asaas_wallet_id || row.asaas_api_key),
    detalhes_status: row.detalhes_status || {},
    atualizado_em: row.atualizado_em || null,
  }
}

async function generateUniqueSlug(db, baseName, ignoreLojaId = null) {
  const baseSlug = slugifyStoreName(baseName)
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = attempt === 0
      ? baseSlug
      : `${baseSlug.slice(0, 42)}-${Math.random().toString(36).slice(2, 6)}`
    let query = db
      .from('site_lojas')
      .select('loja_id')
      .eq('slug', candidate)
    if (ignoreLojaId) {
      query = query.neq('loja_id', ignoreLojaId)
    }
    const { data } = await query.maybeSingle()
    if (!data) return candidate
  }
  return `${baseSlug.slice(0, 38)}-${Date.now().toString(36).slice(-5)}`
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const env = globalThis.process?.env || {}
  const auth = await authenticateSupabaseRequest(req, { env, routeName: 'site-gerenciar' })
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, code: auth.code })
  }

  const supabaseUser = auth.supabaseUser
  const db = auth.supabaseAdmin || supabaseUser
  const userId = auth.user.id
  const action = cleanText(req.body?.action, 60)

  try {
    let profileRes = await supabaseUser
      .from('usuarios')
      .select('loja_id, nome, email, role, ativo, permissoes, lojas(id, nome, nicho)')
      .eq('id', userId)
      .maybeSingle()

    if (profileRes.error && profileRes.error.code === '42703') {
      profileRes = await supabaseUser
        .from('usuarios')
        .select('loja_id, nome, email, role, ativo, lojas(id, nome)')
        .eq('id', userId)
        .maybeSingle()
    }
    if (profileRes.error) throw profileRes.error

    const profile = profileRes.data
    if (!profile?.ativo || !profile?.loja_id) {
      return res.status(403).json({ error: 'Perfil ativo da loja não encontrado.' })
    }

    const isOwner = profile.role === 'dono'
    const podeGerenciarSite = isOwner || Boolean(profile.permissoes?.site_proprio)
    if (!podeGerenciarSite) {
      return res.status(403).json({
        error: 'Você não possui permissão para gerenciar o Site Próprio desta loja.',
      })
    }

    const lojaId = profile.loja_id
    const splitVoltePercentual = getSplitPercent(env)

    // ========================================================================
    // 1. OBTER PAINEL COMPLETO DE GESTÃO DO SITE
    // ========================================================================
    if (action === 'obter_painel') {
      if (auth.supabaseAdmin) {
        try {
          await auth.supabaseAdmin.rpc('expirar_pedidos_site_vencidos', { p_loja_id: lojaId })
        } catch {
          // expiração oportunista não bloqueante
        }
      }

      const [
        resSite,
        resProdutos,
        resConfigs,
        resMidias,
        resSetores,
        resMarcas,
        resPromocoes,
        resAreas,
        resAsaas,
        resPedidos,
      ] = await Promise.all([
        db.from('site_lojas').select('*').eq('loja_id', lojaId).maybeSingle(),
        db
          .from('produtos')
          .select('id, nome, codigo_barras, preco_venda, estoque, imagem_url, marca_id, ativo, eh_produto_pai, produto_pai_id, variacao_label')
          .eq('loja_id', lojaId)
          .eq('ativo', true)
          .order('nome', { ascending: true }),
        db.from('site_produtos_config').select('*').eq('loja_id', lojaId),
        db
          .from('site_produtos_midias')
          .select('*')
          .eq('loja_id', lojaId)
          .order('ordem', { ascending: true })
          .order('criado_em', { ascending: true }),
        db.from('setores').select('id, nome').eq('loja_id', lojaId).order('nome'),
        db.from('marcas').select('id, nome, setor_id').eq('loja_id', lojaId).order('nome'),
        db.from('site_promocoes').select('*').eq('loja_id', lojaId).order('criado_em', { ascending: false }),
        db.from('site_areas_entrega').select('*').eq('loja_id', lojaId).order('cidade', { ascending: true }),
        auth.supabaseAdmin
          ? auth.supabaseAdmin.from('site_asaas_contas').select('*').eq('loja_id', lojaId).maybeSingle()
          : Promise.resolve({ data: null }),
        db
          .from('site_pedidos')
          .select('*')
          .eq('loja_id', lojaId)
          .order('criado_em', { ascending: false })
          .limit(80),
      ])

      if (resSite.error) throw resSite.error
      if (resProdutos.error) throw resProdutos.error
      if (resConfigs.error) throw resConfigs.error
      if (resMidias.error) throw resMidias.error
      if (resSetores.error) throw resSetores.error
      if (resMarcas.error) throw resMarcas.error
      if (resPromocoes.error) throw resPromocoes.error
      if (resAreas.error) throw resAreas.error
      if (resPedidos.error) throw resPedidos.error

      const produtosLista = (resProdutos.data || []).filter((p) => !p.eh_produto_pai)
      const validProductsCount = produtosLista.filter(isValidProductForSiteCreation).length
      const checkoutReadiness = evaluateSiteCheckoutReadiness({
        site: resSite.data || null,
        asaasConta: resAsaas.data || null,
        areasEntrega: resAreas.data || [],
      })

      return res.status(200).json({
        ok: true,
        site: resSite.data || null,
        loja: profile.lojas || { id: lojaId, nome: 'Minha Loja' },
        produtos: produtosLista,
        valid_products_count: validProductsCount,
        min_valid_products: MIN_VALID_PRODUCTS_FOR_SITE,
        checkout_readiness: checkoutReadiness,
        produtos_config: resConfigs.data || [],
        midias: resMidias.data || [],
        setores: resSetores.data || [],
        marcas: resMarcas.data || [],
        promocoes: resPromocoes.data || [],
        areas_entrega: resAreas.data || [],
        asaas_conta: isOwner ? sanitizeAsaasRow(resAsaas.data) : null,
        pedidos: resPedidos.data || [],
        split_volte_percentual: splitVoltePercentual,
      })
    }

    // ========================================================================
    // 2. CRIAR SITE PRÓPRIO EM SEGUNDOS (COM TRAVA DE CATÁLOGO MÍNIMO)
    // ========================================================================
    if (action === 'criar_site') {
      const { data: existingSite, error: errCheck } = await db
        .from('site_lojas')
        .select('*')
        .eq('loja_id', lojaId)
        .maybeSingle()
      if (errCheck) throw errCheck
      if (existingSite) {
        return res.status(200).json({ ok: true, site: existingSite, already_exists: true })
      }

      const { data: prodsDb, error: errProds } = await db
        .from('produtos')
        .select('id, nome, preco_venda, ativo')
        .eq('loja_id', lojaId)
        .eq('ativo', true)
      if (errProds) throw errProds

      const qtdValidos = (prodsDb || []).filter(isValidProductForSiteCreation).length
      if (qtdValidos < MIN_VALID_PRODUCTS_FOR_SITE) {
        return res.status(400).json({
          error: `Cadastre pelo menos ${MIN_VALID_PRODUCTS_FOR_SITE} produtos válidos com preço de venda no estoque antes de criar seu site (atual: ${qtdValidos}).`,
        })
      }

      const lojaNome = cleanText(profile.lojas?.nome, 80) || 'Minha Loja'
      const slugUnico = await generateUniqueSlug(db, lojaNome, lojaId)

      const { data: created, error: errCreate } = await db
        .from('site_lojas')
        .insert({
          loja_id: lojaId,
          slug: slugUnico,
          nome_exibicao: lojaNome,
          bio: `Catálogo oficial de ${lojaNome}. Estoque atualizado em tempo real para compras online com retirada local ou entrega regional.`,
          retirada_ativa: true,
          publicado: true,
          cor_destaque: '#FFD60A',
        })
        .select('*')
        .single()
      if (errCreate) throw errCreate

      return res.status(200).json({ ok: true, site: created })
    }

    // ========================================================================
    // 3. ATUALIZAR IDENTIDADE, CONTATO, RETIRADA E STATUS DE PUBLICAÇÃO
    // ========================================================================
    if (action === 'atualizar_site') {
      const nomeExibicao = cleanText(req.body?.nome_exibicao, 80)
      if (!nomeExibicao) {
        return res.status(400).json({ error: 'Informe o nome de exibição do site.' })
      }

      const requestedSlug = slugifyStoreName(req.body?.slug || nomeExibicao)
      const { data: slugConflict } = await db
        .from('site_lojas')
        .select('loja_id')
        .eq('slug', requestedSlug)
        .neq('loja_id', lojaId)
        .maybeSingle()

      if (slugConflict) {
        return res.status(409).json({
          error: `O link "/loja/${requestedSlug}" já está em uso por outra loja. Escolha outro identificador.`,
        })
      }

      const updateBody = {
        nome_exibicao: nomeExibicao,
        slug: requestedSlug,
        bio: cleanText(req.body?.bio, 400) || null,
        banner_url: cleanText(req.body?.banner_url, 500) || null,
        logo_url: cleanText(req.body?.logo_url, 500) || null,
        whatsapp: cleanDigits(req.body?.whatsapp).slice(0, 15) || null,
        instagram: cleanText(req.body?.instagram, 60).replace(/^@+/, '') || null,
        retirada_ativa: req.body?.retirada_ativa !== false,
        endereco_retirada: cleanText(req.body?.endereco_retirada, 240) || null,
        instrucoes_retirada: cleanText(req.body?.instrucoes_retirada, 300) || null,
        publicado: req.body?.publicado !== false,
        atualizado_em: new Date().toISOString(),
      }

      if (req.body?.margem_seguranca_estoque !== undefined) {
        const margem = Number.parseInt(String(req.body.margem_seguranca_estoque || 0), 10)
        updateBody.margem_seguranca_estoque = Number.isFinite(margem) && margem > 0 ? margem : 0
      }

      let updRes = await db
        .from('site_lojas')
        .update(updateBody)
        .eq('loja_id', lojaId)
        .select('*')
        .single()

      if (updRes.error && updRes.error.code === '42703' && 'margem_seguranca_estoque' in updateBody) {
        delete updateBody.margem_seguranca_estoque
        updRes = await db
          .from('site_lojas')
          .update(updateBody)
          .eq('loja_id', lojaId)
          .select('*')
          .single()
      }
      if (updRes.error) throw updRes.error

      return res.status(200).json({ ok: true, site: updRes.data })
    }

    if (action === 'atualizar_margem_estoque') {
      const margem = Number.parseInt(String(req.body?.margem_seguranca_estoque ?? 0), 10)
      if (!Number.isFinite(margem) || margem < 0 || margem > 10000) {
        return res.status(400).json({ error: 'Informe uma margem de segurança inteira entre 0 e 10.000.' })
      }

      const { data: updated, error: errMargem } = await db
        .from('site_lojas')
        .update({
          margem_seguranca_estoque: margem,
          atualizado_em: new Date().toISOString(),
        })
        .eq('loja_id', lojaId)
        .select('*')
        .single()

      if (errMargem) {
        if (errMargem.code === '42703') {
          return res.status(400).json({
            error: 'Execute a migration SQL mais recente no Supabase para ativar a coluna de margem de estoque do site.',
          })
        }
        throw errMargem
      }

      return res.status(200).json({ ok: true, site: updated })
    }

    // ========================================================================
    // 4. CONFIGURAR PRODUTO NO SITE + GERENCIAR FOTOS/VÍDEOS EXCLUSIVOS
    // ========================================================================
    if (action === 'salvar_produto_site') {
      const produtoId = cleanText(req.body?.produto_id, 64)
      if (!produtoId) return res.status(400).json({ error: 'Produto inválido.' })

      const { data, error } = await db
        .from('site_produtos_config')
        .upsert({
          loja_id: lojaId,
          produto_id: produtoId,
          publicado_site: req.body?.publicado_site !== false,
          destaque_vip: Boolean(req.body?.destaque_vip),
          descricao_site: cleanText(req.body?.descricao_site, 800) || null,
          atualizado_em: new Date().toISOString(),
        }, { onConflict: 'loja_id,produto_id' })
        .select('*')
        .single()
      if (error) throw error

      return res.status(200).json({ ok: true, config: data })
    }

    if (action === 'adicionar_midia_produto') {
      const produtoId = cleanText(req.body?.produto_id, 64)
      const tipo = req.body?.tipo === 'video' ? 'video' : 'imagem'
      const url = cleanText(req.body?.url, 700)
      const storagePath = cleanText(req.body?.storage_path, 350) || null
      if (!produtoId || !url) {
        return res.status(400).json({ error: 'Informe produto e URL da mídia.' })
      }

      const { data, error } = await db
        .from('site_produtos_midias')
        .insert({
          loja_id: lojaId,
          produto_id: produtoId,
          tipo,
          url,
          storage_path: storagePath,
          ordem: Number.parseInt(String(req.body?.ordem ?? 0), 10) || 0,
        })
        .select('*')
        .single()
      if (error) throw error

      return res.status(200).json({ ok: true, midia: data })
    }

    if (action === 'remover_midia_produto') {
      const midiaId = cleanText(req.body?.midia_id, 64)
      if (!midiaId) return res.status(400).json({ error: 'Mídia não informada.' })

      const { data: existing } = await db
        .from('site_produtos_midias')
        .select('*')
        .eq('id', midiaId)
        .eq('loja_id', lojaId)
        .maybeSingle()

      if (existing?.storage_path && db.storage) {
        try {
          await db.storage.from('produtos').remove([existing.storage_path])
        } catch {
          // remoção do arquivo no storage não bloqueia exclusão do registro
        }
      }

      const { error } = await db
        .from('site_produtos_midias')
        .delete()
        .eq('id', midiaId)
        .eq('loja_id', lojaId)
      if (error) throw error

      return res.status(200).json({ ok: true })
    }

    // ========================================================================
    // 5. PROMOÇÕES VIPS (CRUD + MODELOS DE SUGESTÃO)
    // ========================================================================
    if (action === 'salvar_promocao') {
      const nome = cleanText(req.body?.nome, 100)
      const tipo = cleanText(req.body?.tipo, 40)
      const aplicacao = req.body?.aplicacao === 'cupom' ? 'cupom' : 'automatica'
      const codigoCupomRaw = cleanText(req.body?.codigo_cupom, 32).toUpperCase().replace(/\s+/g, '')
      const valorBeneficio = Number(req.body?.valor_beneficio || 0)
      const valorMinimo = Number(req.body?.valor_minimo_pedido || 0)
      const limiteUsos = req.body?.limite_usos ? Number.parseInt(String(req.body.limite_usos), 10) : null
      const produtosIds = Array.isArray(req.body?.produtos_ids)
        ? req.body.produtos_ids.filter((id) => typeof id === 'string' && id.length > 10)
        : []

      if (!nome) return res.status(400).json({ error: 'Informe o nome da promoção VIP.' })
      if (!VALID_PROMO_TYPES.has(tipo)) return res.status(400).json({ error: 'Tipo de promoção inválido.' })
      if (aplicacao === 'cupom' && codigoCupomRaw.length < 3) {
        return res.status(400).json({ error: 'Informe um código de cupom VIP com pelo menos 3 caracteres.' })
      }
      if (!Number.isFinite(valorBeneficio) || valorBeneficio < 0) {
        return res.status(400).json({ error: 'Valor do benefício inválido.' })
      }
      if (tipo === 'desconto_percentual' && (valorBeneficio <= 0 || valorBeneficio > 95)) {
        return res.status(400).json({ error: 'Informe um percentual de desconto entre 1% e 95%.' })
      }

      const payload = {
        loja_id: lojaId,
        nome,
        selo_vip: cleanText(req.body?.selo_vip, 30) || 'VIP',
        descricao: cleanText(req.body?.descricao, 240) || null,
        tipo,
        aplicacao,
        codigo_cupom: aplicacao === 'cupom' ? codigoCupomRaw : null,
        valor_beneficio: tipo === 'frete_gratis' ? 0 : Math.round((valorBeneficio + Number.EPSILON) * 100) / 100,
        valor_minimo_pedido: Number.isFinite(valorMinimo) && valorMinimo > 0
          ? Math.round((valorMinimo + Number.EPSILON) * 100) / 100
          : 0,
        produtos_ids: produtosIds,
        limite_usos: limiteUsos && limiteUsos > 0 ? limiteUsos : null,
        inicio_em: req.body?.inicio_em ? new Date(req.body.inicio_em).toISOString() : null,
        fim_em: req.body?.fim_em ? new Date(req.body.fim_em).toISOString() : null,
        ativa: req.body?.ativa !== false,
        atualizado_em: new Date().toISOString(),
      }

      let savedRes
      if (req.body?.id) {
        savedRes = await db
          .from('site_promocoes')
          .update(payload)
          .eq('id', req.body.id)
          .eq('loja_id', lojaId)
          .select('*')
          .single()
      } else {
        savedRes = await db
          .from('site_promocoes')
          .insert(payload)
          .select('*')
          .single()
      }
      if (savedRes.error) throw savedRes.error

      return res.status(200).json({ ok: true, promocao: savedRes.data })
    }

    if (action === 'alternar_promocao') {
      const promoId = cleanText(req.body?.promocao_id, 64)
      if (!promoId) return res.status(400).json({ error: 'Promoção inválida.' })

      const { data, error } = await db
        .from('site_promocoes')
        .update({
          ativa: Boolean(req.body?.ativa),
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', promoId)
        .eq('loja_id', lojaId)
        .select('*')
        .single()
      if (error) throw error
      return res.status(200).json({ ok: true, promocao: data })
    }

    if (action === 'excluir_promocao') {
      const promoId = cleanText(req.body?.promocao_id, 64)
      if (!promoId) return res.status(400).json({ error: 'Promoção inválida.' })

      const { error } = await db
        .from('site_promocoes')
        .delete()
        .eq('id', promoId)
        .eq('loja_id', lojaId)
      if (error) throw error
      return res.status(200).json({ ok: true })
    }

    // ========================================================================
    // 6. ÁREAS DE ENTREGA REGIONAL (CIDADE / BAIRRO / TAXA / PEDIDO MÍNIMO)
    // ========================================================================
    if (action === 'salvar_area_entrega') {
      const cidade = cleanText(req.body?.cidade, 100)
      if (!cidade) return res.status(400).json({ error: 'Informe a cidade ou região atendida.' })

      const taxa = Number(req.body?.taxa_entrega || 0)
      const minimo = Number(req.body?.valor_minimo_pedido || 0)
      const payload = {
        loja_id: lojaId,
        cidade,
        bairros_regiao: cleanText(req.body?.bairros_regiao, 240) || null,
        taxa_entrega: Number.isFinite(taxa) && taxa >= 0 ? Math.round((taxa + Number.EPSILON) * 100) / 100 : 0,
        valor_minimo_pedido: Number.isFinite(minimo) && minimo >= 0 ? Math.round((minimo + Number.EPSILON) * 100) / 100 : 0,
        prazo_estimado: cleanText(req.body?.prazo_estimado, 80) || null,
        ativa: req.body?.ativa !== false,
        atualizado_em: new Date().toISOString(),
      }

      let resArea
      if (req.body?.id) {
        resArea = await db
          .from('site_areas_entrega')
          .update(payload)
          .eq('id', req.body.id)
          .eq('loja_id', lojaId)
          .select('*')
          .single()
      } else {
        resArea = await db
          .from('site_areas_entrega')
          .insert(payload)
          .select('*')
          .single()
      }
      if (resArea.error) throw resArea.error

      return res.status(200).json({ ok: true, area: resArea.data })
    }

    if (action === 'excluir_area_entrega') {
      const areaId = cleanText(req.body?.area_id, 64)
      if (!areaId) return res.status(400).json({ error: 'Área de entrega inválida.' })

      const { error } = await db
        .from('site_areas_entrega')
        .delete()
        .eq('id', areaId)
        .eq('loja_id', lojaId)
      if (error) throw error
      return res.status(200).json({ ok: true })
    }

    // ========================================================================
    // 7. SUBCONTA ASAAS DO LOJISTA (EXCLUSIVO DO PROPRIETÁRIO)
    // ========================================================================
    if (action === 'asaas_criar_subconta' || action === 'asaas_vincular_subconta' || action === 'asaas_atualizar_status') {
      if (!isOwner) {
        return res.status(403).json({
          error: 'Apenas o proprietário da loja pode configurar a conta de recebimentos Asaas.',
        })
      }
      if (!auth.supabaseAdmin) {
        return res.status(500).json({ error: 'SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.' })
      }
      const masterAsaasKey = String(env.ASAAS_API_KEY || '').trim()
      if (!masterAsaasKey) {
        return res.status(500).json({ error: 'Chave ASAAS_API_KEY não configurada no servidor.' })
      }
      const baseUrl = getAsaasBaseUrl(env)

      if (action === 'asaas_vincular_subconta') {
        const walletId = cleanText(req.body?.wallet_id, 120)
        const subApiKey = cleanText(req.body?.api_key, 260) || null
        if (!walletId) {
          return res.status(400).json({ error: 'Informe o Wallet ID da conta ou subconta Asaas.' })
        }

        let statusAprovacao = 'aprovada'
        let accountId = cleanText(req.body?.account_id, 120) || null
        let detalhesStatus = {}

        if (subApiKey) {
          try {
            const st = await asaasRequest({
              baseUrl,
              apiKey: subApiKey,
              path: '/myAccount/status',
            })
            detalhesStatus = st || {}
            const general = String(st?.general || '').toUpperCase()
            if (general === 'APPROVED') statusAprovacao = 'aprovada'
            else if (general === 'REJECTED') statusAprovacao = 'rejeitada'
            else statusAprovacao = 'em_analise'
          } catch (err) {
            return res.status(400).json({
              error: `Não foi possível validar a API Key informada no Asaas: ${err.message}`,
            })
          }
        }

        const { data: savedConta, error: errSave } = await auth.supabaseAdmin
          .from('site_asaas_contas')
          .upsert({
            loja_id: lojaId,
            tipo_integracao: 'wallet_existente',
            asaas_account_id: accountId,
            asaas_wallet_id: walletId,
            asaas_api_key: subApiKey,
            status_aprovacao: statusAprovacao,
            nome_titular: cleanText(req.body?.nome_titular, 120) || profile.lojas?.nome || null,
            email_titular: cleanText(req.body?.email_titular, 140) || profile.email || null,
            cpf_cnpj: cleanDigits(req.body?.cpf_cnpj) || null,
            detalhes_status: detalhesStatus,
            atualizado_em: new Date().toISOString(),
          }, { onConflict: 'loja_id' })
          .select('*')
          .single()
        if (errSave) throw errSave

        return res.status(200).json({ ok: true, asaas_conta: sanitizeAsaasRow(savedConta) })
      }

      if (action === 'asaas_criar_subconta') {
        const nomeTitular = cleanText(req.body?.nome_titular, 120) || profile.lojas?.nome
        const emailTitular = cleanText(req.body?.email_titular, 140) || profile.email
        const cpfCnpj = cleanDigits(req.body?.cpf_cnpj)
        const mobilePhone = cleanDigits(req.body?.telefone)
        const birthDate = cleanText(req.body?.birth_date, 20) || undefined
        const companyType = cleanText(req.body?.company_type, 30) || undefined
        const incomeValue = Number(req.body?.income_value || 5000)
        const address = cleanText(req.body?.address, 140)
        const addressNumber = cleanText(req.body?.address_number, 20)
        const province = cleanText(req.body?.province, 80)
        const postalCode = cleanDigits(req.body?.postal_code)

        if (!nomeTitular || !emailTitular || (cpfCnpj.length !== 11 && cpfCnpj.length !== 14) || !mobilePhone) {
          return res.status(400).json({
            error: 'Preencha Nome/Razão Social, E-mail, CPF/CNPJ válido e WhatsApp/Celular para criar a subconta Asaas.',
          })
        }
        if (!address || !addressNumber || !province || postalCode.length !== 8) {
          return res.status(400).json({
            error: 'Informe CEP (8 dígitos), Endereço, Número e Bairro para habilitar a subconta Asaas.',
          })
        }

        const accountBody = {
          name: nomeTitular,
          email: emailTitular,
          loginEmail: emailTitular,
          cpfCnpj,
          mobilePhone,
          incomeValue: Number.isFinite(incomeValue) && incomeValue > 0 ? incomeValue : 5000,
          address,
          addressNumber,
          province,
          postalCode,
          ...(cpfCnpj.length === 11 && birthDate ? { birthDate } : {}),
          ...(cpfCnpj.length === 14 ? { companyType: companyType || 'LIMITED' } : {}),
        }

        const createdAcc = await asaasRequest({
          baseUrl,
          apiKey: masterAsaasKey,
          path: '/accounts',
          method: 'POST',
          body: accountBody,
        })

        let webhookOk = false
        const webhookToken = String(env.ASAAS_WEBHOOK_TOKEN || '').trim()
        if (createdAcc?.apiKey && webhookToken) {
          try {
            const origin = getAppOrigin(req, env)
            await asaasRequest({
              baseUrl,
              apiKey: createdAcc.apiKey,
              path: '/webhooks',
              method: 'POST',
              body: {
                name: 'Volte!Sempre Site Próprio',
                url: `${origin}/api/asaas-webhook`,
                email: emailTitular,
                enabled: true,
                interrupted: false,
                apiVersion: 3,
                authToken: webhookToken,
                sendType: 'SEQUENTIALLY',
                events: [
                  'PAYMENT_CONFIRMED',
                  'PAYMENT_RECEIVED',
                  'PAYMENT_OVERDUE',
                  'PAYMENT_DELETED',
                  'PAYMENT_REFUNDED',
                ],
              },
            })
            webhookOk = true
          } catch (whErr) {
            console.warn('Webhook automático da subconta não criado agora:', whErr?.message)
          }
        }

        const { data: savedConta, error: errSave } = await auth.supabaseAdmin
          .from('site_asaas_contas')
          .upsert({
            loja_id: lojaId,
            tipo_integracao: 'subconta',
            asaas_account_id: createdAcc.id || null,
            asaas_wallet_id: createdAcc.walletId || null,
            asaas_api_key: createdAcc.apiKey || null,
            status_aprovacao: 'em_analise',
            nome_titular: nomeTitular,
            email_titular: emailTitular,
            cpf_cnpj: cpfCnpj,
            telefone: mobilePhone,
            webhook_configurado: webhookOk,
            detalhes_status: {
              accountNumber: createdAcc.accountNumber || null,
            },
            atualizado_em: new Date().toISOString(),
          }, { onConflict: 'loja_id' })
          .select('*')
          .single()
        if (errSave) throw errSave

        return res.status(200).json({ ok: true, asaas_conta: sanitizeAsaasRow(savedConta) })
      }

      if (action === 'asaas_atualizar_status') {
        const { data: contaAtual, error: errConta } = await auth.supabaseAdmin
          .from('site_asaas_contas')
          .select('*')
          .eq('loja_id', lojaId)
          .maybeSingle()
        if (errConta) throw errConta
        if (!contaAtual?.asaas_api_key) {
          return res.status(200).json({
            ok: true,
            asaas_conta: sanitizeAsaasRow(contaAtual),
            info: 'Wallet vinculada sem API Key de subconta para consulta automática.',
          })
        }

        const statusData = await asaasRequest({
          baseUrl,
          apiKey: contaAtual.asaas_api_key,
          path: '/myAccount/status',
        })

        const general = String(statusData?.general || '').toUpperCase()
        const statusAprovacao = general === 'APPROVED'
          ? 'aprovada'
          : general === 'REJECTED'
            ? 'rejeitada'
            : 'em_analise'

        const { data: updatedConta, error: errUpd } = await auth.supabaseAdmin
          .from('site_asaas_contas')
          .update({
            status_aprovacao: statusAprovacao,
            detalhes_status: statusData || {},
            atualizado_em: new Date().toISOString(),
          })
          .eq('loja_id', lojaId)
          .select('*')
          .single()
        if (errUpd) throw errUpd

        return res.status(200).json({ ok: true, asaas_conta: sanitizeAsaasRow(updatedConta) })
      }
    }

    // ========================================================================
    // 8. ACOMPANHAR E ATUALIZAR STATUS DOS PEDIDOS ONLINE
    // ========================================================================
    if (action === 'atualizar_status_pedido') {
      const pedidoId = cleanText(req.body?.pedido_id, 64)
      const novoStatus = cleanText(req.body?.status_pedido, 40)
      if (!pedidoId || !VALID_ORDER_STATUSES.has(novoStatus)) {
        return res.status(400).json({ error: 'Pedido ou status inválido.' })
      }

      const { data: pedidoAtual, error: errFind } = await db
        .from('site_pedidos')
        .select('*')
        .eq('id', pedidoId)
        .eq('loja_id', lojaId)
        .maybeSingle()
      if (errFind) throw errFind
      if (!pedidoAtual) return res.status(404).json({ error: 'Pedido não encontrado.' })

      if (novoStatus === 'cancelado' && auth.supabaseAdmin && pedidoAtual.status_pagamento === 'pendente') {
        const { error: errLib } = await auth.supabaseAdmin.rpc('liberar_estoque_pedido_site', {
          p_pedido_id: pedidoAtual.id,
          p_novo_status_pagamento: 'cancelado',
          p_novo_status_pedido: 'cancelado',
        })
        if (errLib) throw errLib
        const { data: reloaded } = await db.from('site_pedidos').select('*').eq('id', pedidoAtual.id).single()
        return res.status(200).json({ ok: true, pedido: reloaded })
      }

      if (novoStatus === 'pago' && auth.supabaseAdmin && pedidoAtual.status_pagamento === 'pendente') {
        const { error: errConf } = await auth.supabaseAdmin.rpc('confirmar_pedido_site_venda', {
          p_pedido_id: pedidoAtual.id,
        })
        if (errConf) throw errConf
        const { data: reloaded } = await db.from('site_pedidos').select('*').eq('id', pedidoAtual.id).single()
        return res.status(200).json({ ok: true, pedido: reloaded })
      }

      const { data: updatedPedido, error: errUpd } = await db
        .from('site_pedidos')
        .update({
          status_pedido: novoStatus,
          cancelado_em: novoStatus === 'cancelado' ? (pedidoAtual.cancelado_em || new Date().toISOString()) : pedidoAtual.cancelado_em,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', pedidoId)
        .eq('loja_id', lojaId)
        .select('*')
        .single()
      if (errUpd) throw errUpd

      if (auth.supabaseAdmin && novoStatus === 'em_separacao') {
        try {
          await sendModularNotification({
            supabaseAdmin: auth.supabaseAdmin,
            env,
            lojaId,
            modulo: 'site_proprio',
            categoria: 'operacao',
            tone: 'bento',
            subtitulo: 'Pedido em separação',
            titulo: `Pedido ${pedidoAtual.codigo_pedido} em separação`,
            mensagem: `${pedidoAtual.cliente_nome} — atualizado para separação.`,
            url: '/meu-site?aba=pedidos',
          })
        } catch {
          // notificação não bloqueante
        }
      }

      return res.status(200).json({ ok: true, pedido: updatedPedido })
    }

    return res.status(400).json({ error: 'Ação não reconhecida em site-gerenciar.' })
  } catch (error) {
    console.error('Erro em api/site-gerenciar:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível processar a solicitação do site.',
    })
  }
}
