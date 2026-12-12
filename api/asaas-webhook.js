import { createClient } from '@supabase/supabase-js'

function parseExternalReference(ref) {
  if (!ref || typeof ref !== 'string') return {}
  try {
    const parsed = JSON.parse(ref)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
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
    const refData = parseExternalReference(payment?.externalReference || subscription?.externalReference)

    let assinatura = null
    if (subscriptionId) {
      const { data } = await supabaseAdmin
        .from('assinaturas_loja')
        .select('*')
        .eq('asaas_subscription_id', subscriptionId)
        .maybeSingle()
      assinatura = data
    }

    if (!assinatura && refData.loja_id) {
      const { data } = await supabaseAdmin
        .from('assinaturas_loja')
        .select('*')
        .eq('loja_id', refData.loja_id)
        .maybeSingle()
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
      await supabaseAdmin.from('assinaturas_faturas').upsert({
        loja_id: assinatura.loja_id,
        asaas_payment_id: payment.id,
        asaas_subscription_id: subscriptionId,
        plano_codigo: planoCodigo,
        metodo_pagamento: metodoPagamento,
        valor: Number(payment.value || assinatura.valor_mensal || 0),
        status: payment.status || event,
        vencimento: payment.dueDate || null,
        pago_em: paid ? (payment.paymentDate || now.toISOString()) : null,
        invoice_url: payment.invoiceUrl || null,
        payload_resumo: { event, billingType: payment.billingType || null },
        atualizado_em: now.toISOString(),
      }, { onConflict: 'asaas_payment_id' })
    }

    if (event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED') {
      const cycleEnd = new Date(now.getTime() + 30 * 86400000)
      await supabaseAdmin
        .from('assinaturas_loja')
        .update({
          status: 'ativa',
          plano_codigo: planoCodigo,
          metodo_pagamento: metodoPagamento,
          inadimplente_desde: null,
          ciclo_atual_inicio: now.toISOString(),
          ciclo_atual_fim: cycleEnd.toISOString(),
          excedente_estoque_desde: planoCodigo === 'escala' ? null : assinatura.excedente_estoque_desde,
          ultimo_evento_asaas: event,
          atualizado_em: now.toISOString(),
        })
        .eq('loja_id', assinatura.loja_id)
    } else if (event === 'PAYMENT_OVERDUE') {
      await supabaseAdmin
        .from('assinaturas_loja')
        .update({
          status: 'inadimplente',
          inadimplente_desde: assinatura.inadimplente_desde || now.toISOString(),
          ultimo_evento_asaas: event,
          atualizado_em: now.toISOString(),
        })
        .eq('loja_id', assinatura.loja_id)
    } else if (
      event === 'SUBSCRIPTION_INACTIVATED'
      || event === 'SUBSCRIPTION_DELETED'
      || event === 'PAYMENT_REFUNDED'
    ) {
      await supabaseAdmin
        .from('assinaturas_loja')
        .update({
          status: event === 'PAYMENT_REFUNDED' ? 'suspensa' : 'cancelada',
          ultimo_evento_asaas: event,
          atualizado_em: now.toISOString(),
        })
        .eq('loja_id', assinatura.loja_id)
    } else {
      await supabaseAdmin
        .from('assinaturas_loja')
        .update({
          ultimo_evento_asaas: event,
          atualizado_em: now.toISOString(),
        })
        .eq('loja_id', assinatura.loja_id)
    }

    return res.status(200).json({ received: true })
  } catch (error) {
    console.error('Erro no webhook Asaas:', error)
    return res.status(500).json({ error: 'Erro ao processar webhook Asaas.' })
  }
}
