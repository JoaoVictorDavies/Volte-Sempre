import { Buffer } from 'node:buffer'
import { sendModularNotification } from './onesignalServer.js'
import { shouldFallbackError } from './geminiResilient.js'
import {
  classifyCatalogProductsWithAI,
  cleanString,
  extractInvoiceItemsWithAI,
  inferColumnMappingWithAI,
  normalizeDate,
} from './bentoCore.js'
import {
  buildBatchSignature,
  buildNormalizedItemsFromTabular,
  buildPdfPageRanges,
  buildSemanticGroupKey,
  cleanBarcodeValue,
  computeSha256Hex,
  extractPdfPageRangeBuffer,
  filterVisibleHeaders,
  getPdfPageCount,
  inferColumnMappingDeterministic,
  inspectAndExtractPdf,
  isInvalidBrandOrSectorValue,
  normalizeCompareText,
  parseCsvTsv,
  parseJsonCatalog,
  parseLocalizedNumber,
  parseNativeInvoiceTextDeterministic,
  parseNfeXml,
  parseSqlDump,
  resolveSemanticBrandSector,
  sanitizeExternalMapping,
} from './importParsers.js'
import { buildVariantFullName, MAX_GRADE_VARIATIONS } from './gradeUtils.js'

const BACKUP_BUCKET = 'importacoes-backup'
const TEMP_BUCKET = 'produtos'
const PERSIST_BATCH_SIZE = 50
const INSERT_ITEMS_CHUNK_SIZE = 400

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function runWithExponentialBackoff(
  fn,
  { maxAttempts = 3, baseDelayMs = 900, maxDelayMs = 8000 } = {},
) {
  let lastError = null
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn(attempt)
    } catch (err) {
      lastError = err
      if (attempt >= maxAttempts || !shouldFallbackError(err)) {
        throw err
      }
      const jitter = Math.floor(Math.random() * 250)
      const delay = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)) + jitter)
      await sleep(delay)
    }
  }
  throw lastError
}

function isMissingTableError(error) {
  const code = String(error?.code || '')
  const msg = String(error?.message || '')
  return code === '42P01' || code === '42703' || /does not exist|relation .* does not exist/i.test(msg)
}

function checkImportPermission(profile) {
  if (!profile?.ativo) return false
  if (profile.role === 'dono') return true
  const perms = profile.permissoes || {}
  return Boolean(perms.cadastro_produto || perms.agente_ia)
}

function isValidStoragePathForStore(storagePath, lojaId, userId) {
  if (typeof storagePath !== 'string' || !lojaId) return false
  const clean = storagePath.trim()
  if (!clean || clean.includes('..')) return false
  if (clean.startsWith(`${lojaId}/`)) return true
  if (userId && clean.startsWith(`import-backups/${lojaId}/${userId}/`)) return true
  if (userId && clean.startsWith(`bento-temp/${lojaId}/${userId}/`)) return true
  return false
}

async function downloadBufferFromStorage({ supabaseAdmin, supabaseUser, bucket, storagePath }) {
  const client = supabaseAdmin || supabaseUser
  const { data: blob, error } = await client.storage.from(bucket).download(storagePath)
  if (error || !blob) {
    throw new Error(error?.message || `Não foi possível ler o arquivo "${storagePath}" no Storage.`)
  }
  const ab = await blob.arrayBuffer()
  return Buffer.from(ab)
}

async function removeStorageFile({ supabaseAdmin, supabaseUser, bucket, storagePath }) {
  if (!bucket || !storagePath) return
  try {
    const client = supabaseAdmin || supabaseUser
    await client.storage.from(bucket).remove([storagePath])
  } catch {
    // limpeza não bloqueante
  }
}

function formatDatePtBr(iso) {
  try {
    const dt = new Date(iso)
    if (Number.isNaN(dt.getTime())) return ''
    return dt.toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return String(iso || '')
  }
}

async function loadStoreCatalogLookup(db, lojaId) {
  const [resSetores, resMarcas] = await Promise.all([
    db.from('setores').select('id, nome').eq('loja_id', lojaId).order('nome'),
    db.from('marcas').select('id, nome, setor_id').eq('loja_id', lojaId).order('nome'),
  ])

  let resProds = await db
    .from('produtos')
    .select('id, nome, codigo_barras, sku, preco_custo, preco_venda, eh_produto_pai, produto_pai_id, variacao_label')
    .eq('loja_id', lojaId)
    .eq('ativo', true)
    .limit(5000)

  if (resProds.error?.code === '42703') {
    resProds = await db
      .from('produtos')
      .select('id, nome, codigo_barras, preco_custo, preco_venda')
      .eq('loja_id', lojaId)
      .eq('ativo', true)
      .limit(5000)
  }

  const setores = resSetores.data || []
  const marcas = resMarcas.data || []
  const produtos = (resProds.data || []).filter((p) => !p.eh_produto_pai)

  const byBarcode = new Map()
  const bySku = new Map()
  const byName = new Map()

  for (const p of produtos) {
    const bc = cleanBarcodeValue(p.codigo_barras)
    if (bc) byBarcode.set(bc, p)
    const skuKey = normalizeCompareText(p.sku)
    if (skuKey) bySku.set(skuKey, p)
    const nameKey = normalizeCompareText(p.nome)
    if (nameKey && !byName.has(nameKey)) byName.set(nameKey, p)
  }

  return {
    setores,
    marcas,
    produtos,
    byBarcode,
    bySku,
    byName,
  }
}

function matchExistingProduct(item, lookup) {
  const bc = cleanBarcodeValue(item.codigo_barras)
  if (bc && lookup.byBarcode.has(bc)) {
    return { match: lookup.byBarcode.get(bc), via: 'codigo_barras' }
  }
  const skuKey = normalizeCompareText(item.sku)
  if (skuKey && lookup.bySku.has(skuKey)) {
    return { match: lookup.bySku.get(skuKey), via: 'sku' }
  }
  const nameKey = normalizeCompareText(item.nome)
  if (nameKey && lookup.byName.has(nameKey)) {
    return { match: lookup.byName.get(nameKey), via: 'nome' }
  }
  return { match: null, via: null }
}

function findMatchingSetorMarca(item, lookup) {
  const setorNorm = normalizeCompareText(item.setor)
  const marcaNorm = normalizeCompareText(item.marca)

  const setorMatch = setorNorm
    ? lookup.setores.find((s) => {
      const n = normalizeCompareText(s.nome)
      return n === setorNorm || n.includes(setorNorm) || setorNorm.includes(n)
    })
    : null

  const marcaMatch = marcaNorm
    ? (
      (setorMatch && lookup.marcas.find((m) => m.setor_id === setorMatch.id && normalizeCompareText(m.nome) === marcaNorm))
      || lookup.marcas.find((m) => normalizeCompareText(m.nome) === marcaNorm)
      || lookup.marcas.find((m) => {
        const n = normalizeCompareText(m.nome)
        return n.includes(marcaNorm) || marcaNorm.includes(n)
      })
    )
    : null

  return {
    setor_id: setorMatch?.id || marcaMatch?.setor_id || null,
    marca_id: marcaMatch?.id || null,
  }
}

function prepareImportItemRows({ items, jobId, lojaId, lookup, startOrder = 0 }) {
  return items.map((item, idx) => {
    const matched = item.tipo === 'grade'
      ? { match: null, via: null }
      : matchExistingProduct(item, lookup)
    const catMatch = findMatchingSetorMarca(item, lookup)

    const variacoesMatched = Array.isArray(item.variacoes)
      ? item.variacoes.map((v) => {
        const fullVarName = buildVariantFullName(item.nome_pai || item.nome, v.variacao_label)
        const varMatch = matchExistingProduct({ ...v, nome: fullVarName }, lookup)
        return {
          ...v,
          produto_existente_id: varMatch.match?.id || null,
        }
      })
      : []

    return {
      job_id: jobId,
      loja_id: lojaId,
      ordem: startOrder + idx,
      chunk_index: Math.floor((startOrder + idx) / PERSIST_BATCH_SIZE),
      status_persistencia: 'pendente',
      modo_acao: matched.match ? 'atualizar_estoque' : 'criar',
      produto_existente_id: matched.match?.id || null,
      fator_conversao: Math.max(0.0001, Number(item.fator_conversao || 1)),
      dados_normalizados: {
        tipo: item.tipo === 'grade' ? 'grade' : 'solo',
        nome: item.nome || item.nome_pai || 'Item sem nome',
        nome_pai: item.nome_pai || item.nome || null,
        sku: item.sku || null,
        codigo_barras: item.codigo_barras || null,
        ncm: item.ncm || null,
        unidade_comercial: item.unidade_comercial || 'UN',
        quantidade: Math.max(0, Number(item.quantidade ?? 0)),
        preco_custo: Math.max(0, Number(item.preco_custo ?? 0)),
        preco_venda: Math.max(0, Number(item.preco_venda ?? 0)),
        setor: item.setor || '',
        marca: item.marca || '',
        setor_id: catMatch.setor_id,
        marca_id: catMatch.marca_id,
        data_validade: item.data_validade || null,
        produto_existente_nome: matched.match?.nome || null,
        cruzamento_via: matched.via,
        variacoes: variacoesMatched,
      },
      dados_extras_backup: item.dados_extras_backup || {},
      pendente_revisao: Boolean(item.pendente_revisao),
      motivo_revisao: item.motivo_revisao || null,
    }
  })
}

async function insertImportItensChunked(db, rows) {
  for (let i = 0; i < rows.length; i += INSERT_ITEMS_CHUNK_SIZE) {
    const slice = rows.slice(i, i + INSERT_ITEMS_CHUNK_SIZE)
    const { error } = await db.from('importacao_itens').insert(slice)
    if (error) throw error
  }
}

async function notifyImportJobDevice({ supabaseAdmin, env, job, titulo, mensagem, tone = 'bento' }) {
  if (!supabaseAdmin || !job?.onesignal_subscription_id) return
  try {
    await sendModularNotification({
      supabaseAdmin,
      env,
      lojaId: job.loja_id,
      modulo: 'cadastro_produto',
      categoria: 'bento',
      tone,
      subtitulo: 'Bento Importação',
      titulo: String(titulo || 'Importação atualizada').slice(0, 100),
      mensagem: String(mensagem || '').slice(0, 140),
      url: job.tipo === 'sistema' ? '/registro-ia?aba=sistema' : '/registro-ia?aba=lote',
      onlyUserId: job.usuario_id,
      onlySubscriptionId: job.onesignal_subscription_id,
      deviceOnly: true,
    })
  } catch {
    // notificação não bloqueante
  }
}

function classifyInvoiceSource(fileName, mimeType) {
  const lower = String(fileName || '').toLowerCase()
  const mime = String(mimeType || '').toLowerCase()
  if (lower.endsWith('.xml') || mime.includes('xml')) return 'nota_xml'
  if (lower.endsWith('.pdf') || mime === 'application/pdf') return 'nota_pdf'
  return 'nota_imagem'
}

