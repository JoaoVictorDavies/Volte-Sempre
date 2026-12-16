import crypto from 'node:crypto'
import { Buffer } from 'node:buffer'
import zlib from 'node:zlib'
import { PDFDocument } from 'pdf-lib'
import { compareVariantLabels, formatVariantLabel, MAX_GRADE_VARIATIONS } from './gradeUtils.js'

const BOX_UNITS_RE = /^(CX|CAIXA|FD|FARDO|PCT|PACOTE|DP|DISPLAY|DZ|DUZIA|KIT|BL|EMB|PCTE|SC|SACO)$/i

const TRAILING_CLOTHING_SIZE_RE = /\b(PP|XXG|XG|GG|G1|G2|G3|P|M|G)\s*$/i
const TRAILING_SHOE_SIZE_RE = /\b(3[3-9]|4[0-6])\s*$/
const TRAILING_VOLTAGE_RE = /\b(110V|127V|220V|BIVOLT)\s*$/i
const TRAILING_COLOR_RE = /\b(PRETA|PRETO|BRANCA|BRANCO|AZUL|VERMELHA|VERMELHO|VERDE|AMARELA|AMARELO|CINZA|BEGE|ROSA|ROXA|ROXO|MARROM|LARANJA|DOURADA|DOURADO|PRATA)\s*$/i

const FIELD_SYNONYMS = {
  nome: ['nome', 'produto', 'descricao', 'descricao_produto', 'nome_produto', 'titulo', 'item', 'name', 'title', 'description', 'mercadoria', 'xprod', 'product_name'],
  codigo_barras: ['codigo_barras', 'cod_barras', 'ean', 'ean13', 'gtin', 'barcode', 'codigo_ean', 'cean', 'cod_ean', 'ean_trib', 'bar_code', 'codigo_de_barras'],
  sku: ['sku', 'codigo', 'cod', 'referencia', 'ref', 'cod_interno', 'codigo_interno', 'cprod', 'id_externo', 'codigo_produto', 'part_number'],
  preco_venda: ['preco_venda', 'preco', 'valor_venda', 'pv', 'valor', 'price', 'sale_price', 'preco_unitario', 'valor_unitario', 'preco_varejo', 'vl_venda', 'p_venda'],
  preco_custo: ['preco_custo', 'custo', 'valor_custo', 'pc', 'cost', 'cost_price', 'custo_unitario', 'vuncom', 'vl_custo', 'p_custo', 'preco_compra'],
  estoque: ['estoque', 'quantidade', 'qtd', 'qtde', 'saldo', 'saldo_estoque', 'stock', 'qty', 'quantity', 'qcom', 'estoque_atual', 'qtd_estoque'],
  setor: ['setor', 'categoria', 'departamento', 'grupo', 'secao', 'section', 'category', 'department', 'linha'],
  marca: ['marca', 'brand', 'grife', 'linha_marca'],
  ncm: ['ncm', 'cod_ncm', 'classificacao_fiscal'],
  data_validade: ['data_validade', 'validade', 'vencimento', 'dt_validade', 'expiry', 'expiration_date', 'dval'],
  produto_pai: ['produto_pai', 'nome_pai', 'pai', 'modelo', 'produto_base', 'parent', 'parent_name', 'referencia_pai', 'grupo_grade', 'modelo_base'],
  tamanho: ['tamanho', 'tam', 'size', 'numeracao', 'numero', 'num', 'medida'],
  cor: ['cor', 'color', 'tonalidade', 'estampa', 'acabamento'],
  voltagem: ['voltagem', 'tensao', 'voltage'],
  variacao: ['variacao', 'variante', 'grade', 'atributo', 'opcao', 'variant'],
}

const UUID_VALUE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const TECHNICAL_COLUMN_SET = new Set([
  'id',
  'uuid',
  'loja_id',
  'store_id',
  'usuario_id',
  'user_id',
  'marca_id',
  'setor_id',
  'categoria_id',
  'produto_pai_id',
  'eh_produto_pai',
  'importacao_arquivo_id',
  'created_at',
  'criado_em',
  'updated_at',
  'atualizado_em',
  'deleted_at',
  'excluido_em',
  'imagem_url',
  'image_url',
  'foto_url',
  'avatar_url',
  'tipo',
  'ativo',
  'active',
  'pendente_revisao_importacao',
  'motivo_revisao_importacao',
  'dados_extras_importacao',
])

export function isUuidValue(value) {
  return UUID_VALUE_RE.test(String(value ?? '').trim())
}

