const MODULOS_SUPORTADOS = new Set([
  'pdv',
  'estoque',
  'validades',
  'financeiro',
  'fiado',
  'equipe',
  'agente_ia',
  'cadastro_produto',
  'organizacao_catalogo',
  'planos',
  'sistema',
])

function resolveAbsoluteUrl(env, pathOrUrl) {
  if (!pathOrUrl || typeof pathOrUrl !== 'string') return undefined
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  const baseUrl = env?.VITE_APP_URL || env?.APP_URL || (env?.VERCEL_URL ? `https://${env.VERCEL_URL}` : '')
  if (!baseUrl) return undefined
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const cleanPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`
  return `${cleanBase}${cleanPath}`
}

function userCanReceiveModule(usuario, modulo, { onlyOwner = false } = {}) {
  if (!usuario?.ativo) return false
  if (onlyOwner || modulo === 'planos') {
    return usuario.role === 'dono'
  }
  if (modulo === 'sistema') {
    return true
  }
  if (usuario.role === 'dono') return true
  return Boolean(usuario.permissoes?.[modulo])
}

export async function sendModularNotification({
  supabaseAdmin,
  env,
  lojaId,
  modulo = 'pdv',
  titulo,
  mensagem,
  url = null,
  onlyUserId = null,
  excludeUserId = null,
  onlyOwner = false,
}) {
  const safeEnv = env || globalThis.process?.env || {}
  const appId = safeEnv.VITE_ONESIGNAL_APP_ID || safeEnv.ONESIGNAL_APP_ID
  const restApiKey = safeEnv.ONESIGNAL_REST_API_KEY

  if (!appId || !restApiKey) {
    return {
      success: false,
      sent: 0,
      skippedReason: 'ONESIGNAL_NOT_CONFIGURED',
    }
  }

  if (!supabaseAdmin || !lojaId || !titulo || !mensagem) {
    return { success: false, sent: 0, skippedReason: 'INVALID_PARAMS' }
  }

  const normalizedModulo = MODULOS_SUPORTADOS.has(modulo) ? modulo : 'pdv'

  const [resDevices, resUsers] = await Promise.all([
    supabaseAdmin
      .from('onesignal_dispositivos')
      .select('usuario_id, subscription_id, external_id')
      .eq('loja_id', lojaId)
      .eq('ativo', true),
    supabaseAdmin
      .from('usuarios')
      .select('id, role, ativo, permissoes')
      .eq('loja_id', lojaId)
      .eq('ativo', true),
  ])

  if (resDevices.error) throw resDevices.error
  if (resUsers.error) throw resUsers.error

  const usersById = new Map((resUsers.data || []).map((u) => [u.id, u]))
  const allowedUserIds = new Set()

  for (const usuario of resUsers.data || []) {
    if (onlyUserId && usuario.id !== onlyUserId) continue
    if (excludeUserId && usuario.id === excludeUserId) continue
    if (userCanReceiveModule(usuario, normalizedModulo, { onlyOwner })) {
      allowedUserIds.add(usuario.id)
    }
  }

  const subscriptionIds = [
    ...new Set(
      (resDevices.data || [])
        .filter((dev) => {
          const targetUser = usersById.get(dev.usuario_id)
          return targetUser && allowedUserIds.has(targetUser.id) && Boolean(dev.subscription_id)
        })
        .map((dev) => String(dev.subscription_id).trim()),
    ),
  ]

  if (subscriptionIds.length === 0) {
    return {
      success: true,
      sent: 0,
      recipients: allowedUserIds.size,
      skippedReason: 'NO_ACTIVE_SUBSCRIPTIONS',
    }
  }

  const authHeader = restApiKey.startsWith('os_v2_')
    ? `Key ${restApiKey}`
    : `Basic ${restApiKey}`

  const resolvedUrl = resolveAbsoluteUrl(safeEnv, url)

  const payload = {
    app_id: String(appId).trim(),
    include_subscription_ids: subscriptionIds,
    target_channel: 'push',
    headings: { pt: titulo, en: titulo },
    contents: { pt: mensagem, en: mensagem },
    ...(resolvedUrl ? { url: resolvedUrl } : {}),
    data: {
      loja_id: lojaId,
      modulo: normalizedModulo,
      path: url || null,
    },
  }

  const response = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: authHeader,
    },
    body: JSON.stringify(payload),
  })

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    console.error('OneSignal notification rejected:', data)
    return {
      success: false,
      sent: 0,
      error: data?.errors?.[0] || 'O provedor OneSignal rejeitou o envio.',
    }
  }

  const invalidIds = [
    ...(Array.isArray(data?.errors?.invalid_subscription_ids) ? data.errors.invalid_subscription_ids : []),
    ...(Array.isArray(data?.errors?.invalid_player_ids) ? data.errors.invalid_player_ids : []),
  ].filter(Boolean)

  if (invalidIds.length > 0) {
    try {
      await supabaseAdmin
        .from('onesignal_dispositivos')
        .update({ ativo: false, atualizado_em: new Date().toISOString() })
        .eq('loja_id', lojaId)
        .in('subscription_id', invalidIds)
    } catch (cleanupErr) {
      console.warn('Falha ao limpar subscription_ids inválidos:', cleanupErr)
    }
  }

  return {
    success: true,
    sent: Number(data?.recipients || subscriptionIds.length),
    id: data?.id || null,
  }
}
