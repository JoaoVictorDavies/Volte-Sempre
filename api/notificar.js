import { createClient } from '@supabase/supabase-js'
import { sendModularNotification } from '../lib/onesignalServer.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const authorization = req.headers.authorization
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return res.status(401).json({ error: 'Autenticação obrigatória.' })

  const env = globalThis.process?.env || {}
  const supabaseUrl = env.VITE_SUPABASE_URL
  const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY
  const supabaseServiceKey = env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    return res.status(500).json({ error: 'Configuração do Supabase incompleta no servidor.' })
  }

  const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const supabaseAdmin = supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    : supabaseUser

  try {
    const { data: authData, error: authError } = await supabaseUser.auth.getUser(token)
    if (authError || !authData?.user) {
      return res.status(401).json({ error: 'Sessão inválida ou expirada.' })
    }

    let profileResult = await supabaseAdmin
      .from('usuarios')
      .select('id, loja_id, nome, role, ativo, permissoes')
      .eq('id', authData.user.id)
      .maybeSingle()

    if (profileResult.error && profileResult.error.code === '42703') {
      profileResult = await supabaseAdmin
        .from('usuarios')
        .select('id, loja_id, nome, role, ativo')
        .eq('id', authData.user.id)
        .maybeSingle()
    }

    if (profileResult.error) throw profileResult.error
    const profile = profileResult.data
    if (!profile?.ativo) {
      return res.status(403).json({ error: 'Perfil ativo da loja não encontrado.' })
    }

    const action = req.body?.action || 'enviar'

    // 1. REGISTRAR OU ATUALIZAR DISPOSITIVO DO USUÁRIO NA LOJA ATUAL
    if (action === 'registrar_dispositivo') {
      const subscriptionId = String(req.body?.subscription_id || '').trim()
      if (!subscriptionId) {
        return res.status(400).json({ error: 'subscription_id obrigatório.' })
      }
      const dispositivoNome = typeof req.body?.dispositivo_nome === 'string'
        ? req.body.dispositivo_nome.trim().slice(0, 120)
        : null
      const nowIso = new Date().toISOString()

      const upsertPayload = {
        loja_id: profile.loja_id,
        usuario_id: authData.user.id,
        external_id: authData.user.id,
        subscription_id: subscriptionId,
        dispositivo_nome: dispositivoNome,
        ativo: true,
        ultimo_ping_em: nowIso,
        atualizado_em: nowIso,
      }

      let upsertRes = await supabaseAdmin
        .from('onesignal_dispositivos')
        .upsert(upsertPayload, { onConflict: 'subscription_id' })

      if (upsertRes.error && upsertRes.error.code === '42703') {
        upsertRes = await supabaseAdmin
          .from('onesignal_dispositivos')
          .upsert({
            loja_id: profile.loja_id,
            usuario_id: authData.user.id,
            external_id: authData.user.id,
            subscription_id: subscriptionId,
            ativo: true,
            atualizado_em: nowIso,
          }, { onConflict: 'subscription_id' })
      }

      if (upsertRes.error) throw upsertRes.error
      return res.status(200).json({ success: true, registered: true })
    }

    // 2. DESATIVAR DISPOSITIVO AO SAIR DA CONTA
    if (action === 'desativar_dispositivo') {
      const subscriptionId = String(req.body?.subscription_id || '').trim()
      if (!subscriptionId) {
        return res.status(200).json({ success: true, disabled: 0 })
      }
      await supabaseAdmin
        .from('onesignal_dispositivos')
        .update({ ativo: false, atualizado_em: new Date().toISOString() })
        .eq('subscription_id', subscriptionId)
        .eq('usuario_id', authData.user.id)
      return res.status(200).json({ success: true })
    }

    // 3. TESTAR NOTIFICAÇÃO EM TODOS OS APARELHOS DO USUÁRIO ATUAL
    if (action === 'testar') {
      const result = await sendModularNotification({
        supabaseAdmin,
        env,
        lojaId: profile.loja_id,
        modulo: 'sistema',
        onlyUserId: authData.user.id,
        categoria: 'venda',
        tone: 'venda',
        subtitulo: 'Teste multi-aparelho',
        titulo: 'Volte!Sempre — Alertas ativos e sincronizados',
        mensagem: `Olá, ${profile.nome?.split(' ')[0] || 'equipe'}! Visual, som e vibração ativos no celular e no computador.`,
        url: '/inicio',
      })

      if (result.skippedReason === 'ONESIGNAL_NOT_CONFIGURED') {
        return res.status(503).json({
          error: 'Variáveis VITE_ONESIGNAL_APP_ID ou ONESIGNAL_REST_API_KEY não configuradas na Vercel.',
          skippedReason: result.skippedReason,
        })
      }
      if (result.skippedReason === 'NO_ACTIVE_RECIPIENTS' || result.skippedReason === 'NO_ACTIVE_SUBSCRIPTIONS') {
        return res.status(400).json({
          error: 'Nenhum dispositivo ativo encontrado para sua conta. Clique em "Ativar notificações" e permita os alertas no navegador.',
          skippedReason: result.skippedReason,
        })
      }
      if (!result.success) {
        return res.status(502).json({
          error: result.error || 'O provedor de notificações rejeitou o envio.',
        })
      }
      return res.status(200).json(result)
    }

    // 4. DISPARO MULTITENANT + MODULAR PARA A LOJA DO USUÁRIO AUTENTICADO
    if (req.body?.loja_id && req.body.loja_id !== profile.loja_id) {
      return res.status(403).json({ error: 'A loja informada não corresponde ao seu perfil.' })
    }

    const titulo = typeof req.body?.titulo === 'string' ? req.body.titulo.trim() : ''
    const mensagem = typeof req.body?.mensagem === 'string' ? req.body.mensagem.trim() : ''
    const modulo = typeof req.body?.modulo === 'string' ? req.body.modulo.trim() : 'pdv'
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : null
    const onlyOwner = Boolean(req.body?.only_owner || modulo === 'planos')
    const broadcastAll = Boolean(req.body?.broadcast_all)
    const onlyUserId = typeof req.body?.only_user_id === 'string' ? req.body.only_user_id.trim() || null : null
    const excludeUserId = typeof req.body?.exclude_user_id === 'string' ? req.body.exclude_user_id.trim() || null : null
    const categoria = typeof req.body?.categoria === 'string' ? req.body.categoria.trim() || null : null
    const tone = typeof req.body?.tone === 'string' ? req.body.tone.trim() || null : null
    const subtitulo = typeof req.body?.subtitulo === 'string' ? req.body.subtitulo.trim() || null : null

    if (!titulo || !mensagem || titulo.length > 120 || mensagem.length > 1000) {
      return res.status(400).json({ error: 'Título ou mensagem inválidos.' })
    }

    const result = await sendModularNotification({
      supabaseAdmin,
      env,
      lojaId: profile.loja_id,
      modulo,
      titulo,
      mensagem,
      url,
      onlyOwner,
      broadcastAll,
      onlyUserId,
      excludeUserId,
      categoria,
      tone,
      subtitulo,
    })

    if (result.skippedReason === 'ONESIGNAL_NOT_CONFIGURED') {
      return res.status(200).json({ success: false, sent: 0, skippedReason: result.skippedReason })
    }
    if (!result.success) {
      return res.status(502).json({ error: result.error || 'O provedor de notificações rejeitou o envio.' })
    }

    return res.status(200).json(result)
  } catch (error) {
    console.error('Erro ao processar notificação:', error)
    return res.status(500).json({ error: 'Não foi possível processar a notificação.' })
  }
}
