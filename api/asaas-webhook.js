import { createClient } from '@supabase/supabase-js'

const PLAN_VALUES = {
  essencial: 197.9,
  escala: 497.9,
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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const env = globalThis.process?.env || {}
  const webhookToken = env.ASAAS_WEBHOOK_TOKEN
  const supabaseUrl = env.VITE_SUPABASE_URL
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY

  if (!webhookToken || !supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ error: 'Configuração de webhook Asaas incompleta.' })
  }

  const receivedToken = req.headers['asaas-access-token']
  if (!receivedToken || receivedToken !== webhookToken) {
    return res.status(401).json({ error: 'Token de webhook inválido.' })
  }

  const event = req.body?.event
  const payment = req.body?.payment || null
  const subscription = req.body?.subscription || null

  if (!event) {
    return res.status(400).json({ error: 'Evento Asaas ausente.' })
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const subscriptionId = payment?.subscription || subscription?.id || null
    const customerId = payment?.customer || subscription?.customer || null
    const refData = parseExternalReference(payment?.externalReference || subscription?.externalReference)

    let assinatura = null
    if (subscriptionId) {
      const { data, error } = await supabaseAdmin
        .from('assinaturas_loja')
        .select('*')
        .eq('asaas_subscription_id', subscriptionId)
        .maybeSingle()
      if (error) throw error
      assinatura = data
    }

    if (!assinatura && refData.loja_id) {
      const { data, error } = await supabaseAdmin
        .from('assinaturas_loja')
        .select('*')
        .eq('loja_id', refData.loja_id)
        .maybeSingle()
      if (error) throw error
      assinatura = data
    }

    if (!assinatura && customerId) {
      const { data, error } = await supabaseAdmin
        .from('assinaturas_loja')
        .select('*')
        .eq('asaas_customer_id', customerId)
        .order('atualizado_em', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      assinatura = data
    }

    if (!assinatura) {
      return res.status(200).json({ received: true, ignored: 'Assinatura não localizada' })
    }

    const now = new Date()
    const planoCodigo = refData.plano_codigo || assinatura.plano_codigo || 'essencial'
    const metodoPagamento = refData.metodo_pagamento
      || assinatura.metodo_pagamento
      || (payment?.billingType === 'CREDIT_CARD' ? 'CREDIT_CARD' : 'PIX_AUTOMATICO')

    if (payment?.id) {
      const paid = event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED'
      const { error: faturaError } = await supabaseAdmin.from('assinaturas_faturas').upsert({
        loja_id: assinatura.loja_id,
        asaas_payment_id: payment.id,
        asaas_subscription_id: subscriptionId || assinatura.asaas_subscription_id || null,
        plano_codigo: planoCodigo,
        metodo_pagamento: metodoPagamento,
        valor: Number(payment.value || PLAN_VALUES[planoCodigo] || assinatura.valor_mensal || 0),
        status: payment.status || event,
        vencimento: payment.dueDate || null,
        pago_em: paid ? toIsoOrNow(payment.paymentDate || payment.confirmedDate, now) : null,
        invoice_url: payment.invoiceUrl || payment.bankSlipUrl || null,
        payload_resumo: { event, billingType: payment.billingType || null },
        atualizado_em: now.toISOString(),
      }, { onConflict: 'asaas_payment_id' })
      if (faturaError) throw faturaError
    }

    let updatePayload = null
    if (event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED') {
      const cycleEnd = new Date(now.getTime() + 30 * 86400000)
      updatePayload = {
        status: 'ativa',
        plano_codigo: planoCodigo,
        metodo_pagamento: metodoPagamento,
        valor_mensal: PLAN_VALUES[planoCodigo] || assinatura.valor_mensal,
        asaas_subscription_id: subscriptionId || assinatura.asaas_subscription_id || null,
        asaas_customer_id: customerId || assinatura.asaas_customer_id || null,
        inadimplente_desde: null,
        ciclo_atual_inicio: now.toISOString(),
        ciclo_atual_fim: cycleEnd.toISOString(),
        excedente_estoque_desde: planoCodigo === 'escala' ? null : assinatura.excedente_estoque_desde,
        ultimo_evento_asaas: event,
        atualizado_em: now.toISOString(),
      }
    } else if (event === 'PAYMENT_OVERDUE') {
      updatePayload = {
        status: 'inadimplente',
        inadimplente_desde: assinatura.inadimplente_desde || now.toISOString(),
        ultimo_evento_asaas: event,
        atualizado_em: now.toISOString(),
      }
    } else if (
      event === 'SUBSCRIPTION_INACTIVATED'
      || event === 'SUBSCRIPTION_DELETED'
      || event === 'PAYMENT_REFUNDED'
    ) {
      updatePayload = {
        status: event === 'PAYMENT_REFUNDED' ? 'suspensa' : 'cancelada',
        ultimo_evento_asaas: event,
        atualizado_em: now.toISOString(),
      }
    } else {
      updatePayload = {
        ultimo_evento_asaas: event,
        atualizado_em: now.toISOString(),
      }
    }

    const { error: updateError } = await supabaseAdmin
      .from('assinaturas_loja')
      .update(updatePayload)
      .eq('loja_id', assinatura.loja_id)
    if (updateError) throw updateError

    return res.status(200).json({ received: true })
  } catch (error) {
    console.error('Erro no webhook Asaas:', error)
    return res.status(500).json({ error: 'Erro ao processar webhook Asaas.' })
  }
}
