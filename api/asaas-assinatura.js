import { createClient } from '@supabase/supabase-js'

const PLAN_CATALOG = {
  essencial: { codigo: 'essencial', nome: 'Plano Essencial', valor: 197.9 },
  escala: { codigo: 'escala', nome: 'Plano Escala', valor: 497.9 },
}

const ALLOWED_METHODS = new Set(['PIX_AUTOMATICO', 'CREDIT_CARD'])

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

async function fetchFirstSubscriptionPayment({ baseUrl, apiKey, subscriptionId }) {
  const path = `/subscriptions/${subscriptionId}/payments?limit=1`
  const firstTry = await asaasRequest({ baseUrl, apiKey, path }).catch(() => ({ data: [] }))
  if (Array.isArray(firstTry?.data) && firstTry.data.length > 0) {
    return firstTry.data[0]
  }

  await new Promise((resolve) => setTimeout(resolve, 600))
  const secondTry = await asaasRequest({ baseUrl, apiKey, path }).catch(() => ({ data: [] }))
  return Array.isArray(secondTry?.data) ? (secondTry.data[0] || null) : null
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

    if (req.method === 'GET') {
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
        asaas_configurado: Boolean(asaasApiKey && serviceRoleKey),
        ambiente,
      })
    }

    // POST: criar ou atualizar assinatura recorrente no Asaas
    if (!asaasApiKey || !serviceRoleKey) {
      return res.status(503).json({
        error:
          'Integração Asaas aguardando credenciais na Vercel (ASAAS_API_KEY e SUPABASE_SERVICE_ROLE_KEY). Consulte o checklist de configuração.',
      })
    }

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

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data: assinaturaAtual } = await supabaseAdmin
      .from('assinaturas_loja')
      .select('*')
      .eq('loja_id', profile.loja_id)
      .maybeSingle()

    const baseUrl = getAsaasBaseUrl(env)

    // 1. Localiza ou cria cliente no Asaas (validando se customerId salvo existe no ambiente atual)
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

    // 2. Cancela assinatura anterior se houver troca de plano ou método
    if (assinaturaAtual?.asaas_subscription_id) {
      await asaasRequest({
        baseUrl,
        apiKey: asaasApiKey,
        path: `/subscriptions/${assinaturaAtual.asaas_subscription_id}`,
        method: 'DELETE',
      }).catch(() => null)
    }

    const externalReference = `${profile.loja_id}|${plano.codigo}|${metodoPagamento}`.slice(0, 100)

    const subscriptionBody = {
      customer: customerId,
      billingType: metodoPagamento === 'CREDIT_CARD' ? 'CREDIT_CARD' : 'PIX',
      value: plano.valor,
      nextDueDate: getTodayIsoBr(),
      cycle: 'MONTHLY',
      description: `Volte!Sempre - ${plano.nome} (${profile.lojas?.nome || 'Loja'})`.slice(0, 255),
      externalReference,
      ...(cardPayload || {}),
      ...(req.headers['x-forwarded-for']
        ? { remoteIp: String(req.headers['x-forwarded-for']).split(',')[0].trim() }
        : {}),
    }

    const subscription = await asaasRequest({
      baseUrl,
      apiKey: asaasApiKey,
      path: '/subscriptions',
      method: 'POST',
      body: subscriptionBody,
    })

    // 3. Consulta a primeira cobrança gerada pela assinatura recorrente
    const firstPayment = await fetchFirstSubscriptionPayment({
      baseUrl,
      apiKey: asaasApiKey,
      subscriptionId: subscription.id,
    })
    const checkoutUrl = firstPayment?.invoiceUrl || firstPayment?.bankSlipUrl || null
    const pagoNaHora = firstPayment && (firstPayment.status === 'CONFIRMED' || firstPayment.status === 'RECEIVED')

    const now = new Date()
    const nextMonth = new Date(now.getTime() + 30 * 86400000)

    const assinaturaPatch = {
      loja_id: profile.loja_id,
      plano_codigo: plano.codigo,
      metodo_pagamento: metodoPagamento,
      valor_mensal: plano.valor,
      asaas_customer_id: customerId,
      asaas_subscription_id: subscription.id,
      asaas_checkout_url: checkoutUrl,
      atualizado_em: now.toISOString(),
      ...(pagoNaHora
        ? {
          status: 'ativa',
          inadimplente_desde: null,
          ciclo_atual_inicio: now.toISOString(),
          ciclo_atual_fim: nextMonth.toISOString(),
          excedente_estoque_desde: plano.codigo === 'escala' ? null : assinaturaAtual?.excedente_estoque_desde || null,
        }
        : {}),
    }

    const { error: upsertAssinaturaError } = await supabaseAdmin
      .from('assinaturas_loja')
      .upsert(assinaturaPatch, { onConflict: 'loja_id' })
    if (upsertAssinaturaError) throw upsertAssinaturaError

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
        pago_em: pagoNaHora ? now.toISOString() : null,
        invoice_url: checkoutUrl,
        atualizado_em: now.toISOString(),
      }, { onConflict: 'asaas_payment_id' })
      if (upsertFaturaError) throw upsertFaturaError
    }

    const updatedStatus = await supabaseUser.rpc('obter_status_assinatura_loja')

    return res.status(200).json({
      success: true,
      subscription_id: subscription.id,
      checkout_url: checkoutUrl,
      status_pagamento: firstPayment?.status || 'PENDING',
      status: updatedStatus.data || null,
    })
  } catch (error) {
    console.error('Erro na assinatura Asaas:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível processar a assinatura recorrente.',
    })
  }
}