export function isInvalidBrandOrSectorValue(value) {
  const s = String(value ?? '').trim()
  if (!s) return true
  if (UUID_VALUE_RE.test(s)) return true
  if (/^\d+$/.test(s)) return true
  if (/^(true|false|null|undefined|nan)$/i.test(s)) return true
  if (/^https?:\/\//i.test(s)) return true
  return false
}

export function isInvalidSkuValue(value) {
  const s = String(value ?? '').trim()
  if (!s) return true
  if (UUID_VALUE_RE.test(s)) return true
  if (/^https?:\/\//i.test(s)) return true
  return false
}

export function isTechnicalColumnName(headerName) {
  const norm = normalizeKey(headerName)
  if (!norm) return true
  if (TECHNICAL_COLUMN_SET.has(norm)) return true
  if (/^(id|uuid)$|(_id|_uuid|_at|_em)$/.test(norm)) return true
  return false
}

export function filterVisibleHeaders(headers = []) {
  return (Array.isArray(headers) ? headers : []).filter((h) => !isTechnicalColumnName(h))
}

export function columnValuesAreInvalidForField(sampleRows = [], header, fieldKey) {
  const vals = (Array.isArray(sampleRows) ? sampleRows : [])
    .map((r) => String(r?.[header] ?? '').trim())
    .filter(Boolean)
  if (vals.length === 0) return false

  if (fieldKey === 'marca' || fieldKey === 'setor') {
    const invalidCount = vals.filter((v) => isInvalidBrandOrSectorValue(v)).length
    return (invalidCount / vals.length) >= 0.5
  }
  if (fieldKey === 'sku') {
    const uuidCount = vals.filter((v) => isUuidValue(v)).length
    return (uuidCount / vals.length) >= 0.4
  }
  return false
}

export function sanitizeExternalMapping(mapping = {}, headersArg = [], sampleRowsArg = []) {
  let headers = Array.isArray(headersArg) ? headersArg : []
  let sampleRows = Array.isArray(sampleRowsArg) ? sampleRowsArg : []
  if (headers.length > 0 && typeof headers[0] === 'object' && !Array.isArray(sampleRows[0])) {
    const tmp = headers
    headers = sampleRows
    sampleRows = tmp
  }
  const visibleSet = new Set(filterVisibleHeaders(headers))
  const clean = {}
  for (const [key, col] of Object.entries(mapping || {})) {
    if (typeof col !== 'string' || !visibleSet.has(col)) continue
    if (columnValuesAreInvalidForField(sampleRows, col, key)) continue
    clean[key] = col
  }
  return clean
}

export function buildSemanticGroupKey(marca, setor) {
  const m = normalizeCompareText(marca || '')
  const s = normalizeCompareText(setor || '')
  if (!m && !s) return '__sem_categoria__'
  return `${m || 'sem_marca'}::${s || 'sem_setor'}`
}

export function resolveSemanticBrandSector(arg1, arg2 = null) {
  const isOptsObj = arg1 && typeof arg1 === 'object'
  const productName = isOptsObj ? String(arg1.nome || '') : String(arg1 || '')
  const rawMarca = isOptsObj ? String(arg1.rawMarca || '') : ''
  const rawSetor = isOptsObj ? String(arg1.rawSetor || '') : ''
  const defaultMarca = isOptsObj ? String(arg1.defaultMarca || '') : ''
  const defaultSetor = isOptsObj ? String(arg1.defaultSetor || '') : ''
  const semanticLookup = isOptsObj ? (arg1.semanticLookup || null) : arg2

  const fileMarca = !isInvalidBrandOrSectorValue(rawMarca) ? rawMarca.trim() : ''
  const fileSetor = !isInvalidBrandOrSectorValue(rawSetor) ? rawSetor.trim() : ''
  const cleanDefMarca = !isInvalidBrandOrSectorValue(defaultMarca) ? defaultMarca.trim() : ''
  const cleanDefSetor = !isInvalidBrandOrSectorValue(defaultSetor) ? defaultSetor.trim() : ''

  let marca = fileMarca
  let setor = fileSetor
  let origem = (fileMarca || fileSetor) ? 'arquivo' : 'padrao'

  if (semanticLookup && typeof semanticLookup === 'object') {
    const byName = semanticLookup.byName && typeof semanticLookup.byName === 'object'
      ? semanticLookup.byName
      : {}
    const rules = Array.isArray(semanticLookup.rules) ? semanticLookup.rules : []
    const overrides = semanticLookup.groupOverrides && typeof semanticLookup.groupOverrides === 'object'
      ? semanticLookup.groupOverrides
      : {}

    const normName = normalizeCompareText(productName)
    let aiMarca = ''
    let aiSetor = ''

    const exact = normName ? byName[normName] : null
    if (exact && typeof exact === 'object') {
      aiMarca = !isInvalidBrandOrSectorValue(exact.marca) ? String(exact.marca).trim() : ''
      aiSetor = !isInvalidBrandOrSectorValue(exact.setor) ? String(exact.setor).trim() : ''
    }

    if ((!aiMarca || !aiSetor) && normName && rules.length > 0) {
      for (const rule of rules) {
        if (!rule || typeof rule !== 'object') continue
        const termoNorm = normalizeCompareText(rule.termo || rule.term || rule.match || '')
        if (!termoNorm || termoNorm.length < 3) continue
        if (normName.includes(termoNorm)) {
          if (!aiMarca && !isInvalidBrandOrSectorValue(rule.marca)) {
            aiMarca = String(rule.marca).trim()
          }
          if (!aiSetor && !isInvalidBrandOrSectorValue(rule.setor)) {
            aiSetor = String(rule.setor).trim()
          }
          if (aiMarca && aiSetor) break
        }
      }
    }

    if (!marca && aiMarca) {
      marca = aiMarca
      origem = 'ia'
    }
    if (!setor && aiSetor) {
      setor = aiSetor
      origem = 'ia'
    }

    const baseKeyExact = buildSemanticGroupKey(marca, setor)
    const baseKeyFallback = buildSemanticGroupKey(marca || 'Diversos', setor || 'Geral')
    const ov = overrides[baseKeyExact] || overrides[baseKeyFallback] || null
    if (ov && typeof ov === 'object') {
      const ovMarca = String(ov.marca ?? '').trim()
      const ovSetor = String(ov.setor ?? '').trim()
      if (!isInvalidBrandOrSectorValue(ovMarca)) marca = ovMarca
      if (!isInvalidBrandOrSectorValue(ovSetor)) setor = ovSetor
    }
  }

  if (!marca && cleanDefMarca) marca = cleanDefMarca
  if (!setor && cleanDefSetor) setor = cleanDefSetor

  return { marca, setor, origem }
}

export function normalizeKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function normalizeCompareText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec) || 0))
}

export function parseLocalizedNumber(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null
  }
  const str = String(raw ?? '').trim()
  if (!str) return null

  const cleaned = str
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/[^\d.,-]/g, '')
  if (!cleaned || cleaned === '-') return null

  let normalized = cleaned
  const hasComma = normalized.includes(',')
  const hasDot = normalized.includes('.')
  if (hasComma && hasDot) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.')
    } else {
      normalized = normalized.replace(/,/g, '')
    }
  } else if (hasComma) {
    const parts = normalized.split(',')
    if (parts[1] && parts[1].length === 3 && parts[0].length >= 1) {
      normalized = normalized.replace(/,/g, '')
    } else {
      normalized = normalized.replace(',', '.')
    }
  } else if (hasDot) {
    const parts = normalized.split('.')
    if (parts.length > 2 || (parts[1] && parts[1].length === 3 && parts[0].length >= 1)) {
      normalized = normalized.replace(/\./g, '')
    }
  }

  const num = Number(normalized)
  return Number.isFinite(num) ? num : null
}

export function normalizeIsoDate(raw) {
  if (!raw) return null
  const str = String(raw).trim()
  if (!str) return null
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (isoMatch) {
    const [, y, m, d] = isoMatch
    const dt = new Date(Number(y), Number(m) - 1, Number(d))
    if (dt.getFullYear() === Number(y) && dt.getMonth() === Number(m) - 1 && dt.getDate() === Number(d)) {
      return `${y}-${m}-${d}`
    }
  }
  const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (brMatch) {
    const [, d, m, y] = brMatch
    return normalizeIsoDate(`${y}-${m}-${d}`)
  }
  return null
}

export function cleanBarcodeValue(raw) {
  const txt = String(raw || '').trim()
  if (!txt) return null
  if (/^(sem\s*gtin|n\/a|na|null|none|0+)$/i.test(txt)) return null
  if (txt.length < 4) return null
  return txt.slice(0, 64)
}

export function computeSha256Hex(bufferOrText) {
  const buf = Buffer.isBuffer(bufferOrText)
    ? bufferOrText
    : Buffer.from(String(bufferOrText || ''), 'utf8')
  return crypto.createHash('sha256').update(buf).digest('hex')
}

export function buildBatchSignature({ lojaId, hashes = [], tipoOrigem = 'nota' }) {
  const sorted = [...new Set((hashes || []).filter(Boolean).map((h) => String(h).toLowerCase()))].sort()
  return crypto
    .createHash('sha256')
    .update(`${lojaId || ''}|${tipoOrigem}|${sorted.join(',')}`)
    .digest('hex')
}

