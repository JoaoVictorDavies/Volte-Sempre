import { createClient } from '@supabase/supabase-js'
import { sendModularNotification } from '../lib/onesignalServer.js'

const PLAN_VALUES = {
  essencial: 197.9,
  escala: 497.9,
}

const PAID_EVENTS = new Set(['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED'])
const DESTRUCTIVE_EVENTS = new Set([
  'SUBSCRIPTION_DELETED',
  'SUBSCRIPTION_INACTIVATED',
  'PAYMENT_OVERDUE',
  'PAYMENT_REFUNDED',
  'PAYMENT_DELETED',
])

function getAsaasBaseUrl(env) {
  if (env.ASAAS_API_URL) return String(env.ASAAS_API_URL).replace(/\/+$/, '')
  return String(env.ASAAS_ENVIRONMENT || 'production').toLowerCase() === 'sandbox'
    ? 'https://api-sandbox.asaas.com/v3'
    : 'https://api.asaas.com/v3'
}

async function cancelAsaasSubscription({ env, subscriptionId }) {
  const apiKey = env.ASAAS_API_KEY
  if (!apiKey || !subscriptionId) return
  const baseUrl = getAsaasBaseUrl(env)
  await fetch(`${baseUrl}/subscriptions/${subscriptionId}`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      access_token: apiKey,
    },
  }).catch(() => null)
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
  const webhookToken = String(env.ASAAS_WEBHOOK_TOKEN || '').trim()
  const supabaseUrl = env.VITE_SUPABASE_URL
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY

  if (!webhookToken || !supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ error: 'Configuração de webhook Asaas incompleta.' })
  }

  const receivedToken = String(req.headers['asaas-access-token'] || '').trim()
  if (!receivedToken || receivedToken !== webhookToken) {
    return res.status(401).json({ error: 'Token de webhook inválido.' })
  }

  const event = req.body?.event
  const payment = req.body?.payment || null
  const subscription = req.body?.subscription || null
  const account = req.body?.account || null

  if (!event) {
    return res.status(400).json({ error: 'Evento Asaas ausente.' })
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    // 0A. Atualização de aprovação de subconta Asaas do Site Próprio
    if (String(event).startsWith('ACCOUNT_STATUS_') && account?.id) {
      const novoStatus = String(event).includes('APPROVED')
        ? 'aprovada'
        : String(event).includes('REJECTED')
          ? 'rejeitada'
          : 'em_analise'

      await supabaseAdmin
        .from('site_asaas_contas')
        .update({
          status_aprovacao: novoStatus,
          detalhes_status: account,
          atualizado_em: new Date().toISOString(),
        })
        .eq('asaas_account_id', account.id)

      return res.status(200).json({ received: true, site_subconta_status: novoStatus })
    }

    // 0B. Pagamentos de pedidos do Site Próprio (SITE|<pedidoId>|<lojaId> ou asaas_payment_id)
    const extRef = String(payment?.externalReference || '').trim()
    let sitePedido = null
    if (extRef.startsWith('SITE|')) {
      const pedidoIdFromRef = extRef.split('|')[1]?.trim()
      if (pedidoIdFromRef) {
        const { data } = await supabaseAdmin
          .from('site_pedidos')
          .select('*')
          .eq('id', pedidoIdFromRef)
          .maybeSingle()
        sitePedido = data || null
      }
    }
    if (!sitePedido && payment?.id) {
      const { data } = await supabaseAdmin
        .from('site_pedidos')
        .select('*')
        .eq('asaas_payment_id', payment.id)
        .maybeSingle()
      sitePedido = data || null
    }

    if (sitePedido) {
      if (PAID_EVENTS.has(event)) {
        const { data: confirmData, error: errConf } = await supabaseAdmin.rpc('confirmar_pedido_site_venda', {
          p_pedido_id: sitePedido.id,
        })
        if (errConf) throw errConf

        if (!confirmData?.already_confirmed) {
          try {
            await sendModularNotification({
              supabaseAdmin,
              env,
              lojaId: sitePedido.loja_id,
              modulo: 'site_proprio',
              onlyOwner: false,
              categoria: 'venda',
              tone: 'venda',
              subtitulo: 'Venda confirmada no site',
              titulo: `Pedido ${sitePedido.codigo_pedido} pago!`,
              mensagem: `${sitePedido.cliente_nome} — R$ ${Number(sitePedido.total || 0).toFixed(2).replace('.', ',')}.`,
              url: '/meu-site?aba=pedidos',
            })
          } catch {
            // notificação não bloqueante
          }
        }
        return res.status(200).json({ received: true, site_pedido_confirmado: sitePedido.id })
      }

      if (
        event === 'PAYMENT_OVERDUE'
        || event === 'PAYMENT_DELETED'
        || event === 'PAYMENT_REFUNDED'
      ) {
        const { error: errLib } = await supabaseAdmin.rpc('liberar_estoque_pedido_site', {
          p_pedido_id: sitePedido.id,
          p_novo_status_pagamento: event === 'PAYMENT_REFUNDED' ? 'estornado' : 'cancelado',
          p_novo_status_pedido: 'cancelado',
        })
        if (errLib) throw errLib
        return res.status(200).json({ received: true, site_pedido_liberado: sitePedido.id })
      }

      return res.status(200).json({ received: true, site_pedido_evento_ignorado: event })
    }

    // 0C. Pagamentos de Cobrança por Link (PDV e Fiado: LINK|<linkId>|<lojaId> ou asaas_payment_id)
    let linkRow = null
    if (extRef.startsWith('LINK|')) {
      const linkIdFromRef = extRef.split('|')[1]?.trim()
      if (linkIdFromRef) {
        const { data } = await supabaseAdmin
          .from('cobrancas_link')
          .select('*')
          .eq('id', linkIdFromRef)
          .maybeSingle()
        linkRow = data || null
      }
    }
    if (!linkRow && payment?.id) {
      const { data } = await supabaseAdmin
        .from('cobrancas_link')
        .select('*')
        .eq('asaas_payment_id', payment.id)
        .maybeSingle()
      linkRow = data || null
    }

    if (linkRow) {
      if (PAID_EVENTS.has(event)) {
        const { data: confirmData, error: errConf } = await supabaseAdmin.rpc('confirmar_cobranca_link_pagamento', {
          p_link_id: linkRow.id,
          p_metodo: payment?.billingType || linkRow.metodo_pagamento || null,
          p_valor_pago: Number(payment?.value || 0) || null,
        })
        if (errConf) throw errConf

        if (!confirmData?.already_confirmed) {
          try {
            const valorBaseStr = Number(linkRow.valor_base || 0).toFixed(2).replace('.', ',')
            if (linkRow.origem === 'pdv') {
              await sendModularNotification({
                supabaseAdmin,
                env,
                lojaId: linkRow.loja_id,
                modulo: 'pdv',
                onlyOwner: false,
                categoria: 'venda',
                tone: 'venda',
                subtitulo: 'Cobrança por Link paga',
                titulo: `Venda ${linkRow.codigo} confirmada!`,
                mensagem: `Link de pagamento aprovado (R$ ${valorBaseStr}). Estoque e caixa atualizados.`,
                url: '/caixa',
              })
            } else if (linkRow.origem === 'fiado') {
              await sendModularNotification({
                supabaseAdmin,
                env,
                lojaId: linkRow.loja_id,
                modulo: 'fiado',
                onlyOwner: false,
                categoria: 'fiado',
                tone: 'venda',
                subtitulo: 'Pagamento de Fiado recebido',
                titulo: `${linkRow.cliente_nome || 'Cliente'} pagou via link!`,
                mensagem: `Abatimento automático de R$ ${valorBaseStr} na ficha do cliente.`,
                url: '/fiado',
              })
            }
          } catch {
            // notificação não bloqueante
          }
        }
        return res.status(200).json({ received: true, cobranca_link_confirmada: linkRow.id })
      }

      if (
        event === 'PAYMENT_OVERDUE'
        || event === 'PAYMENT_DELETED'
        || event === 'PAYMENT_REFUNDED'
      ) {
        const novoStatus = event === 'PAYMENT_REFUNDED'
          ? 'estornado'
          : event === 'PAYMENT_OVERDUE'
            ? 'expirado'
            : 'cancelado'
        const { error: errLib } = await supabaseAdmin.rpc('liberar_estoque_cobranca_link', {
          p_link_id: linkRow.id,
          p_novo_status: novoStatus,
        })
        if (errLib) throw errLib
        return res.status(200).json({ received: true, cobranca_link_liberada: linkRow.id })
      }

      return res.status(200).json({ received: true, cobranca_link_evento_ignorado: event })
    }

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
    const hasExtendedColumns = Object.prototype.hasOwnProperty.call(
      assinatura,
      'asaas_pending_subscription_id',
    )
    const isOldOrDifferentSubscription = Boolean(
      subscriptionId
      && assinatura.asaas_subscription_id
      && subscriptionId !== assinatura.asaas_subscription_id,
    )
    const isPendingUpsellSubscription = Boolean(
      hasExtendedColumns
      && subscriptionId
      && assinatura.asaas_pending_subscription_id
      && subscriptionId === assinatura.asaas_pending_subscription_id,
    )

    // Blindagem crítica: nunca deixar SUBSCRIPTION_DELETED/INACTIVATED de uma assinatura antiga
    // sobrescrever ou cancelar a assinatura atual ou ativa da loja.
    if (DESTRUCTIVE_EVENTS.has(event) && isOldOrDifferentSubscription) {
      if (isPendingUpsellSubscription) {
        const { error: clearPendingError } = await supabaseAdmin
          .from('assinaturas_loja')
          .update({
            asaas_pending_subscription_id: null,
            asaas_pending_plano_codigo: null,
            asaas_pending_metodo_pagamento: null,
            asaas_pending_payment_id: null,
            asaas_checkout_url: null,
            ultimo_evento_asaas: event,
            atualizado_em: now.toISOString(),
          })
          .eq('loja_id', assinatura.loja_id)
        if (clearPendingError) throw clearPendingError
        return res.status(200).json({ received: true, pending_cleared: true })
      }

      return res.status(200).json({
        received: true,
        ignored: 'Evento destrutivo de assinatura anterior ignorado',
      })
    }

    const valorPago = Number(payment?.value || 0)
    const planoCodigo = refData.plano_codigo
      || (isPendingUpsellSubscription ? assinatura.asaas_pending_plano_codigo : null)
      || (valorPago >= 400 ? 'escala' : null)
      || assinatura.plano_codigo
      || 'essencial'

    const metodoPagamento = refData.metodo_pagamento
      || (isPendingUpsellSubscription ? assinatura.asaas_pending_metodo_pagamento : null)
      || (payment?.billingType === 'CREDIT_CARD'
        ? 'CREDIT_CARD'
        : payment?.billingType === 'PIX'
          ? 'PIX_AUTOMATICO'
          : null)
      || assinatura.metodo_pagamento
      || 'PIX_AUTOMATICO'

    if (payment?.id) {
      const paid = PAID_EVENTS.has(event)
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
    if (PAID_EVENTS.has(event)) {
      // Se um pagamento de upsell/nova assinatura foi confirmado e havia outra assinatura anterior no Asaas,
      // cancela a antiga no Asaas para impedir cobrança dupla.
      if (isOldOrDifferentSubscription && assinatura.asaas_subscription_id) {
        await cancelAsaasSubscription({
          env,
          subscriptionId: assinatura.asaas_subscription_id,
        })
      }

      const paidAtIso = toIsoOrNow(payment?.paymentDate || payment?.confirmedDate, now)
      const cycleEnd = new Date(new Date(paidAtIso).getTime() + 30 * 86400000)

      updatePayload = {
        status: 'ativa',
        plano_codigo: planoCodigo,
        metodo_pagamento: metodoPagamento,
        valor_mensal: PLAN_VALUES[planoCodigo] || assinatura.valor_mensal,
        asaas_subscription_id: subscriptionId || assinatura.asaas_subscription_id || null,
        asaas_customer_id: customerId || assinatura.asaas_customer_id || null,
        asaas_checkout_url: null,
        inadimplente_desde: null,
        ciclo_atual_inicio: paidAtIso,
        ciclo_atual_fim: cycleEnd.toISOString(),
        excedente_estoque_desde: planoCodigo === 'escala' ? null : assinatura.excedente_estoque_desde,
        ultimo_evento_asaas: event,
        atualizado_em: now.toISOString(),
        ...(hasExtendedColumns
          ? {
            asaas_pending_subscription_id: null,
            asaas_pending_plano_codigo: null,
            asaas_pending_metodo_pagamento: null,
            asaas_pending_payment_id: null,
          }
          : {}),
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
        asaas_checkout_url: null,
        ultimo_evento_asaas: event,
        atualizado_em: now.toISOString(),
      }
    } else if (!isOldOrDifferentSubscription) {
      updatePayload = {
        ultimo_evento_asaas: event,
        atualizado_em: now.toISOString(),
      }
    }

    if (updatePayload) {
      const { error: updateError } = await supabaseAdmin
        .from('assinaturas_loja')
        .update(updatePayload)
        .eq('loja_id', assinatura.loja_id)
      if (updateError) throw updateError

      try {
        if (PAID_EVENTS.has(event)) {
          await sendModularNotification({
            supabaseAdmin,
            env,
            lojaId: assinatura.loja_id,
            modulo: 'planos',
            onlyOwner: true,
            categoria: 'venda',
            tone: 'venda',
            subtitulo: 'Assinatura ativa',
            titulo: 'Assinatura confirmada',
            mensagem: `Pagamento aprovado! O plano ${planoCodigo === 'escala' ? 'Escala' : 'Essencial'} está ativo na sua loja.`,
            url: '/planos',
          })
        } else if (
          event === 'PAYMENT_OVERDUE'
          || event === 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED'
          || event === 'PAYMENT_REPROVED_BY_RISK_ANALYSIS'
        ) {
          const isCardIssue =
            event === 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED'
            || event === 'PAYMENT_REPROVED_BY_RISK_ANALYSIS'
            || metodoPagamento === 'CREDIT_CARD'
          await sendModularNotification({
            supabaseAdmin,
            env,
            lojaId: assinatura.loja_id,
            modulo: 'planos',
            onlyOwner: true,
            categoria: 'assinatura_alerta',
            tone: 'alerta',
            subtitulo: 'Atenção à assinatura',
            titulo: isCardIssue ? 'Falha na cobrança do cartão' : 'Assinatura em atraso — regularize',
            mensagem: isCardIssue
              ? 'Não conseguimos cobrar seu cartão de crédito. Acesse Planos para trocar o cartão ou mudar para Pix Automático.'
              : 'Sua assinatura está pendente de pagamento. Regularize em até 3 dias de carência para manter a loja liberada.',
            url: '/planos',
          })
        } else if (
          event === 'SUBSCRIPTION_INACTIVATED'
          || event === 'SUBSCRIPTION_DELETED'
          || event === 'PAYMENT_REFUNDED'
        ) {
          await sendModularNotification({
            supabaseAdmin,
            env,
            lojaId: assinatura.loja_id,
            modulo: 'planos',
            onlyOwner: true,
            categoria: 'assinatura_alerta',
            tone: 'alerta',
            subtitulo: 'Plano interrompido',
            titulo: 'Assinatura precisa de atenção',
            mensagem: 'Sua assinatura foi pausada ou estornada. Acesse Planos para escolher uma forma de pagamento e reativar.',
            url: '/planos',
          })
        }
      } catch (notifErr) {
        console.warn('Falha ao notificar evento Asaas via OneSignal:', notifErr)
      }
    }

    return res.status(200).json({ received: true })
  } catch (error) {
    console.error('Erro no webhook Asaas:', error)
    return res.status(500).json({ error: 'Erro ao processar webhook Asaas.' })
  }
}
