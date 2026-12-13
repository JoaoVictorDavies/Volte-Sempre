import { authenticateSupabaseRequest } from '../lib/supabaseServerAuth.js'
import { cleanString, runMidiaAnalysisInference } from '../lib/bentoCore.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const env = globalThis.process?.env || {}
  const geminiApiKey = env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY

  const auth = await authenticateSupabaseRequest(req, { env, routeName: 'analisar-produto' })
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, code: auth.code })
  }

  if (!geminiApiKey) {
    return res.status(500).json({
      error: 'Chave GEMINI_API_KEY não configurada no servidor da Vercel.',
    })
  }

  const { imageBase64, mimeType, codigoBarras } = req.body || {}
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    return res.status(400).json({ error: 'Nenhuma imagem enviada para análise.' })
  }
  if (imageBase64.length > 20_000_000) {
    return res.status(413).json({ error: 'O arquivo enviado é muito grande. Tente enviar um arquivo menor.' })
  }

  const isPdf = mimeType === 'application/pdf'
  const safeMimeType = isPdf
    ? 'application/pdf'
    : (typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg')

  const supabase = auth.supabaseUser
  const authData = { user: auth.user }

  try {
    let profileResult = await supabase
      .from('usuarios')
      .select('loja_id, role, ativo, permissoes')
      .eq('id', authData.user.id)
      .maybeSingle()

    if (profileResult.error && profileResult.error.code === '42703') {
      profileResult = await supabase
        .from('usuarios')
        .select('loja_id, role, ativo')
        .eq('id', authData.user.id)
        .maybeSingle()
    }

    if (profileResult.error) throw profileResult.error
    const profile = profileResult.data
    if (!profile?.ativo) {
      return res.status(403).json({ error: 'Perfil ativo da loja não encontrado.' })
    }

    const permitido = profile.role === 'dono'
      || Boolean(profile.permissoes?.agente_ia)
      || Boolean(profile.permissoes?.cadastro_produto)
    if (!permitido) {
      return res.status(403).json({
        error: 'Você não tem permissão para analisar produtos por imagem.',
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
        error: preCheck.data.mensagem || 'Uso de IA indisponível no momento.',
        motivo: preCheck.data.motivo,
      })
    }

    const aiRes = await runMidiaAnalysisInference({
      supabase,
      env,
      apiKey: geminiApiKey,
      profile,
      base64Data: imageBase64,
      mimeType: safeMimeType,
      codigoBarras: cleanString(codigoBarras, 64),
    })

    try {
      await supabase.rpc('verificar_e_registrar_uso_ia', {
        p_tokens: aiRes.tokenCount || 400,
        p_somente_verificar: false,
      })
    } catch (usageErr) {
      console.warn('Não foi possível registrar consumo de tokens da análise visual:', usageErr)
    }

    if (!aiRes.imagemValida) {
      return res.status(200).json({
        eh_produto_valido: false,
        qualidade_imagem: aiRes.qualidadeImagem || 'borrada',
        motivo_invalida: aiRes.motivoInvalida || 'A imagem está ilegível ou não mostra um produto válido.',
        nome: '',
        marca: '',
        setor: '',
        volume_peso: '',
        caracteristicas: '',
        data_validade: '',
        setor_id_sugerido: null,
        marca_id_sugerida: null,
        modelo_usado: aiRes.modelUsed,
        fallback_ativo: aiRes.fallbackUsed,
      })
    }

    return res.status(200).json({
      eh_produto_valido: true,
      qualidade_imagem: aiRes.qualidadeImagem || 'boa',
      motivo_invalida: '',
      ...(aiRes.dadosExtraidos || {}),
      modelo_usado: aiRes.modelUsed,
      fallback_ativo: aiRes.fallbackUsed,
    })
  } catch (error) {
    console.error('Erro na análise visual de produto:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível analisar a imagem do produto.',
    })
  }
}