export function extractGradeTraitsFromName(nomeRaw) {
  let working = String(nomeRaw || '').trim()
  if (!working) {
    return { baseName: '', tamanho: null, cor: null, voltagem: null, variacaoLabel: null }
  }

  let voltagem = null
  let tamanho = null
  let cor = null

  const voltMatch = working.match(TRAILING_VOLTAGE_RE)
  if (voltMatch) {
    voltagem = voltMatch[1].toUpperCase() === 'BIVOLT' ? 'Bivolt' : voltMatch[1].toUpperCase()
    working = working.slice(0, voltMatch.index).replace(/[-/\s]+$/, '').trim()
  }

  const shoeMatch = working.match(TRAILING_SHOE_SIZE_RE)
  if (shoeMatch && working.length > 6) {
    tamanho = shoeMatch[1]
    working = working.slice(0, shoeMatch.index).replace(/[-/\s]+$/, '').trim()
  } else {
    const sizeMatch = working.match(TRAILING_CLOTHING_SIZE_RE)
    if (sizeMatch && working.length > 5) {
      tamanho = sizeMatch[1].toUpperCase()
      working = working.slice(0, sizeMatch.index).replace(/[-/\s]+$/, '').trim()
    }
  }

  const colorMatch = working.match(TRAILING_COLOR_RE)
  if (colorMatch && working.length > 6) {
    const c = colorMatch[1]
    cor = c.charAt(0).toUpperCase() + c.slice(1).toLowerCase()
    working = working.slice(0, colorMatch.index).replace(/[-/\s]+$/, '').trim()
  }

  const attrs = {}
  if (tamanho) attrs.Tamanho = tamanho
  if (cor) attrs.Cor = cor
  if (voltagem) attrs.Voltagem = voltagem
  const variacaoLabel = formatVariantLabel(attrs) || null

  return {
    baseName: working || String(nomeRaw || '').trim(),
    tamanho,
    cor,
    voltagem,
    variacaoLabel,
    atributos: attrs,
  }
}

function getXmlTagValue(block, tagName) {
  const re = new RegExp(`<(?:[a-zA-Z0-9_]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?${tagName}>`, 'i')
  const m = String(block || '').match(re)
  return m ? decodeXmlEntities(m[1]).trim() : ''
}

function getXmlSection(block, tagName) {
  const re = new RegExp(`<(?:[a-zA-Z0-9_]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?${tagName}>`, 'i')
  const m = String(block || '').match(re)
  return m ? m[1] : ''
}

export function parseNfeXml(xmlText) {
  const xml = String(xmlText || '')
  if (!/<(?:[a-zA-Z0-9_]+:)?det\b/i.test(xml) && !/<(?:[a-zA-Z0-9_]+:)?infNFe\b/i.test(xml)) {
    throw new Error('O arquivo XML não contém estrutura válida de itens NF-e/NFC-e (<det>/<prod>).')
  }

  const infMatch = xml.match(/<(?:[a-zA-Z0-9_]+:)?infNFe\b[^>]*Id=["']?(?:NFe)?([0-9A-Za-z]+)["']?/i)
  const nfeChave = infMatch ? infMatch[1] : ''
  const ideSec = getXmlSection(xml, 'ide')
  const emitSec = getXmlSection(xml, 'emit')

  const nfeNumero = getXmlTagValue(ideSec, 'nNF')
  const nfeSerie = getXmlTagValue(ideSec, 'serie')
  const dataEmissao = getXmlTagValue(ideSec, 'dhEmi') || getXmlTagValue(ideSec, 'dEmi')
  const emitenteNome = getXmlTagValue(emitSec, 'xFant') || getXmlTagValue(emitSec, 'xNome')
  const emitenteCnpj = getXmlTagValue(emitSec, 'CNPJ')

  const detRegex = /<(?:[a-zA-Z0-9_]+:)?det\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?det>/gi
  const rawItens = []
  let match = detRegex.exec(xml)
  while (match) {
    const detBody = match[1]
    const prodSec = getXmlSection(detBody, 'prod')
    const rastroSec = getXmlSection(prodSec || detBody, 'rastro')

    const nome = getXmlTagValue(prodSec, 'xProd')
    if (nome) {
      const cProd = getXmlTagValue(prodSec, 'cProd')
      const cEAN = cleanBarcodeValue(getXmlTagValue(prodSec, 'cEAN'))
      const cEANTrib = cleanBarcodeValue(getXmlTagValue(prodSec, 'cEANTrib'))
      const barcode = cEAN || cEANTrib
      const ncm = getXmlTagValue(prodSec, 'NCM')
      const cfop = getXmlTagValue(prodSec, 'CFOP')
      const uCom = getXmlTagValue(prodSec, 'uCom') || 'UN'
      const qCom = parseLocalizedNumber(getXmlTagValue(prodSec, 'qCom')) ?? 1
      const vUnCom = parseLocalizedNumber(getXmlTagValue(prodSec, 'vUnCom')) ?? 0
      const vProd = parseLocalizedNumber(getXmlTagValue(prodSec, 'vProd')) ?? (qCom * vUnCom)
      const uTrib = getXmlTagValue(prodSec, 'uTrib') || uCom
      const qTrib = parseLocalizedNumber(getXmlTagValue(prodSec, 'qTrib')) ?? qCom
      const vUnTrib = parseLocalizedNumber(getXmlTagValue(prodSec, 'vUnTrib')) ?? vUnCom
      const vDesc = parseLocalizedNumber(getXmlTagValue(prodSec, 'vDesc')) ?? 0
      const dataValidade = normalizeIsoDate(getXmlTagValue(rastroSec, 'dVal'))

      let fatorSugerido = 1
      if (BOX_UNITS_RE.test(uCom)) {
        if (qTrib > qCom && qCom > 0) {
          const ratio = Math.round(qTrib / qCom)
          if (ratio > 1 && ratio <= 1000) fatorSugerido = ratio
        } else if (/^DZ|DUZIA$/i.test(uCom)) {
          fatorSugerido = 12
        }
      }

      const custoLiquidoTotal = Math.max(0, vProd - vDesc)
      const custoBase = qCom > 0 ? Math.round(((custoLiquidoTotal / qCom) + Number.EPSILON) * 10000) / 10000 : vUnCom
      const traits = extractGradeTraitsFromName(nome)

      rawItens.push({
        nome,
        sku: cProd || null,
        codigo_barras: barcode,
        ncm: ncm || null,
        unidade_comercial: uCom,
        quantidade: qCom,
        preco_custo: custoBase,
        preco_venda: 0,
        fator_conversao: fatorSugerido,
        marca: emitenteNome || '',
        setor: '',
        data_validade: dataValidade,
        traits,
        dados_extras_backup: {
          origem_xml: true,
          nfe_chave: nfeChave || null,
          nfe_numero: nfeNumero || null,
          nfe_serie: nfeSerie || null,
          emitente_nome: emitenteNome || null,
          emitente_cnpj: emitenteCnpj || null,
          cProd: cProd || null,
          cEAN_bruto: getXmlTagValue(prodSec, 'cEAN') || null,
          NCM: ncm || null,
          CFOP: cfop || null,
          uCom,
          qCom,
          vUnCom,
          vProd,
          uTrib,
          qTrib,
          vUnTrib,
          vDesc,
        },
      })
    }
    match = detRegex.exec(xml)
  }

  if (rawItens.length === 0) {
    throw new Error('Nenhum item (<prod>) foi encontrado dentro do XML da NF-e.')
  }

  // Agrupa automaticamente variações da mesma peça na nota quando detecta tamanho/cor/voltagem
  const byBaseGroup = new Map()
  for (const item of rawItens) {
    const key = item.traits?.variacaoLabel ? normalizeCompareText(item.traits.baseName) : null
    if (!key) continue
    const arr = byBaseGroup.get(key) || []
    arr.push(item)
    byBaseGroup.set(key, arr)
  }

  const groupedBases = new Set()
  const finalItens = []
  const consumedIndices = new Set()

  rawItens.forEach((item, idx) => {
    if (consumedIndices.has(idx)) return
    const baseKey = item.traits?.variacaoLabel ? normalizeCompareText(item.traits.baseName) : null
    const siblings = baseKey ? byBaseGroup.get(baseKey) : null

    if (baseKey && siblings && siblings.length >= 2 && !groupedBases.has(baseKey)) {
      groupedBases.add(baseKey)
      const variacoes = []
      const allExtra = []

      rawItens.forEach((cand, candIdx) => {
        if (cand.traits?.variacaoLabel && normalizeCompareText(cand.traits.baseName) === baseKey && variacoes.length < MAX_GRADE_VARIATIONS) {
          consumedIndices.add(candIdx)
          variacoes.push({
            variacao_label: cand.traits.variacaoLabel,
            atributos_grade: cand.traits.atributos,
            sku: cand.sku,
            codigo_barras: cand.codigo_barras,
            quantidade: cand.quantidade,
            fator_conversao: cand.fator_conversao,
            preco_custo: cand.preco_custo,
            preco_venda: cand.preco_venda,
            data_validade: cand.data_validade,
          })
          allExtra.push(cand.dados_extras_backup)
        }
      })

      variacoes.sort((a, b) => compareVariantLabels(a.variacao_label, b.variacao_label))

      finalItens.push({
        tipo: 'grade',
        nome: item.traits.baseName,
        nome_pai: item.traits.baseName,
        sku: null,
        codigo_barras: null,
        ncm: item.ncm,
        unidade_comercial: item.unidade_comercial,
        quantidade: variacoes.reduce((sum, v) => sum + Number(v.quantidade || 0), 0),
        preco_custo: variacoes[0]?.preco_custo || 0,
        preco_venda: 0,
        fator_conversao: 1,
        marca: item.marca,
        setor: item.setor,
        data_validade: item.data_validade,
        variacoes,
        pendente_revisao: true,
        motivo_revisao: 'Definir preço de venda e confirmar setor/marca da grade extraída da NF-e.',
        dados_extras_backup: {
          ...item.dados_extras_backup,
          variacoes_xml: allExtra,
        },
      })
      return
    }

    if (consumedIndices.has(idx)) return
    consumedIndices.add(idx)

    finalItens.push({
      tipo: 'solo',
      nome: item.nome,
      sku: item.sku,
      codigo_barras: item.codigo_barras,
      ncm: item.ncm,
      unidade_comercial: item.unidade_comercial,
      quantidade: item.quantidade,
      preco_custo: item.preco_custo,
      preco_venda: 0,
      fator_conversao: item.fator_conversao,
      marca: item.marca,
      setor: item.setor,
      data_validade: item.data_validade,
      variacoes: [],
      pendente_revisao: true,
      motivo_revisao: 'Definir preço de venda após importação de nota.',
      dados_extras_backup: item.dados_extras_backup,
    })
  })

  return {
    nfe_chave: nfeChave || null,
    nfe_numero: nfeNumero || null,
    nfe_serie: nfeSerie || null,
    data_emissao: dataEmissao || null,
    emitente_nome: emitenteNome || null,
    emitente_cnpj: emitenteCnpj || null,
    total_linhas_xml: rawItens.length,
    itens: finalItens,
  }
}

function decodePdfLiteralString(raw) {
  let out = ''
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1]
      if (next === 'n') { out += '\n'; i += 1; continue }
      if (next === 'r') { out += '\r'; i += 1; continue }
      if (next === 't') { out += '\t'; i += 1; continue }
      if (next === '(' || next === ')' || next === '\\') { out += next; i += 1; continue }
      if (/[0-7]/.test(next)) {
        const octMatch = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)
        if (octMatch) {
          out += String.fromCharCode(Number.parseInt(octMatch[0], 8))
          i += octMatch[0].length
          continue
        }
      }
      out += next
      i += 1
      continue
    }
    out += ch
  }
  return out
}