function classifySystemSource(fileName) {
  const lower = String(fileName || '').toLowerCase()
  if (lower.endsWith('.json') || lower.endsWith('.ndjson')) return 'sistema_json'
  if (lower.endsWith('.sql')) return 'sistema_sql'
  if (lower.endsWith('.csv')) return 'sistema_csv'
  return 'sistema_tabular'
}

function parseSystemTextByFormat(text, tipoOrigem) {
  if (tipoOrigem === 'sistema_json') return parseJsonCatalog(text)
  if (tipoOrigem === 'sistema_sql') return parseSqlDump(text)
  return parseCsvTsv(text)
}

function filterSampleRowsForDisplay(sampleRows, visibleHeaders) {
  const allowed = Array.isArray(visibleHeaders) ? visibleHeaders : []
  return (Array.isArray(sampleRows) ? sampleRows : []).map((row) => {
    const out = {}
    for (const h of allowed) {
      if (row && Object.prototype.hasOwnProperty.call(row, h)) {
        out[h] = row[h]
      }
    }
    return out
  })
}

function checkHasCostValues(rows, costCol) {
  if (!costCol) return false
  for (const row of (Array.isArray(rows) ? rows : []).slice(0, 60)) {
    const val = parseLocalizedNumber(row?.[costCol])
    if (val !== null && val > 0) return true
  }
  return false
}

function needsSemanticClassification(rows, mapping) {
  const sample = (Array.isArray(rows) ? rows : []).slice(0, 40)
  if (!mapping?.nome || sample.length === 0) return false
  const hasReadableMarca = Boolean(mapping.marca)
    && sample.some((r) => !isInvalidBrandOrSectorValue(r?.[mapping.marca]))
  const hasReadableSetor = Boolean(mapping.setor)
    && sample.some((r) => !isInvalidBrandOrSectorValue(r?.[mapping.setor]))
  return !hasReadableMarca || !hasReadableSetor
}

function buildSemanticSummaryFromRows({
  rows,
  mapping,
  semanticLookup,
  defaultSetor = '',
  defaultMarca = '',
}) {
  const groups = new Map()
  const nameCol = mapping?.nome
  const marcaCol = mapping?.marca
  const setorCol = mapping?.setor

  for (const row of Array.isArray(rows) ? rows : []) {
    const nome = nameCol ? cleanString(row?.[nameCol], 160) : ''
    if (!nome) continue
    const rawMarca = marcaCol ? row?.[marcaCol] : ''
    const rawSetor = setorCol ? row?.[setorCol] : ''
    const resolved = resolveSemanticBrandSector({
      nome,
      rawMarca,
      rawSetor,
      semanticLookup,
      defaultMarca,
      defaultSetor,
    })
    const key = buildSemanticGroupKey(resolved.marca, resolved.setor)
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        marca: resolved.marca || 'Diversos',
        setor: resolved.setor || 'Geral',
        quantidade: 0,
        origem: resolved.origem,
        exemplos: [],
      })
    }
    const g = groups.get(key)
    g.quantidade += 1
    if (g.exemplos.length < 3 && !g.exemplos.includes(nome)) {
      g.exemplos.push(nome)
    }
  }

  return Array.from(groups.values())
    .sort((a, b) => b.quantidade - a.quantidade || a.marca.localeCompare(b.marca))
    .slice(0, 120)
}

function normalizeAiInvoiceItems(aiResult, defaultSetorFallback = '') {
  const rawList = Array.isArray(aiResult?.itens) ? aiResult.itens : []
  const byParent = new Map()
  const solos = []

  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue
    const nome = cleanString(row.nome, 160)
    if (!nome) continue

    const nomePai = cleanString(row.nome_pai, 140)
    const varLabel = cleanString(row.variacao_label, 60)
    const qtd = Math.max(0, Number(parseLocalizedNumber(row.quantidade) ?? 1))
    const custo = Math.max(0, Number(parseLocalizedNumber(row.preco_custo) ?? 0))
    const venda = Math.max(0, Number(parseLocalizedNumber(row.preco_venda_sugerido) ?? 0))
    const fator = Math.max(1, Number.parseInt(String(row.fator_conversao_sugerido ?? 1), 10) || 1)
    const itemClean = {
      nome,
      sku: cleanString(row.sku, 60) || null,
      codigo_barras: cleanBarcodeValue(row.codigo_barras),
      ncm: cleanString(row.ncm, 20) || null,
      unidade_comercial: cleanString(row.unidade_comercial, 16) || 'UN',
      quantidade: qtd,
      preco_custo: custo,
      preco_venda: venda,
      fator_conversao: fator,
      marca: cleanString(row.marca, 80) || cleanString(aiResult.emitente, 80),
      setor: cleanString(row.setor, 80) || defaultSetorFallback,
      data_validade: normalizeDate(row.data_validade) || null,
      dados_extras_backup: {
        numero_nota: aiResult.numeroNota || null,
        emitente: aiResult.emitente || null,
        unidade_comercial: cleanString(row.unidade_comercial, 16) || 'UN',
      },
    }

    if (nomePai && varLabel) {
      const key = normalizeCompareText(nomePai)
      const list = byParent.get(key) || { nomePai, items: [] }
      list.items.push({ ...itemClean, variacao_label: varLabel })
      byParent.set(key, list)
    } else {
      solos.push({
        ...itemClean,
        tipo: 'solo',
        variacoes: [],
        pendente_revisao: venda <= 0 || !itemClean.codigo_barras,
        motivo_revisao: venda <= 0 ? 'Definir preço de venda após importação de nota.' : null,
      })
    }
  }

  const gradeItems = []
  for (const grp of byParent.values()) {
    if (grp.items.length < 2) {
      const unico = grp.items[0]
      solos.push({
        ...unico,
        tipo: 'solo',
        variacoes: [],
        pendente_revisao: unico.preco_venda <= 0,
        motivo_revisao: unico.preco_venda <= 0 ? 'Definir preço de venda após importação de nota.' : null,
      })
      continue
    }
    gradeItems.push({
      tipo: 'grade',
      nome: grp.nomePai,
      nome_pai: grp.nomePai,
      sku: null,
      codigo_barras: null,
      ncm: grp.items[0].ncm,
      unidade_comercial: grp.items[0].unidade_comercial,
      quantidade: grp.items.reduce((s, v) => s + Number(v.quantidade || 0), 0),
      preco_custo: grp.items[0].preco_custo,
      preco_venda: grp.items.find((v) => v.preco_venda > 0)?.preco_venda || 0,
      fator_conversao: 1,
      marca: grp.items[0].marca,
      setor: grp.items[0].setor,
      data_validade: grp.items[0].data_validade,
      variacoes: grp.items.slice(0, MAX_GRADE_VARIATIONS).map((v) => ({
        variacao_label: v.variacao_label,
        atributos_grade: { Variação: v.variacao_label },
        sku: v.sku,
        codigo_barras: v.codigo_barras,
        quantidade: v.quantidade,
        fator_conversao: v.fator_conversao,
        preco_custo: v.preco_custo,
        preco_venda: v.preco_venda,
        data_validade: v.data_validade,
      })),
      pendente_revisao: grp.items.some((v) => v.preco_venda <= 0),
      motivo_revisao: 'Confirmar preços e variações da grade extraída da nota.',
      dados_extras_backup: grp.items[0].dados_extras_backup,
    })
  }

  return [...gradeItems, ...solos]
}

