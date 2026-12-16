import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { authenticateSupabaseRequest } from '../lib/supabaseServerAuth.js'
import { ALL_DEMO_PRODUCT_IMAGES, getDemoSegmentById, isVolteRepEmail } from '../lib/demoSeedData.js'

const DEMO_BUCKET_NAME = 'produtos'
const DEMO_STORAGE_PREFIX = 'demo-sandbox'

function resolvePublicOrigin(req) {
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim()
  if (host) {
    const proto = String(req?.headers?.['x-forwarded-proto'] || (host.includes('localhost') ? 'http' : 'https')).split(',')[0].trim()
    return `${proto}://${host}`
  }
  const vercelUrl = String(globalThis.process?.env?.VERCEL_URL || '').trim()
  return vercelUrl ? `https://${vercelUrl}` : ''
}

async function readDemoImageBuffer(imagemSlug, publicOrigin) {
  const cwd = globalThis.process?.cwd?.() || '.'
  const localPath = path.join(cwd, 'public', 'demo-products', imagemSlug)
  try {
    return await readFile(localPath)
  } catch {
    if (!publicOrigin) return null
    try {
      const resp = await fetch(`${publicOrigin}/demo-products/${imagemSlug}`)
      if (!resp.ok) return null
      const arrayBuf = await resp.arrayBuffer()
      return Buffer.from(arrayBuf)
    } catch {
      return null
    }
  }
}

async function ensureDemoImagesRegisteredInSupabase({ supabaseAdmin, publicOrigin }) {
  const imageUrlBySlug = new Map()
  const uniqueSlugs = Array.from(new Set(ALL_DEMO_PRODUCT_IMAGES.map((item) => item.imagemSlug).filter(Boolean)))

  try {
    const { data: bucketData } = await supabaseAdmin.storage.getBucket(DEMO_BUCKET_NAME)
    if (!bucketData) {
      await supabaseAdmin.storage.createBucket(DEMO_BUCKET_NAME, {
        public: true,
        allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      })
    }

    const { data: existingObjects } = await supabaseAdmin.storage
      .from(DEMO_BUCKET_NAME)
      .list(DEMO_STORAGE_PREFIX, { limit: 100 })

    const existingNames = new Set((existingObjects || []).map((obj) => obj.name))

    for (const slug of uniqueSlugs) {
      const storagePath = `${DEMO_STORAGE_PREFIX}/${slug}`
      if (!existingNames.has(slug)) {
        const buffer = await readDemoImageBuffer(slug, publicOrigin)
        if (buffer) {
          const { error: uploadErr } = await supabaseAdmin.storage
            .from(DEMO_BUCKET_NAME)
            .upload(storagePath, buffer, {
              contentType: 'image/jpeg',
              cacheControl: '31536000',
              upsert: true,
            })
          if (uploadErr) {
            console.warn(`Aviso ao registrar imagem demo ${slug} no Storage:`, uploadErr.message)
          } else {
            existingNames.add(slug)
          }
        }
      }

      if (existingNames.has(slug)) {
        const { data: pub } = supabaseAdmin.storage.from(DEMO_BUCKET_NAME).getPublicUrl(storagePath)
        if (pub?.publicUrl) {
          imageUrlBySlug.set(slug, pub.publicUrl)
          continue
        }
      }

      imageUrlBySlug.set(slug, `/demo-products/${slug}`)
    }
  } catch (err) {
    console.warn('Aviso ao sincronizar imagens demo no Supabase Storage:', err?.message || err)
    for (const slug of uniqueSlugs) {
      if (!imageUrlBySlug.has(slug)) {
        imageUrlBySlug.set(slug, `/demo-products/${slug}`)
      }
    }
  }

  return imageUrlBySlug
}