function decodePdfHexString(hexRaw) {
  const clean = hexRaw.replace(/\s+/g, '')
  if (clean.length < 2) return ''
  const bytes = []
  for (let i = 0; i + 1 < clean.length; i += 2) {
    bytes.push(Number.parseInt(clean.slice(i, i + 2), 16))
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = ''
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1])
    }
    return out
  }
  return Buffer.from(bytes).toString('latin1')
}

function extractTextFromPdfContentStream(contentStr) {
  const fragments = []
  const tokenRe = /\((?:\\.|[^\\()])*\)\s*Tj|\[([\s\S]*?)\]\s*TJ|<([0-9a-fA-F\s]+)>\s*Tj/g
  let m = tokenRe.exec(contentStr)
  while (m) {
    if (m[0].endsWith('Tj') && m[0].startsWith('(')) {
      const inner = m[0].slice(1, m[0].lastIndexOf(')'))
      fragments.push(decodePdfLiteralString(inner))
    } else if (m[1] !== undefined) {
      const arrayContent = m[1]
      const subRe = /\((?:\\.|[^\\()])*\)|<([0-9a-fA-F\s]+)>/g
      let sm = subRe.exec(arrayContent)
      let line = ''
      while (sm) {
        if (sm[0].startsWith('(')) {
          line += decodePdfLiteralString(sm[0].slice(1, -1))
        } else if (sm[1]) {
          line += decodePdfHexString(sm[1])
        }
        sm = subRe.exec(arrayContent)
      }
      if (line.trim()) fragments.push(line)
    } else if (m[2]) {
      fragments.push(decodePdfHexString(m[2]))
    }
    m = tokenRe.exec(contentStr)
  }

  return fragments
    .join(' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

export function inspectAndExtractPdf(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '')
  const rawLatin = buf.toString('latin1')

  const pageMatches = rawLatin.match(/\/Type\s*\/Page\b(?!s)/g)
  const pageCount = Math.max(1, pageMatches ? pageMatches.length : 1)

  const textStreams = []
  let searchPos = 0
  while (searchPos < buf.length && textStreams.length < 80) {
    const streamIdx = buf.indexOf('stream', searchPos, 'latin1')
    if (streamIdx === -1) break
    const dictStart = Math.max(0, streamIdx - 320)
    const dictSlice = buf.subarray(dictStart, streamIdx).toString('latin1')
    const afterKeyword = streamIdx + 6
    let dataStart = afterKeyword
    if (buf[dataStart] === 0x0d && buf[dataStart + 1] === 0x0a) dataStart += 2
    else if (buf[dataStart] === 0x0a) dataStart += 1

    const endIdx = buf.indexOf('endstream', dataStart, 'latin1')
    if (endIdx === -1) break

    let chunk = buf.subarray(dataStart, endIdx)
    if (/\/FlateDecode/i.test(dictSlice)) {
      try {
        chunk = zlib.inflateSync(chunk)
      } catch {
        try {
          chunk = zlib.inflateRawSync(chunk)
        } catch {
          chunk = Buffer.alloc(0)
        }
      }
    }

    if (chunk.length > 0 && chunk.length < 2 * 1024 * 1024) {
      const contentStr = chunk.toString('latin1')
      if (contentStr.includes('Tj') || contentStr.includes('TJ')) {
        const extracted = extractTextFromPdfContentStream(contentStr)
        if (extracted.length > 15) {
          textStreams.push(extracted)
        }
      }
    }
    searchPos = endIdx + 9
  }

  const combinedText = textStreams.join('\n').trim()
  const alphaChars = (combinedText.match(/[a-zA-Z0-9]/g) || []).length
  const hasNativeText = combinedText.length >= 80 && alphaChars >= 40

  // Agrupa os blocos de texto em chunks confortáveis para processamento escalonado
  const textChunks = []
  if (hasNativeText) {
    let currentChunk = ''
    for (const block of textStreams) {
      if ((currentChunk.length + block.length) > 7500 && currentChunk.length > 0) {
        textChunks.push(currentChunk)
        currentChunk = block
      } else {
        currentChunk = currentChunk ? `${currentChunk}\n${block}` : block
      }
    }
    if (currentChunk) textChunks.push(currentChunk)
  }

  return {
    pageCount,
    hasNativeText,
    combinedText,
    textChunks,
  }
}

export async function getPdfPageCount(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '')
  try {
    const doc = await PDFDocument.load(buf, { ignoreEncryption: true })
    return Math.max(1, doc.getPageCount())
  } catch {
    const rawLatin = buf.toString('latin1')
    const pageMatches = rawLatin.match(/\/Type\s*\/Page\b(?!s)/g)
    return Math.max(1, pageMatches ? pageMatches.length : 1)
  }
}

