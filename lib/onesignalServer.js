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
  const baseUrl =
    env?.VITE_APP_URL
    || env?.APP_URL
    || (env?.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : '')
    || (env?.VERCEL_URL ? `https://${env.VERCEL_URL}` : '')
  if (!baseUrl) return undefined
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const cleanPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`
  return `${cleanBase}${cleanPath}`
}

const CATEGORY_META = {
  venda: {
    icon: '/icons/notif-venda.png',
    subtitulo: 'Venda realizada',
    tone: 'venda',
  },
  caixa: {
    icon: '/icons/notif-caixa.png',
    subtitulo: 'Movimentação de caixa',
    tone: 'info',
  },
  estoque_esgotado: {
    icon: '/icons/notif-alerta.png',
    subtitulo: 'Estoque esgotado',
    tone: 'alerta',
  },
  validade: {
    icon: '/icons/notif-estoque.png',
    subtitulo: 'Controle de validades',
    tone: 'alerta',
  },
  bento: {
    icon: '/icons/notif-bento.png',
    subtitulo: 'Bento IA',
    tone: 'bento',
  },
  relatorio: {
    icon: '/icons/notif-bento.png',
    subtitulo: 'Relatório financeiro',
    tone: 'info',
  },
  assinatura_alerta: {
    icon: '/icons/notif-alerta.png',
    subtitulo: 'Assinatura e cobrança',
    tone: 'alerta',
  },
  equipe: {
    icon: '/icons/notif-equipe.png',
    subtitulo: 'Equipe conectada',
    tone: 'info',
  },
  fiado: {
    icon: '/icons/notif-alerta.png',
    subtitulo: 'Fichas e fiado',
    tone: 'alerta',
  },
  cadastro: {
    icon: '/icons/notif-estoque.png',
    subtitulo: 'Catálogo e estoque',
    tone: 'info',
  },
}

const MODULE_DEFAULT_CATEGORY = {
  pdv: 'venda',
  estoque: 'cadastro',
  validades: 'validade',
  financeiro: 'relatorio',
  agente_ia: 'bento',
  planos: 'assinatura_alerta',
  equipe: 'equipe',
  fiado: 'fiado',
  cadastro_produto: 'cadastro',
  organizacao_catalogo: 'cadastro',
  sistema: 'cadastro',
}

function resolveNotificationMeta(modulo, categoria, tone, subtitulo) {
  const resolvedCategory = categoria || MODULE_DEFAULT_CATEGORY[modulo] || 'cadastro'
  const preset = CATEGORY_META[resolvedCategory] || CATEGORY_META.cadastro
  return {
    categoria: resolvedCategory,
    iconPath: preset.icon || '/icons/volte-icon-192.png',
    badgePath: '/icons/volte-badge-96.png',
    subtitulo: subtitulo || preset.subtitulo,
    tone: tone || preset.tone || 'info',
  }
}

function userCanReceiveModule(usuario, modulo, { onlyOwner = false, broadcastAll = false } = {}) {
  if (!usuario?.ativo) return false
  if (onlyOwner || modulo === 'planos') {
    return usuario.role === 'dono'
  }
  if (broadcastAll || modulo === 'sistema') {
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
  onlySubscriptionId = null,
  deviceOnly = false,
  onlyOwner = false,
  broadcastAll = false,
  categoria = null,
  tone = null,
  subtitulo = null,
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

  const cleanOnlySubId = typeof onlySubscriptionId === 'string' ? onlySubscriptionId.trim() : ''
  if (deviceOnly && !cleanOnlySubId) {
    return {
      success: true,
      sent: 0,
      recipients: 0,
      skippedReason: 'NO_DEVICE_SUBSCRIPTION',
    }
  }

  const normalizedModulo = MODULOS_SUPORTADOS.has(modulo) ? modulo : 'pdv'
  const meta = resolveNotificationMeta(normalizedModulo, categoria, tone, subtitulo)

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
    if (userCanReceiveModule(usuario, normalizedModulo, { onlyOwner, broadcastAll })) {
      allowedUserIds.add(usuario.id)
    }
  }

  // Modo estrito para aparelho solicitante: valida que a subscription pertence a esta loja/usuário autorizado
  // e envia EXCLUSIVAMENTE para esse subscription_id (nunca faz fallback por external_id/alias)
  if (cleanOnlySubId) {
    const devMatch = (resDevices.data || []).find(
      (dev) => String(dev.subscription_id || '').trim() === cleanOnlySubId && allowedUserIds.has(dev.usuario_id),
    )
    if (!devMatch) {
      return {
        success: true,
        sent: 0,
        recipients: 0,
        skippedReason: 'DEVICE_SUBSCRIPTION_NOT_REGISTERED',
      }
    }
  }

  const allowedExternalIds = cleanOnlySubId
    ? []
    : [
        ...new Set(
          [
            ...allowedUserIds,
            ...(resDevices.data || [])
              .filter((dev) => allowedUserIds.has(dev.usuario_id) && Boolean(dev.external_id))
              .map((dev) => String(dev.external_id).trim()),
          ].filter(Boolean),
        ),
      ]

  const allowedDevices = cleanOnlySubId
    ? [{ subscription_id: cleanOnlySubId, usuario_id: onlyUserId }]
    : (resDevices.data || []).filter((dev) => {
        const targetUser = usersById.get(dev.usuario_id)
        return targetUser && allowedUserIds.has(targetUser.id) && Boolean(dev.subscription_id)
      })

  const subscriptionIds = cleanOnlySubId
    ? [cleanOnlySubId]
    : [...new Set(allowedDevices.map((dev) => String(dev.subscription_id).trim()))]

  if (allowedExternalIds.length === 0 && subscriptionIds.length === 0) {
    return {
      success: true,
      sent: 0,
      recipients: 0,
      skippedReason: 'NO_ACTIVE_RECIPIENTS',
    }
  }

  const authHeader = restApiKey.startsWith('os_v2_')
    ? `Key ${restApiKey}`
    : `Basic ${restApiKey}`

  const resolvedUrl = resolveAbsoluteUrl(safeEnv, url)
  const iconUrl = resolveAbsoluteUrl(safeEnv, meta.iconPath)
  const badgeUrl = resolveAbsoluteUrl(safeEnv, meta.badgePath)

  const basePayload = {
    app_id: String(appId).trim(),
    target_channel: 'push',
    headings: { pt: titulo, en: titulo },
    contents: { pt: mensagem, en: mensagem },
    subtitle: { pt: meta.subtitulo, en: meta.subtitulo },
    ...(iconUrl
      ? {
          chrome_web_icon: iconUrl,
          firefox_icon: iconUrl,
          large_icon: iconUrl,
        }
      : {}),
    ...(badgeUrl ? { chrome_web_badge: badgeUrl } : {}),
    android_group: `volte_${lojaId}_${meta.categoria}`,
    android_visibility: 1,
    priority: 10,
    ttl: 86400,
    ...(resolvedUrl ? { web_url: resolvedUrl } : {}),
    data: {
      loja_id: lojaId,
      modulo: normalizedModulo,
      categoria: meta.categoria,
      tone: meta.tone,
      subtitulo: meta.subtitulo,
      path: url || null,
      icon: iconUrl || meta.iconPath,
    },
  }

  const postToOneSignal = async (targetBody) => {
    const resp = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({ ...basePayload, ...targetBody }),
    })
    const json = await resp.json().catch(() => ({}))
    return { ok: resp.ok, data: json }
  }

  let totalSent = 0
  let lastId = null
  let lastError = null

  if (allowedExternalIds.length > 0) {
    const primary = await postToOneSignal({
      include_aliases: { external_id: allowedExternalIds },
    })

    if (primary.ok) {
      totalSent += primary.data?.recipients !== undefined
        ? Number(primary.data.recipients || 0)
        : (primary.data?.id ? allowedExternalIds.length : 0)
      lastId = primary.data?.id || lastId
    } else {
      console.error('OneSignal external_id dispatch failed:', primary.data)
      lastError = primary.data?.errors?.[0] || 'O provedor OneSignal rejeitou o envio por alias.'
    }

    const invalidAliasIds = new Set(
      Array.isArray(primary.data?.errors?.invalid_aliases?.external_id)
        ? primary.data.errors.invalid_aliases.external_id
        : [],
    )

    if ((!primary.ok || totalSent === 0) && subscriptionIds.length > 0) {
      const fallback = await postToOneSignal({ include_subscription_ids: subscriptionIds })
      if (fallback.ok) {
        totalSent += Number(fallback.data?.recipients || subscriptionIds.length)
        lastId = fallback.data?.id || lastId
        await cleanupInvalidSubscriptions(supabaseAdmin, lojaId, fallback.data)
      } else if (!lastError) {
        lastError = fallback.data?.errors?.[0] || 'O provedor OneSignal rejeitou o envio.'
      }
    } else if (invalidAliasIds.size > 0 && allowedDevices.length > 0) {
      const missingSubIds = [
        ...new Set(
          allowedDevices
            .filter((dev) => invalidAliasIds.has(dev.usuario_id))
            .map((dev) => String(dev.subscription_id).trim()),
        ),
      ]
      if (missingSubIds.length > 0) {
        const partialFallback = await postToOneSignal({ include_subscription_ids: missingSubIds })
        if (partialFallback.ok) {
          totalSent += Number(partialFallback.data?.recipients || missingSubIds.length)
          lastId = partialFallback.data?.id || lastId
          await cleanupInvalidSubscriptions(supabaseAdmin, lojaId, partialFallback.data)
        }
      }
    }
  } else if (subscriptionIds.length > 0) {
    const subOnly = await postToOneSignal({ include_subscription_ids: subscriptionIds })
    if (subOnly.ok) {
      totalSent += Number(subOnly.data?.recipients || subscriptionIds.length)
      lastId = subOnly.data?.id || lastId
      await cleanupInvalidSubscriptions(supabaseAdmin, lojaId, subOnly.data)
    } else {
      console.error('OneSignal subscription_id dispatch failed:', subOnly.data)
      lastError = subOnly.data?.errors?.[0] || 'O provedor OneSignal rejeitou o envio.'
    }
  }

  if (totalSent === 0 && lastError) {
    return {
      success: false,
      sent: 0,
      error: lastError,
    }
  }

  return {
    success: true,
    sent: totalSent,
    id: lastId,
    recipients: allowedUserIds.size,
  }
}

async function cleanupInvalidSubscriptions(supabaseAdmin, lojaId, data) {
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
}
