import { GoogleGenerativeAI } from '@google/generative-ai'

export const DEFAULT_MODEL_CHAIN = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.1-pro-preview',
]

// Cache por instância serverless para acelerar chamadas e evitar modelos degradados
const modelCooldownUntil = new Map()
let lastHealthyModel = { name: '', expiresAt: 0 }
let discoveredModelsCache = { models: [], expiresAt: 0 }

function normalizeModelName(raw) {
  return String(raw || '').trim().replace(/^models\//i, '')
}

export function isDeprecatedModelName(name) {
  const clean = normalizeModelName(name).toLowerCase()
  if (!clean) return false
  return /^gemini-(1\.0|1\.5|2\.0|2\.5)\b/.test(clean) || /^gemini-pro(-vision)?$/.test(clean)
}

function parseModelList(raw) {
  if (!raw || typeof raw !== 'string') return []
  return raw
    .split(/[\s,;]+/)
    .map((item) => normalizeModelName(item))
    .filter((item) => item && !isDeprecatedModelName(item))
}

export function buildModelChain(env = {}) {
  const now = Date.now()
  const rawPrimary = typeof env?.GEMINI_MODEL === 'string' ? normalizeModelName(env.GEMINI_MODEL) : ''
  const configuredPrimary = rawPrimary && !isDeprecatedModelName(rawPrimary) ? rawPrimary : ''
  const configuredFallbacks = parseModelList(env?.GEMINI_FALLBACK_MODELS)
  const promotedWinner = lastHealthyModel.expiresAt > now && !isDeprecatedModelName(lastHealthyModel.name)
    ? lastHealthyModel.name
    : ''
  const cachedDiscovered = discoveredModelsCache.expiresAt > now ? discoveredModelsCache.models : []

  const seen = new Set()
  const ordered = []
  const candidates = [
    promotedWinner,
    configuredPrimary,
    ...configuredFallbacks,
    ...DEFAULT_MODEL_CHAIN,
    ...cachedDiscovered,
  ]

  for (const name of candidates) {
    if (!name || isDeprecatedModelName(name) || seen.has(name)) continue
    seen.add(name)
    ordered.push(name)
  }
  return ordered
}

function extractRecommendedModel(error) {
  const msg = String(error?.message || error || '')
  const match = msg.match(/use\s+models\/([a-z0-9._-]+)/i)
  if (!match) return ''
  const candidate = normalizeModelName(match[1])
  if (!candidate || isDeprecatedModelName(candidate)) return ''
  return candidate
}

function scoreDiscoveredModel(name) {
  const lower = name.toLowerCase()
  const versionMatch = lower.match(/^gemini-(\d+)(?:\.(\d+))?/)
  const major = versionMatch ? Number(versionMatch[1]) : 0
  const minor = versionMatch && versionMatch[2] ? Number(versionMatch[2]) : 0
  const tierScore = lower.includes('flash-lite')
    ? 200
    : lower.includes('flash')
      ? 300
      : lower.includes('pro')
        ? 100
        : 50
  const stableBonus = lower.includes('preview') || lower.includes('exp') ? 0 : 25
  return major * 10000 + minor * 1000 + tierScore + stableBonus
}

async function discoverActiveModels(apiKey) {
  const now = Date.now()
  if (discoveredModelsCache.expiresAt > now && discoveredModelsCache.models.length > 0) {
    return discoveredModelsCache.models
  }

  const controller = new AbortController()
  const timerId = setTimeout(() => controller.abort(), 5000)

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`
    const resp = await fetch(url, { signal: controller.signal })
    if (!resp.ok) return []

    const data = await resp.json().catch(() => ({}))
    const rawModels = Array.isArray(data?.models) ? data.models : []
    const blockedPattern = /embedding|imagen|veo|tts|audio|live|aqa|robotics|computer-use|image/i

    const valid = rawModels
      .filter((m) => {
        const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : []
        if (!methods.includes('generateContent')) return false
        const shortName = normalizeModelName(m?.name)
        if (!/^gemini-/i.test(shortName)) return false
        if (isDeprecatedModelName(shortName)) return false
        if (blockedPattern.test(shortName)) return false
        return true
      })
      .map((m) => normalizeModelName(m.name))

    const uniqueSorted = Array.from(new Set(valid)).sort(
      (a, b) => scoreDiscoveredModel(b) - scoreDiscoveredModel(a),
    )

    if (uniqueSorted.length > 0) {
      discoveredModelsCache = {
        models: uniqueSorted,
        expiresAt: Date.now() + 15 * 60 * 1000,
      }
    }
    return uniqueSorted
  } catch {
    return []
  } finally {
    clearTimeout(timerId)
  }
}

export function shouldFallbackError(error) {
  const status = Number(error?.status || error?.statusCode || error?.response?.status || 0)
  const msg = String(error?.message || error || '').toLowerCase()

  if (
    status === 401
    || status === 403
    || /api_key_invalid|api key not valid|permission denied|unauthenticated/i.test(msg)
  ) {
    return false
  }

  if (status === 400 && /invalid argument|malformed|safety|blocked/i.test(msg) && !/model/i.test(msg)) {
    return false
  }

  if (
    status === 404
    || status === 429
    || status === 500
    || status === 502
    || status === 503
    || status === 504
  ) {
    return true
  }

  if (
    /not found|is not found|no longer available|unsupported|deprecated|decommissioned|unknown model|404/i.test(msg)
    || /quota|rate[_\s-]?limit|resource[_\s-]?exhausted|429|too many requests/i.test(msg)
    || /overloaded|unavailable|service unavailable|internal|bad gateway|503|502|504|500/i.test(msg)
    || /timeout|timed out|deadline|etimedout|econnreset|fetch failed|network/i.test(msg)
  ) {
    return true
  }

  // Para erros desconhecidos de resposta/formato do modelo, tenta o próximo da cadeia
  return true
}

function getCooldownMsForError(error) {
  const status = Number(error?.status || error?.statusCode || 0)
  const msg = String(error?.message || error || '').toLowerCase()
  if (status === 404 || /not found|no longer available|unsupported|deprecated|decommissioned/i.test(msg)) {
    return 10 * 60 * 1000
  }
  return 60 * 1000
}

function withTimeout(promise, timeoutMs, modelName) {
  let timerId
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error(`Tempo limite (${timeoutMs}ms) excedido no modelo ${modelName}.`)
      err.code = 'ETIMEDOUT'
      reject(err)
    }, timeoutMs)
  })

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId) clearTimeout(timerId)
  })
}

export async function generateWithModelFallback({
  apiKey,
  env = {},
  contents,
  systemInstruction,
  generationConfig = {},
  timeoutMs = 22000,
  routeName = 'bento',
}) {
  if (!apiKey) {
    throw new Error('Chave GEMINI_API_KEY não configurada no servidor.')
  }

  const genAI = new GoogleGenerativeAI(apiKey)
  const chain = buildModelChain(env)
  const now = Date.now()

  const activeCandidates = chain.filter((modelName) => {
    const until = modelCooldownUntil.get(modelName) || 0
    return until <= now
  })
  const queue = [...(activeCandidates.length > 0 ? activeCandidates : chain)]
  const attempted = new Set()

  const startedAt = Date.now()
  let lastError = null
  let lastNon404Error = null
  const attempts = []
  let ranDiscovery = false

  const enqueueIfNew = (modelName, front = false) => {
    if (!modelName || isDeprecatedModelName(modelName)) return
    if (attempted.has(modelName) || queue.includes(modelName)) return
    if (front) queue.unshift(modelName)
    else queue.push(modelName)
  }

  while (queue.length > 0 || !ranDiscovery) {
    if (queue.length === 0 && !ranDiscovery) {
      ranDiscovery = true
      const discovered = await discoverActiveModels(apiKey)
      discovered.forEach((m) => enqueueIfNew(m, false))
      if (queue.length === 0) break
    }

    const modelName = queue.shift()
    if (!modelName || attempted.has(modelName)) continue
    attempted.add(modelName)

    const attemptStart = Date.now()
    try {
      const modelOptions = {
        model: modelName,
        generationConfig,
      }
      if (systemInstruction) {
        modelOptions.systemInstruction = systemInstruction
      }

      const model = genAI.getGenerativeModel(modelOptions)
      const result = await withTimeout(model.generateContent(contents), timeoutMs, modelName)

      if (modelCooldownUntil.has(modelName)) {
        modelCooldownUntil.delete(modelName)
      }
      lastHealthyModel = {
        name: modelName,
        expiresAt: Date.now() + 10 * 60 * 1000,
      }

      const attemptMs = Date.now() - attemptStart
      const fallbackUsed = modelName !== chain[0]
      attempts.push({
        model: modelName,
        ok: true,
        ms: attemptMs,
      })

      console.info(
        `[${routeName}] Bento respondeu com sucesso usando "${modelName}" (${attemptMs}ms${fallbackUsed ? ', após fallback' : ''})`,
      )

      return {
        result,
        modelUsed: modelName,
        fallbackUsed,
        attempts,
        latencyMs: Date.now() - startedAt,
      }
    } catch (error) {
      lastError = error
      const is404 = Number(error?.status || error?.statusCode || 0) === 404
        || /\b404\b|not found|no longer available|unsupported/i.test(String(error?.message || ''))
      if (!is404) {
        lastNon404Error = error
      }
      const ms = Date.now() - attemptStart
      attempts.push({
        model: modelName,
        ok: false,
        ms,
        error: String(error?.message || error).slice(0, 140),
      })

      if (!shouldFallbackError(error)) {
        throw error
      }

      modelCooldownUntil.set(modelName, Date.now() + getCooldownMsForError(error))
      const hintedModel = extractRecommendedModel(error)
      if (hintedModel) {
        enqueueIfNew(hintedModel, true)
      }
      console.warn(`[${routeName}] Fallback de IA após falha em "${modelName}" (${ms}ms):`, error?.message || error)
    }
  }

  const diagnosticError = lastNon404Error || lastError
  console.error(`[${routeName}] Todos os modelos da cadeia falharam:`, attempts)

  const finalMessage = diagnosticError?.message
    ? `Todos os modelos do Bento falharam no momento (${diagnosticError.message}). Tente novamente em instantes.`
    : 'Não foi possível obter resposta dos modelos de IA no momento.'
  const wrapped = new Error(finalMessage)
  wrapped.cause = diagnosticError
  throw wrapped
}