export function buildPdfPageRanges(totalPages, pagesPerChunk = 2) {
  const safeTotal = Math.max(1, Number(totalPages || 1))
  const step = Math.max(1, Number(pagesPerChunk || 2))
  const ranges = []
  for (let start = 0; start < safeTotal; start += step) {
    ranges.push({
      pageStart: start,
      pageEnd: Math.min(safeTotal, start + step),
      totalPages: safeTotal,
    })
  }
  return ranges
}

export async function extractPdfPageRangeBuffer(buffer, startPageZeroIdx = 0, endPageExclusive = 2) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '')
  const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true })
  const totalPages = srcDoc.getPageCount()
  const safeStart = Math.max(0, Math.min(totalPages - 1, Number(startPageZeroIdx || 0)))
  const safeEnd = Math.max(safeStart + 1, Math.min(totalPages, Number(endPageExclusive || (safeStart + 1))))

  if (safeStart === 0 && safeEnd >= totalPages) {
    return buf
  }

  const outDoc = await PDFDocument.create()
  const indices = []
  for (let i = safeStart; i < safeEnd; i += 1) {
    indices.push(i)
  }
  const copiedPages = await outDoc.copyPages(srcDoc, indices)
  for (const page of copiedPages) {
    outDoc.addPage(page)
  }
  const savedBytes = await outDoc.save()
  return Buffer.from(savedBytes)
}

export function parseNativeInvoiceTextDeterministic(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const items = []

  // Tenta detectar linhas padrão de nota com: [código] Descrição [NCM] [UN] Qtd ValorUnit ValorTotal
  const linePattern = /^(?:(\d{2,14})\s+)?(.{4,90}?)\s+(?:(\d{8})\s+)?(UN|UNID|PC|PÇ|CX|FD|PCT|DP|DZ|KG|G|L|ML|MT|M2)\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)$/i

  for (const line of lines) {
    const m = line.match(linePattern)
    if (!m) continue
    const [, cod, desc, ncm, un, qStr, vuStr, vtStr] = m
    const nome = desc.trim()
    if (!nome || /^(codigo|descricao|produto|valor|total|subtotal|icms|ipi)/i.test(normalizeCompareText(nome))) {
      continue
    }
    const qty = parseLocalizedNumber(qStr) ?? 1
    const unitCost = parseLocalizedNumber(vuStr) ?? 0
    const totalCost = parseLocalizedNumber(vtStr) ?? (qty * unitCost)
    const cleanCod = cleanBarcodeValue(cod)

    items.push({
      tipo: 'solo',
      nome,
      sku: cod || null,
      codigo_barras: cleanCod && cleanCod.length >= 8 ? cleanCod : null,
      ncm: ncm || null,
      unidade_comercial: un.toUpperCase(),
      quantidade: qty,
      preco_custo: unitCost > 0 ? unitCost : (qty > 0 ? totalCost / qty : 0),
      preco_venda: 0,
      fator_conversao: BOX_UNITS_RE.test(un) ? (/^DZ$/i.test(un) ? 12 : 1) : 1,
      marca: '',
      setor: '',
      data_validade: null,
      variacoes: [],
      pendente_revisao: true,
      motivo_revisao: 'Definir preço de venda e conferir dados extraídos do PDF.',
      dados_extras_backup: {
        origem_pdf_texto: true,
        linha_original: line,
        ncm: ncm || null,
        unidade: un.toUpperCase(),
      },
    })
  }

  return items
}

export function detectCsvDelimiter(sampleText) {
  const firstLines = String(sampleText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10)
  const candidates = [';', ',', '\t', '|']
  let bestDelim = ','
  let bestScore = -1

  for (const delim of candidates) {
    const counts = firstLines.map((l) => {
      let inQuotes = false
      let c = 0
      for (let i = 0; i < l.length; i += 1) {
        if (l[i] === '"') inQuotes = !inQuotes
        else if (!inQuotes && l[i] === delim) c += 1
      }
      return c
    })
    const nonZero = counts.filter((c) => c > 0)
    if (nonZero.length === 0) continue
    const avg = nonZero.reduce((a, b) => a + b, 0) / nonZero.length
    const consistency = nonZero.filter((c) => c === Math.round(avg)).length
    const score = avg * 2 + consistency * 5
    if (score > bestScore) {
      bestScore = score
      bestDelim = delim
    }
  }
  return bestDelim
}

export function parseCsvTsv(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '')
  if (!text.trim()) {
    throw new Error('O arquivo CSV/tabular está vazio.')
  }

  const delimiter = detectCsvDelimiter(text.slice(0, 8192))
  const parsedRows = []
  let row = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      row.push(field.trim())
      field = ''
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1
      row.push(field.trim())
      if (row.some((cell) => cell !== '')) parsedRows.push(row)
      row = []
      field = ''
    } else if (ch === '\n') {
      row.push(field.trim())
      if (row.some((cell) => cell !== '')) parsedRows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  row.push(field.trim())
  if (row.some((cell) => cell !== '')) parsedRows.push(row)

  if (parsedRows.length < 2) {
    throw new Error('O arquivo tabular precisa ter cabeçalho e ao menos 1 linha de produto.')
  }

  const rawHeaders = parsedRows[0]
  const seenHeaders = new Map()
  const headers = rawHeaders.map((h, idx) => {
    const base = String(h || '').trim() || `coluna_${idx + 1}`
    const count = seenHeaders.get(base) || 0
    seenHeaders.set(base, count + 1)
    return count === 0 ? base : `${base}_${count + 1}`
  })

  const rows = parsedRows.slice(1).map((cells) => {
    const obj = {}
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = cells[c] ?? ''
    }
    return obj
  })

  return {
    delimiter,
    headers,
    rows,
    totalRows: rows.length,
  }
}