async function findLatestHashRecord(db, lojaId, sha256) {
  if (!sha256) return { estado: 'livre', arquivo: null, job: null }

  const { data: arq, error } = await db
    .from('importacao_arquivos')
    .select('id, nome_arquivo, tipo_origem, status, total_itens, sha256_hash, assinatura_lote, storage_bucket, storage_path, backup_storage_path, tags, criado_em')
    .eq('loja_id', lojaId)
    .eq('sha256_hash', sha256)
    .not('status', 'in', '("cancelado","erro")')
    .order('criado_em', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw error
  if (!arq) return { estado: 'livre', arquivo: null, job: null }

  const { data: job, error: errJob } = await db
    .from('importacao_jobs')
    .select('*')
    .eq('arquivo_id', arq.id)
    .eq('loja_id', lojaId)
    .order('atualizado_em', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (errJob) throw errJob

  if (job && ['cancelada', 'erro'].includes(job.fase)) {
    return { estado: 'livre', arquivo: null, job: null }
  }

  if (arq.status === 'concluido' || job?.fase === 'concluida') {
    return { estado: 'concluido', arquivo: arq, job }
  }

  if (arq.status === 'importando' || job?.fase === 'persistencia') {
    return { estado: 'em_persistencia', arquivo: arq, job }
  }

  if (job && ['extracao', 'revisao'].includes(job.fase)) {
    return { estado: 'retomar_revisao', arquivo: arq, job }
  }

  // Arquivo sem job ativo (órfão de falha anterior): libera automaticamente
  await db
    .from('importacao_arquivos')
    .update({ status: 'cancelado', atualizado_em: new Date().toISOString() })
    .eq('id', arq.id)
    .eq('loja_id', lojaId)
  return { estado: 'livre', arquivo: null, job: null }
}

async function buildSistemaAnalysisPayload({ supabaseAdmin, supabaseUser, job, arquivo }) {
  const bucket = job?.metadados?.storage_bucket || arquivo?.storage_bucket || BACKUP_BUCKET
  const path = job?.metadados?.backup_storage_path || arquivo?.backup_storage_path || arquivo?.storage_path
  if (!path) {
    throw new Error('Arquivo original deste lote não foi encontrado no backup auxiliar.')
  }

  const buffer = await downloadBufferFromStorage({
    supabaseAdmin,
    supabaseUser,
    bucket,
    storagePath: path,
  })
  const fileName = arquivo?.nome_arquivo || job?.metadados?.file_name || 'catalogo_externo'
  const tipoOrigem = job?.metadados?.tipo_origem || arquivo?.tipo_origem || classifySystemSource(fileName)
  const parsed = parseSystemTextByFormat(buffer.toString('utf8'), tipoOrigem)
  const sampleRows = parsed.rows.slice(0, 8)
  const visibleHeaders = filterVisibleHeaders(parsed.headers)
  const rawMapping = job?.mapa_colunas && typeof job.mapa_colunas === 'object' ? job.mapa_colunas : {}
  const mappingFinal = sanitizeExternalMapping(rawMapping, parsed.headers, parsed.rows.slice(0, 20))
  const diagnostico = job?.diagnostico && typeof job.diagnostico === 'object' ? job.diagnostico : {}
  const semanticLookup = job?.metadados?.classificacao_ia || null
  const mappedSet = new Set(Object.values(mappingFinal).filter(Boolean))
  const unmappedHeaders = visibleHeaders.filter((h) => !mappedSet.has(h))
  const resumoGrupos = Array.isArray(diagnostico.resumo_grupos) && diagnostico.resumo_grupos.length > 0
    ? diagnostico.resumo_grupos
    : buildSemanticSummaryFromRows({
      rows: parsed.rows,
      mapping: mappingFinal,
      semanticLookup,
    })
  const temCustoNoArquivo = typeof diagnostico.tem_custo_no_arquivo === 'boolean'
    ? diagnostico.tem_custo_no_arquivo
    : checkHasCostValues(parsed.rows, mappingFinal.preco_custo)

  const previewNormalizado = buildNormalizedItemsFromTabular({
    rows: sampleRows,
    mapping: mappingFinal,
    unmappedHeaders,
    agruparGrade: Boolean(diagnostico.grade_detected),
    semanticLookup,
  })

  return {
    ok: true,
    retomado: true,
    job,
    arquivo: arquivo || { id: job.arquivo_id, nome_arquivo: fileName, tipo_origem: tipoOrigem },
    headers: visibleHeaders,
    visible_headers: visibleHeaders,
    sample_rows: filterSampleRowsForDisplay(sampleRows, visibleHeaders),
    mapa_colunas: mappingFinal,
    diagnostico: {
      ...diagnostico,
      visible_headers: visibleHeaders,
      resumo_grupos: resumoGrupos,
      tem_custo_no_arquivo: temCustoNoArquivo,
    },
    resumo_grupos: resumoGrupos,
    tem_custo_no_arquivo: temCustoNoArquivo,
    preview_normalizado: previewNormalizado,
  }
}

export async function handleImportAction({ action, req, res, auth, env, geminiApiKey }) {
  const supabase = auth.supabaseUser
  const supabaseAdmin = auth.supabaseAdmin
  const db = supabaseAdmin || supabase
  const userId = auth.user.id

  let profileRes = await supabase
    .from('usuarios')
    .select('loja_id, role, ativo, permissoes, lojas(nome, nicho)')
    .eq('id', userId)
    .maybeSingle()
  if (profileRes.error?.code === '42703') {
    profileRes = await supabase
      .from('usuarios')
      .select('loja_id, role, ativo, lojas(nome)')
      .eq('id', userId)
      .maybeSingle()
  }
  if (profileRes.error) throw profileRes.error
  const profile = profileRes.data
  if (!profile?.ativo || !profile?.loja_id) {
    return res.status(403).json({ error: 'Perfil ativo da loja não encontrado.' })
  }
  if (!checkImportPermission(profile)) {
    return res.status(403).json({ error: 'Você não possui permissão para importar produtos ou notas.' })
  }
  const lojaId = profile.loja_id

  // ==========================================================================
  // 1. VERIFICAR DUPLICIDADE / RETOMADA POR SHA-256
  // ==========================================================================
  if (action === 'import_verificar_hash') {
    const sha256 = cleanString(req.body?.sha256_hash, 128).toLowerCase()
    if (!sha256) {
      return res.status(400).json({ error: 'Hash SHA-256 não informado.' })
    }

    let found
    try {
      found = await findLatestHashRecord(db, lojaId, sha256)
    } catch (error) {
      if (isMissingTableError(error)) {
        return res.status(200).json({
          ok: true,
          estado: 'livre',
          duplicado: false,
          retomavel: false,
          importacao_anterior: null,
          job: null,
          migration_pendente: true,
        })
      }
      throw error
    }

    const impAnterior = found.arquivo
      ? { ...found.arquivo, data_formatada: formatDatePtBr(found.arquivo.criado_em) }
      : null

    return res.status(200).json({
      ok: true,
      estado: found.estado,
      duplicado: found.estado === 'concluido',
      retomavel: found.estado === 'retomar_revisao' || found.estado === 'em_persistencia',
      importacao_anterior: impAnterior,
      job: found.job || null,
    })
  }

  // ==========================================================================
  // 2. LISTAR HISTÓRICO E FILAS ATIVAS DA LOJA
  // ==========================================================================
  if (action === 'import_historico') {
    const [resJobs, resArquivos] = await Promise.all([
      db
        .from('importacao_jobs')
        .select('*')
        .eq('loja_id', lojaId)
        .neq('fase', 'cancelada')
        .order('atualizado_em', { ascending: false })
        .limit(12),
      db
        .from('importacao_arquivos')
        .select('id, nome_arquivo, tipo_origem, status, total_itens, sha256_hash, assinatura_lote, tags, criado_em, atualizado_em')
        .eq('loja_id', lojaId)
        .neq('status', 'cancelado')
        .order('criado_em', { ascending: false })
        .limit(25),
    ])

    if (resJobs.error && isMissingTableError(resJobs.error)) {
      return res.status(200).json({ ok: true, jobs: [], arquivos: [], migration_pendente: true })
    }
    if (resJobs.error) throw resJobs.error
    if (resArquivos.error && !isMissingTableError(resArquivos.error)) throw resArquivos.error

    return res.status(200).json({
      ok: true,
      jobs: resJobs.data || [],
      arquivos: resArquivos.data || [],
    })
  }

  // ==========================================================================
  // 3. CRIAR FILA DUPLA PARA NOTAS (XML / PDF / IMAGEM)
  // ==========================================================================
  if (action === 'import_criar_nota') {
    const arquivosInput = Array.isArray(req.body?.arquivos) ? req.body.arquivos : []
    if (arquivosInput.length === 0 || arquivosInput.length > 20) {
      return res.status(400).json({ error: 'Envie entre 1 e 20 arquivos válidos por lote.' })
    }

    const dispositivoId = cleanString(req.body?.dispositivo_id, 120) || 'web-device'
    const subscriptionId = cleanString(req.body?.onesignal_subscription_id, 160) || null
    const forcarReimportacao = Boolean(req.body?.forcar_reimportacao)

    const downloaded = []
    for (const item of arquivosInput) {
      const bucket = cleanString(item?.storage_bucket, 80) || BACKUP_BUCKET
      const path = cleanString(item?.storage_path, 350)
      if (!isValidStoragePathForStore(path, lojaId, userId)) {
        return res.status(400).json({ error: 'Referência de arquivo inválida no Storage.' })
      }
      const buffer = await downloadBufferFromStorage({
        supabaseAdmin,
        supabaseUser: supabase,
        bucket,
        storagePath: path,
      })
      const sha256 = computeSha256Hex(buffer)
      const fileName = cleanString(item?.file_name, 180) || path.split('/').pop() || 'nota'
      const mimeType = cleanString(item?.mime_type, 100) || 'application/octet-stream'
      const tipoOrigem = classifyInvoiceSource(fileName, mimeType)

      downloaded.push({
        bucket,
        path,
        buffer,
        sha256,
        fileName,
        mimeType,
        sizeBytes: buffer.length,
        tipoOrigem,
      })
    }

    // Tagging + checagem por etapa real no banco (concluído bloqueia salvo forçado; pendente retoma)
    if (!forcarReimportacao) {
      for (const d of downloaded) {
        const found = await findLatestHashRecord(db, lojaId, d.sha256)
        if (found.estado === 'concluido') {
          for (const extra of downloaded) {
            await removeStorageFile({
              supabaseAdmin,
              supabaseUser: supabase,
              bucket: extra.bucket,
              storagePath: extra.path,
            })
          }
          return res.status(409).json({
            error: `O arquivo "${d.fileName}" já foi importado e gravado no estoque em ${formatDatePtBr(found.arquivo.criado_em)}.`,
            duplicado: true,
            estado: 'concluido',
            pode_forcar: true,
            importacao_anterior: {
              ...found.arquivo,
              data_formatada: formatDatePtBr(found.arquivo.criado_em),
            },
          })
        }

        if ((found.estado === 'retomar_revisao' || found.estado === 'em_persistencia') && found.job) {
          for (const extra of downloaded) {
            await removeStorageFile({
              supabaseAdmin,
              supabaseUser: supabase,
              bucket: extra.bucket,
              storagePath: extra.path,
            })
          }
          return res.status(200).json({
            ok: true,
            retomado: true,
            job: found.job,
            arquivo: found.arquivo,
            needs_extraction: found.job.fase === 'extracao',
          })
        }
      }
    }

    const batchSignature = buildBatchSignature({
      lojaId,
      hashes: downloaded.map((d) => d.sha256),
      tipoOrigem: downloaded.length === 1 ? downloaded[0].tipoOrigem : 'nota_lote',
    })
    const nowIso = new Date().toISOString()
    const lookup = await loadStoreCatalogLookup(db, lojaId)

    const xmlParsedItems = []
    const extracaoChunks = []
    const xmlMetadataList = []

    for (const d of downloaded) {
      if (d.tipoOrigem === 'nota_xml') {
        const xmlText = d.buffer.toString('utf8')
        const parsedXml = parseNfeXml(xmlText)
        xmlParsedItems.push(...parsedXml.itens)
        xmlMetadataList.push({
          nfe_chave: parsedXml.nfe_chave,
          nfe_numero: parsedXml.nfe_numero,
          emitente: parsedXml.emitente_nome,
        })
      } else if (d.tipoOrigem === 'nota_pdf') {
        const pageCount = await getPdfPageCount(d.buffer)
        const pdfInfo = inspectAndExtractPdf(d.buffer)
        const detItems = pdfInfo.hasNativeText
          ? parseNativeInvoiceTextDeterministic(pdfInfo.combinedText)
          : []

        // Só usa extração determinística de texto puro para PDFs de 1 página claramente estruturados;
        // em qualquer PDF multipágina ou tabela/DANFE moderna, fatia TODAS as páginas reais via pdf-lib.
        if (pageCount === 1 && detItems.length >= 3) {
          xmlParsedItems.push(...detItems)
        } else {
          const ranges = buildPdfPageRanges(pageCount, 2)
          ranges.forEach((rg, idx) => {
            extracaoChunks.push({
              kind: 'pdf_pages',
              fileName: d.fileName,
              bucket: d.bucket,
              storage_path: d.path,
              mime_type: 'application/pdf',
              pageStart: rg.pageStart,
              pageEnd: rg.pageEnd,
              totalPages: rg.totalPages,
              chunkIndex: idx + 1,
              totalChunks: ranges.length,
              done: false,
            })
          })
        }
      } else {
        extracaoChunks.push({
          kind: 'media',
          fileName: d.fileName,
          bucket: d.bucket,
          storage_path: d.path,
          mime_type: d.mimeType.startsWith('image/') ? d.mimeType : 'image/jpeg',
          done: false,
        })
      }
    }

    const primary = downloaded[0]
    const needsExtractionQueue = extracaoChunks.length > 0

    const { data: arqRow, error: errArq } = await db
      .from('importacao_arquivos')
      .insert({
        loja_id: lojaId,
        usuario_id: userId,
        tipo_origem: primary.tipoOrigem,
        nome_arquivo: downloaded.length > 1 ? `${primary.fileName} (+${downloaded.length - 1})` : primary.fileName,
        mime_type: primary.mimeType,
        tamanho_bytes: downloaded.reduce((s, d) => s + d.sizeBytes, 0),
        sha256_hash: primary.sha256,
        assinatura_lote: batchSignature,
        storage_bucket: primary.bucket,
        storage_path: primary.path,
        backup_storage_path: primary.path,
        status: needsExtractionQueue ? 'extraindo' : 'aguardando_revisao',
        total_itens: xmlParsedItems.length,
        tags: {
          sha256: primary.sha256,
          hashes_lote: downloaded.map((d) => ({ arquivo: d.fileName, sha256: d.sha256, tipo: d.tipoOrigem })),
          enviado_em: nowIso,
          loja_id: lojaId,
          assinatura_lote: batchSignature,
          tipo_origem: primary.tipoOrigem,
          notas_xml: xmlMetadataList,
          metodo_extracao: needsExtractionQueue ? 'misto_ou_ia' : 'deterministico_codigo',
        },
      })
      .select('*')
      .single()
    if (errArq) throw errArq

    const { data: jobRow, error: errJob } = await db
      .from('importacao_jobs')
      .insert({
        loja_id: lojaId,
        usuario_id: userId,
        arquivo_id: arqRow.id,
        tipo: 'nota',
        fase: needsExtractionQueue ? 'extracao' : 'revisao',
        titulo: downloaded.length === 1
          ? `Nota: ${primary.fileName}`
          : `Lote de notas (${downloaded.length} arquivos)`,
        dispositivo_id: dispositivoId,
        onesignal_subscription_id: subscriptionId,
        total_etapas: Math.max(1, extracaoChunks.length),
        etapas_concluidas: needsExtractionQueue ? 0 : 1,
        total_itens: xmlParsedItems.length,
        metadados: {
          arquivos: downloaded.map((d) => ({
            fileName: d.fileName,
            bucket: d.bucket,
            storage_path: d.path,
            mime_type: d.mimeType,
            tipo_origem: d.tipoOrigem,
            sha256: d.sha256,
          })),
          extracao_chunks: extracaoChunks,
          notas_xml: xmlMetadataList,
        },
        iniciado_em: nowIso,
      })
      .select('*')
      .single()
    if (errJob) throw errJob

    if (xmlParsedItems.length > 0) {
      const rowsToInsert = prepareImportItemRows({
        items: xmlParsedItems,
        jobId: jobRow.id,
        lojaId,
        lookup,
        startOrder: 0,
      })
      await insertImportItensChunked(db, rowsToInsert)
    }

    return res.status(200).json({
      ok: true,
      job: jobRow,
      arquivo: arqRow,
      needs_extraction: needsExtractionQueue,
    })
  }

  // ==========================================================================
  // 4. ANALISAR POR AMOSTRA OU RETOMAR ARQUIVO EXTERNO (+2.000 ITENS)
  // ==========================================================================
  if (action === 'import_obter_analise_sistema') {
    const jobId = cleanString(req.body?.job_id, 64)
    if (!jobId) return res.status(400).json({ error: 'Job não informado.' })

    const { data: job, error: errJob } = await db
      .from('importacao_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .eq('tipo', 'sistema')
      .maybeSingle()
    if (errJob) throw errJob
    if (!job) return res.status(404).json({ error: 'Importação não encontrada.' })

    let arquivo = null
    if (job.arquivo_id) {
      const { data: arqData } = await db
        .from('importacao_arquivos')
        .select('*')
        .eq('id', job.arquivo_id)
        .eq('loja_id', lojaId)
        .maybeSingle()
      arquivo = arqData || null
    }

    const payload = await buildSistemaAnalysisPayload({
      supabaseAdmin,
      supabaseUser: supabase,
      job,
      arquivo,
    })
    return res.status(200).json(payload)
  }

  if (action === 'import_analisar_sistema') {
    const bucket = cleanString(req.body?.storage_bucket, 80) || BACKUP_BUCKET
    const path = cleanString(req.body?.storage_path, 350)
    const fileName = cleanString(req.body?.file_name, 180) || 'catalogo_externo'
    const mimeType = cleanString(req.body?.mime_type, 100) || 'text/plain'
    const dispositivoId = cleanString(req.body?.dispositivo_id, 120) || 'web-device'
    const subscriptionId = cleanString(req.body?.onesignal_subscription_id, 160) || null
    const forcarReimportacao = Boolean(req.body?.forcar_reimportacao)

    if (!isValidStoragePathForStore(path, lojaId, userId)) {
      return res.status(400).json({ error: 'Caminho de arquivo inválido no Storage.' })
    }

    const buffer = await downloadBufferFromStorage({
      supabaseAdmin,
      supabaseUser: supabase,
      bucket,
      storagePath: path,
    })
    const sha256 = computeSha256Hex(buffer)

    if (!forcarReimportacao) {
      const found = await findLatestHashRecord(db, lojaId, sha256)
      if (found.estado === 'concluido') {
        await removeStorageFile({ supabaseAdmin, supabaseUser: supabase, bucket, storagePath: path })
        return res.status(409).json({
          error: `Este arquivo ("${found.arquivo.nome_arquivo}") já foi importado e gravado no estoque em ${formatDatePtBr(found.arquivo.criado_em)}.`,
          duplicado: true,
          estado: 'concluido',
          pode_forcar: true,
          importacao_anterior: {
            ...found.arquivo,
            data_formatada: formatDatePtBr(found.arquivo.criado_em),
          },
        })
      }

      if ((found.estado === 'retomar_revisao' || found.estado === 'em_persistencia') && found.job) {
        await removeStorageFile({ supabaseAdmin, supabaseUser: supabase, bucket, storagePath: path })
        if (found.estado === 'em_persistencia') {
          return res.status(200).json({
            ok: true,
            retomado: true,
            em_persistencia: true,
            job: found.job,
            arquivo: found.arquivo,
          })
        }
        const payload = await buildSistemaAnalysisPayload({
          supabaseAdmin,
          supabaseUser: supabase,
          job: found.job,
          arquivo: found.arquivo,
        })
        return res.status(200).json(payload)
      }
    }

    const tipoOrigem = classifySystemSource(fileName)
    const rawText = buffer.toString('utf8')
    const parsed = parseSystemTextByFormat(rawText, tipoOrigem)
    const visibleHeaders = filterVisibleHeaders(parsed.headers)
    const sampleRows = parsed.rows.slice(0, 12)
    const filteredSampleRows = filterSampleRowsForDisplay(sampleRows, visibleHeaders)

    const detDiag = inferColumnMappingDeterministic(parsed.headers, parsed.rows.slice(0, 20))
    let mappingFinal = sanitizeExternalMapping(detDiag.mapping, parsed.headers, parsed.rows.slice(0, 20))
    let usadoIaNaAmostra = false
    let usadoIaClassificacao = false
    let tokensIaAmostra = 0

    if (detDiag.needsAiMapping && geminiApiKey) {
      try {
        const aiMapRes = await runWithExponentialBackoff(
          () => inferColumnMappingWithAI({
            apiKey: geminiApiKey,
            env,
            headers: visibleHeaders.length > 0 ? visibleHeaders : parsed.headers,
            sampleRows: filteredSampleRows.length > 0 ? filteredSampleRows : sampleRows,
            existingMapping: mappingFinal,
          }),
          { maxAttempts: 2, baseDelayMs: 800 },
        )
        usadoIaNaAmostra = true
        tokensIaAmostra = aiMapRes.tokenCount || 0
        for (const [k, v] of Object.entries(aiMapRes.mapping || {})) {
          if (v && !mappingFinal[k]) mappingFinal[k] = v
        }
        mappingFinal = sanitizeExternalMapping(mappingFinal, parsed.headers, parsed.rows.slice(0, 20))
      } catch (err) {
        console.warn('Fallback determinístico no mapeamento por amostra:', err?.message || err)
      }
    }

    let classificacaoIa = { byName: {}, rules: [] }
    if (needsSemanticClassification(parsed.rows, mappingFinal) && geminiApiKey) {
      try {
        const [resSetores, resMarcas] = await Promise.all([
          db.from('setores').select('id, nome').eq('loja_id', lojaId).order('nome'),
          db.from('marcas').select('id, nome, setor_id').eq('loja_id', lojaId).order('nome'),
        ])
        const productNames = parsed.rows
          .map((r) => cleanString(r?.[mappingFinal.nome], 160))
          .filter(Boolean)

        if (productNames.length > 0) {
          const aiClassRes = await runWithExponentialBackoff(
            () => classifyCatalogProductsWithAI({
              apiKey: geminiApiKey,
              env,
              productNames,
              setoresLoja: resSetores.data || [],
              marcasLoja: resMarcas.data || [],
            }),
            { maxAttempts: 2, baseDelayMs: 700 },
          )
          classificacaoIa = {
            byName: aiClassRes.byName || {},
            rules: aiClassRes.rules || [],
          }
          usadoIaClassificacao = Object.keys(classificacaoIa.byName).length > 0 || classificacaoIa.rules.length > 0
          tokensIaAmostra += aiClassRes.tokenCount || 0
        }
      } catch (err) {
        console.warn('Fallback semântico na classificação IA:', err?.message || err)
      }
    }

    if (tokensIaAmostra > 0) {
      try {
        await supabase.rpc('verificar_e_registrar_uso_ia', {
          p_tokens: tokensIaAmostra,
          p_somente_verificar: false,
        })
      } catch {
        // não bloqueante
      }
    }

    const mappedSet = new Set(Object.values(mappingFinal).filter(Boolean))
    const unmappedHeaders = visibleHeaders.filter((h) => !mappedSet.has(h))
    const missingRequired = []
    if (!mappingFinal.nome) missingRequired.push('nome')
    if (!mappingFinal.preco_venda) missingRequired.push('preco_venda')

    const missingOptional = ['preco_custo', 'estoque', 'codigo_barras', 'setor', 'marca']
      .filter((k) => !mappingFinal[k])
    const gradeAxes = ['produto_pai', 'tamanho', 'cor', 'voltagem', 'variacao']
      .filter((k) => Boolean(mappingFinal[k]))
    const gradeDetected = gradeAxes.length > 0
    const temCustoNoArquivo = checkHasCostValues(parsed.rows, mappingFinal.preco_custo)
    const resumoGrupos = buildSemanticSummaryFromRows({
      rows: parsed.rows,
      mapping: mappingFinal,
      semanticLookup: classificacaoIa,
    })

    const batchSignature = buildBatchSignature({
      lojaId,
      hashes: [sha256],
      tipoOrigem,
    })
    const nowIso = new Date().toISOString()

    const { data: arqRow, error: errArq } = await db
      .from('importacao_arquivos')
      .insert({
        loja_id: lojaId,
        usuario_id: userId,
        tipo_origem: tipoOrigem,
        nome_arquivo: fileName,
        mime_type: mimeType,
        tamanho_bytes: buffer.length,
        sha256_hash: sha256,
        assinatura_lote: batchSignature,
        storage_bucket: bucket,
        storage_path: path,
        backup_storage_path: path,
        status: 'aguardando_revisao',
        total_itens: parsed.totalRows,
        tags: {
          sha256,
          enviado_em: nowIso,
          loja_id: lojaId,
          assinatura_lote: batchSignature,
          tipo_origem: tipoOrigem,
          tabela_sql: parsed.tableName || null,
          total_linhas_brutas: parsed.totalRows,
          colunas_mapeadas: mappingFinal,
          usado_ia_amostra: usadoIaNaAmostra,
          usado_ia_classificacao: usadoIaClassificacao,
        },
      })
      .select('*')
      .single()
    if (errArq) throw errArq

    const diagnostico = {
      formato: tipoOrigem,
      tabela_sql: parsed.tableName || null,
      total_linhas: parsed.totalRows,
      missing_required: missingRequired,
      missing_optional: missingOptional,
      grade_detected: gradeDetected,
      grade_axes: gradeAxes,
      visible_headers: visibleHeaders,
      unmapped_headers: unmappedHeaders,
      usado_ia_amostra: usadoIaNaAmostra,
      usado_ia_classificacao: usadoIaClassificacao,
      tokens_ia_amostra: tokensIaAmostra,
      tem_custo_no_arquivo: temCustoNoArquivo,
      resumo_grupos: resumoGrupos,
    }

    const { data: jobRow, error: errJob } = await db
      .from('importacao_jobs')
      .insert({
        loja_id: lojaId,
        usuario_id: userId,
        arquivo_id: arqRow.id,
        tipo: 'sistema',
        fase: 'revisao',
        titulo: `Sistema externo: ${fileName} (${parsed.totalRows} linhas)`,
        dispositivo_id: dispositivoId,
        onesignal_subscription_id: subscriptionId,
        total_etapas: Math.max(1, Math.ceil(parsed.totalRows / PERSIST_BATCH_SIZE)),
        etapas_concluidas: 0,
        total_itens: parsed.totalRows,
        mapa_colunas: mappingFinal,
        diagnostico,
        metadados: {
          storage_bucket: bucket,
          backup_storage_path: path,
          headers: visibleHeaders,
          tipo_origem: tipoOrigem,
          classificacao_ia: classificacaoIa,
        },
        iniciado_em: nowIso,
      })
      .select('*')
      .single()
    if (errJob) throw errJob

    const previewNormalizado = buildNormalizedItemsFromTabular({
      rows: parsed.rows.slice(0, 8),
      mapping: mappingFinal,
      unmappedHeaders,
      agruparGrade: gradeDetected,
      semanticLookup: classificacaoIa,
    })

    return res.status(200).json({
      ok: true,
      job: jobRow,
      arquivo: arqRow,
      headers: visibleHeaders,
      visible_headers: visibleHeaders,
      sample_rows: filteredSampleRows.slice(0, 6),
      mapa_colunas: mappingFinal,
      diagnostico,
      resumo_grupos: resumoGrupos,
      tem_custo_no_arquivo: temCustoNoArquivo,
      preview_normalizado: previewNormalizado,
    })
  }

  // ==========================================================================
  // 5. OBTER ITENS DA FILA PARA TELA DE REVISÃO
  // ==========================================================================
  if (action === 'import_obter_revisao') {
    const jobId = cleanString(req.body?.job_id, 64)
    if (!jobId) return res.status(400).json({ error: 'Job não informado.' })

    const [resJob, resItens] = await Promise.all([
      db.from('importacao_jobs').select('*').eq('id', jobId).eq('loja_id', lojaId).maybeSingle(),
      db
        .from('importacao_itens')
        .select('*')
        .eq('job_id', jobId)
        .eq('loja_id', lojaId)
        .order('ordem', { ascending: true })
        .limit(500),
    ])

    if (resJob.error) throw resJob.error
    if (!resJob.data) return res.status(404).json({ error: 'Importação não encontrada.' })
    if (resItens.error) throw resItens.error

    const itens = resItens.data || []
    const resumo = {
      total: itens.length,
      novos: itens.filter((i) => i.modo_acao === 'criar').length,
      existentes: itens.filter((i) => i.modo_acao === 'atualizar_estoque').length,
      grades: itens.filter((i) => i.dados_normalizados?.tipo === 'grade').length,
      ignorados: itens.filter((i) => i.modo_acao === 'ignorar').length,
    }

    return res.status(200).json({
      ok: true,
      job: resJob.data,
      itens,
      resumo_cruzamento: resumo,
    })
  }

  // ==========================================================================
  // 6. CONFIRMAR REVISÃO DE NOTA E ENVIAR PARA FILA DE PERSISTÊNCIA
  // ==========================================================================
  if (action === 'import_confirmar_revisao') {
    const jobId = cleanString(req.body?.job_id, 64)
    const edits = Array.isArray(req.body?.itens) ? req.body.itens : []
    if (!jobId) return res.status(400).json({ error: 'Job de importação não informado.' })

    const { data: job, error: errJob } = await db
      .from('importacao_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .maybeSingle()
    if (errJob) throw errJob
    if (!job) return res.status(404).json({ error: 'Solicitação de importação não localizada.' })

    for (const edit of edits) {
      if (!edit?.id) continue
      const modoAcao = ['criar', 'atualizar_estoque', 'ignorar'].includes(edit.modo_acao)
        ? edit.modo_acao
        : 'criar'
      const fator = Math.max(0.0001, Number(edit.fator_conversao || 1))
      const dn = edit.dados_normalizados && typeof edit.dados_normalizados === 'object'
        ? edit.dados_normalizados
        : {}
      const variacoes = Array.isArray(dn.variacoes) ? dn.variacoes : []
      const vendaZero = dn.tipo === 'grade'
        ? variacoes.some((v) => Number(v.preco_venda || 0) <= 0)
        : Number(dn.preco_venda || 0) <= 0
      const semCategoria = !dn.setor_id && !dn.marca_id && !dn.setor && !dn.marca
      const pendenteRevisao = modoAcao === 'criar' && (vendaZero || semCategoria)

      await db
        .from('importacao_itens')
        .update({
          modo_acao: modoAcao,
          status_persistencia: modoAcao === 'ignorar' ? 'ignorado' : 'pendente',
          fator_conversao: fator,
          produto_existente_id: edit.produto_existente_id || null,
          dados_normalizados: dn,
          pendente_revisao: pendenteRevisao,
          motivo_revisao: pendenteRevisao
            ? (vendaZero ? 'Item importado sem preço de venda.' : 'Sem setor/marca definido na importação.')
            : null,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', edit.id)
        .eq('job_id', jobId)
        .eq('loja_id', lojaId)
    }

    const { count: totalPendentes } = await db
      .from('importacao_itens')
      .select('id', { count: 'exact', head: true })
      .eq('job_id', jobId)
      .eq('loja_id', lojaId)
      .eq('status_persistencia', 'pendente')

    const totalPersistir = Number(totalPendentes || 0)
    const { data: updatedJob, error: errUpd } = await db
      .from('importacao_jobs')
      .update({
        fase: totalPersistir > 0 ? 'persistencia' : 'concluida',
        total_itens: totalPersistir,
        total_etapas: Math.max(1, Math.ceil(totalPersistir / PERSIST_BATCH_SIZE)),
        etapas_concluidas: 0,
        itens_processados: 0,
        itens_sucesso: 0,
        itens_erro: 0,
        itens_pendentes_revisao: 0,
        atualizado_em: new Date().toISOString(),
        concluido_em: totalPersistir === 0 ? new Date().toISOString() : null,
      })
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .select('*')
      .single()
    if (errUpd) throw errUpd

    if (job.arquivo_id) {
      await db
        .from('importacao_arquivos')
        .update({
          status: totalPersistir > 0 ? 'importando' : 'concluido',
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', job.arquivo_id)
        .eq('loja_id', lojaId)
    }

    return res.status(200).json({ ok: true, job: updatedJob })
  }

  // ==========================================================================
  // 7. CONFIRMAR IMPORTAÇÃO MASSIVA DE OUTRO SISTEMA (+2.000 ITENS)
  // ==========================================================================
  if (action === 'import_confirmar_sistema') {
    const jobId = cleanString(req.body?.job_id, 64)
    if (!jobId) return res.status(400).json({ error: 'Job de importação não informado.' })

    const { data: job, error: errJob } = await db
      .from('importacao_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .maybeSingle()
    if (errJob) throw errJob
    if (!job) return res.status(404).json({ error: 'Job de importação não localizado.' })

    const rawMapaColunas = req.body?.mapa_colunas && typeof req.body.mapa_colunas === 'object'
      ? req.body.mapa_colunas
      : (job.mapa_colunas || {})
    const agruparGrade = req.body?.agrupar_grade !== false
    const markupPct = Math.max(0, Number(req.body?.markup_pct || 0))
    const custoPctSobreVenda = Math.max(0, Math.min(100, Number(req.body?.custo_pct_sobre_venda || 0)))
    const exigirCustoPendente = req.body?.exigir_custo_pendente === true
    const modoDuplicados = req.body?.modo_duplicados === 'ignorar' ? 'ignorar' : 'atualizar_estoque'
    const defaultSetor = cleanString(req.body?.setor_padrao, 80)
    const defaultMarca = cleanString(req.body?.marca_padrao, 80)
    const rawAjustes = req.body?.ajustes_grupos && typeof req.body.ajustes_grupos === 'object'
      ? req.body.ajustes_grupos
      : {}

    const bucket = job.metadados?.storage_bucket || BACKUP_BUCKET
    const backupPath = job.metadados?.backup_storage_path
    const tipoOrigem = job.metadados?.tipo_origem || 'sistema_csv'
    if (!backupPath) {
      return res.status(400).json({ error: 'Arquivo original de backup não encontrado no job.' })
    }

    const buffer = await downloadBufferFromStorage({
      supabaseAdmin,
      supabaseUser: supabase,
      bucket,
      storagePath: backupPath,
    })
    const parsed = parseSystemTextByFormat(buffer.toString('utf8'), tipoOrigem)

    const mapaColunas = sanitizeExternalMapping(rawMapaColunas, parsed.headers, parsed.rows.slice(0, 20))
    const visibleHeaders = filterVisibleHeaders(parsed.headers)
    const mappedSet = new Set(Object.values(mapaColunas).filter(Boolean))
    const unmappedHeaders = visibleHeaders.filter((h) => !mappedSet.has(h))

    const groupOverrides = {}
    for (const [key, val] of Object.entries(rawAjustes)) {
      if (!val || typeof val !== 'object') continue
      const marcaEd = cleanString(val.marca, 80)
      const setorEd = cleanString(val.setor, 80)
      groupOverrides[key] = {
        marca: isInvalidBrandOrSectorValue(marcaEd) ? '' : marcaEd,
        setor: isInvalidBrandOrSectorValue(setorEd) ? '' : setorEd,
      }
    }
    const storedClass = job.metadados?.classificacao_ia && typeof job.metadados.classificacao_ia === 'object'
      ? job.metadados.classificacao_ia
      : {}
    const semanticLookup = {
      byName: storedClass.byName || {},
      rules: Array.isArray(storedClass.rules) ? storedClass.rules : [],
      groupOverrides,
    }

    const normalizedItems = buildNormalizedItemsFromTabular({
      rows: parsed.rows,
      mapping: mapaColunas,
      unmappedHeaders,
      agruparGrade,
      defaultMarkupPct: markupPct,
      custoPctSobreVenda,
      defaultSetor,
      defaultMarca,
      exigirCustoPendente,
      semanticLookup,
    })

    if (normalizedItems.length === 0) {
      return res.status(400).json({
        error: 'Nenhum produto válido pôde ser lido com o mapeamento selecionado. Confira a coluna de Nome.',
      })
    }

    const lookup = await loadStoreCatalogLookup(db, lojaId)
    await db.from('importacao_itens').delete().eq('job_id', jobId).eq('loja_id', lojaId)

    const preparedRows = prepareImportItemRows({
      items: normalizedItems,
      jobId,
      lojaId,
      lookup,
      startOrder: 0,
    }).map((r) => {
      if (r.produto_existente_id && modoDuplicados === 'ignorar') {
        return { ...r, modo_acao: 'ignorar', status_persistencia: 'ignorado' }
      }
      return r
    })

    await insertImportItensChunked(db, preparedRows)

    const pendentesCount = preparedRows.filter((r) => r.status_persistencia === 'pendente').length
    const { data: updatedJob, error: errUpd } = await db
      .from('importacao_jobs')
      .update({
        fase: pendentesCount > 0 ? 'persistencia' : 'concluida',
        mapa_colunas: mapaColunas,
        diagnostico: {
          ...(job.diagnostico || {}),
          unmapped_headers: unmappedHeaders,
          agrupar_grade: agruparGrade,
          markup_pct: markupPct,
          itens_normalizados: preparedRows.length,
        },
        total_itens: pendentesCount,
        total_etapas: Math.max(1, Math.ceil(pendentesCount / PERSIST_BATCH_SIZE)),
        etapas_concluidas: 0,
        itens_processados: 0,
        itens_sucesso: 0,
        itens_erro: 0,
        itens_pendentes_revisao: 0,
        atualizado_em: new Date().toISOString(),
        concluido_em: pendentesCount === 0 ? new Date().toISOString() : null,
      })
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .select('*')
      .single()
    if (errUpd) throw errUpd

    if (job.arquivo_id) {
      await db
        .from('importacao_arquivos')
        .update({
          status: pendentesCount > 0 ? 'importando' : 'concluido',
          tags: {
            sha256: job.metadados?.sha256 || undefined,
            colunas_mapeadas: mapaColunas,
            colunas_desconsideradas_backup: unmappedHeaders,
            agrupar_grade: agruparGrade,
            total_itens_fila: pendentesCount,
          },
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', job.arquivo_id)
        .eq('loja_id', lojaId)
    }

    return res.status(200).json({ ok: true, job: updatedJob })
  }

  // ==========================================================================
  // 8. WORKER PROGRESSIVO DE FILAS (EXTRAÇÃO <-> PERSISTÊNCIA COM BACKOFF)
  // ==========================================================================
  if (action === 'import_processar_etapa') {
    const jobId = cleanString(req.body?.job_id, 64)
    if (!jobId) return res.status(400).json({ error: 'Job não informado.' })

    const { data: job, error: errJob } = await db
      .from('importacao_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .maybeSingle()
    if (errJob) throw errJob
    if (!job) return res.status(404).json({ error: 'Importação não localizada.' })

    if (['revisao', 'concluida', 'cancelada', 'erro'].includes(job.fase)) {
      return res.status(200).json({ ok: true, job })
    }

    if (job.proxima_tentativa_em) {
      const retryMs = new Date(job.proxima_tentativa_em).getTime()
      if (retryMs > Date.now() + 500) {
        return res.status(200).json({ ok: true, job, waiting_backoff: true })
      }
    }

    // ---- FASE A: FILA DE EXTRAÇÃO (PDFs / IMAGENS EM CHUNKS) ----
    if (job.fase === 'extracao') {
      if (!geminiApiKey) {
        await db
          .from('importacao_jobs')
          .update({
            fase: 'erro',
            erro_mensagem: 'Chave GEMINI_API_KEY não configurada para extrair PDFs escaneados/imagens.',
            atualizado_em: new Date().toISOString(),
          })
          .eq('id', jobId)
        return res.status(500).json({ error: 'GEMINI_API_KEY não configurada.' })
      }

      const chunks = Array.isArray(job.metadados?.extracao_chunks) ? job.metadados.extracao_chunks : []
      const pendingIdx = chunks.findIndex((c) => !c.done)
      if (pendingIdx === -1) {
        const { data: revJob } = await db
          .from('importacao_jobs')
          .update({ fase: 'revisao', atualizado_em: new Date().toISOString() })
          .eq('id', jobId)
          .select('*')
          .single()
        return res.status(200).json({ ok: true, job: revJob })
      }

      const chunk = chunks[pendingIdx]
      const lookup = await loadStoreCatalogLookup(db, lojaId)

      try {
        let extractedItems = []
        if (chunk.kind === 'pdf_text') {
          const detChunkItems = parseNativeInvoiceTextDeterministic(chunk.text)
          if (detChunkItems.length >= 2) {
            extractedItems = detChunkItems
          } else {
            const aiOut = await runWithExponentialBackoff(
              () => extractInvoiceItemsWithAI({
                apiKey: geminiApiKey,
                env,
                nativeTextChunk: chunk.text,
                setores: lookup.setores,
                marcas: lookup.marcas,
              }),
              { maxAttempts: 3, baseDelayMs: 1200 },
            )
            if (aiOut.tokenCount > 0) {
              try {
                await supabase.rpc('verificar_e_registrar_uso_ia', {
                  p_tokens: aiOut.tokenCount,
                  p_somente_verificar: false,
                })
              } catch {
                // não bloqueante
              }
            }
            extractedItems = normalizeAiInvoiceItems(aiOut)
          }
        } else if (chunk.kind === 'pdf_pages') {
          const fullPdfBuf = await downloadBufferFromStorage({
            supabaseAdmin,
            supabaseUser: supabase,
            bucket: chunk.bucket || BACKUP_BUCKET,
            storagePath: chunk.storage_path,
          })
          let sliceBuf = fullPdfBuf
          try {
            sliceBuf = await extractPdfPageRangeBuffer(fullPdfBuf, chunk.pageStart, chunk.pageEnd)
          } catch {
            if (Number(chunk.totalPages || 1) > 1) {
              throw new Error(`Não foi possível fatiar as páginas ${chunk.pageStart + 1}-${chunk.pageEnd} do PDF.`)
            }
          }
          const pageRangeLabel = `páginas ${Number(chunk.pageStart || 0) + 1} a ${Number(chunk.pageEnd || 1)} de ${Number(chunk.totalPages || 1)}`
          const aiOut = await runWithExponentialBackoff(
            () => extractInvoiceItemsWithAI({
              apiKey: geminiApiKey,
              env,
              base64Data: sliceBuf.toString('base64'),
              mimeType: 'application/pdf',
              pageRangeLabel,
              setores: lookup.setores,
              marcas: lookup.marcas,
            }),
            { maxAttempts: 3, baseDelayMs: 1200 },
          )
          if (aiOut.tokenCount > 0) {
            try {
              await supabase.rpc('verificar_e_registrar_uso_ia', {
                p_tokens: aiOut.tokenCount,
                p_somente_verificar: false,
              })
            } catch {
              // não bloqueante
            }
          }
          if (aiOut.documentoValido) {
            extractedItems = normalizeAiInvoiceItems(aiOut)
          }
        } else {
          const buf = await downloadBufferFromStorage({
            supabaseAdmin,
            supabaseUser: supabase,
            bucket: chunk.bucket || TEMP_BUCKET,
            storagePath: chunk.storage_path,
          })
          const aiOut = await runWithExponentialBackoff(
            () => extractInvoiceItemsWithAI({
              apiKey: geminiApiKey,
              env,
              base64Data: buf.toString('base64'),
              mimeType: chunk.mime_type || 'image/jpeg',
              setores: lookup.setores,
              marcas: lookup.marcas,
            }),
            { maxAttempts: 3, baseDelayMs: 1200 },
          )
          if (aiOut.tokenCount > 0) {
            try {
              await supabase.rpc('verificar_e_registrar_uso_ia', {
                p_tokens: aiOut.tokenCount,
                p_somente_verificar: false,
              })
            } catch {
              // não bloqueante
            }
          }
          if (aiOut.documentoValido) {
            extractedItems = normalizeAiInvoiceItems(aiOut)
          }
        }

        const { count: currentItemCount } = await db
          .from('importacao_itens')
          .select('id', { count: 'exact', head: true })
          .eq('job_id', jobId)
          .eq('loja_id', lojaId)

        if (extractedItems.length > 0) {
          const rows = prepareImportItemRows({
            items: extractedItems,
            jobId,
            lojaId,
            lookup,
            startOrder: Number(currentItemCount || 0),
          })
          await insertImportItensChunked(db, rows)
        }

        const updatedChunks = chunks.map((c, idx) => (
          idx === pendingIdx
            ? { ...c, done: true, itens_extraidos: extractedItems.length }
            : c
        ))
        const remainingChunks = updatedChunks.filter((c) => !c.done).length
        const etapasConcluidas = updatedChunks.filter((c) => c.done).length
        const totalItensAgora = Number(currentItemCount || 0) + extractedItems.length
        const acabouSemItens = remainingChunks === 0 && totalItensAgora === 0
        const nextFase = remainingChunks === 0 ? (acabouSemItens ? 'erro' : 'revisao') : 'extracao'

        const { data: updJob, error: errUpd } = await db
          .from('importacao_jobs')
          .update({
            fase: nextFase,
            etapas_concluidas: etapasConcluidas,
            total_itens: totalItensAgora,
            tentativas: 0,
            proxima_tentativa_em: null,
            erro_mensagem: acabouSemItens
              ? 'Nenhum produto legível foi encontrado neste documento. Verifique se o PDF ou imagem contém lista de itens visível.'
              : null,
            metadados: {
              ...(job.metadados || {}),
              extracao_chunks: updatedChunks,
            },
            atualizado_em: new Date().toISOString(),
          })
          .eq('id', jobId)
          .eq('loja_id', lojaId)
          .select('*')
          .single()
        if (errUpd) throw errUpd

        if (nextFase === 'revisao' || nextFase === 'erro') {
          if (job.arquivo_id) {
            await db
              .from('importacao_arquivos')
              .update({
                status: nextFase === 'erro' ? 'erro' : 'aguardando_revisao',
                total_itens: totalItensAgora,
                atualizado_em: new Date().toISOString(),
              })
              .eq('id', job.arquivo_id)
              .eq('loja_id', lojaId)
          }
          if (nextFase === 'revisao') {
            await notifyImportJobDevice({
              supabaseAdmin,
              env,
              job: updJob,
              titulo: `Nota extraída (${totalItensAgora} item(ns))`,
              mensagem: 'Revise fatores de caixa, markup e duplicidades antes de salvar no estoque.',
            })
          }
        } else {
          // Throttling gentil anti-429 entre chunks sequenciais
          await sleep(350)
        }

        return res.status(200).json({ ok: true, job: updJob })
      } catch (err) {
        const nextAttempts = Number(job.tentativas || 0) + 1
        if (nextAttempts <= 4 && shouldFallbackError(err)) {
          const backoffSec = Math.min(30, (2 ** nextAttempts) * 2)
          const { data: retryJob } = await db
            .from('importacao_jobs')
            .update({
              tentativas: nextAttempts,
              proxima_tentativa_em: new Date(Date.now() + backoffSec * 1000).toISOString(),
              erro_mensagem: String(err?.message || err).slice(0, 260),
              atualizado_em: new Date().toISOString(),
            })
            .eq('id', jobId)
            .select('*')
            .single()
          return res.status(200).json({ ok: true, job: retryJob, will_retry: true })
        }

        const { data: errJobRow } = await db
          .from('importacao_jobs')
          .update({
            fase: 'erro',
            erro_mensagem: String(err?.message || err).slice(0, 260),
            atualizado_em: new Date().toISOString(),
          })
          .eq('id', jobId)
          .select('*')
          .single()
        if (job.arquivo_id) {
          await db.from('importacao_arquivos').update({ status: 'erro' }).eq('id', job.arquivo_id)
        }
        return res.status(200).json({ ok: true, job: errJobRow })
      }
    }

    // ---- FASE B: FILA DE PERSISTÊNCIA NO BANCO (LOTES DE 50 COM ISOLAMENTO DE ERROS) ----
    if (job.fase === 'persistencia') {
      const { data: pendingBatch, error: errBatch } = await db
        .from('importacao_itens')
        .select('*')
        .eq('job_id', jobId)
        .eq('loja_id', lojaId)
        .eq('status_persistencia', 'pendente')
        .order('ordem', { ascending: true })
        .limit(PERSIST_BATCH_SIZE)
      if (errBatch) throw errBatch

      const itens = pendingBatch || []
      if (itens.length === 0) {
        const { data: doneJob } = await db
          .from('importacao_jobs')
          .update({
            fase: 'concluida',
            concluido_em: new Date().toISOString(),
            atualizado_em: new Date().toISOString(),
          })
          .eq('id', jobId)
          .select('*')
          .single()
        if (job.arquivo_id) {
          await db
            .from('importacao_arquivos')
            .update({
              status: 'concluido',
              total_itens: Number(doneJob?.itens_sucesso || 0),
              atualizado_em: new Date().toISOString(),
            })
            .eq('id', job.arquivo_id)
        }
        return res.status(200).json({ ok: true, job: doneJob })
      }

      const lookup = await loadStoreCatalogLookup(db, lojaId)
      const setorCache = new Map(lookup.setores.map((s) => [normalizeCompareText(s.nome), s.id]))
      const marcaCache = new Map(lookup.marcas.map((m) => [normalizeCompareText(m.nome), { id: m.id, setor_id: m.setor_id }]))
      const barcodesNoLote = new Set()

      const ensureSetorBatch = async (setorId, setorNome) => {
        if (setorId) return setorId
        const cleanNome = cleanString(setorNome, 80)
        if (!cleanNome || isInvalidBrandOrSectorValue(cleanNome)) return null
        const key = normalizeCompareText(cleanNome)
        if (setorCache.has(key)) return setorCache.get(key)
        const { data: created, error } = await db
          .from('setores')
          .insert({ loja_id: lojaId, nome: cleanNome })
          .select('id')
          .single()
        if (!error && created?.id) {
          setorCache.set(key, created.id)
          return created.id
        }
        const { data: existing } = await db
          .from('setores')
          .select('id')
          .eq('loja_id', lojaId)
          .ilike('nome', cleanNome)
          .maybeSingle()
        if (existing?.id) setorCache.set(key, existing.id)
        return existing?.id || null
      }

      const ensureMarcaBatch = async (marcaId, marcaNome, setorIdHint) => {
        if (marcaId) return marcaId
        const cleanNome = cleanString(marcaNome, 80)
        if (!cleanNome || isInvalidBrandOrSectorValue(cleanNome)) return null
        const key = normalizeCompareText(cleanNome)
        if (marcaCache.has(key)) return marcaCache.get(key).id
        const setorResolved = setorIdHint || await ensureSetorBatch(null, 'Geral')
        if (!setorResolved) return null
        const { data: created, error } = await db
          .from('marcas')
          .insert({ loja_id: lojaId, setor_id: setorResolved, nome: cleanNome })
          .select('id')
          .single()
        if (!error && created?.id) {
          marcaCache.set(key, { id: created.id, setor_id: setorResolved })
          return created.id
        }
        const { data: existing } = await db
          .from('marcas')
          .select('id, setor_id')
          .eq('loja_id', lojaId)
          .ilike('nome', cleanNome)
          .maybeSingle()
        if (existing?.id) marcaCache.set(key, { id: existing.id, setor_id: existing.setor_id })
        return existing?.id || null
      }

      let batchSucesso = 0
      let batchErro = 0
      let batchPendenteRevisao = 0
      let usouGrade = false

      for (const row of itens) {
        const dn = row.dados_normalizados || {}
        const fator = Math.max(0.0001, Number(row.fator_conversao || 1))
        const extras = row.dados_extras_backup && typeof row.dados_extras_backup === 'object'
          ? row.dados_extras_backup
          : {}

        try {
          if (row.modo_acao === 'ignorar') {
            await db
              .from('importacao_itens')
              .update({ status_persistencia: 'ignorado', atualizado_em: new Date().toISOString() })
              .eq('id', row.id)
            continue
          }

          if (row.modo_acao === 'atualizar_estoque' && row.produto_existente_id) {
            const qtdConvertida = Math.max(0, Math.round(Number(dn.quantidade || 0) * fator))
            const custoConvertido = Math.max(
              0,
              Math.round(((Number(dn.preco_custo || 0) / fator) + Number.EPSILON) * 100) / 100,
            )
            const vendaNova = Number(dn.preco_venda || 0)

            const prodUpdates = {
              preco_custo: custoConvertido,
              atualizado_em: new Date().toISOString(),
            }
            if (vendaNova > 0) prodUpdates.preco_venda = vendaNova
            if (dn.ncm) prodUpdates.ncm = String(dn.ncm).slice(0, 20)
            if (Object.keys(extras).length > 0) prodUpdates.dados_extras_importacao = extras

            const { error: errUpdProd } = await db
              .from('produtos')
              .update(prodUpdates)
              .eq('id', row.produto_existente_id)
              .eq('loja_id', lojaId)
            if (errUpdProd) throw errUpdProd

            if (qtdConvertida > 0) {
              const { error: errLot } = await db.from('estoque_lotes').insert({
                loja_id: lojaId,
                produto_id: row.produto_existente_id,
                quantidade_inicial: qtdConvertida,
                quantidade_atual: qtdConvertida,
                preco_custo: custoConvertido,
                status: 'ativo',
                data_validade: normalizeDate(dn.data_validade) || null,
              })
              if (errLot) throw errLot
            }

            await db
              .from('importacao_itens')
              .update({
                status_persistencia: 'concluido',
                produto_criado_id: row.produto_existente_id,
                atualizado_em: new Date().toISOString(),
              })
              .eq('id', row.id)

            batchSucesso += 1
            continue
          }

          // MODO CRIAR (SIMPLES OU GRADE)
          const setorId = await ensureSetorBatch(dn.setor_id, dn.setor)
          const marcaId = await ensureMarcaBatch(dn.marca_id, dn.marca, setorId)

          if (dn.tipo === 'grade' && Array.isArray(dn.variacoes) && dn.variacoes.length > 0) {
            usouGrade = true
            const nomePai = cleanString(dn.nome_pai || dn.nome, 160)
            const precoBaseVenda = Math.max(0, Number(dn.variacoes[0]?.preco_venda || dn.preco_venda || 0))
            const precoBaseCusto = Math.max(0, Number(dn.variacoes[0]?.preco_custo || dn.preco_custo || 0))

            const { data: paiCriado, error: errPai } = await db
              .from('produtos')
              .insert({
                loja_id: lojaId,
                nome: nomePai,
                tipo: 'grade',
                eh_produto_pai: true,
                produto_pai_id: null,
                marca_id: marcaId,
                preco_custo: precoBaseCusto,
                preco_venda: precoBaseVenda,
                estoque: 0,
                ncm: dn.ncm ? String(dn.ncm).slice(0, 20) : null,
                importacao_arquivo_id: job.arquivo_id || null,
                dados_extras_importacao: extras,
              })
              .select('id')
              .single()
            if (errPai) throw errPai

            for (const v of dn.variacoes.slice(0, MAX_GRADE_VARIATIONS)) {
              const fVar = Math.max(0.0001, Number(v.fator_conversao || fator || 1))
              const qtdVar = Math.max(0, Math.round(Number(v.quantidade || 0) * fVar))
              const custoVar = Math.max(
                0,
                Math.round(((Number(v.preco_custo ?? precoBaseCusto) / fVar) + Number.EPSILON) * 100) / 100,
              )
              const vendaVar = Math.max(0, Number(v.preco_venda ?? precoBaseVenda))
              const varLabel = cleanString(v.variacao_label, 60) || 'Padrão'
              let bcVar = cleanBarcodeValue(v.codigo_barras)
              if (bcVar && (lookup.byBarcode.has(bcVar) || barcodesNoLote.has(bcVar))) {
                bcVar = null
              }
              if (bcVar) barcodesNoLote.add(bcVar)

              const pendenteVar = Boolean(v.pendente_revisao || vendaVar <= 0)
              if (pendenteVar) batchPendenteRevisao += 1

              const { data: varCriada, error: errVar } = await db
                .from('produtos')
                .insert({
                  loja_id: lojaId,
                  produto_pai_id: paiCriado.id,
                  eh_produto_pai: false,
                  nome: buildVariantFullName(nomePai, varLabel),
                  tipo: 'variacao',
                  variacao_label: varLabel,
                  atributos_grade: v.atributos_grade || { Variação: varLabel },
                  sku: v.sku ? cleanString(v.sku, 80) : null,
                  codigo_barras: bcVar,
                  ncm: dn.ncm ? String(dn.ncm).slice(0, 20) : null,
                  marca_id: marcaId,
                  preco_custo: custoVar,
                  preco_venda: vendaVar,
                  estoque: 0,
                  pendente_revisao_importacao: pendenteVar,
                  motivo_revisao_importacao: pendenteVar
                    ? (v.motivo_revisao || 'Variação importada com dados pendentes de conferência.')
                    : null,
                  importacao_arquivo_id: job.arquivo_id || null,
                  dados_extras_importacao: v.dados_extras_backup || extras,
                })
                .select('id, codigo_barras')
                .single()
              if (errVar) throw errVar
              if (varCriada?.codigo_barras) barcodesNoLote.add(varCriada.codigo_barras)

              await db.from('estoque_lotes').insert({
                loja_id: lojaId,
                produto_id: varCriada.id,
                quantidade_inicial: qtdVar,
                quantidade_atual: qtdVar,
                preco_custo: custoVar,
                status: qtdVar > 0 ? 'ativo' : 'esgotado',
                data_validade: normalizeDate(v.data_validade || dn.data_validade) || null,
              })
            }

            await db
              .from('importacao_itens')
              .update({
                status_persistencia: 'concluido',
                produto_criado_id: paiCriado.id,
                atualizado_em: new Date().toISOString(),
              })
              .eq('id', row.id)

            batchSucesso += 1
          } else {
            const qtdConv = Math.max(0, Math.round(Number(dn.quantidade || 0) * fator))
            const custoConv = Math.max(
              0,
              Math.round(((Number(dn.preco_custo || 0) / fator) + Number.EPSILON) * 100) / 100,
            )
            const vendaFinal = Math.max(0, Number(dn.preco_venda || 0))
            let barcodeFinal = cleanBarcodeValue(dn.codigo_barras)
            if (barcodeFinal && (lookup.byBarcode.has(barcodeFinal) || barcodesNoLote.has(barcodeFinal))) {
              barcodeFinal = null
            }
            if (barcodeFinal) barcodesNoLote.add(barcodeFinal)

            const pendenteFlag = Boolean(row.pendente_revisao || vendaFinal <= 0)
            if (pendenteFlag) batchPendenteRevisao += 1

            const { data: prodCriado, error: errProd } = await db
              .from('produtos')
              .insert({
                loja_id: lojaId,
                nome: cleanString(dn.nome, 160),
                tipo: 'solo',
                eh_produto_pai: false,
                sku: dn.sku ? cleanString(dn.sku, 80) : null,
                codigo_barras: barcodeFinal,
                ncm: dn.ncm ? String(dn.ncm).slice(0, 20) : null,
                marca_id: marcaId,
                preco_custo: custoConv,
                preco_venda: vendaFinal,
                estoque: 0,
                pendente_revisao_importacao: pendenteFlag,
                motivo_revisao_importacao: pendenteFlag
                  ? (row.motivo_revisao || 'Produto importado com informações pendentes para revisão.')
                  : null,
                importacao_arquivo_id: job.arquivo_id || null,
                dados_extras_importacao: extras,
              })
              .select('id, codigo_barras')
              .single()
            if (errProd) throw errProd
            if (prodCriado?.codigo_barras) barcodesNoLote.add(prodCriado.codigo_barras)

            await db.from('estoque_lotes').insert({
              loja_id: lojaId,
              produto_id: prodCriado.id,
              quantidade_inicial: qtdConv,
              quantidade_atual: qtdConv,
              preco_custo: custoConv,
              status: qtdConv > 0 ? 'ativo' : 'esgotado',
              data_validade: normalizeDate(dn.data_validade) || null,
            })

            await db
              .from('importacao_itens')
              .update({
                status_persistencia: 'concluido',
                produto_criado_id: prodCriado.id,
                atualizado_em: new Date().toISOString(),
              })
              .eq('id', row.id)

            batchSucesso += 1
          }
        } catch (itemErr) {
          batchErro += 1
          await db
            .from('importacao_itens')
            .update({
              status_persistencia: 'erro',
              erro_mensagem: String(itemErr?.message || itemErr).slice(0, 240),
              atualizado_em: new Date().toISOString(),
            })
            .eq('id', row.id)
        }
      }

      if (usouGrade) {
        try {
          await db.from('lojas').update({ usa_grade_variacoes: true }).eq('id', lojaId)
        } catch {
          // não bloqueante
        }
      }

      const { count: restantesCount } = await db
        .from('importacao_itens')
        .select('id', { count: 'exact', head: true })
        .eq('job_id', jobId)
        .eq('loja_id', lojaId)
        .eq('status_persistencia', 'pendente')

      const restantes = Number(restantesCount || 0)
      const finalizado = restantes === 0
      const novoProcessados = Number(job.itens_processados || 0) + itens.length
      const novoSucesso = Number(job.itens_sucesso || 0) + batchSucesso
      const novoErro = Number(job.itens_erro || 0) + batchErro
      const novoPendentesRev = Number(job.itens_pendentes_revisao || 0) + batchPendenteRevisao

      const { data: updJob, error: errUpd } = await db
        .from('importacao_jobs')
        .update({
          fase: finalizado ? 'concluida' : 'persistencia',
          etapas_concluidas: Number(job.etapas_concluidas || 0) + 1,
          itens_processados: novoProcessados,
          itens_sucesso: novoSucesso,
          itens_erro: novoErro,
          itens_pendentes_revisao: novoPendentesRev,
          concluido_em: finalizado ? new Date().toISOString() : null,
          atualizado_em: new Date().toISOString(),
        })
        .eq('id', jobId)
        .eq('loja_id', lojaId)
        .select('*')
        .single()
      if (errUpd) throw errUpd

      if (finalizado) {
        if (job.arquivo_id) {
          await db
            .from('importacao_arquivos')
            .update({
              status: novoErro > 0 && novoSucesso === 0 ? 'erro' : 'concluido',
              total_itens: novoSucesso,
              atualizado_em: new Date().toISOString(),
            })
            .eq('id', job.arquivo_id)
            .eq('loja_id', lojaId)
        }
        await notifyImportJobDevice({
          supabaseAdmin,
          env,
          job: updJob,
          titulo: `Importação concluída (${novoSucesso} item(ns))`,
          mensagem: novoPendentesRev > 0
            ? `${novoPendentesRev} item(ns) ficaram com pendência pós-importação para você revisar no Cadastro Manual.`
            : 'Todos os produtos já estão disponíveis no estoque e no PDV.',
        })
      }

      return res.status(200).json({ ok: true, job: updJob })
    }
  }

  // ==========================================================================
  // 9. EXCLUIR ITEM INDIVIDUAL, CANCELAR LOTE E LIMPAR STORAGE + RETENTAR
  // ==========================================================================
  const cleanupAndCancelImportJob = async (targetJob) => {
    if (!targetJob?.id) return null
    await db
      .from('importacao_itens')
      .delete()
      .eq('job_id', targetJob.id)
      .eq('loja_id', lojaId)

    const arquivosMeta = Array.isArray(targetJob.metadados?.arquivos) ? targetJob.metadados.arquivos : []
    for (const arq of arquivosMeta) {
      if (arq?.storage_path) {
        await removeStorageFile({
          supabaseAdmin,
          supabaseUser: supabase,
          bucket: arq.bucket || arq.storage_bucket || BACKUP_BUCKET,
          storagePath: arq.storage_path,
        })
      }
    }
    if (targetJob.metadados?.backup_storage_path) {
      await removeStorageFile({
        supabaseAdmin,
        supabaseUser: supabase,
        bucket: targetJob.metadados?.storage_bucket || BACKUP_BUCKET,
        storagePath: targetJob.metadados.backup_storage_path,
      })
    }

    if (targetJob.arquivo_id) {
      const { data: arqExtra } = await db
        .from('importacao_arquivos')
        .select('storage_bucket, storage_path, backup_storage_path')
        .eq('id', targetJob.arquivo_id)
        .eq('loja_id', lojaId)
        .maybeSingle()
      if (arqExtra?.storage_path) {
        await removeStorageFile({
          supabaseAdmin,
          supabaseUser: supabase,
          bucket: arqExtra.storage_bucket || BACKUP_BUCKET,
          storagePath: arqExtra.storage_path,
        })
      }
      if (arqExtra?.backup_storage_path && arqExtra.backup_storage_path !== arqExtra.storage_path) {
        await removeStorageFile({
          supabaseAdmin,
          supabaseUser: supabase,
          bucket: arqExtra.storage_bucket || BACKUP_BUCKET,
          storagePath: arqExtra.backup_storage_path,
        })
      }
    }

    const { data: canceledJob, error } = await db
      .from('importacao_jobs')
      .update({
        fase: 'cancelada',
        total_itens: 0,
        atualizado_em: new Date().toISOString(),
      })
      .eq('id', targetJob.id)
      .eq('loja_id', lojaId)
      .select('*')
      .maybeSingle()
    if (error) throw error

    if (targetJob.arquivo_id) {
      await db
        .from('importacao_arquivos')
        .update({ status: 'cancelado', total_itens: 0, atualizado_em: new Date().toISOString() })
        .eq('id', targetJob.arquivo_id)
        .eq('loja_id', lojaId)
    }

    return canceledJob
  }

  if (action === 'import_excluir_item') {
    const jobId = cleanString(req.body?.job_id, 64)
    const itemId = cleanString(req.body?.item_id, 64)
    if (!jobId || !itemId) {
      return res.status(400).json({ error: 'Informe job_id e item_id para excluir o item.' })
    }

    const { data: jobRow, error: errJobFind } = await db
      .from('importacao_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .maybeSingle()
    if (errJobFind) throw errJobFind
    if (!jobRow) return res.status(404).json({ error: 'Lote de importação não encontrado.' })

    const { error: errDel } = await db
      .from('importacao_itens')
      .delete()
      .eq('id', itemId)
      .eq('job_id', jobId)
      .eq('loja_id', lojaId)
    if (errDel) throw errDel

    const { count: remainingCount } = await db
      .from('importacao_itens')
      .select('id', { count: 'exact', head: true })
      .eq('job_id', jobId)
      .eq('loja_id', lojaId)

    const remaining = Number(remainingCount || 0)
    if (remaining === 0) {
      const canceledJob = await cleanupAndCancelImportJob(jobRow)
      return res.status(200).json({
        ok: true,
        remaining: 0,
        job_canceled: true,
        job: canceledJob,
      })
    }

    const { data: updJob, error: errUpd } = await db
      .from('importacao_jobs')
      .update({
        total_itens: remaining,
        atualizado_em: new Date().toISOString(),
      })
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .select('*')
      .single()
    if (errUpd) throw errUpd

    return res.status(200).json({
      ok: true,
      remaining,
      job_canceled: false,
      job: updJob,
    })
  }

  if (action === 'import_cancelar') {
    const jobId = cleanString(req.body?.job_id, 64)
    if (!jobId) return res.status(400).json({ error: 'Job não informado.' })

    const { data: existingJob, error: errFind } = await db
      .from('importacao_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .maybeSingle()
    if (errFind) throw errFind
    if (!existingJob) return res.status(404).json({ error: 'Lote de importação não encontrado.' })

    const canceledJob = await cleanupAndCancelImportJob(existingJob)
    return res.status(200).json({ ok: true, job: canceledJob })
  }

  if (action === 'import_retentar_erros') {
    const jobId = cleanString(req.body?.job_id, 64)
    if (!jobId) return res.status(400).json({ error: 'Job não informado.' })

    const { data: updatedItems, error: errReset } = await db
      .from('importacao_itens')
      .update({
        status_persistencia: 'pendente',
        erro_mensagem: null,
        atualizado_em: new Date().toISOString(),
      })
      .eq('job_id', jobId)
      .eq('loja_id', lojaId)
      .eq('status_persistencia', 'erro')
      .select('id')
    if (errReset) throw errReset

    const retryCount = (updatedItems || []).length
    if (retryCount === 0) {
      return res.status(400).json({ error: 'Não há itens com erro para reprocessar neste lote.' })
    }

    const { data: updJob, error: errJob } = await db
      .from('importacao_jobs')
      .update({
        fase: 'persistencia',
        itens_erro: 0,
        concluido_em: null,
        atualizado_em: new Date().toISOString(),
      })
      .eq('id', jobId)
      .eq('loja_id', lojaId)
      .select('*')
      .single()
    if (errJob) throw errJob

    return res.status(200).json({ ok: true, job: updJob, reativados: retryCount })
  }

  return res.status(400).json({ error: 'Ação de importação desconhecida.' })
}
