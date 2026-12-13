import { authenticateSupabaseRequest } from '../lib/supabaseServerAuth.js'
import { runAgenteCatalogoInference } from '../lib/bentoCore.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const env = globalThis.process?.env || {}
  const geminiApiKey = env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY

  const auth = await authenticateSupabaseRequest(req, { env, routeName: 'agente-volte' })
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, code: auth.code })
  }

  if (!geminiApiKey) {
    return res.status(500).json({
      error: 'Chave GEMINI_API_KEY não configurada no servidor da Vercel.',
    })
  }

  const supabase = auth.supabaseUser
  const authData = { user: auth.user }

  try {
    let profileResult = await supabase
      .from('usuarios')
      .select('loja_id, role, ativo, permissoes, lojas(nome)')
      .eq('id', authData.user.id)
      .maybeSingle()

    if (profileResult.error && profileResult.error.code === '42703') {
      profileResult = await supabase
        .from('usuarios')
        .select('loja_id, role, ativo, lojas(nome)')
        .eq('id', authData.user.id)
        .maybeSingle()
    }

    if (profileResult.error) throw profileResult.error
    const profile = profileResult.data
    if (!profile?.ativo) {
      return res.status(403).json({ error: 'Perfil ativo da loja não encontrado.' })
    }

    const modo = req.body?.modo === 'organizar_catalogo' ? 'organizar_catalogo' : 'padrao'
    const isCatalogoMode = modo === 'organizar_catalogo'

    const podeUsarAgente = profile.role === 'dono'
      || Boolean(profile.permissoes?.agente_ia)
      || (isCatalogoMode && Boolean(profile.permissoes?.organizacao_catalogo))
    if (!podeUsarAgente) {
      return res.status(403).json({
        error: 'Você não tem permissão para utilizar o Bento nesta área.',
      })
    }

    const preCheck = await supabase.rpc('verificar_e_registrar_uso_ia', {
      p_tokens: 0,
      p_somente_verificar: true,
    })
    if (preCheck.error && preCheck.error.code !== '42883') {
      throw preCheck.error
    }
    if (preCheck.data && preCheck.data.permitido === false) {
      const statusCode = preCheck.data.motivo === 'rate_limit' ? 429 : 403
      return res.status(statusCode).json({
        error: preCheck.data.mensagem || 'Uso do Agente Volte AI indisponível no momento.',
        motivo: preCheck.data.motivo,
      })
    }

    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : []
    const messages = rawMessages
      .filter((msg) => msg && (msg.role === 'user' || msg.role === 'assistant') && typeof msg.text === 'string')
      .map((msg) => ({ role: msg.role, text: msg.text.trim().slice(0, 2000) }))
      .filter((msg) => msg.text.length > 0)
      .slice(-16)

    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      return res.status(400).json({ error: 'Envie uma mensagem válida para o agente.' })
    }

    const aiRes = await runAgenteCatalogoInference({
      supabase,
      env,
      apiKey: geminiApiKey,
      profile,
      messages,
      isCatalogoMode,
    })

    let usageData = null
    if (!aiRes.blocked) {
      try {
        const usageRes = await supabase.rpc('verificar_e_registrar_uso_ia', {
          p_tokens: aiRes.tokenCount || 350,
          p_somente_verificar: false,
        })
        usageData = usageRes.data || null
      } catch (usageErr) {
        console.warn('Não foi possível registrar o consumo de tokens de IA:', usageErr)
      }
    }

    return res.status(200).json({
      reply: aiRes.reply,
      proposed_action: aiRes.proposedAction,
      usage: profile.role === 'dono' ? usageData : null,
      modelo_usado: aiRes.modelUsed,
      fallback_ativo: aiRes.fallbackUsed,
    })
  } catch (error) {
    console.error('Erro no Agente Volte AI:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível processar a solicitação do Agente Volte AI.',
    })
  }
}
