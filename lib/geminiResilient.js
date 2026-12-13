import { GoogleGenerativeAI } from '@google/generative-ai'

export const DEFAULT_MODEL_CHAIN = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.5-pro',
]

// Cache por instância serverless para pular modelos temporariamente indisponíveis
const modelCooldownUntil = new Map()

function normalizeModelName(raw) {
  return String(raw || '').trim().replace(/^models\//i, '')
}

export function isDeprecatedModelName(name) {
  const clean = normalizeModelName(name).toLowerCase()
  if (!clean) return false
  return /^gemini-(1\.0|1\.5)\b/.test(clean) || /^gemini-pro(-vision)?$/.test(clean)
}

function parseModelList(raw) {
  if (!raw || typeof raw !== 'string') return []
  return raw
    .split(/[\s,;]+/)
    .map((item) => normalizeModelName(item))
    .filter((item) => item && !isDeprecatedModelName(item))
}

export function buildModelChain(env = {}) {
  const rawPrimary = typeof env?.GEMINI_MODEL === 'string' ? normalizeModelName(env.GEMINI_MODEL) : ''
  const configuredPrimary = rawPrimary && !isDeprecatedModelName(rawPrimary) ? rawPrimary : ''
  const configuredFallbacks = parseModelList(env?.GEMINI_FALLBACK_MODELS)

  const seen = new Set()
  const ordered = []
  for (const name of [configuredPrimary, ...configuredFallbacks, ...DEFAULT_MODEL_CHAIN]) {
    if (!name || isDeprecatedModelName(name) || seen.has(name)) continue
    seen.add(name)
    ordered.push(name)
  }
  return ordered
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
    /not found|is not found|unsupported|deprecated|decommissioned|unknown model|404/i.test(msg)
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
  if (status === 404 || /not found|unsupported|deprecated|decommissioned/i.test(msg)) {
    return 5 * 60 * 1000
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
  // Se todos estiverem em cooldown, tenta toda a cadeia para nunca travar a loja
  const candidatesToTry = activeCandidates.length > 0 ? activeCandidates : chain

  const startedAt = Date.now()
  let lastError = null
  let lastNon404Error = null
  const attempts = []

  for (let i = 0; i < candidatesToTry.length; i += 1) {
    const modelName = candidatesToTry[i]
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
        || /\b404\b|not found|unsupported/i.test(String(error?.message || ''))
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
