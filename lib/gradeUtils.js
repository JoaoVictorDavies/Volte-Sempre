export const MAX_GRADE_VARIATIONS = 60

export const CLOTHING_SIZE_ORDER = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XXG', 'G1', 'G2', 'G3']

export const GRADE_PRESETS = {
  roupas: {
    id: 'roupas',
    label: 'Roupas (PP ao XXG)',
    eixo: 'Tamanho',
    valores: ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XXG'],
  },
  calcados: {
    id: 'calcados',
    label: 'Calçados (34 ao 44)',
    eixo: 'Numeração',
    valores: ['34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44'],
  },
  calcas: {
    id: 'calcas',
    label: 'Calças / Bermudas (36 ao 48)',
    eixo: 'Tamanho',
    valores: ['36', '38', '40', '42', '44', '46', '48'],
  },
  cores: {
    id: 'cores',
    label: 'Cores básicas',
    eixo: 'Cor',
    valores: ['Preta', 'Branca', 'Cinza', 'Azul', 'Bege', 'Verde', 'Vermelha'],
  },
  voltagem: {
    id: 'voltagem',
    label: 'Voltagem',
    eixo: 'Voltagem',
    valores: ['110V', '220V', 'Bivolt'],
  },
  peso_pet: {
    id: 'peso_pet',
    label: 'Peso / Embalagem',
    eixo: 'Peso',
    valores: ['1kg', '3kg', '10kg', '15kg'],
  },
}

function normalizeToken(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function nicheUsesGrade(nichoStr) {
  const norm = normalizeToken(nichoStr)
  if (!norm) return false
  return /(moda|vestuario|calcado|roupa|tenis|boutique|calcados|acessorio|ferrag|construc|eletric|pet shop|pet_shop)/.test(norm)
}

export function getGradePresetsForNiche(nichoStr) {
  const norm = normalizeToken(nichoStr)
  if (/calcado|tenis|sapato/.test(norm)) {
    return [GRADE_PRESETS.calcados, GRADE_PRESETS.cores, GRADE_PRESETS.roupas]
  }
  if (/ferrag|construc|eletric|utilidad/.test(norm)) {
    return [GRADE_PRESETS.voltagem, GRADE_PRESETS.cores]
  }
  if (/pet/.test(norm)) {
    return [GRADE_PRESETS.peso_pet, GRADE_PRESETS.roupas, GRADE_PRESETS.cores]
  }
  return [GRADE_PRESETS.roupas, GRADE_PRESETS.calcados, GRADE_PRESETS.calcas, GRADE_PRESETS.cores, GRADE_PRESETS.voltagem]
}

export function expandGradeRange(rawExpression) {
  const raw = String(rawExpression || '').trim()
  if (!raw) return []

  // 1. Intervalo explícito: "do P ao XXG", "P até GG", "34 ao 40", "34-39"
  const rangeMatch = raw.match(/(?:do|de)?\s*([a-zA-Z0-9]+)\s*(?:ao|ate|até|-|a)\s*([a-zA-Z0-9]+)/i)
  if (rangeMatch && !raw.includes(',')) {
    const startRaw = rangeMatch[1].trim()
    const endRaw = rangeMatch[2].trim()

    const startUpper = startRaw.toUpperCase()
    const endUpper = endRaw.toUpperCase()
    const idxStart = CLOTHING_SIZE_ORDER.indexOf(startUpper)
    const idxEnd = CLOTHING_SIZE_ORDER.indexOf(endUpper)

    if (idxStart !== -1 && idxEnd !== -1 && idxEnd >= idxStart) {
      return CLOTHING_SIZE_ORDER.slice(idxStart, idxEnd + 1)
    }

    if (/^\d+$/.test(startRaw) && /^\d+$/.test(endRaw)) {
      const nStart = Number.parseInt(startRaw, 10)
      const nEnd = Number.parseInt(endRaw, 10)
      if (nEnd >= nStart && (nEnd - nStart) <= 30) {
        const list = []
        for (let n = nStart; n <= nEnd; n += 1) {
          list.push(String(n))
        }
        return list
      }
    }
  }

  // 2. Lista separada por vírgula, ponto e vírgula, barra ou " e "
  const parts = raw
    .replace(/\s+e\s+/gi, ',')
    .split(/[,;/|\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)

  const seen = new Set()
  const unique = []
  for (const part of parts) {
    const formatted = CLOTHING_SIZE_ORDER.includes(part.toUpperCase())
      ? part.toUpperCase()
      : part
    const key = normalizeToken(formatted)
    if (!key || seen.has(key)) continue
    seen.add(key)
    unique.push(formatted)
  }
  return unique.slice(0, MAX_GRADE_VARIATIONS)
}

export function formatVariantLabel(atributos) {
  if (!atributos || typeof atributos !== 'object') return ''
  const entries = Object.entries(atributos)
    .map(([, v]) => String(v || '').trim())
    .filter(Boolean)
  return entries.join(' / ')
}

export function buildVariantFullName(baseName, variantLabel) {
  const base = String(baseName || '').trim()
  const label = String(variantLabel || '').trim()
  if (!label) return base
  if (!base) return label
  return `${base} - ${label}`
}

export function generateGradeCombinations(eixosInput = []) {
  const validAxes = (Array.isArray(eixosInput) ? eixosInput : [])
    .map((axis) => {
      const nome = String(axis?.nome || 'Variação').trim() || 'Variação'
      const rawValues = Array.isArray(axis?.valores)
        ? axis.valores
        : expandGradeRange(String(axis?.valores || ''))
      const cleaned = []
      const seen = new Set()
      for (const v of rawValues) {
        const txt = String(v || '').trim()
        const key = normalizeToken(txt)
        if (!txt || !key || seen.has(key)) continue
        seen.add(key)
        cleaned.push(txt)
      }
      return { nome, valores: cleaned }
    })
    .filter((axis) => axis.valores.length > 0)
    .slice(0, 2)

  if (validAxes.length === 0) return []

  let combos = [{}]
  for (const axis of validAxes) {
    const next = []
    for (const prevObj of combos) {
      for (const val of axis.valores) {
        if (next.length >= MAX_GRADE_VARIATIONS) break
        next.push({ ...prevObj, [axis.nome]: val })
      }
    }
    combos = next
  }

  return combos.slice(0, MAX_GRADE_VARIATIONS).map((atributos) => ({
    variacao_label: formatVariantLabel(atributos),
    atributos_grade: atributos,
  }))
}

export function compareVariantLabels(aLabel, bLabel) {
  const aStr = String(aLabel || '').trim()
  const bStr = String(bLabel || '').trim()

  const aSizeIdx = CLOTHING_SIZE_ORDER.indexOf(aStr.toUpperCase())
  const bSizeIdx = CLOTHING_SIZE_ORDER.indexOf(bStr.toUpperCase())
  if (aSizeIdx !== -1 && bSizeIdx !== -1) return aSizeIdx - bSizeIdx

  const aNum = Number(aStr)
  const bNum = Number(bStr)
  if (/^\d+$/.test(aStr) && /^\d+$/.test(bStr)) {
    return aNum - bNum
  }

  return aStr.localeCompare(bStr, 'pt-BR')
}
