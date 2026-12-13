import { createClient } from '@supabase/supabase-js'
import { sendModularNotification } from '../lib/onesignalServer.js'

const PLAN_CATALOG = {
  essencial: { codigo: 'essencial', nome: 'Plano Essencial', valor: 197.9 },
  escala: { codigo: 'escala', nome: 'Plano Escala', valor: 497.9 },
}

const ALLOWED_METHODS = new Set(['PIX_AUTOMATICO', 'CREDIT_CARD'])
const PAID_STATUSES = new Set(['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'])
const PENDING_STATUSES = new Set(['PENDING', 'AWAITING_RISK_ANALYSIS'])
const inFlightLojas = new Set()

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

function isValidCpf(digits) {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false
  let sum = 0
  for (let i = 0; i < 9; i += 1) {
    sum += Number(digits[i]) * (10 - i)
  }
  let check1 = (sum * 10) % 11
  if (check1 === 10) check1 = 0
  if (check1 !== Number(digits[9])) return false

  sum = 0
  for (let i = 0; i < 10; i += 1) {
    sum += Number(digits[i]) * (11 - i)
  }
  let check2 = (sum * 10) % 11
  if (check2 === 10) check2 = 0
  return check2 === Number(digits[10])
}

function isValidCnpj(digits) {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false
  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]

  let sum = 0
  for (let i = 0; i < 12; i += 1) {
    sum += Number(digits[i]) * weights1[i]
  }
  let rem = sum % 11
  const check1 = rem < 2 ? 0 : 11 - rem
  if (check1 !== Number(digits[12])) return false

  sum = 0
  for (let i = 0; i < 13; i += 1) {
    sum += Number(digits[i]) * weights2[i]
  }
  rem = sum % 11
  const check2 = rem < 2 ? 0 : 11 - rem
  return check2 === Number(digits[13])
}

function isValidCpfCnpj(raw) {
  const digits = cleanDigits(raw)
  if (digits.length === 11) return isValidCpf(digits)
  if (digits.length === 14) return isValidCnpj(digits)
  return false
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())
}