async function syncExistingDemoStoresImages({ supabaseAdmin, imageUrlBySlug }) {
  const slugByBarcode = new Map(
    ALL_DEMO_PRODUCT_IMAGES.map((item) => [String(item.codigo_barras || '').trim(), item.imagemSlug])
  )

  try {
    const { data: demoLojas, error: errDemoLojas } = await supabaseAdmin
      .from('lojas')
      .select('id')
      .eq('is_demo', true)

    if (errDemoLojas || !Array.isArray(demoLojas) || demoLojas.length === 0) return

    const demoLojaIds = demoLojas.map((l) => l.id).filter(Boolean)
    const { data: demoProdutos, error: errDemoProds } = await supabaseAdmin
      .from('produtos')
      .select('id, codigo_barras, imagem_url')
      .in('loja_id', demoLojaIds)

    if (errDemoProds || !Array.isArray(demoProdutos)) return

    for (const prod of demoProdutos) {
      const slug = slugByBarcode.get(String(prod.codigo_barras || '').trim())
      if (!slug) continue
      const targetUrl = imageUrlBySlug.get(slug) || `/demo-products/${slug}`
      if (!targetUrl) continue
      if (prod.imagem_url === targetUrl) continue
      // Atualiza produtos demo sem imagem ou apontando para caminho antigo/local
      if (!prod.imagem_url || String(prod.imagem_url).startsWith('/demo-products/') || String(prod.imagem_url).includes(`/${DEMO_STORAGE_PREFIX}/`)) {
        await supabaseAdmin
          .from('produtos')
          .update({ imagem_url: targetUrl, atualizado_em: new Date().toISOString() })
          .eq('id', prod.id)
      }
    }
  } catch (err) {
    console.warn('Aviso ao vincular imagens em ambientes demo existentes:', err?.message || err)
  }
}

function isMissingColumnError(error) {
  if (!error) return false
  const msg = String(error.message || '').toLowerCase()
  return error.code === '42703'
    || error.code === 'PGRST204'
    || msg.includes('is_demo')
    || msg.includes('demo_segmento')
    || msg.includes('usa_grade_variacoes')
    || msg.includes('eh_produto_pai')
}

function isoDateDaysFromNow(days) {
  if (days === null || days === undefined) return null
  const dt = new Date(Date.now() + Number(days) * 86400000)
  return dt.toISOString().slice(0, 10)
}

function isoTimestampDaysAgo(daysAgo, hourOffset = 14) {
  const dt = new Date(Date.now() - Number(daysAgo) * 86400000)
  dt.setUTCHours(hourOffset, 15, 0, 0)
  return dt.toISOString()
}