function flattenRowObject(obj) {
  const flat = {}
  if (!obj || typeof obj !== 'object') return flat
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [nk, nv] of Object.entries(v)) {
        if (nv !== null && typeof nv !== 'object') {
          flat[`${k}_${nk}`] = nv
        }
      }
    } else if (Array.isArray(v)) {
      flat[k] = JSON.stringify(v)
    } else {
      flat[k] = v ?? ''
    }
  }
  return flat
}

export function parseJsonCatalog(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '').trim()
  if (!text) {
    throw new Error('O arquivo JSON está vazio.')
  }

  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    // Suporte a NDJSON (1 objeto JSON por linha)
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    const parsedLines = []
    for (const line of lines) {
      try {
        const obj = JSON.parse(line)
        if (obj && typeof obj === 'object') parsedLines.push(obj)
      } catch {
        // ignora linha malformada
      }
    }
    if (parsedLines.length > 0) data = parsedLines
  }

  if (!data) {
    throw new Error('Formato JSON inválido. Envie uma lista de produtos ou objeto contendo um array.')
  }

  let arraySource = Array.isArray(data) ? data : null
  if (!arraySource && typeof data === 'object') {
    const preferredKeys = ['produtos', 'products', 'items', 'itens', 'data', 'rows', 'records', 'estoque', 'catalogo']
    for (const k of preferredKeys) {
      if (Array.isArray(data[k]) && data[k].length > 0) {
        arraySource = data[k]
        break
      }
    }
    if (!arraySource) {
      let largest = null
      for (const val of Object.values(data)) {
        if (Array.isArray(val) && (!largest || val.length > largest.length)) {
          largest = val
        }
      }
      arraySource = largest
    }
  }

  if (!Array.isArray(arraySource) || arraySource.length === 0) {
    throw new Error('Nenhum array de produtos encontrado dentro do JSON.')
  }

  const rows = arraySource.filter((item) => item && typeof item === 'object').map(flattenRowObject)
  const headerSet = new Set()
  rows.slice(0, 120).forEach((r) => Object.keys(r).forEach((k) => headerSet.add(k)))
  const headers = Array.from(headerSet)

  if (headers.length === 0 || rows.length === 0) {
    throw new Error('Os registros do JSON não possuem colunas válidas.')
  }

  return {
    headers,
    rows,
    totalRows: rows.length,
  }
}