function parseExternalReference(ref) {
  if (!ref || typeof ref !== 'string') return {}
  const trimmed = ref.trim()
  if (trimmed.includes('|')) {
    const [lojaIdRaw, planoRaw, metodoRaw] = trimmed.split('|').map((item) => item.trim())
    return {
      loja_id: lojaIdRaw || null,
      plano_codigo: planoRaw === 'essencial' || planoRaw === 'escala' ? planoRaw : null,
      metodo_pagamento: metodoRaw === 'PIX_AUTOMATICO' || metodoRaw === 'CREDIT_CARD' ? metodoRaw : null,
    }
  }
  try {
    const parsed = JSON.parse(trimmed)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function toIsoOrNow(dateValue, fallbackDate = new Date()) {
  if (!dateValue) return fallbackDate.toISOString()
  const parsed = new Date(dateValue)
  return Number.isNaN(parsed.getTime()) ? fallbackDate.toISOString() : parsed.toISOString()
}

function isWithinCurrentCycle(payment, now = new Date()) {
  const dateCandidate = payment?.paymentDate || payment?.confirmedDate || payment?.dueDate || payment?.dateCreated
  if (!dateCandidate) return true
  const parsed = new Date(dateCandidate)
  if (Number.isNaN(parsed.getTime())) return true
  const diffDays = (now.getTime() - parsed.getTime()) / 86400000
  return diffDays <= 35
}

function hasExtendedSchemaColumns(row) {
  return Boolean(row && Object.prototype.hasOwnProperty.call(row, 'asaas_pending_subscription_id'))
}

function getTodayIsoBr() {
  const now = new Date()
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return formatter.format(now)
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function ensureAssinaturaRow(supabaseUser) {
  try {
    await supabaseUser.rpc('obter_status_assinatura_loja')
  } catch {
    // Ignora falha silenciosamente para permitir fallback seguro
  }
}

async function cancelSubscriptionAndPendingInvoices({
  baseUrl,
  apiKey,
  supabaseAdmin,
  lojaId,
  subscriptionId,
}) {
  if (!subscriptionId) return
  await asaasRequest({
    baseUrl,
    apiKey,
    path: `/subscriptions/${subscriptionId}`,
    method: 'DELETE',
  }).catch(() => null)

  await supabaseAdmin
    .from('assinaturas_faturas')
    .update({
      status: 'CANCELLED',
      atualizado_em: new Date().toISOString(),
    })
    .eq('loja_id', lojaId)
    .eq('asaas_subscription_id', subscriptionId)
    .eq('status', 'PENDING')
}

async function fetchSubscriptionPayments({
  baseUrl,
  apiKey,
  subscriptionId,
  waitForCardConfirmation = false,
}) {
  if (!subscriptionId) return []
  const path = `/subscriptions/${subscriptionId}/payments?limit=10`
  let list = await asaasRequest({ baseUrl, apiKey, path })
    .then((res) => (Array.isArray(res?.data) ? res.data : []))
    .catch(() => [])

  if (list.length === 0) {
    await delay(700)
    list = await asaasRequest({ baseUrl, apiKey, path })
      .then((res) => (Array.isArray(res?.data) ? res.data : []))
      .catch(() => [])
  }

  if (waitForCardConfirmation && list.length > 0 && !list.some((item) => PAID_STATUSES.has(item.status))) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await delay(1000)
      const nextList = await asaasRequest({ baseUrl, apiKey, path })
        .then((res) => (Array.isArray(res?.data) ? res.data : []))
        .catch(() => [])
      if (nextList.length > 0) {
        list = nextList
        if (list.some((item) => PAID_STATUSES.has(item.status))) break
      }
    }
  }

  return list
}

function pickRelevantPayment(payments) {
  if (!Array.isArray(payments) || payments.length === 0) return null
  return (
    payments.find((item) => PAID_STATUSES.has(item.status))
    || payments.find((item) => PENDING_STATUSES.has(item.status))
    || payments[0]
    || null
  )
}

async function fetchPixQrCode({ baseUrl, apiKey, paymentId }) {
  if (!paymentId) return null
  const path = `/payments/${paymentId}/pixQrCode`
  const waits = [0, 600, 1000]
  for (const waitMs of waits) {
    if (waitMs > 0) await delay(waitMs)
    const data = await asaasRequest({ baseUrl, apiKey, path }).catch(() => null)
    if (data?.encodedImage || data?.payload) {
      return {
        pix_qr_code_base64: data.encodedImage || null,
        pix_copia_cola: data.payload || null,
        pix_expiracao: data.expirationDate || null,
      }
    }
  }
  return null
}

async function activatePaidSubscription({
  supabaseAdmin,
  baseUrl,
  apiKey,
  assinaturaAtual,
  lojaId,
  paidPayment,
  subscriptionIdFallback,
  planoFallback,
  metodoFallback,
  eventTag,
}) {
  const now = new Date()
  const hasExtended = hasExtendedSchemaColumns(assinaturaAtual)
  const paidSubId = paidPayment?.subscription || subscriptionIdFallback || assinaturaAtual?.asaas_subscription_id || null
  const refData = parseExternalReference(paidPayment?.externalReference)

  const valorPago = Number(paidPayment?.value || 0)
  const planoCodigo = refData.plano_codigo
    || planoFallback
    || (valorPago >= 400 ? 'escala' : null)
    || assinaturaAtual?.plano_codigo
    || 'essencial'

  const metodoPagamento = refData.metodo_pagamento
    || metodoFallback
    || (paidPayment?.billingType === 'CREDIT_CARD'
      ? 'CREDIT_CARD'
      : paidPayment?.billingType === 'PIX'
        ? 'PIX_AUTOMATICO'
        : null)
    || assinaturaAtual?.metodo_pagamento
    || 'PIX_AUTOMATICO'

  if (assinaturaAtual?.asaas_subscription_id && paidSubId && assinaturaAtual.asaas_subscription_id !== paidSubId) {
    await cancelSubscriptionAndPendingInvoices({
      baseUrl,
      apiKey,
      supabaseAdmin,
      lojaId,
      subscriptionId: assinaturaAtual.asaas_subscription_id,
    })
  }

  const paidAtIso = toIsoOrNow(paidPayment?.paymentDate || paidPayment?.confirmedDate, now)
  const cycleEnd = new Date(new Date(paidAtIso).getTime() + 30 * 86400000)
  const checkoutUrl = paidPayment?.invoiceUrl || paidPayment?.bankSlipUrl || null

  const updatePatch = {
    loja_id: lojaId,
    plano_codigo: planoCodigo,
    status: 'ativa',
    metodo_pagamento: metodoPagamento,
    valor_mensal: PLAN_CATALOG[planoCodigo]?.valor || valorPago || assinaturaAtual?.valor_mensal || null,
    asaas_customer_id: paidPayment?.customer || assinaturaAtual?.asaas_customer_id || null,
    asaas_subscription_id: paidSubId,
    asaas_checkout_url: null,
    inadimplente_desde: null,
    ciclo_atual_inicio: paidAtIso,
    ciclo_atual_fim: cycleEnd.toISOString(),
    excedente_estoque_desde: planoCodigo === 'escala' ? null : assinaturaAtual?.excedente_estoque_desde || null,
    ultimo_evento_asaas: eventTag,
    atualizado_em: now.toISOString(),
    ...(hasExtended
      ? {
        asaas_pending_subscription_id: null,
        asaas_pending_plano_codigo: null,
        asaas_pending_metodo_pagamento: null,
        asaas_pending_payment_id: null,
      }
      : {}),
  }

  const { data: updatedAssinatura, error: upsertAssinaturaError } = await supabaseAdmin
    .from('assinaturas_loja')
    .upsert(updatePatch, { onConflict: 'loja_id' })
    .select('*')
    .single()
  if (upsertAssinaturaError) throw upsertAssinaturaError

  if (paidPayment?.id) {
    const { error: upsertFaturaError } = await supabaseAdmin.from('assinaturas_faturas').upsert({
      loja_id: lojaId,
      asaas_payment_id: paidPayment.id,
      asaas_subscription_id: paidSubId,
      plano_codigo: planoCodigo,
      metodo_pagamento: metodoPagamento,
      valor: Number(paidPayment.value || PLAN_CATALOG[planoCodigo]?.valor || 0),
      status: paidPayment.status,
      vencimento: paidPayment.dueDate || null,
      pago_em: paidAtIso,
      invoice_url: checkoutUrl,
      payload_resumo: {
        source: eventTag,
        billingType: paidPayment.billingType || null,
      },
      atualizado_em: now.toISOString(),
    }, { onConflict: 'asaas_payment_id' })
    if (upsertFaturaError) throw upsertFaturaError
  }

  return updatedAssinatura
}

async function sincronizarAssinaturaComAsaas({
  supabaseAdmin,
  baseUrl,
  apiKey,
  assinaturaAtual,
  lojaId,
  profileEmail,
}) {
  if (!assinaturaAtual) {
    return { sincronizado: false, ativado: false, assinatura: null, pix_pendente: null }
  }

  const now = new Date()
  const hasExtended = hasExtendedSchemaColumns(assinaturaAtual)
  let paidPayment = null
  let paidFromSubId = null
  let planoFallback = null
  let metodoFallback = null

  // 1. Verifica assinatura pendente (ex: upsell Essencial -> Escala aguardando pagamento)
  if (hasExtended && assinaturaAtual.asaas_pending_subscription_id) {
    const pendingPayments = await fetchSubscriptionPayments({
      baseUrl,
      apiKey,
      subscriptionId: assinaturaAtual.asaas_pending_subscription_id,
    })
    const paid = pendingPayments.find((item) => PAID_STATUSES.has(item.status) && isWithinCurrentCycle(item, now))
    if (paid) {
      paidPayment = paid
      paidFromSubId = assinaturaAtual.asaas_pending_subscription_id
      planoFallback = assinaturaAtual.asaas_pending_plano_codigo || 'escala'
      metodoFallback = assinaturaAtual.asaas_pending_metodo_pagamento || null
    }
  }

  // 2. Verifica assinatura principal caso não esteja ativa ou ainda sem ciclo definido
  if (!paidPayment && assinaturaAtual.asaas_subscription_id && (assinaturaAtual.status !== 'ativa' || !assinaturaAtual.ciclo_atual_fim)) {
    const mainPayments = await fetchSubscriptionPayments({
      baseUrl,
      apiKey,
      subscriptionId: assinaturaAtual.asaas_subscription_id,
    })
    const paid = mainPayments.find((item) => PAID_STATUSES.has(item.status) && isWithinCurrentCycle(item, now))
    if (paid) {
      paidPayment = paid
      paidFromSubId = assinaturaAtual.asaas_subscription_id
      planoFallback = assinaturaAtual.plano_codigo || null
      metodoFallback = assinaturaAtual.metodo_pagamento || null
    }
  }

  // 3. Fallback de recuperação pelo cliente no Asaas (resgata pagamentos perdidos por race condition)
  if (!paidPayment && assinaturaAtual.status !== 'ativa') {
    let recoveryCustomerId = assinaturaAtual.asaas_customer_id || null

    if (!recoveryCustomerId && lojaId) {
      const byRef = await asaasRequest({
        baseUrl,
        apiKey,
        path: `/customers?externalReference=${encodeURIComponent(String(lojaId))}&limit=5`,
      }).catch(() => ({ data: [] }))
      const foundByRef = Array.isArray(byRef?.data) ? byRef.data.find((item) => !item.deleted) : null
      if (foundByRef?.id) recoveryCustomerId = foundByRef.id
    }

    if (!recoveryCustomerId && profileEmail) {
      const byEmail = await asaasRequest({
        baseUrl,
        apiKey,
        path: `/customers?email=${encodeURIComponent(String(profileEmail).trim())}&limit=5`,
      }).catch(() => ({ data: [] }))
      const foundByEmail = Array.isArray(byEmail?.data) ? byEmail.data.find((item) => !item.deleted) : null
      if (foundByEmail?.id) recoveryCustomerId = foundByEmail.id
    }

    if (recoveryCustomerId) {
      const customerPaymentsRes = await asaasRequest({
        baseUrl,
        apiKey,
        path: `/payments?customer=${recoveryCustomerId}&limit=20`,
      }).catch(() => ({ data: [] }))

      const candidates = (Array.isArray(customerPaymentsRes?.data) ? customerPaymentsRes.data : [])
        .filter((item) => PAID_STATUSES.has(item.status) && Boolean(item.subscription) && isWithinCurrentCycle(item, now))
        .sort((a, b) => {
          const dateA = new Date(a.paymentDate || a.confirmedDate || a.dateCreated || 0).getTime()
          const dateB = new Date(b.paymentDate || b.confirmedDate || b.dateCreated || 0).getTime()
          return dateB - dateA
        })

      if (candidates.length > 0) {
        paidPayment = candidates[0]
        paidFromSubId = paidPayment.subscription
      }
    }
  }

  if (paidPayment) {
    const updatedAssinatura = await activatePaidSubscription({
      supabaseAdmin,
      baseUrl,
      apiKey,
      assinaturaAtual,
      lojaId,
      paidPayment,
      subscriptionIdFallback: paidFromSubId,
      planoFallback,
      metodoFallback,
      eventTag: 'ACTIVE_SYNC_CONFIRMED',
    })
    return {
      sincronizado: true,
      ativado: true,
      assinatura: updatedAssinatura,
      pix_pendente: null,
    }
  }

  // 4. Se não confirmou ainda, devolve QR Code Pix pendente para continuar exibindo na tela
  let pixPendente = null
  const pendingSubId = hasExtended && assinaturaAtual.asaas_pending_subscription_id
    ? assinaturaAtual.asaas_pending_subscription_id
    : (assinaturaAtual.status !== 'ativa' ? assinaturaAtual.asaas_subscription_id : null)

  const pendingMetodo = hasExtended && assinaturaAtual.asaas_pending_subscription_id
    ? assinaturaAtual.asaas_pending_metodo_pagamento
    : assinaturaAtual.metodo_pagamento

  if (pendingSubId && pendingMetodo === 'PIX_AUTOMATICO') {
    const pendingList = await fetchSubscriptionPayments({
      baseUrl,
      apiKey,
      subscriptionId: pendingSubId,
    })
    const pendingPixPayment = pendingList.find(
      (item) => PENDING_STATUSES.has(item.status) && item.billingType === 'PIX',
    )
    if (pendingPixPayment?.id) {
      const qrData = await fetchPixQrCode({
        baseUrl,
        apiKey,
        paymentId: pendingPixPayment.id,
      })
      if (qrData) {
        pixPendente = {
          payment_id: pendingPixPayment.id,
          subscription_id: pendingSubId,
          plano_codigo:
            (hasExtended && assinaturaAtual.asaas_pending_plano_codigo)
            || assinaturaAtual.plano_codigo
            || 'essencial',
          checkout_url: pendingPixPayment.invoiceUrl || pendingPixPayment.bankSlipUrl || assinaturaAtual.asaas_checkout_url || null,
          ...qrData,
        }
      }
    }
  }

  return {
    sincronizado: true,
    ativado: false,
    assinatura: assinaturaAtual,
    pix_pendente: pixPendente,
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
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
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY
  const asaasApiKey = env.ASAAS_API_KEY
  const ambiente = String(env.ASAAS_ENVIRONMENT || 'production').toLowerCase() === 'sandbox'
    ? 'sandbox'
    : 'production'

  if (!supabaseUrl || !supabaseAnonKey) {
    return res.status(500).json({ error: 'Configuração do Supabase incompleta no servidor.' })
  }

  const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const { data: authData, error: authError } = await supabaseUser.auth.getUser(token)
    if (authError || !authData?.user) {
      return res.status(401).json({ error: 'Sessão inválida ou expirada.' })
    }

    const { data: profile, error: profileError } = await supabaseUser
      .from('usuarios')
      .select('id, loja_id, nome, email, role, ativo, lojas(nome)')
      .eq('id', authData.user.id)
      .maybeSingle()

    if (profileError) throw profileError
    if (!profile?.ativo || profile.role !== 'dono') {
      return res.status(403).json({
        error: 'A gestão de Planos e Assinaturas é exclusiva do proprietário da loja.',
      })
    }

    const supabaseAdmin = serviceRoleKey
      ? createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      : null

    const shouldRunAsaas = Boolean(asaasApiKey && supabaseAdmin)
    const baseUrl = getAsaasBaseUrl(env)

    if (req.method === 'GET') {
      let syncInfo = { sincronizado: false, ativado: false, pix_pendente: null }

      if (shouldRunAsaas && req.query?.sync !== '0') {
        await ensureAssinaturaRow(supabaseUser)
        const { data: assinaturaAtual } = await supabaseAdmin
          .from('assinaturas_loja')
          .select('*')
          .eq('loja_id', profile.loja_id)
          .maybeSingle()

        if (assinaturaAtual) {
          try {
            syncInfo = await sincronizarAssinaturaComAsaas({
              supabaseAdmin,
              baseUrl,
              apiKey: asaasApiKey,
              assinaturaAtual,
              lojaId: profile.loja_id,
              profileEmail: profile.email,
            })
          } catch {
            syncInfo = { sincronizado: false, ativado: false, pix_pendente: null }
          }
        }
      }

      const [statusRes, faturasRes] = await Promise.all([
        supabaseUser.rpc('obter_status_assinatura_loja'),
        supabaseUser
          .from('assinaturas_faturas')
          .select('*')
          .eq('loja_id', profile.loja_id)
          .order('criado_em', { ascending: false })
          .limit(24),
      ])

      if (statusRes.error && statusRes.error.code !== '42883') throw statusRes.error
      if (faturasRes.error && faturasRes.error.code !== '42P01') throw faturasRes.error

      return res.status(200).json({
        status: statusRes.data || null,
        faturas: faturasRes.data || [],
        asaas_configurado: shouldRunAsaas,
        ambiente,
        sincronizado: syncInfo.sincronizado,
        ativado: syncInfo.ativado,
        pix_pendente: syncInfo.pix_pendente,
      })
    }

    // POST exige credenciais Asaas + Service Role Key
    if (!shouldRunAsaas) {
      return res.status(503).json({
        error:
          'Integração Asaas aguardando credenciais na Vercel (ASAAS_API_KEY e SUPABASE_SERVICE_ROLE_KEY). Consulte o checklist de configuração.',
      })
    }

    // Ação explícita de sincronização ativa ("Já paguei / Verificar pagamento" ou polling)
    if (req.body?.action === 'sync') {
      await ensureAssinaturaRow(supabaseUser)
      const { data: assinaturaAtual, error: fetchError } = await supabaseAdmin
        .from('assinaturas_loja')
        .select('*')
        .eq('loja_id', profile.loja_id)
        .maybeSingle()
      if (fetchError) throw fetchError

      const syncInfo = await sincronizarAssinaturaComAsaas({
        supabaseAdmin,
        baseUrl,
        apiKey: asaasApiKey,
        assinaturaAtual,
        lojaId: profile.loja_id,
        profileEmail: profile.email,
      })

      const [statusRes, faturasRes] = await Promise.all([
        supabaseUser.rpc('obter_status_assinatura_loja'),
        supabaseUser
          .from('assinaturas_faturas')
          .select('*')
          .eq('loja_id', profile.loja_id)
          .order('criado_em', { ascending: false })
          .limit(24),
      ])

      return res.status(200).json({
        success: true,
        sincronizado: syncInfo.sincronizado,
        ativado: syncInfo.ativado,
        pix_pendente: syncInfo.pix_pendente,
        status: statusRes.data || null,
        faturas: faturasRes.data || [],
      })
    }

    // POST: criar assinatura recorrente ou upsell no Asaas
    const planoCodigo = req.body?.plano_codigo
    const metodoPagamento = req.body?.metodo_pagamento
    const plano = PLAN_CATALOG[planoCodigo]

    if (!plano) {
      return res.status(400).json({ error: 'Plano selecionado inválido.' })
    }
    if (!ALLOWED_METHODS.has(metodoPagamento)) {
      return res.status(400).json({
        error: 'Somente cobranças recorrentes via Pix Automático ou Cartão de Crédito Mensal são aceitas.',
      })
    }

    const pagador = req.body?.pagador || {}
    const nomePagador = String(pagador.nome || profile.nome || '').trim()
    const cpfCnpj = cleanDigits(pagador.cpfCnpj)
    const emailPagador = String(pagador.email || profile.email || '').trim()
    const telefonePagador = cleanDigits(pagador.telefone)

    if (!nomePagador) {
      return res.status(400).json({
        error: 'Informe o nome completo ou razão social do responsável financeiro.',
      })
    }
    if (!isValidCpfCnpj(cpfCnpj)) {
      return res.status(400).json({
        error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para cadastro no Asaas.',
      })
    }
    if (!isValidEmail(emailPagador)) {
      return res.status(400).json({
        error: 'Informe um e-mail de faturamento válido.',
      })
    }

    let cardPayload = null
    if (metodoPagamento === 'CREDIT_CARD') {
      if (telefonePagador.length < 10 || telefonePagador.length > 11) {
        return res.status(400).json({
          error: 'Informe um WhatsApp/telefone com DDD (10 ou 11 dígitos) para pagamentos no cartão de crédito.',
        })
      }

      const cartao = req.body?.cartao || {}
      const number = cleanDigits(cartao.number)
      const expiryMonth = cleanDigits(cartao.expiryMonth).padStart(2, '0')
      const expiryMonthNum = Number(expiryMonth)
      const expiryYear = cleanDigits(cartao.expiryYear)
      const ccv = cleanDigits(cartao.ccv)
      const holderName = String(cartao.holderName || nomePagador).trim()
      const postalCode = cleanDigits(cartao.postalCode)
      const addressNumber = String(cartao.addressNumber || '').trim()

      if (
        number.length < 13
        || expiryMonth.length !== 2
        || expiryMonthNum < 1
        || expiryMonthNum > 12
        || (expiryYear.length !== 2 && expiryYear.length !== 4)
        || ccv.length < 3
        || postalCode.length !== 8
        || !addressNumber
      ) {
        return res.status(400).json({
          error: 'Preencha todos os dados do cartão de crédito (mês 01-12), CEP (8 dígitos) e número do endereço.',
        })
      }

      cardPayload = {
        creditCard: {
          holderName,
          number,
          expiryMonth,
          expiryYear: expiryYear.length === 2 ? `20${expiryYear}` : expiryYear,
          ccv,
        },
        creditCardHolderInfo: {
          name: holderName,
          email: emailPagador,
          cpfCnpj,
          postalCode,
          addressNumber,
          phone: telefonePagador || undefined,
          mobilePhone: telefonePagador || undefined,
        },
      }
    }

    // Trava de idempotência em memória + banco para impedir cliques duplos / requisições simultâneas
    if (inFlightLojas.has(profile.loja_id)) {
      return res.status(429).json({
        error: 'Já existe um processamento de pagamento em andamento. Aguarde alguns segundos.',
      })
    }
    inFlightLojas.add(profile.loja_id)

    let dbLockAcquired = false
    try {
      // Garante que a linha de assinaturas_loja exista
      await ensureAssinaturaRow(supabaseUser)

      const { data: initialRow, error: initialRowError } = await supabaseAdmin
        .from('assinaturas_loja')
        .select('*')
        .eq('loja_id', profile.loja_id)
        .maybeSingle()
      if (initialRowError) throw initialRowError

      const hasExtended = hasExtendedSchemaColumns(initialRow)
      if (hasExtended) {
        const nowIso = new Date().toISOString()
        const lockUntilIso = new Date(Date.now() + 25000).toISOString()
        const { data: lockedRow, error: lockError } = await supabaseAdmin
          .from('assinaturas_loja')
          .update({ processando_ate: lockUntilIso })
          .eq('loja_id', profile.loja_id)
          .or(`processando_ate.is.null,processando_ate.lt.${nowIso}`)
          .select('loja_id')
          .maybeSingle()
        if (lockError) throw lockError
        if (!lockedRow) {
          return res.status(429).json({
            error: 'Já existe uma operação de pagamento em andamento para esta loja. Aguarde alguns segundos.',
          })
        }
        dbLockAcquired = true
      }

      // 1. Sincronização prévia obrigatória antes de criar qualquer cobrança
      const syncPre = await sincronizarAssinaturaComAsaas({
        supabaseAdmin,
        baseUrl,
        apiKey: asaasApiKey,
        assinaturaAtual: initialRow,
        lojaId: profile.loja_id,
        profileEmail: profile.email,
      })

      const assinaturaAtual = syncPre.assinatura || initialRow

      // 2. Bloqueio rígido de assinatura duplicada no mesmo plano ou downgrade com ciclo ativo
      const isAtiva = assinaturaAtual?.status === 'ativa'
      if (isAtiva && assinaturaAtual?.plano_codigo === plano.codigo) {
        return res.status(409).json({
          error: `${plano.nome} já está ativo na sua loja. Não é possível assinar o mesmo plano novamente.`,
        })
      }
      if (isAtiva && assinaturaAtual?.plano_codigo === 'escala' && plano.codigo === 'essencial') {
        return res.status(400).json({
          error: 'Sua loja já possui o Plano Escala ativo. Apenas upgrade de plano está disponível.',
        })
      }

      const isUpsell = Boolean(isAtiva && assinaturaAtual?.plano_codigo === 'essencial' && plano.codigo === 'escala')

      // 3. Localiza ou cria cliente no Asaas (validando se customerId salvo existe no ambiente atual)
      let customerId = assinaturaAtual?.asaas_customer_id || null
      if (customerId) {
        const existingCustomer = await asaasRequest({
          baseUrl,
          apiKey: asaasApiKey,
          path: `/customers/${customerId}`,
        }).catch(() => null)
        if (!existingCustomer?.id || existingCustomer.deleted) {
          customerId = null
        }
      }

      if (!customerId) {
        const existingCustomers = await asaasRequest({
          baseUrl,
          apiKey: asaasApiKey,
          path: `/customers?cpfCnpj=${cpfCnpj}`,
        })
        if (Array.isArray(existingCustomers?.data) && existingCustomers.data.length > 0) {
          customerId = existingCustomers.data[0].id
        } else {
          const createdCustomer = await asaasRequest({
            baseUrl,
            apiKey: asaasApiKey,
            path: '/customers',
            method: 'POST',
            body: {
              name: nomePagador,
              cpfCnpj,
              email: emailPagador,
              mobilePhone: telefonePagador || undefined,
              externalReference: String(profile.loja_id).slice(0, 100),
            },
          })
          customerId = createdCustomer.id
        }
      }

      // 4. Limpa assinatura pendente anterior (evita assinaturas órfãs ao trocar de Pix <-> Cartão ou tentar upsell novamente)
      if (isUpsell) {
        if (hasExtended && assinaturaAtual?.asaas_pending_subscription_id) {
          await cancelSubscriptionAndPendingInvoices({
            baseUrl,
            apiKey: asaasApiKey,
            supabaseAdmin,
            lojaId: profile.loja_id,
            subscriptionId: assinaturaAtual.asaas_pending_subscription_id,
          })
        }
      } else {
        if (assinaturaAtual?.asaas_subscription_id) {
          await cancelSubscriptionAndPendingInvoices({
            baseUrl,
            apiKey: asaasApiKey,
            supabaseAdmin,
            lojaId: profile.loja_id,
            subscriptionId: assinaturaAtual.asaas_subscription_id,
          })
        }
        if (
          hasExtended
          && assinaturaAtual?.asaas_pending_subscription_id
          && assinaturaAtual.asaas_pending_subscription_id !== assinaturaAtual.asaas_subscription_id
        ) {
          await cancelSubscriptionAndPendingInvoices({
            baseUrl,
            apiKey: asaasApiKey,
            supabaseAdmin,
            lojaId: profile.loja_id,
            subscriptionId: assinaturaAtual.asaas_pending_subscription_id,
          })
        }
      }

      // 5. Cria a nova assinatura recorrente no Asaas
      const externalReference = `${profile.loja_id}|${plano.codigo}|${metodoPagamento}`.slice(0, 100)
      const remoteIp = req.headers['x-forwarded-for']
        ? String(req.headers['x-forwarded-for']).split(',')[0].trim()
        : req.headers['x-real-ip']
          ? String(req.headers['x-real-ip']).trim()
          : ''

      const subscriptionBody = {
        customer: customerId,
        billingType: metodoPagamento === 'CREDIT_CARD' ? 'CREDIT_CARD' : 'PIX',
        value: plano.valor,
        nextDueDate: getTodayIsoBr(),
        cycle: 'MONTHLY',
        description: `Volte!Sempre - ${plano.nome} (${profile.lojas?.nome || 'Loja'})`.slice(0, 255),
        externalReference,
        ...(cardPayload || {}),
        ...(remoteIp ? { remoteIp } : {}),
      }

      let subscription
      try {
        subscription = await asaasRequest({
          baseUrl,
          apiKey: asaasApiKey,
          path: '/subscriptions',
          method: 'POST',
          body: subscriptionBody,
        })
      } catch (subErr) {
        if (metodoPagamento === 'CREDIT_CARD') {
          try {
            await sendModularNotification({
              supabaseAdmin,
              env,
              lojaId: profile.loja_id,
              modulo: 'planos',
              onlyOwner: true,
              categoria: 'assinatura_alerta',
              tone: 'alerta',
              subtitulo: 'Falha no cartão de crédito',
              titulo: 'Não foi possível aprovar seu cartão',
              mensagem: 'Verifique os dados do cartão, troque por outro cartão ou escolha Pix Automático em Planos.',
              url: '/planos',
            })
          } catch (notifErr) {
            console.warn('Falha ao notificar recusa de cartão:', notifErr)
          }
        }
        throw subErr
      }

      // 6. Consulta a primeira cobrança gerada pela assinatura recorrente
      const paymentsList = await fetchSubscriptionPayments({
        baseUrl,
        apiKey: asaasApiKey,
        subscriptionId: subscription.id,
        waitForCardConfirmation: metodoPagamento === 'CREDIT_CARD',
      })
      const firstPayment = pickRelevantPayment(paymentsList)
      const checkoutUrl = firstPayment?.invoiceUrl || firstPayment?.bankSlipUrl || null
      const pagoNaHora = Boolean(firstPayment && PAID_STATUSES.has(firstPayment.status))

      let pixData = null
      if (pagoNaHora) {
        await activatePaidSubscription({
          supabaseAdmin,
          baseUrl,
          apiKey: asaasApiKey,
          assinaturaAtual,
          lojaId: profile.loja_id,
          paidPayment: firstPayment,
          subscriptionIdFallback: subscription.id,
          planoFallback: plano.codigo,
          metodoFallback: metodoPagamento,
          eventTag: 'CHECKOUT_CONFIRMED',
        })
        try {
          await sendModularNotification({
            supabaseAdmin,
            env,
            lojaId: profile.loja_id,
            modulo: 'planos',
            onlyOwner: true,
            categoria: 'venda',
            tone: 'venda',
            subtitulo: 'Assinatura ativa',
            titulo: 'Assinatura confirmada',
            mensagem: `Pagamento aprovado! O ${plano.nome} já está liberado na sua loja.`,
            url: '/planos',
          })
        } catch (notifErr) {
          console.warn('Falha ao notificar ativação instantânea:', notifErr)
        }
      } else {
        if (metodoPagamento === 'PIX_AUTOMATICO' && firstPayment?.id) {
          pixData = await fetchPixQrCode({
            baseUrl,
            apiKey: asaasApiKey,
            paymentId: firstPayment.id,
          })
        }

        const nowIso = new Date().toISOString()
        if (isUpsell && hasExtended) {
          // Mantém Plano Essencial ativo enquanto o upgrade para Escala aguarda pagamento
          const { error: upsertUpsellPendingError } = await supabaseAdmin
            .from('assinaturas_loja')
            .update({
              asaas_customer_id: customerId,
              asaas_pending_subscription_id: subscription.id,
              asaas_pending_plano_codigo: plano.codigo,
              asaas_pending_metodo_pagamento: metodoPagamento,
              asaas_pending_payment_id: firstPayment?.id || null,
              asaas_checkout_url: checkoutUrl,
              atualizado_em: nowIso,
            })
            .eq('loja_id', profile.loja_id)
          if (upsertUpsellPendingError) throw upsertUpsellPendingError
        } else {
          if (isUpsell && assinaturaAtual?.asaas_subscription_id) {
            await cancelSubscriptionAndPendingInvoices({
              baseUrl,
              apiKey: asaasApiKey,
              supabaseAdmin,
              lojaId: profile.loja_id,
              subscriptionId: assinaturaAtual.asaas_subscription_id,
            })
          }

          const { error: upsertAssinaturaError } = await supabaseAdmin
            .from('assinaturas_loja')
            .upsert({
              loja_id: profile.loja_id,
              plano_codigo: plano.codigo,
              metodo_pagamento: metodoPagamento,
              valor_mensal: plano.valor,
              asaas_customer_id: customerId,
              asaas_subscription_id: subscription.id,
              asaas_checkout_url: checkoutUrl,
              atualizado_em: nowIso,
              ...(hasExtended
                ? {
                  asaas_pending_subscription_id: null,
                  asaas_pending_plano_codigo: null,
                  asaas_pending_metodo_pagamento: null,
                  asaas_pending_payment_id: null,
                }
                : {}),
            }, { onConflict: 'loja_id' })
          if (upsertAssinaturaError) throw upsertAssinaturaError
        }

        if (firstPayment?.id) {
          const { error: upsertFaturaError } = await supabaseAdmin.from('assinaturas_faturas').upsert({
            loja_id: profile.loja_id,
            asaas_payment_id: firstPayment.id,
            asaas_subscription_id: subscription.id,
            plano_codigo: plano.codigo,
            metodo_pagamento: metodoPagamento,
            valor: Number(firstPayment.value || plano.valor),
            status: firstPayment.status,
            vencimento: firstPayment.dueDate || null,
            pago_em: null,
            invoice_url: checkoutUrl,
            atualizado_em: nowIso,
          }, { onConflict: 'asaas_payment_id' })
          if (upsertFaturaError) throw upsertFaturaError
        }
      }

      const [updatedStatus, updatedFaturas] = await Promise.all([
        supabaseUser.rpc('obter_status_assinatura_loja'),
        supabaseUser
          .from('assinaturas_faturas')
          .select('*')
          .eq('loja_id', profile.loja_id)
          .order('criado_em', { ascending: false })
          .limit(24),
      ])

      return res.status(200).json({
        success: true,
        subscription_id: subscription.id,
        payment_id: firstPayment?.id || null,
        checkout_url: checkoutUrl,
        status_pagamento: firstPayment?.status || 'PENDING',
        ativado: pagoNaHora,
        pix_qr_code_base64: pixData?.pix_qr_code_base64 || null,
        pix_copia_cola: pixData?.pix_copia_cola || null,
        pix_expiracao: pixData?.pix_expiracao || null,
        status: updatedStatus.data || null,
        faturas: updatedFaturas.data || [],
      })
    } finally {
      inFlightLojas.delete(profile.loja_id)
      if (dbLockAcquired) {
        try {
          await supabaseAdmin
            .from('assinaturas_loja')
            .update({ processando_ate: null })
            .eq('loja_id', profile.loja_id)
        } catch {
          // Ignora falha ao liberar lock
        }
      }
    }
  } catch (error) {
    console.error('Erro na assinatura Asaas:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível processar a assinatura recorrente.',
    })
  }
}
