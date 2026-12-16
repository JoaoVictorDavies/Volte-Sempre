import { createClient } from '@supabase/supabase-js'
import { authenticateSupabaseRequest, getSupabaseServerConfig } from '../lib/supabaseServerAuth.js'
import { sendModularNotification } from '../lib/onesignalServer.js'
import { computeCardInstallmentOptions, computeCardInstallmentPlan } from '../lib/sitePromocoesEngine.js'
import {
  MIN_COBRANCA_LINK_VALOR,
  calculateLinkPricing,
  cleanDigits,
  formatBRL,
  isValidCpfCnpj,
  roundMoney,
} from '../lib/cobrancaLinkEngine.js'

const PAID_STATUSES = new Set(['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'])
const CANCELED_STATUSES = new Set(['OVERDUE', 'REFUNDED', 'DELETED'])
const PUBLIC_ACTIONS = new Set([
  'obter_link_publico',
  'gerar_pagamento_link',
  'consultar_pagamento_link',
])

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
    throw new Error(firstError || data?.message || 'Erro ao comunicar com o gateway de pagamento.')
  }
  return data
}

function cleanText(value, maxLen = 200) {
  if (value === null || value === undefined) return ''
  return String(value).trim().slice(0, maxLen)
}

function getSplitPercent(env) {
  const parsed = Number(env.VOLTE_SITE_SPLIT_PERCENT ?? 5)
  if (!Number.isFinite(parsed) || parsed < 0) return 5
  return Math.min(50, roundMoney(parsed))
}

function getAppOrigin(req, env) {
  if (env.APP_URL) return String(env.APP_URL).replace(/\/+$/, '')
  const host = req.headers['x-forwarded-host'] || req.headers.host
  const proto = req.headers['x-forwarded-proto'] || 'https'
  return host ? `${proto}://${host}` : 'https://www.usevolte.com.br'
}

function formatDueDateBr(daysAhead = 0) {
  const dt = new Date(Date.now() + daysAhead * 86400000)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt)
}

function buildPublicPaymentUrl(origin, token) {
  return `${String(origin).replace(/\/+$/, '')}/pagar/${encodeURIComponent(token)}`
}

function isAsaasSubcontaReady(conta) {
  return Boolean(
    conta
    && conta.status_aprovacao === 'aprovada'
    && (conta.asaas_wallet_id || conta.asaas_api_key),
  )
}

function sanitizeAsaasRow(row) {
  if (!row) {
    return {
      tipo_integracao: 'subconta',
      asaas_account_id: null,
      asaas_wallet_id: null,
      status_aprovacao: 'nao_configurada',
      nome_titular: null,
      email_titular: null,
      cpf_cnpj: null,
      telefone: null,
      webhook_configurado: false,
      tem_api_key: false,
      recebimento_pronto: false,
    }
  }
  return {
    tipo_integracao: row.tipo_integracao || 'subconta',
    asaas_account_id: row.asaas_account_id || null,
    asaas_wallet_id: row.asaas_wallet_id || null,
    status_aprovacao: row.status_aprovacao || 'nao_configurada',
    nome_titular: row.nome_titular || null,
    email_titular: row.email_titular || null,
    cpf_cnpj: row.cpf_cnpj || null,
    telefone: row.telefone || null,
    webhook_configurado: Boolean(row.webhook_configurado),
    tem_api_key: Boolean(row.asaas_api_key),
    recebimento_pronto: Boolean(row.asaas_wallet_id || row.asaas_api_key),
    detalhes_status: row.detalhes_status || {},
    atualizado_em: row.atualizado_em || null,
  }
}

function sanitizePublicLink(row, storeMeta = null) {
  if (!row) return null
  const itensPublicos = Array.isArray(row.itens)
    ? row.itens.map((item) => ({
      produto_id: item.produto_id || null,
      nome: item.nome || 'Item',
      quantidade: Number(item.quantidade || 1),
      preco_unitario: Number(item.preco_unitario || 0),
      subtotal: Number(item.subtotal || 0),
    }))
    : []

  const valorCobrado = Number(row.valor_cobrado || 0)

  return {
    id: row.id,
    token: row.token,
    codigo: row.codigo,
    origem: row.origem,
    descricao: row.descricao || null,
    cliente_nome: row.cliente_nome || '',
    cliente_cpf_mascarado: row.cliente_cpf ? String(row.cliente_cpf) : '',
    itens: itensPublicos,
    subtotal: Number(row.subtotal || 0),
    desconto: Number(row.desconto || 0),
    valor_base: Number(row.valor_base || 0),
    repassar_taxa: Boolean(row.repassar_taxa),
    taxa_percentual: Number(row.taxa_percentual || 5),
    valor_taxa_repassada: Number(row.valor_taxa_repassada || 0),
    valor_cobrado: valorCobrado,
    parcelas: Number(row.parcelas || 1),
    valor_juros_parcelamento: Number(row.valor_juros_parcelamento || 0),
    valor_total_pago: Number(row.valor_total_pago || 0),
    metodo_pagamento: row.metodo_pagamento || null,
    status: row.status,
    asaas_invoice_url: row.asaas_invoice_url || null,
    pix_qr_code: row.pix_qr_code || null,
    pix_copia_cola: row.pix_copia_cola || null,
    pix_expiracao: row.pix_expiracao || null,
    reserva_expira_em: row.reserva_expira_em || null,
    pago_em: row.pago_em || null,
    criado_em: row.criado_em || null,
    installment_options: computeCardInstallmentOptions(valorCobrado),
    loja: storeMeta || null,
  }
}