function buildRepName(user) {
  const metaName = user?.user_metadata?.full_name || user?.user_metadata?.name
  if (metaName && String(metaName).trim()) return String(metaName).trim()
  const prefix = String(user?.email || 'Representante').split('@')[0]
  return prefix
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

async function clearSandboxStoreData(supabaseAdmin, lojaId, userId) {
  const orderedTables = [
    'fiado_pagamentos',
    'fiado_contas',
    'vendas_itens',
    'vendas',
    'caixa_sessoes',
    'estoque_lotes',
    'produtos',
    'marcas',
    'setores',
    'clientes',
  ]

  for (const table of orderedTables) {
    const { error } = await supabaseAdmin.from(table).delete().eq('loja_id', lojaId)
    if (error && error.code !== '42P01') {
      throw error
    }
  }

  try {
    await supabaseAdmin.from('pdv_operacoes').delete().eq('usuario_id', userId)
  } catch {
    // non-blocking cleanup if idempotency table has different scope
  }
}

async function seedSegmentData({ supabaseAdmin, lojaId, userId, repName, segment, imageUrlBySlug }) {
  const now = new Date()
  const openSessionTime = new Date(now.getTime() - 2 * 3600000).toISOString()
  const closedSessionOpen = isoTimestampDaysAgo(6, 11)
  const closedSessionClose = isoTimestampDaysAgo(0, 2)

  // 1. Setores
  const setorPayload = segment.setores.map((nome) => ({
    loja_id: lojaId,
    nome,
  }))
  const { data: insertedSetores, error: errSetores } = await supabaseAdmin
    .from('setores')
    .insert(setorPayload)
    .select('id, nome')
  if (errSetores) throw errSetores

  const setorIdByNome = new Map((insertedSetores || []).map((s) => [s.nome, s.id]))

  // 2. Marcas vinculadas aos setores
  const marcasPayload = segment.marcas.map((m) => ({
    loja_id: lojaId,
    nome: m.nome,
    setor_id: setorIdByNome.get(segment.setores[m.setorIndex]) || insertedSetores[0]?.id || null,
  }))
  const { data: insertedMarcas, error: errMarcas } = await supabaseAdmin
    .from('marcas')
    .insert(marcasPayload)
    .select('id, nome')
  if (errMarcas) throw errMarcas

  const marcaIdByNome = new Map((insertedMarcas || []).map((m) => [m.nome, m.id]))

  // 3. Produtos (suporte a Produto Simples e Produto Pai + Grade de Variações)
  const orderedSellableProducts = new Array(segment.produtos.length).fill(null)
  const lotesPayload = []

  const simplesDefs = []
  const gradeDefs = []
  segment.produtos.forEach((p, idx) => {
    if (Array.isArray(p.variacoes) && p.variacoes.length > 0) {
      gradeDefs.push({ def: p, idx })
    } else {
      simplesDefs.push({ def: p, idx })
    }
  })

  if (simplesDefs.length > 0) {
    const simplesPayload = simplesDefs.map(({ def: p }) => {
      const marcaDef = segment.marcas[p.marcaIndex] || segment.marcas[0]
      const resolvedImageUrl = p.imagemSlug
        ? (imageUrlBySlug?.get(p.imagemSlug) || `/demo-products/${p.imagemSlug}`)
        : null
      return {
        loja_id: lojaId,
        nome: p.nome,
        tipo: 'solo',
        codigo_barras: p.codigo_barras,
        marca_id: marcaIdByNome.get(marcaDef?.nome) || insertedMarcas[0]?.id || null,
        preco_custo: p.preco_custo,
        preco_venda: p.preco_venda,
        estoque: p.quantidade,
        imagem_url: resolvedImageUrl,
        ativo: true,
      }
    })
    const { data: insertedSimples, error: errSimples } = await supabaseAdmin
      .from('produtos')
      .insert(simplesPayload)
      .select('id, nome, preco_custo, preco_venda')
    if (errSimples) throw errSimples

    const simpleByName = new Map((insertedSimples || []).map((row) => [row.nome, row]))
    for (const { def: p, idx } of simplesDefs) {
      const prodRow = simpleByName.get(p.nome)
      if (!prodRow) continue
      orderedSellableProducts[idx] = prodRow
      lotesPayload.push({
        loja_id: lojaId,
        produto_id: prodRow.id,
        quantidade_inicial: p.quantidade,
        quantidade_atual: p.quantidade,
        preco_custo: p.preco_custo,
        status: p.quantidade > 0 ? 'ativo' : 'esgotado',
        data_validade: isoDateDaysFromNow(p.diasValidade),
      })
    }
  }

  let totalVariacoesCriadas = 0
  for (const { def: p, idx } of gradeDefs) {
    const marcaDef = segment.marcas[p.marcaIndex] || segment.marcas[0]
    const marcaId = marcaIdByNome.get(marcaDef?.nome) || insertedMarcas[0]?.id || null
    const resolvedImageUrl = p.imagemSlug
      ? (imageUrlBySlug?.get(p.imagemSlug) || `/demo-products/${p.imagemSlug}`)
      : null
    const eixoNome = p.eixoGrade || 'Tamanho'
    const totalQtd = p.variacoes.reduce((acc, v) => acc + Number(v.quantidade || 0), 0)

    const { data: paiRow, error: errPai } = await supabaseAdmin
      .from('produtos')
      .insert({
        loja_id: lojaId,
        nome: p.nome,
        tipo: 'grade',
        eh_produto_pai: true,
        produto_pai_id: null,
        atributos_grade: {
          eixos: [eixoNome],
          valores: { [eixoNome]: p.variacoes.map((v) => v.variacao_label) },
        },
        codigo_barras: null,
        marca_id: marcaId,
        preco_custo: p.preco_custo,
        preco_venda: p.preco_venda,
        estoque: totalQtd,
        imagem_url: resolvedImageUrl,
        ativo: true,
      })
      .select('id, nome, preco_custo, preco_venda')
      .single()
    if (errPai) throw errPai

    const variacoesPayload = p.variacoes.map((v) => ({
      loja_id: lojaId,
      produto_pai_id: paiRow.id,
      eh_produto_pai: false,
      nome: `${p.nome} - ${v.variacao_label}`,
      tipo: 'variacao',
      variacao_label: v.variacao_label,
      atributos_grade: { [eixoNome]: v.variacao_label },
      codigo_barras: v.codigo_barras || null,
      marca_id: marcaId,
      preco_custo: Number(v.preco_custo ?? p.preco_custo),
      preco_venda: Number(v.preco_venda ?? p.preco_venda),
      estoque: Number(v.quantidade || 0),
      imagem_url: resolvedImageUrl,
      ativo: true,
    }))

    const { data: insertedVars, error: errVars } = await supabaseAdmin
      .from('produtos')
      .insert(variacoesPayload)
      .select('id, nome, variacao_label, preco_custo, preco_venda, estoque')
    if (errVars) throw errVars

    totalVariacoesCriadas += (insertedVars || []).length
    const varByLabel = new Map((insertedVars || []).map((vr) => [vr.variacao_label, vr]))
    for (const v of p.variacoes) {
      const varRow = varByLabel.get(v.variacao_label)
      if (!varRow) continue
      lotesPayload.push({
        loja_id: lojaId,
        produto_id: varRow.id,
        quantidade_inicial: Number(v.quantidade || 0),
        quantidade_atual: Number(v.quantidade || 0),
        preco_custo: Number(v.preco_custo ?? p.preco_custo),
        status: Number(v.quantidade || 0) > 0 ? 'ativo' : 'esgotado',
        data_validade: isoDateDaysFromNow(p.diasValidade),
      })
    }

    const preferredSellable = (insertedVars || []).find((vr) => Number(vr.estoque || 0) > 0) || insertedVars?.[0] || null
    orderedSellableProducts[idx] = preferredSellable
  }

  // 4. Lotes de estoque (com validades) apenas para SKUs concretos
  if (lotesPayload.length > 0) {
    const { error: errLotes } = await supabaseAdmin.from('estoque_lotes').insert(lotesPayload)
    if (errLotes) throw errLotes
  }

  // 5. Sessão histórica fechada (para extratos e histórico financeiro) + sessão aberta para o PDV ao vivo
  const { data: sessaoFechada, error: errSessaoFechada } = await supabaseAdmin
    .from('caixa_sessoes')
    .insert({
      loja_id: lojaId,
      usuario_id: userId,
      perfil_id: userId,
      fechado_por: userId,
      operador: `${repName} (Turno Anterior)`,
      status: 'fechado',
      aberto_em: closedSessionOpen,
      fechado_em: closedSessionClose,
    })
    .select('*')
    .single()
  if (errSessaoFechada) throw errSessaoFechada

  const { data: sessaoAberta, error: errSessaoAberta } = await supabaseAdmin
    .from('caixa_sessoes')
    .insert({
      loja_id: lojaId,
      usuario_id: userId,
      perfil_id: userId,
      operador: repName,
      status: 'aberto',
      aberto_em: openSessionTime,
      fechado_em: null,
    })
    .select('*')
    .single()
  if (errSessaoAberta) throw errSessaoAberta

  // 6. Vendas históricas para enriquecer Financeiro e Bento
  let vendasCriadas = 0
  for (const vDef of segment.vendasHistorico) {
    const itemsResolved = vDef.itens
      .map((item) => {
        const prod = orderedSellableProducts[item.prodIdx]
        if (!prod) return null
        return {
          produto_id: prod.id,
          nome: prod.nome,
          quantidade: item.qtd,
          preco_custo: Number(prod.preco_custo || 0),
          preco_venda: Number(prod.preco_venda || 0),
        }
      })
      .filter(Boolean)

    if (itemsResolved.length === 0) continue

    const subtotal = itemsResolved.reduce(
      (acc, it) => acc + (it.quantidade * it.preco_venda),
      0,
    )
    const desconto = Number(vDef.desconto || 0)
    const total = Math.max(0, Number((subtotal - desconto).toFixed(2)))
    const valorRecebido = vDef.pagamentos.reduce((acc, p) => acc + Number(p.valor || 0), 0)
    const troco = Math.max(0, Number((valorRecebido - total).toFixed(2)))
    const criadoEm = isoTimestampDaysAgo(vDef.diasAtras, 15)
    const targetSessionId = vDef.diasAtras === 0 ? sessaoAberta.id : sessaoFechada.id

    const { data: vendaRow, error: errVenda } = await supabaseAdmin
      .from('vendas')
      .insert({
        loja_id: lojaId,
        sessao_id: targetSessionId,
        usuario_id: userId,
        subtotal: Number(subtotal.toFixed(2)),
        desconto: Number(desconto.toFixed(2)),
        total,
        metodo_pagamento: vDef.metodo,
        valor_recebido: Number(valorRecebido.toFixed(2)),
        troco,
        pagamentos: vDef.pagamentos,
        status: 'concluida',
        criado_em: criadoEm,
      })
      .select('id')
      .single()
    if (errVenda) throw errVenda

    const itensRows = itemsResolved.map((it) => ({
      loja_id: lojaId,
      usuario_id: userId,
      venda_id: vendaRow.id,
      produto_id: it.produto_id,
      nome: it.nome,
      quantidade: it.quantidade,
      preco_custo: it.preco_custo,
      preco_venda: it.preco_venda,
      criado_em: criadoEm,
    }))
    const { error: errItens } = await supabaseAdmin.from('vendas_itens').insert(itensRows)
    if (errItens) throw errItens
    vendasCriadas += 1
  }

  // 7. Clientes e ficha a prazo (fiado) demonstrativa
  if (Array.isArray(segment.clientesFiado) && segment.clientesFiado.length > 0) {
    const clientesPayload = segment.clientesFiado.map((c) => ({
      loja_id: lojaId,
      nome: c.nome,
      telefone: c.telefone || null,
      observacoes: c.descricao || null,
    }))
    const { data: insertedClientes, error: errClientes } = await supabaseAdmin
      .from('clientes')
      .insert(clientesPayload)
      .select('id, nome')
    if (errClientes) throw errClientes

    const clienteByNome = new Map((insertedClientes || []).map((c) => [c.nome, c.id]))
    const fiadoPayload = segment.clientesFiado
      .filter((c) => Number(c.valorAberto || 0) > 0)
      .map((c) => ({
        loja_id: lojaId,
        usuario_id: userId,
        cliente_id: clienteByNome.get(c.nome),
        valor_total: Number(c.valorAberto),
        valor_pago: 0,
        status: 'aberta',
        descricao: c.descricao || 'Ficha demonstrativa',
      }))
      .filter((item) => Boolean(item.cliente_id))

    if (fiadoPayload.length > 0) {
      const { error: errFiado } = await supabaseAdmin.from('fiado_contas').insert(fiadoPayload)
      if (errFiado) throw errFiado
    }
  }

  return {
    sessaoAberta,
    counts: {
      setores: insertedSetores?.length || 0,
      marcas: insertedMarcas?.length || 0,
      produtos: segment.produtos.length + totalVariacoesCriadas,
      vendas: vendasCriadas,
    },
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const env = globalThis.process?.env || {}
  const auth = await authenticateSupabaseRequest(req, { env, routeName: 'demo-sandbox' })
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, code: auth.code })
  }

  if (!isVolteRepEmail(auth.user?.email)) {
    return res.status(403).json({
      error: 'O Modo Apresentação Comercial é exclusivo para contas corporativas @usevolte.com.br.',
    })
  }

  if (!auth.supabaseAdmin) {
    return res.status(500).json({
      error: 'SUPABASE_SERVICE_ROLE_KEY não configurada no servidor para gerenciar o ambiente sandbox.',
    })
  }

  const action = String(req.body?.action || 'bootstrap_or_reset').trim()
  if (action !== 'bootstrap_or_reset') {
    return res.status(400).json({ error: 'Ação inválida para demo-sandbox.' })
  }

  const segment = getDemoSegmentById(req.body?.segment_id)
  const forceReset = req.body?.force_reset !== false
  const repName = buildRepName(auth.user)
  const supabaseAdmin = auth.supabaseAdmin

  try {
    const { data: existingUsuario, error: errUser } = await supabaseAdmin
      .from('usuarios')
      .select('id, loja_id, role, ativo')
      .eq('id', auth.user.id)
      .maybeSingle()

    if (errUser) throw errUser

    let lojaId = existingUsuario?.loja_id || null
    const fullPermissions = {
      pdv: true,
      fiado: true,
      financeiro: true,
      estoque: true,
      validades: true,
      cadastro_produto: true,
      organizacao_catalogo: true,
      agente_ia: true,
      equipe: true,
    }

    if (!lojaId) {
      let createLojaRes = await supabaseAdmin
        .from('lojas')
        .insert({
          nome: segment.lojaNome,
          nicho: segment.nicho,
          ativa: true,
          is_demo: true,
          demo_segmento: segment.id,
          usa_grade_variacoes: Boolean(segment.usaGrade),
        })
        .select('id')
        .single()

      if (createLojaRes.error && isMissingColumnError(createLojaRes.error)) {
        createLojaRes = await supabaseAdmin
          .from('lojas')
          .insert({
            nome: segment.lojaNome,
            nicho: segment.nicho,
            ativa: true,
          })
          .select('id')
          .single()
      }

      if (createLojaRes.error) throw createLojaRes.error
      lojaId = createLojaRes.data.id

      const { error: errInsertUser } = await supabaseAdmin
        .from('usuarios')
        .insert({
          id: auth.user.id,
          loja_id: lojaId,
          nome: repName,
          email: auth.user.email,
          role: 'dono',
          permissoes: fullPermissions,
          ativo: true,
        })
      if (errInsertUser) throw errInsertUser
    } else {
      let updateLojaRes = await supabaseAdmin
        .from('lojas')
        .update({
          nome: segment.lojaNome,
          nicho: segment.nicho,
          ativa: true,
          is_demo: true,
          demo_segmento: segment.id,
          usa_grade_variacoes: Boolean(segment.usaGrade),
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', lojaId)

      if (updateLojaRes.error && isMissingColumnError(updateLojaRes.error)) {
        updateLojaRes = await supabaseAdmin
          .from('lojas')
          .update({
            nome: segment.lojaNome,
            nicho: segment.nicho,
            ativa: true,
            atualizado_em: new Date().toISOString(),
          })
          .eq('id', lojaId)
      }
      if (updateLojaRes.error) throw updateLojaRes.error

      const { error: errUpdateUser } = await supabaseAdmin
        .from('usuarios')
        .update({
          nome: repName,
          email: auth.user.email,
          role: 'dono',
          permissoes: fullPermissions,
          ativo: true,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', auth.user.id)
      if (errUpdateUser) throw errUpdateUser
    }

    // Garante aceite legal e assinatura demonstrativa ativa no sandbox
    await supabaseAdmin
      .from('aceites_legais')
      .upsert({
        usuario_id: auth.user.id,
        termos_versao: '1.0.0',
        privacidade_versao: '1.0.0',
      }, { onConflict: 'usuario_id,termos_versao,privacidade_versao' })

    const nowIso = new Date().toISOString()
    const nextYearIso = new Date(Date.now() + 365 * 86400000).toISOString()
    await supabaseAdmin
      .from('assinaturas_loja')
      .upsert({
        loja_id: lojaId,
        plano_codigo: 'escala',
        status: 'ativa',
        valor_mensal: 497.9,
        ciclo_atual_inicio: nowIso,
        ciclo_atual_fim: nextYearIso,
        atualizado_em: nowIso,
      }, { onConflict: 'loja_id' })

    const publicOrigin = resolvePublicOrigin(req)
    const imageUrlBySlug = await ensureDemoImagesRegisteredInSupabase({
      supabaseAdmin,
      publicOrigin,
    })

    let sessaoAberta = null
    let counts = null

    if (forceReset) {
      await clearSandboxStoreData(supabaseAdmin, lojaId, auth.user.id)
      const seeded = await seedSegmentData({
        supabaseAdmin,
        lojaId,
        userId: auth.user.id,
        repName,
        segment,
        imageUrlBySlug,
      })
      sessaoAberta = seeded.sessaoAberta
      counts = seeded.counts
    } else {
      const { data: openSession } = await supabaseAdmin
        .from('caixa_sessoes')
        .select('*')
        .eq('loja_id', lojaId)
        .eq('usuario_id', auth.user.id)
        .eq('status', 'aberto')
        .order('aberto_em', { ascending: false })
        .limit(1)
        .maybeSingle()
      sessaoAberta = openSession || null
    }

    await syncExistingDemoStoresImages({ supabaseAdmin, imageUrlBySlug })

    return res.status(200).json({
      ok: true,
      loja_id: lojaId,
      loja_nome: segment.lojaNome,
      segment_id: segment.id,
      sessao_aberta: sessaoAberta,
      counts,
      imagens_vinculadas: imageUrlBySlug.size,
    })
  } catch (error) {
    console.error('Erro no demo-sandbox:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível preparar o ambiente de demonstração.',
    })
  }
}