function unquoteSqlIdent(ident) {
  return String(ident || '').trim().replace(/^["`[]|["`\]]$/g, '')
}

function splitSqlValuesList(tupleStr) {
  const values = []
  let current = ''
  let inSingleQuote = false
  let inDoubleQuote = false

  for (let i = 0; i < tupleStr.length; i += 1) {
    const ch = tupleStr[i]
    if (inSingleQuote) {
      if (ch === '\\' && i + 1 < tupleStr.length) {
        current += tupleStr[i + 1]
        i += 1
      } else if (ch === "'" && tupleStr[i + 1] === "'") {
        current += "'"
        i += 1
      } else if (ch === "'") {
        inSingleQuote = false
      } else {
        current += ch
      }
    } else if (inDoubleQuote) {
      if (ch === '"' && tupleStr[i + 1] === '"') {
        current += '"'
        i += 1
      } else if (ch === '"') {
        inDoubleQuote = false
      } else {
        current += ch
      }
    } else if (ch === "'") {
      inSingleQuote = true
    } else if (ch === '"') {
      inDoubleQuote = true
    } else if (ch === ',') {
      values.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  values.push(current.trim())

  return values.map((val) => {
    if (/^NULL$/i.test(val)) return ''
    if (/^TRUE$/i.test(val)) return 'true'
    if (/^FALSE$/i.test(val)) return 'false'
    return val
  })
}

function parseSqlTuplesBlock(valuesBlock) {
  const tuples = []
  let i = 0
  while (i < valuesBlock.length) {
    if (valuesBlock[i] === '(') {
      let inSingleQuote = false
      let depth = 0
      const start = i + 1
      for (let j = i; j < valuesBlock.length; j += 1) {
        const ch = valuesBlock[j]
        if (inSingleQuote) {
          if (ch === '\\') j += 1
          else if (ch === "'" && valuesBlock[j + 1] === "'") j += 1
          else if (ch === "'") inSingleQuote = false
        } else if (ch === "'") {
          inSingleQuote = true
        } else if (ch === '(') {
          depth += 1
        } else if (ch === ')') {
          depth -= 1
          if (depth === 0) {
            tuples.push(splitSqlValuesList(valuesBlock.slice(start, j)))
            i = j
            break
          }
        }
      }
    }
    i += 1
  }
  return tuples
}

export function parseSqlDump(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '')
  if (!text.trim()) {
    throw new Error('O arquivo SQL está vazio.')
  }

  const tablesMap = new Map()
  const addTableRows = (tableName, cols, rowArrays) => {
    const cleanTable = unquoteSqlIdent(tableName.split('.').pop()) || 'tabela_sql'
    const cleanCols = cols.map((c, idx) => unquoteSqlIdent(c) || `coluna_${idx + 1}`)
    if (!tablesMap.has(cleanTable)) {
      tablesMap.set(cleanTable, { tableName: cleanTable, headers: cleanCols, rows: [] })
    }
    const bucket = tablesMap.get(cleanTable)
    for (const arr of rowArrays) {
      const obj = {}
      const len = Math.max(bucket.headers.length, arr.length)
      for (let idx = 0; idx < len; idx += 1) {
        const h = bucket.headers[idx] || `coluna_${idx + 1}`
        if (!bucket.headers[idx]) bucket.headers.push(h)
        obj[h] = arr[idx] ?? ''
      }
      bucket.rows.push(obj)
    }
  }

  // 1. Suporte a INSERT INTO tabela (col1, col2, ...) VALUES (...), (...);
  const insertRe = /INSERT\s+(?:IGNORE\s+)?INTO\s+([`"[\]\w.]+)\s*(?:\(([^)]+)\))?\s*VALUES\s*([\s\S]*?);/gi
  let m = insertRe.exec(text)
  while (m) {
    const [, tblRaw, colsRaw, valuesBlock] = m
    const tuples = parseSqlTuplesBlock(valuesBlock)
    if (tuples.length > 0) {
      const cols = colsRaw
        ? colsRaw.split(',').map((c) => unquoteSqlIdent(c))
        : tuples[0].map((_, idx) => `coluna_${idx + 1}`)
      addTableRows(tblRaw, cols, tuples)
    }
    m = insertRe.exec(text)
  }

  // 2. Suporte a COPY tabela (col1, col2, ...) FROM stdin; ... \.
  const copyRe = /COPY\s+([`"[\]\w.]+)\s*\(([^)]+)\)\s+FROM\s+stdin;\r?\n([\s\S]*?)\r?\n\\\./gi
  let cm = copyRe.exec(text)
  while (cm) {
    const [, tblRaw, colsRaw, body] = cm
    const cols = colsRaw.split(',').map((c) => unquoteSqlIdent(c))
    const lines = body.split(/\r?\n/).filter((l) => l.trim() !== '')
    const tuples = lines.map((line) => line.split('\t').map((v) => (v === '\\N' ? '' : v)))
    if (tuples.length > 0) addTableRows(tblRaw, cols, tuples)
    cm = copyRe.exec(text)
  }

  if (tablesMap.size === 0) {
    throw new Error('Nenhum comando INSERT INTO ou COPY compatível foi encontrado no arquivo SQL.')
  }

  const tables = Array.from(tablesMap.values())
  const productLike = (t) => {
    const nameNorm = normalizeKey(t.tableName)
    let score = t.rows.length
    if (/produt|product|item|itens|estoque|mercadoria|sku|catalogo/.test(nameNorm)) score += 100000
    const headersJoined = t.headers.map(normalizeKey).join(' ')
    if (/nome|descricao|preco|ean|codigo/.test(headersJoined)) score += 50000
    return score
  }
  tables.sort((a, b) => productLike(b) - productLike(a))

  const chosen = tables[0]
  return {
    tableName: chosen.tableName,
    headers: chosen.headers,
    rows: chosen.rows,
    totalRows: chosen.rows.length,
  }
}

export function inferColumnMappingDeterministic(headers = [], sampleRows = []) {
  const mapping = {}
  const usedHeaders = new Set()
  const candidateHeaders = filterVisibleHeaders(headers)
  const sample = (Array.isArray(sampleRows) ? sampleRows : []).slice(0, 15)

  for (const [canonicalField, synonyms] of Object.entries(FIELD_SYNONYMS)) {
    for (const h of candidateHeaders) {
      if (usedHeaders.has(h)) continue
      const hNorm = normalizeKey(h)
      if (synonyms.includes(hNorm) && !columnValuesAreInvalidForField(sample, h, canonicalField)) {
        mapping[canonicalField] = h
        usedHeaders.add(h)
        break
      }
    }
    if (!mapping[canonicalField]) {
      for (const h of candidateHeaders) {
        if (usedHeaders.has(h)) continue
        const hNorm = normalizeKey(h)
        if (
          synonyms.some((syn) => syn.length >= 4 && (hNorm.includes(syn) || syn.includes(hNorm)))
          && !columnValuesAreInvalidForField(sample, h, canonicalField)
        ) {
          mapping[canonicalField] = h
          usedHeaders.add(h)
          break
        }
      }
    }
  }

  // Heurística por valor de amostra se código de barras ficou sem mapeamento
  if (!mapping.codigo_barras && sample.length > 0) {
    for (const h of candidateHeaders) {
      if (usedHeaders.has(h)) continue
      const vals = sample.map((r) => String(r[h] ?? '').trim()).filter(Boolean)
      const eanRatio = vals.length > 0
        ? vals.filter((v) => /^\d{8,14}$/.test(v)).length / vals.length
        : 0
      if (eanRatio >= 0.6) {
        mapping.codigo_barras = h
        usedHeaders.add(h)
        break
      }
    }
  }

  const mappedHeaders = new Set(Object.values(mapping).filter(Boolean))
  const unmappedHeaders = candidateHeaders.filter((h) => !mappedHeaders.has(h))

  const missingRequired = []
  if (!mapping.nome) missingRequired.push('nome')
  if (!mapping.preco_venda) missingRequired.push('preco_venda')

  const missingOptional = []
  if (!mapping.preco_custo) missingOptional.push('preco_custo')
  if (!mapping.estoque) missingOptional.push('estoque')
  if (!mapping.codigo_barras) missingOptional.push('codigo_barras')
  if (!mapping.setor) missingOptional.push('setor')
  if (!mapping.marca) missingOptional.push('marca')

  const gradeAxes = ['produto_pai', 'tamanho', 'cor', 'voltagem', 'variacao'].filter((f) => Boolean(mapping[f]))
  const gradeDetected = gradeAxes.length >= 2 || Boolean(mapping.tamanho || mapping.cor || mapping.voltagem)

  const needsAiMapping = Boolean(
    !mapping.nome
    || (!mapping.preco_venda && unmappedHeaders.length > 0)
    || (unmappedHeaders.length >= 4 && !gradeDetected),
  )

  const hasCostColumnValues = Boolean(
    mapping.preco_custo
    && sample.some((r) => {
      const n = parseLocalizedNumber(r[mapping.preco_custo])
      return n !== null && n > 0
    }),
  )

  return {
    mapping,
    visibleHeaders: candidateHeaders,
    unmappedHeaders,
    missingRequired,
    missingOptional,
    gradeDetected,
    gradeAxes,
    needsAiMapping,
    hasCostColumnValues,
    confidence: missingRequired.length === 0 ? 'alta' : 'media',
  }
}

export function buildNormalizedItemsFromTabular({
  rows = [],
  mapping = {},
  unmappedHeaders = [],
  agruparGrade = true,
  defaultMarkupPct = 0,
  defaultSetor = '',
  defaultMarca = '',
  exigirCustoPendente = false,
  custoPctSobreVenda = 0,
  semanticLookup = null,
}) {
  const markupFactor = Number(defaultMarkupPct) > 0 ? 1 + (Number(defaultMarkupPct) / 100) : 0
  const custoPctFactor = Number(custoPctSobreVenda) > 0 ? Number(custoPctSobreVenda) / 100 : 0
  const mappedColsSet = new Set(Object.values(mapping || {}).filter(Boolean))
  const unmappedSet = new Set(
    (unmappedHeaders || []).filter((h) => !isTechnicalColumnName(h) && !mappedColsSet.has(h)),
  )

  const extractedRows = []
  for (let i = 0; i < rows.length; i += 1) {
    const rawRow = rows[i] || {}
    const nomeRaw = String(mapping.nome ? rawRow[mapping.nome] ?? '' : '').trim()
    const paiExplicit = String(mapping.produto_pai ? rawRow[mapping.produto_pai] ?? '' : '').trim()
    if (!nomeRaw && !paiExplicit) continue

    const barcode = cleanBarcodeValue(mapping.codigo_barras ? rawRow[mapping.codigo_barras] : '')
    const skuRaw = mapping.sku ? String(rawRow[mapping.sku] ?? '').trim() : ''
    const sku = isInvalidSkuValue(skuRaw) ? null : skuRaw.slice(0, 80)
    const ncm = mapping.ncm ? String(rawRow[mapping.ncm] ?? '').trim().slice(0, 20) || null : null

    const rawSetorVal = mapping.setor ? String(rawRow[mapping.setor] ?? '').trim() : ''
    const rawMarcaVal = mapping.marca ? String(rawRow[mapping.marca] ?? '').trim() : ''

    const resolvedSem = resolveSemanticBrandSector({
      nome: paiExplicit || nomeRaw,
      rawMarca: rawMarcaVal,
      rawSetor: rawSetorVal,
      semanticLookup,
      defaultMarca,
      defaultSetor,
    })
    const setor = resolvedSem.setor
    const marca = resolvedSem.marca

    const dataValidade = normalizeIsoDate(mapping.data_validade ? rawRow[mapping.data_validade] : null)

    const custoParsed = mapping.preco_custo ? parseLocalizedNumber(rawRow[mapping.preco_custo]) : null
    let vendaParsed = mapping.preco_venda ? parseLocalizedNumber(rawRow[mapping.preco_venda]) : null
    const estoqueParsed = mapping.estoque ? parseLocalizedNumber(rawRow[mapping.estoque]) : 0

    let custoFinal = custoParsed !== null && custoParsed >= 0 ? Math.round((custoParsed + Number.EPSILON) * 100) / 100 : 0
    if ((vendaParsed === null || vendaParsed <= 0) && custoFinal > 0 && markupFactor > 0) {
      vendaParsed = Math.round((custoFinal * markupFactor + Number.EPSILON) * 100) / 100
    }
    const vendaFinal = vendaParsed !== null && vendaParsed >= 0 ? Math.round((vendaParsed + Number.EPSILON) * 100) / 100 : 0
    if (custoFinal <= 0 && vendaFinal > 0 && custoPctFactor > 0) {
      custoFinal = Math.round(((vendaFinal * custoPctFactor) + Number.EPSILON) * 100) / 100
    }
    const qtdFinal = Math.max(0, Math.round(estoqueParsed ?? 0))

    const tamanhoVal = mapping.tamanho ? String(rawRow[mapping.tamanho] ?? '').trim() : ''
    const corVal = mapping.cor ? String(rawRow[mapping.cor] ?? '').trim() : ''
    const voltVal = mapping.voltagem ? String(rawRow[mapping.voltagem] ?? '').trim() : ''
    const varVal = mapping.variacao ? String(rawRow[mapping.variacao] ?? '').trim() : ''

    const attrs = {}
    if (tamanhoVal) attrs.Tamanho = tamanhoVal
    if (corVal) attrs.Cor = corVal
    if (voltVal) attrs.Voltagem = voltVal
    if (!tamanhoVal && !corVal && !voltVal && varVal) attrs.Variação = varVal

    let variacaoLabel = formatVariantLabel(attrs) || null
    let nomePaiCandidate = paiExplicit || nomeRaw

    if (!variacaoLabel && agruparGrade) {
      const traits = extractGradeTraitsFromName(nomeRaw)
      if (traits.variacaoLabel) {
        variacaoLabel = traits.variacaoLabel
        if (!paiExplicit) nomePaiCandidate = traits.baseName
        Object.assign(attrs, traits.atributos)
      }
    }

    const dadosExtrasBackup = {}
    for (const [col, val] of Object.entries(rawRow)) {
      if (isTechnicalColumnName(col) || mappedColsSet.has(col)) continue
      if (unmappedSet.size > 0 && !unmappedSet.has(col)) continue
      if (val !== '' && val !== null && val !== undefined && !isUuidValue(val)) {
        dadosExtrasBackup[col] = val
      }
    }

    const motivos = []
    if (vendaFinal <= 0) motivos.push('Sem preço de venda')
    if (exigirCustoPendente && custoFinal <= 0) motivos.push('Sem preço de custo')
    if (!barcode) motivos.push('Sem código de barras')
    if (!setor && !marca) motivos.push('Sem setor/marca')

    extractedRows.push({
      nome: nomeRaw || `${nomePaiCandidate} - ${variacaoLabel}`,
      nome_pai: nomePaiCandidate,
      variacao_label: variacaoLabel,
      atributos_grade: attrs,
      sku,
      codigo_barras: barcode,
      ncm,
      setor,
      marca,
      preco_custo: custoFinal,
      preco_venda: vendaFinal,
      quantidade: qtdFinal,
      fator_conversao: 1,
      data_validade: dataValidade,
      pendente_revisao: motivos.length > 0,
      motivo_revisao: motivos.length > 0 ? motivos.join('; ') : null,
      dados_extras_backup: dadosExtrasBackup,
    })
  }

  if (!agruparGrade) {
    return extractedRows.map((item) => ({ ...item, tipo: 'solo', variacoes: [] }))
  }

  // Agrupa variações compartilhando (nome_pai + marca) respeitando MAX_GRADE_VARIATIONS por pai
  const groupBuckets = new Map()
  for (const row of extractedRows) {
    if (!row.variacao_label) continue
    const groupKey = `${normalizeCompareText(row.nome_pai)}::${normalizeCompareText(row.marca)}`
    const arr = groupBuckets.get(groupKey) || []
    arr.push(row)
    groupBuckets.set(groupKey, arr)
  }

  const result = []
  const consumedGroups = new Set()

  for (const row of extractedRows) {
    const groupKey = row.variacao_label
      ? `${normalizeCompareText(row.nome_pai)}::${normalizeCompareText(row.marca)}`
      : null

    const groupItems = groupKey ? groupBuckets.get(groupKey) : null
    if (groupKey && groupItems && groupItems.length >= 2) {
      if (consumedGroups.has(groupKey)) continue
      consumedGroups.add(groupKey)

      for (let start = 0; start < groupItems.length; start += MAX_GRADE_VARIATIONS) {
        const chunk = groupItems.slice(start, start + MAX_GRADE_VARIATIONS)
        const suffix = start > 0 ? ` (${Math.floor(start / MAX_GRADE_VARIATIONS) + 1})` : ''
        const nomePaiFinal = `${chunk[0].nome_pai}${suffix}`

        const seenVarLabels = new Set()
        const variacoes = chunk.map((c, idx) => {
          let label = c.variacao_label
          const normL = normalizeCompareText(label)
          if (seenVarLabels.has(normL)) {
            label = `${label} (${idx + 1})`
          }
          seenVarLabels.add(normalizeCompareText(label))
          return {
            variacao_label: label,
            atributos_grade: c.atributos_grade,
            sku: c.sku,
            codigo_barras: c.codigo_barras,
            quantidade: c.quantidade,
            fator_conversao: 1,
            preco_custo: c.preco_custo,
            preco_venda: c.preco_venda,
            data_validade: c.data_validade,
            pendente_revisao: c.pendente_revisao,
            motivo_revisao: c.motivo_revisao,
            dados_extras_backup: c.dados_extras_backup,
          }
        })

        variacoes.sort((a, b) => compareVariantLabels(a.variacao_label, b.variacao_label))

        const hasPending = variacoes.some((v) => v.pendente_revisao)
        result.push({
          tipo: 'grade',
          nome: nomePaiFinal,
          nome_pai: nomePaiFinal,
          sku: null,
          codigo_barras: null,
          ncm: chunk[0].ncm,
          setor: chunk[0].setor,
          marca: chunk[0].marca,
          preco_custo: variacoes[0]?.preco_custo || 0,
          preco_venda: variacoes.find((v) => v.preco_venda > 0)?.preco_venda || 0,
          quantidade: variacoes.reduce((s, v) => s + Number(v.quantidade || 0), 0),
          fator_conversao: 1,
          data_validade: chunk[0].data_validade,
          variacoes,
          pendente_revisao: hasPending,
          motivo_revisao: hasPending ? 'Variações da grade importadas com campos opcionais ou preços pendentes.' : null,
          dados_extras_backup: {
            campos_excedentes_grade: variacoes.slice(0, 5).map((v) => v.dados_extras_backup),
          },
        })
      }
      continue
    }

    result.push({ ...row, tipo: 'solo', variacoes: [] })
  }

  return result
}