function sanitizeMerchantLink(row, origin) {
  if (!row) return null
  return {
    id: row.id,
    token: row.token,
    codigo: row.codigo,
    origem: row.origem,
    sessao_id: row.sessao_id || null,
    cliente_id: row.cliente_id || null,
    cliente_nome: row.cliente_nome || null,
    cliente_telefone: row.cliente_telefone || null,
    descricao: row.descricao || null,
    itens: Array.isArray(row.itens) ? row.itens : [],
    subtotal: Number(row.subtotal || 0),
    desconto: Number(row.desconto || 0),
    valor_base: Number(row.valor_base || 0),
    repassar_taxa: Boolean(row.repassar_taxa),
    taxa_percentual: Number(row.taxa_percentual || 5),
    valor_taxa_repassada: Number(row.valor_taxa_repassada || 0),
    valor_cobrado: Number(row.valor_cobrado || 0),
    parcelas: Number(row.parcelas || 1),
    valor_total_pago: Number(row.valor_total_pago || 0),
    metodo_pagamento: row.metodo_pagamento || null,
    status: row.status,
    asaas_invoice_url: row.asaas_invoice_url || null,
    venda_id: row.venda_id || null,
    fiado_pagamento_ids: Array.isArray(row.fiado_pagamento_ids) ? row.fiado_pagamento_ids : [],
    reserva_expira_em: row.reserva_expira_em || null,
    pago_em: row.pago_em || null,
    criado_em: row.criado_em || null,
    url_pagamento: buildPublicPaymentUrl(origin, row.token),
  }
}

async function notifyLinkConfirmed({ supabaseAdmin, env, linkRow, valorBase }) {
  try {
    const valorFormatado = formatBRL(valorBase ?? linkRow.valor_base ?? 0)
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
        mensagem: `Link de pagamento aprovado (${valorFormatado}). Estoque e caixa atualizados.`,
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
        mensagem: `Abatimento automático de ${valorFormatado} na ficha do cliente.`,
        url: '/fiado',
      })
    }
  } catch {
    // notificação não bloqueante
  }
}

async function syncLinkWithAsaasIfPending({ supabaseAdmin, env, link }) {
  if (!link) return link
  if (
    link.status === 'aguardando_cliente'
    || link.status === 'aguardando_pagamento'
  ) {
    if (link.reserva_expira_em && new Date(link.reserva_expira_em).getTime() < Date.now() && !link.asaas_payment_id) {
      await supabaseAdmin.rpc('liberar_estoque_cobranca_link', {
        p_link_id: link.id,
        p_novo_status: 'expirado',
      })
      const { data: expiredRow } = await supabaseAdmin
        .from('cobrancas_link')
        .select('*')
        .eq('id', link.id)
        .single()
      return expiredRow || link
    }
  }

  if (link.status !== 'aguardando_pagamento' || !link.asaas_payment_id) {
    return link
  }

  const { data: contaAsaas } = await supabaseAdmin
    .from('site_asaas_contas')
    .select('asaas_api_key')
    .eq('loja_id', link.loja_id)
    .maybeSingle()

  const checkKey = contaAsaas?.asaas_api_key || String(env.ASAAS_API_KEY || '').trim()
  if (!checkKey) return link

  try {
    const payment = await asaasRequest({
      baseUrl: getAsaasBaseUrl(env),
      apiKey: checkKey,
      path: `/payments/${link.asaas_payment_id}`,
    })
    const status = String(payment?.status || '').toUpperCase()
    if (PAID_STATUSES.has(status)) {
      const { data: confData, error: errConf } = await supabaseAdmin.rpc('confirmar_cobranca_link_pagamento', {
        p_link_id: link.id,
        p_metodo: payment?.billingType || link.metodo_pagamento || null,
        p_valor_pago: Number(payment?.value || 0) || null,
      })
      if (!errConf && confData && !confData.already_confirmed) {
        await notifyLinkConfirmed({ supabaseAdmin, env, linkRow: link })
      }
    } else if (CANCELED_STATUSES.has(status)) {
      const novoStatus = status === 'REFUNDED'
        ? 'estornado'
        : status === 'OVERDUE'
          ? 'expirado'
          : 'cancelado'
      await supabaseAdmin.rpc('liberar_estoque_cobranca_link', {
        p_link_id: link.id,
        p_novo_status: novoStatus,
      })
    } else if (
      link.reserva_expira_em
      && new Date(link.reserva_expira_em).getTime() < Date.now()
      && status === 'PENDING'
    ) {
      await supabaseAdmin.rpc('liberar_estoque_cobranca_link', {
        p_link_id: link.id,
        p_novo_status: 'expirado',
      })
    }
  } catch {
    // mantém estado atual em caso de oscilação momentânea do Asaas
  }

  const { data: freshLink } = await supabaseAdmin
    .from('cobrancas_link')
    .select('*')
    .eq('id', link.id)
    .single()
  return freshLink || link
}

async function loadPublicStoreMeta(supabaseAdmin, lojaId) {
  const [{ data: loja }, { data: site }, { data: asaasConta }] = await Promise.all([
    supabaseAdmin.from('lojas').select('id, nome').eq('id', lojaId).maybeSingle(),
    supabaseAdmin
      .from('site_lojas')
      .select('nome_exibicao, logo_url, whatsapp, cor_destaque')
      .eq('loja_id', lojaId)
      .maybeSingle(),
    supabaseAdmin
      .from('site_asaas_contas')
      .select('status_aprovacao, asaas_wallet_id, asaas_api_key')
      .eq('loja_id', lojaId)
      .maybeSingle(),
  ])

  return {
    nome_exibicao: site?.nome_exibicao || loja?.nome || 'Loja Volte!Sempre',
    logo_url: site?.logo_url || null,
    whatsapp: site?.whatsapp || null,
    cor_destaque: site?.cor_destaque || '#FFD60A',
    asaas_pronto: isAsaasSubcontaReady(asaasConta),
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const env = globalThis.process?.env || {}
  const action = cleanText(req.body?.action || req.query?.action, 60)

  if (!action) {
    return res.status(400).json({ error: 'Ação obrigatória não informada.' })
  }

  // ==========================================================================
  // ROTAS PÚBLICAS DO COMPRADOR (/pagar/:token)
  // ==========================================================================
  if (PUBLIC_ACTIONS.has(action)) {
    const { supabaseUrl, supabaseServiceKey } = getSupabaseServerConfig(env)
    if (!supabaseUrl || !supabaseServiceKey) {
      return res.status(500).json({ error: 'Configuração de servidor incompleta.' })
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const token = cleanText(req.body?.token || req.query?.token, 120)
    if (!token) {
      return res.status(400).json({ error: 'Token da cobrança ausente.' })
    }

    try {
      const { data: linkRow, error: errLink } = await supabaseAdmin
        .from('cobrancas_link')
        .select('*')
        .eq('token', token)
        .maybeSingle()
      if (errLink) throw errLink
      if (!linkRow) {
        return res.status(404).json({ error: 'Link de pagamento não encontrado.' })
      }

      if (action === 'obter_link_publico' || action === 'consultar_pagamento_link') {
        const freshLink = await syncLinkWithAsaasIfPending({
          supabaseAdmin,
          env,
          link: linkRow,
        })
        const storeMeta = await loadPublicStoreMeta(supabaseAdmin, freshLink.loja_id)
        return res.status(200).json({
          ok: true,
          link: sanitizePublicLink(freshLink, storeMeta),
        })
      }

      if (action === 'gerar_pagamento_link') {
        const currentLink = await syncLinkWithAsaasIfPending({
          supabaseAdmin,
          env,
          link: linkRow,
        })

        if (currentLink.status === 'pago') {
          return res.status(409).json({
            error: 'Esta cobrança já foi paga e confirmada.',
            ja_pago: true,
          })
        }
        if (currentLink.status === 'expirado') {
          return res.status(410).json({ error: 'Este link expirou. Solicite um novo link à loja.' })
        }
        if (currentLink.status === 'cancelado' || currentLink.status === 'estornado') {
          return res.status(410).json({ error: 'Este link de pagamento foi cancelado pela loja.' })
        }

        if (currentLink.origem === 'fiado' && currentLink.cliente_id) {
          const { data: contasAbertas } = await supabaseAdmin
            .from('fiado_contas')
            .select('valor_total, valor_pago')
            .eq('loja_id', currentLink.loja_id)
            .eq('cliente_id', currentLink.cliente_id)
            .eq('status', 'aberta')
          const saldoAtual = roundMoney(
            (contasAbertas || []).reduce(
              (acc, c) => acc + Math.max(0, Number(c.valor_total || 0) - Number(c.valor_pago || 0)),
              0,
            ),
          )
          if (saldoAtual <= 0) {
            await supabaseAdmin
              .from('cobrancas_link')
              .update({ status: 'cancelado', cancelado_em: new Date().toISOString(), atualizado_em: new Date().toISOString() })
              .eq('id', currentLink.id)
            return res.status(409).json({ error: 'Esta dívida já foi quitada na loja.' })
          }
        }

        const metodoPagamento = cleanText(req.body?.metodo_pagamento, 20).toUpperCase()
        if (!['PIX', 'CREDIT_CARD'].includes(metodoPagamento)) {
          return res.status(400).json({ error: 'Escolha Pix ou Cartão de Crédito para continuar.' })
        }

        const nomeCliente = cleanText(req.body?.nome || currentLink.cliente_nome, 120)
        const cpfRaw = req.body?.cpf || currentLink.cliente_cpf || ''
        const cpfDigits = cleanDigits(cpfRaw)

        if (!nomeCliente || nomeCliente.length < 3) {
          return res.status(400).json({ error: 'Informe seu nome completo para emissão da cobrança.' })
        }
        if (!isValidCpfCnpj(cpfDigits)) {
          return res.status(400).json({ error: 'Informe um CPF válido (11 dígitos) para concluir.' })
        }

        const { data: asaasConta } = await supabaseAdmin
          .from('site_asaas_contas')
          .select('*')
          .eq('loja_id', currentLink.loja_id)
          .maybeSingle()

        if (!isAsaasSubcontaReady(asaasConta)) {
          return res.status(403).json({
            error: 'A loja está finalizando a ativação dos recebimentos online. Fale com a loja para concluir.',
          })
        }

        const requestedParcelas = metodoPagamento === 'CREDIT_CARD'
          ? Number.parseInt(String(req.body?.parcelas || 1), 10) || 1
          : 1
        const cardPlan = metodoPagamento === 'CREDIT_CARD'
          ? computeCardInstallmentPlan(currentLink.valor_cobrado, requestedParcelas)
          : null

        const parcelasFinais = cardPlan ? cardPlan.parcelas : 1
        const valorJuros = cardPlan ? roundMoney(cardPlan.valorJuros) : 0
        const valorFinalCobranca = cardPlan ? roundMoney(cardPlan.totalComJuros) : roundMoney(currentLink.valor_cobrado)

        const baseUrl = getAsaasBaseUrl(env)
        const masterAsaasKey = String(env.ASAAS_API_KEY || '').trim()
        const volteWalletId = String(env.VOLTE_ASAAS_WALLET_ID || '').trim()
        const chargeApiKey = asaasConta.asaas_api_key || masterAsaasKey
        if (!chargeApiKey) {
          return res.status(500).json({ error: 'Gateway Asaas não configurado no servidor.' })
        }

        // Idempotência: se o comprador já gerou cobrança pendente com os mesmos dados, reutiliza sem duplicar no Asaas
        const existingCpf = cleanDigits(currentLink.cliente_cpf)
        if (
          currentLink.status === 'aguardando_pagamento'
          && currentLink.asaas_payment_id
          && currentLink.metodo_pagamento === metodoPagamento
          && Number(currentLink.parcelas || 1) === parcelasFinais
          && existingCpf === cpfDigits
        ) {
          let pixData = null
          if (metodoPagamento === 'PIX' && (!currentLink.pix_qr_code || !currentLink.pix_copia_cola)) {
            try {
              pixData = await asaasRequest({
                baseUrl,
                apiKey: chargeApiKey,
                path: `/payments/${currentLink.asaas_payment_id}/pixQrCode`,
              })
            } catch {
              pixData = null
            }
          }
          const storeMeta = await loadPublicStoreMeta(supabaseAdmin, currentLink.loja_id)
          const merged = pixData
            ? {
              ...currentLink,
              pix_qr_code: pixData.encodedImage || currentLink.pix_qr_code,
              pix_copia_cola: pixData.payload || currentLink.pix_copia_cola,
              pix_expiracao: pixData.expirationDate || currentLink.pix_expiracao,
            }
            : currentLink
          return res.status(200).json({
            ok: true,
            link: sanitizePublicLink(merged, storeMeta),
          })
        }

        // Troca de método (ex: clicou Pix e mudou para Cartão): remove cobrança anterior ainda pendente
        if (currentLink.asaas_payment_id && currentLink.status === 'aguardando_pagamento') {
          await asaasRequest({
            baseUrl,
            apiKey: chargeApiKey,
            path: `/payments/${currentLink.asaas_payment_id}`,
            method: 'DELETE',
          }).catch(() => null)
        }

        const searchCust = await asaasRequest({
          baseUrl,
          apiKey: chargeApiKey,
          path: `/customers?cpfCnpj=${encodeURIComponent(cpfDigits)}`,
        }).catch(() => ({ data: [] }))

        const phoneClean = cleanDigits(currentLink.cliente_telefone)
        let customerId = searchCust?.data?.[0]?.id || null
        if (!customerId) {
          const createdCust = await asaasRequest({
            baseUrl,
            apiKey: chargeApiKey,
            path: '/customers',
            method: 'POST',
            body: {
              name: nomeCliente,
              cpfCnpj: cpfDigits,
              ...(phoneClean.length >= 10 ? { mobilePhone: phoneClean } : {}),
            },
          })
          customerId = createdCust.id
        }

        const splitPercent = getSplitPercent(env)
        const splitValor = roundMoney((valorFinalCobranca * splitPercent) / 100)
        const splitList = []
        if (asaasConta.asaas_api_key && volteWalletId && splitPercent > 0) {
          splitList.push({
            walletId: volteWalletId,
            percentualValue: splitPercent,
          })
        } else if (!asaasConta.asaas_api_key && asaasConta.asaas_wallet_id) {
          const lojaShare = Math.max(1, roundMoney(100 - (volteWalletId ? splitPercent : 0)))
          splitList.push({
            walletId: asaasConta.asaas_wallet_id,
            percentualValue: lojaShare,
          })
        }

        const storeMeta = await loadPublicStoreMeta(supabaseAdmin, currentLink.loja_id)
        const descOrigem = currentLink.origem === 'fiado'
          ? `Acerto de conta ${currentLink.codigo} — ${storeMeta.nome_exibicao}`
          : `Compra ${currentLink.codigo} — ${storeMeta.nome_exibicao}`

        const paymentPayload = {
          customer: customerId,
          billingType: metodoPagamento,
          dueDate: formatDueDateBr(0),
          description: cardPlan && cardPlan.parcelas > 1
            ? `${descOrigem} (${cardPlan.parcelas}x)`
            : descOrigem,
          externalReference: `LINK|${currentLink.id}|${currentLink.loja_id}`,
          ...(metodoPagamento === 'CREDIT_CARD' && cardPlan && cardPlan.parcelas > 1
            ? {
              installmentCount: cardPlan.parcelas,
              totalValue: valorFinalCobranca,
            }
            : {
              value: valorFinalCobranca,
            }),
          ...(splitList.length > 0 ? { split: splitList } : {}),
        }

        const paymentCreated = await asaasRequest({
          baseUrl,
          apiKey: chargeApiKey,
          path: '/payments',
          method: 'POST',
          body: paymentPayload,
        })

        let pixData = null
        if (metodoPagamento === 'PIX') {
          try {
            pixData = await asaasRequest({
              baseUrl,
              apiKey: chargeApiKey,
              path: `/payments/${paymentCreated.id}/pixQrCode`,
            })
          } catch {
            pixData = null
          }
        }

        const novoPrazoIso = currentLink.origem === 'pdv'
          ? new Date(Date.now() + 45 * 60000).toISOString()
          : currentLink.reserva_expira_em || new Date(Date.now() + 72 * 3600000).toISOString()

        const { data: updatedLink, error: errUpd } = await supabaseAdmin
          .from('cobrancas_link')
          .update({
            status: 'aguardando_pagamento',
            metodo_pagamento: metodoPagamento,
            parcelas: parcelasFinais,
            valor_juros_parcelamento: valorJuros,
            valor_total_pago: valorFinalCobranca,
            cliente_nome: nomeCliente,
            cliente_cpf: cpfDigits,
            asaas_payment_id: paymentCreated.id,
            asaas_invoice_url: paymentCreated.invoiceUrl || paymentCreated.bankSlipUrl || null,
            pix_qr_code: pixData?.encodedImage || null,
            pix_copia_cola: pixData?.payload || null,
            pix_expiracao: pixData?.expirationDate || null,
            split_volte_percentual: volteWalletId ? splitPercent : 0,
            split_volte_valor: volteWalletId ? splitValor : 0,
            reserva_expira_em: novoPrazoIso,
            atualizado_em: new Date().toISOString(),
          })
          .eq('id', currentLink.id)
          .select('*')
          .single()
        if (errUpd) throw errUpd

        return res.status(200).json({
          ok: true,
          link: sanitizePublicLink(updatedLink, storeMeta),
        })
      }

      return res.status(400).json({ error: 'Ação pública desconhecida.' })
    } catch (error) {
      console.error('Erro em cobranca-link (público):', error)
      return res.status(500).json({ error: error?.message || 'Não foi possível processar o link de pagamento.' })
    }
  }

  // ==========================================================================
  // ROTAS AUTENTICADAS DA LOJA (GERENCIAR, PDV, FIADO)
  // ==========================================================================
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const auth = await authenticateSupabaseRequest(req, { env, routeName: 'cobranca-link' })
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, code: auth.code })
  }

  const supabaseUser = auth.supabaseUser
  const supabaseAdmin = auth.supabaseAdmin
  const db = supabaseAdmin || supabaseUser
  const userId = auth.user.id

  try {
    let profileRes = await supabaseUser
      .from('usuarios')
      .select('id, loja_id, nome, email, role, ativo, permissoes, lojas(id, nome)')
      .eq('id', userId)
      .maybeSingle()

    if (profileRes.error && profileRes.error.code === '42703') {
      profileRes = await supabaseUser
        .from('usuarios')
        .select('id, loja_id, nome, email, role, ativo, lojas(id, nome)')
        .eq('id', userId)
        .maybeSingle()
    }
    if (profileRes.error) throw profileRes.error

    const profile = profileRes.data
    if (!profile?.ativo || !profile?.loja_id) {
      return res.status(403).json({ error: 'Perfil ativo da loja não encontrado.' })
    }

    const isOwner = profile.role === 'dono'
    const podePdv = isOwner || Boolean(profile.permissoes?.pdv)
    const podeFiado = isOwner || Boolean(profile.permissoes?.fiado)

    if (!isOwner && !podePdv && !podeFiado) {
      return res.status(403).json({ error: 'Sem permissão para operar cobranças por link.' })
    }

    const lojaId = profile.loja_id
    const splitPercent = getSplitPercent(env)
    const origin = getAppOrigin(req, env)

    if (action === 'obter_status_ativacao') {
      if (!supabaseAdmin) {
        return res.status(200).json({
          ok: true,
          ativa: false,
          asaas_status: 'nao_configurada',
          split_percentual: splitPercent,
          is_owner: isOwner,
        })
      }

      const { data: conta } = await supabaseAdmin
        .from('site_asaas_contas')
        .select('status_aprovacao, asaas_wallet_id, asaas_api_key')
        .eq('loja_id', lojaId)
        .maybeSingle()

      return res.status(200).json({
        ok: true,
        ativa: isAsaasSubcontaReady(conta),
        asaas_status: conta?.status_aprovacao || 'nao_configurada',
        split_percentual: splitPercent,
        is_owner: isOwner,
      })
    }

    if (action === 'obter_painel_link') {
      if (supabaseAdmin) {
        try {
          await supabaseAdmin.rpc('expirar_cobrancas_link_vencidas', { p_loja_id: lojaId })
        } catch {
          // expiração oportunista não bloqueante
        }
      }

      const [resConta, resLinks, resSite] = await Promise.all([
        supabaseAdmin
          ? supabaseAdmin.from('site_asaas_contas').select('*').eq('loja_id', lojaId).maybeSingle()
          : Promise.resolve({ data: null }),
        db
          .from('cobrancas_link')
          .select('*')
          .eq('loja_id', lojaId)
          .order('criado_em', { ascending: false })
          .limit(30),
        db
          .from('site_lojas')
          .select('slug, publicado')
          .eq('loja_id', lojaId)
          .maybeSingle(),
      ])

      const contaSanitizada = sanitizeAsaasRow(resConta?.data)
      return res.status(200).json({
        ok: true,
        ativa: isAsaasSubcontaReady(resConta?.data),
        is_owner: isOwner,
        loja_nome: profile.lojas?.nome || '',
        owner_email: profile.email || auth.user.email || '',
        split_percentual: splitPercent,
        asaas_conta: contaSanitizada,
        tem_site: Boolean(resSite?.data),
        links: (resLinks?.data || []).map((row) => sanitizeMerchantLink(row, origin)),
      })
    }

    if (!supabaseAdmin) {
      return res.status(500).json({ error: 'SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.' })
    }

    if (action === 'criar_link_fiado') {
      if (!podeFiado) {
        return res.status(403).json({ error: 'Você não possui permissão para cobrar fichas no Fiado.' })
      }

      const { data: asaasConta } = await supabaseAdmin
        .from('site_asaas_contas')
        .select('*')
        .eq('loja_id', lojaId)
        .maybeSingle()

      if (!isAsaasSubcontaReady(asaasConta)) {
        return res.status(403).json({
          error: 'Ative e aguarde a aprovação da conta de recebimentos Asaas em Gerenciar → Cobre cliente por link.',
          precisa_ativacao: true,
        })
      }

      const clienteId = cleanText(req.body?.cliente_id, 64)
      const valorSolicitado = roundMoney(req.body?.valor)
      const repassarTaxa = Boolean(req.body?.repassar_taxa)
      const descricaoCustom = cleanText(req.body?.descricao, 180)

      if (!clienteId) {
        return res.status(400).json({ error: 'Selecione um cliente válido.' })
      }

      const [{ data: cliente }, { data: contasAbertas }] = await Promise.all([
        supabaseAdmin
          .from('clientes')
          .select('id, nome, cpf, telefone')
          .eq('id', clienteId)
          .eq('loja_id', lojaId)
          .maybeSingle(),
        supabaseAdmin
          .from('fiado_contas')
          .select('valor_total, valor_pago')
          .eq('loja_id', lojaId)
          .eq('cliente_id', clienteId)
          .eq('status', 'aberta'),
      ])

      if (!cliente) {
        return res.status(404).json({ error: 'Cliente não encontrado nesta loja.' })
      }

      const saldoDevido = roundMoney(
        (contasAbertas || []).reduce(
          (acc, c) => acc + Math.max(0, Number(c.valor_total || 0) - Number(c.valor_pago || 0)),
          0,
        ),
      )

      if (saldoDevido <= 0) {
        return res.status(400).json({ error: 'Este cliente não possui saldo devedor em aberto.' })
      }
      if (!Number.isFinite(valorSolicitado) || valorSolicitado < MIN_COBRANCA_LINK_VALOR) {
        return res.status(400).json({
          error: `O valor mínimo para cobrança por link é ${formatBRL(MIN_COBRANCA_LINK_VALOR)}.`,
        })
      }
      if (valorSolicitado > saldoDevido) {
        return res.status(400).json({
          error: `O valor informado (${formatBRL(valorSolicitado)}) excede a dívida atual (${formatBRL(saldoDevido)}).`,
        })
      }

      const pricing = calculateLinkPricing({
        valorBase: valorSolicitado,
        repassarTaxa,
        splitPercent,
      })

      const codigo = `LK-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Date.now().toString(36).slice(-2).toUpperCase()}`
      const expiraEm = new Date(Date.now() + 72 * 3600000).toISOString()

      const { data: linkCriado, error: errIns } = await supabaseAdmin
        .from('cobrancas_link')
        .insert({
          loja_id: lojaId,
          codigo,
          origem: 'fiado',
          criado_por: userId,
          cliente_id: cliente.id,
          cliente_nome: cliente.nome,
          cliente_cpf: cleanDigits(cliente.cpf) || null,
          cliente_telefone: cleanDigits(cliente.telefone) || null,
          descricao: descricaoCustom || (valorSolicitado < saldoDevido ? 'Abatimento parcial de ficha' : 'Quitação de ficha na loja'),
          itens: [],
          subtotal: pricing.valorBase,
          desconto: 0,
          valor_base: pricing.valorBase,
          repassar_taxa: pricing.repassarTaxa,
          taxa_percentual: pricing.taxaPercentual,
          valor_taxa_repassada: pricing.valorTaxaRepassada,
          valor_cobrado: pricing.valorCobrado,
          split_volte_percentual: splitPercent,
          split_volte_valor: pricing.valorSplitVolte,
          status: 'aguardando_cliente',
          reserva_expira_em: expiraEm,
        })
        .select('*')
        .single()
      if (errIns) throw errIns

      const linkSanitizado = sanitizeMerchantLink(linkCriado, origin)
      return res.status(200).json({
        ok: true,
        link: linkSanitizado,
        url_pagamento: linkSanitizado.url_pagamento,
      })
    }

    if (action === 'criar_link_pdv') {
      if (!podePdv) {
        return res.status(403).json({ error: 'Você não possui permissão para gerar links no PDV.' })
      }

      const { data: asaasConta } = await supabaseAdmin
        .from('site_asaas_contas')
        .select('*')
        .eq('loja_id', lojaId)
        .maybeSingle()

      if (!isAsaasSubcontaReady(asaasConta)) {
        return res.status(403).json({
          error: 'A Cobrança por Link ainda não está ativa e aprovada para esta loja.',
          precisa_ativacao: true,
        })
      }

      const itensRaw = Array.isArray(req.body?.itens) ? req.body.itens : []
      if (itensRaw.length === 0) {
        return res.status(400).json({ error: 'Adicione pelo menos um produto ao carrinho.' })
      }

      const groupedQty = new Map()
      for (const rawItem of itensRaw) {
        const prodId = cleanText(rawItem?.produto_id || rawItem?.id, 64)
        const qtd = Number.parseInt(String(rawItem?.quantidade ?? rawItem?.qtd ?? 0), 10)
        if (!prodId || !Number.isFinite(qtd) || qtd <= 0) {
          return res.status(400).json({ error: 'Itens do carrinho inválidos para cobrança por link.' })
        }
        groupedQty.set(prodId, (groupedQty.get(prodId) || 0) + qtd)
      }

      const productIds = Array.from(groupedQty.keys())
      const { data: produtosDb, error: errProds } = await supabaseAdmin
        .from('produtos')
        .select('id, nome, preco_venda, ativo, eh_produto_pai')
        .eq('loja_id', lojaId)
        .in('id', productIds)
      if (errProds) throw errProds

      const prodMap = new Map((produtosDb || []).map((p) => [p.id, p]))
      const itensCalculados = []
      let subtotal = 0

      for (const [prodId, quantidade] of groupedQty.entries()) {
        const prod = prodMap.get(prodId)
        if (!prod || !prod.ativo) {
          return res.status(400).json({ error: 'Um dos produtos do carrinho não está mais disponível.' })
        }
        if (prod.eh_produto_pai) {
          return res.status(400).json({ error: 'Selecione uma variação específica do produto com grade antes de gerar o link.' })
        }
        const unitPrice = roundMoney(prod.preco_venda)
        const lineSubtotal = roundMoney(unitPrice * quantidade)
        subtotal = roundMoney(subtotal + lineSubtotal)
        itensCalculados.push({
          produto_id: prod.id,
          nome: prod.nome,
          quantidade,
          preco_unitario: unitPrice,
          subtotal: lineSubtotal,
        })
      }

      const desconto = Math.max(0, roundMoney(req.body?.desconto || 0))
      if (desconto > subtotal) {
        return res.status(400).json({ error: 'O desconto não pode ser maior que o subtotal.' })
      }

      const valorBase = roundMoney(subtotal - desconto)
      if (valorBase < MIN_COBRANCA_LINK_VALOR) {
        return res.status(400).json({
          error: `O valor líquido da venda precisa ser de pelo menos ${formatBRL(MIN_COBRANCA_LINK_VALOR)} para cobrar por link.`,
        })
      }

      let sessaoIdValida = null
      const sessaoIdInput = cleanText(req.body?.sessao_id, 64)
      if (sessaoIdInput) {
        const { data: sess } = await supabaseAdmin
          .from('caixa_sessoes')
          .select('id')
          .eq('id', sessaoIdInput)
          .eq('loja_id', lojaId)
          .eq('status', 'aberto')
          .maybeSingle()
        sessaoIdValida = sess?.id || null
      }

      const repassarTaxa = Boolean(req.body?.repassar_taxa)
      const pricing = calculateLinkPricing({
        valorBase,
        repassarTaxa,
        splitPercent,
      })

      const codigo = `LK-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Date.now().toString(36).slice(-2).toUpperCase()}`
      const reservaExpiraEm = new Date(Date.now() + 45 * 60000).toISOString()

      const { data: linkCriado, error: errIns } = await supabaseAdmin
        .from('cobrancas_link')
        .insert({
          loja_id: lojaId,
          codigo,
          origem: 'pdv',
          criado_por: userId,
          sessao_id: sessaoIdValida,
          descricao: `Venda PDV (${itensCalculados.length} ${itensCalculados.length === 1 ? 'item' : 'itens'})`,
          itens: itensCalculados,
          subtotal,
          desconto,
          valor_base: pricing.valorBase,
          repassar_taxa: pricing.repassarTaxa,
          taxa_percentual: pricing.taxaPercentual,
          valor_taxa_repassada: pricing.valorTaxaRepassada,
          valor_cobrado: pricing.valorCobrado,
          split_volte_percentual: splitPercent,
          split_volte_valor: pricing.valorSplitVolte,
          status: 'aguardando_cliente',
          reserva_expira_em: reservaExpiraEm,
        })
        .select('*')
        .single()
      if (errIns) throw errIns

      const { error: errReserva } = await supabaseAdmin.rpc('reservar_estoque_cobranca_link', {
        p_loja_id: lojaId,
        p_link_id: linkCriado.id,
        p_itens: itensCalculados.map((i) => ({
          produto_id: i.produto_id,
          quantidade: i.quantidade,
        })),
      })

      if (errReserva) {
        await supabaseAdmin.from('cobrancas_link').delete().eq('id', linkCriado.id)
        return res.status(409).json({
          error: errReserva.message || 'Não foi possível reservar o estoque dos itens para este link.',
        })
      }

      const linkSanitizado = sanitizeMerchantLink(linkCriado, origin)
      return res.status(200).json({
        ok: true,
        link: linkSanitizado,
        url_pagamento: linkSanitizado.url_pagamento,
      })
    }

    if (action === 'consultar_link_lojista') {
      const linkId = cleanText(req.body?.link_id, 64)
      if (!linkId) {
        return res.status(400).json({ error: 'Identificação do link inválida.' })
      }

      const { data: linkRow, error: errLink } = await supabaseAdmin
        .from('cobrancas_link')
        .select('*')
        .eq('id', linkId)
        .eq('loja_id', lojaId)
        .maybeSingle()
      if (errLink) throw errLink
      if (!linkRow) {
        return res.status(404).json({ error: 'Cobrança não encontrada nesta loja.' })
      }

      const freshLink = await syncLinkWithAsaasIfPending({
        supabaseAdmin,
        env,
        link: linkRow,
      })

      return res.status(200).json({
        ok: true,
        link: sanitizeMerchantLink(freshLink, origin),
      })
    }

    if (action === 'cancelar_link') {
      const linkId = cleanText(req.body?.link_id, 64)
      if (!linkId) {
        return res.status(400).json({ error: 'Identificação do link inválida.' })
      }

      const { data: linkRow } = await supabaseAdmin
        .from('cobrancas_link')
        .select('*')
        .eq('id', linkId)
        .eq('loja_id', lojaId)
        .maybeSingle()
      if (!linkRow) {
        return res.status(404).json({ error: 'Cobrança não encontrada nesta loja.' })
      }
      if (linkRow.status === 'pago') {
        return res.status(409).json({ error: 'Este link já foi pago e não pode ser cancelado.' })
      }

      if (linkRow.asaas_payment_id) {
        const { data: contaAsaas } = await supabaseAdmin
          .from('site_asaas_contas')
          .select('asaas_api_key')
          .eq('loja_id', lojaId)
          .maybeSingle()
        const checkKey = contaAsaas?.asaas_api_key || String(env.ASAAS_API_KEY || '').trim()
        if (checkKey) {
          await asaasRequest({
            baseUrl: getAsaasBaseUrl(env),
            apiKey: checkKey,
            path: `/payments/${linkRow.asaas_payment_id}`,
            method: 'DELETE',
          }).catch(() => null)
        }
      }

      await supabaseAdmin.rpc('liberar_estoque_cobranca_link', {
        p_link_id: linkRow.id,
        p_novo_status: 'cancelado',
      })

      return res.status(200).json({ ok: true })
    }

    return res.status(400).json({ error: 'Ação inválida.' })
  } catch (error) {
    console.error('Erro em api/cobranca-link:', error)
    return res.status(500).json({ error: error?.message || 'Erro interno na Cobrança por Link.' })
  }
}
