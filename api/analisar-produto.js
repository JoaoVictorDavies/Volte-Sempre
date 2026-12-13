import { authenticateSupabaseRequest } from '../lib/supabaseServerAuth.js'
import { generateWithModelFallback } from '../lib/geminiResilient.js'

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function normalizeDate(value) {
  if (!value || typeof value !== 'string') return ''
  const trimmed = value.trim()
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (isoMatch) {
    const [, yStr, mStr, dStr] = isoMatch
    const y = Number(yStr)
    const m = Number(mStr)
    const d = Number(dStr)
    const dt = new Date(y, m - 1, d)
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return `${yStr}-${mStr}-${dStr}`
    }
    return ''
  }

  const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (brMatch) {
    const [, dStr, mStr, yStr] = brMatch
    const y = Number(yStr)
    const m = Number(mStr)
    const d = Number(dStr)
    const dt = new Date(y, m - 1, d)
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return `${yStr}-${mStr}-${dStr}`
    }
  }
  return ''
}

function cleanString(value, maxLen = 180) {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLen)
}

function buildPrompt({ setores, marcas, codigoBarras, isPdf = false }) {
  const setoresLista = setores.map((s) => s.nome).filter(Boolean)
  const marcasLista = marcas.map((m) => m.nome).filter(Boolean)

  return `Você é o Bento, analista experiente de catálogo do Volte!Sempre.
Analise ${isPdf ? 'este documento PDF/nota de produto' : 'a foto da embalagem do produto'} enviada pelo lojista.
${codigoBarras ? `Código de barras bipado pelo operador: ${codigoBarras}` : 'Nenhum código de barras foi informado.'}

Setores já cadastrados nesta loja: ${setoresLista.length > 0 ? setoresLista.join(', ') : '(nenhum ainda)'}
Marcas já cadastradas nesta loja: ${marcasLista.length > 0 ? marcasLista.join(', ') : '(nenhuma ainda)'}

REGRAS RÍGIDAS DE EXTRAÇÃO:
1. Extraia APENAS informações que estejam claramente visíveis ${isPdf ? 'no documento/nota' : 'na imagem da embalagem/rótulo'}.
2. NUNCA invente, adivinhe ou suponha dados não visíveis. Se um campo não estiver legível, retorne "".
3. Para "setor", prefira escolher o nome exato de um dos setores já cadastrados na loja se houver compatibilidade clara; se não houver compatibilidade, sugira o nome mais coerente (ex: "Perfumaria", "Cosméticos", "Cuidados Pessoais", "Maquiagem", "Suplementos", "Alimentos", "Bebidas", "Limpeza", etc.) ou "" se não for possível identificar o tipo de produto.
4. Para "marca", prefira o nome exato da marca já cadastrada na loja se corresponder ao visível; se for uma marca nova legível, retorne o nome dela; se nenhuma marca estiver legível, retorne "".
5. Para "data_validade", retorne no formato YYYY-MM-DD somente se a validade estiver claramente legível; caso contrário retorne "".

Retorne EXCLUSIVAMENTE um objeto JSON válido com estas exatas 6 chaves:
{
  "nome": "Nome completo visível do produto (ex: Colônia Volte Essências 100ml), ou string vazia se ilegível",
  "marca": "Marca visível, ou string vazia se ilegível",
  "setor": "Setor correspondente da loja ou sugerido, ou string vazia se incerto",
  "volume_peso": "Conteúdo líquido visível (ex: 100ml, 200g, 60 cápsulas), ou string vazia",
  "caracteristicas": "Breve observação útil visível (ex: Desodorante Colônia, Hidratante Corporal, Sem Açúcar), ou string vazia",
  "data_validade": "YYYY-MM-DD se visível e legível, ou string vazia"
}`
}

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

    const [resSetores, resMarcas] = await Promise.all([
      supabase.from('setores').select('id, nome').eq('loja_id', profile.loja_id).order('nome'),
      supabase.from('marcas').select('id, nome, setor_id').eq('loja_id', profile.loja_id).order('nome'),
    ])

    const setores = resSetores.data || []
    const marcas = resMarcas.data || []

    const prompt = buildPrompt({
      setores,
      marcas,
      codigoBarras: cleanString(codigoBarras, 64),
      isPdf,
    })

    const imagePart = {
      inlineData: {
        data: imageBase64,
        mimeType: safeMimeType,
      },
    }

    const aiRes = await generateWithModelFallback({
      apiKey: geminiApiKey,
      env,
      contents: [prompt, imagePart],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
      timeoutMs: 25000,
      routeName: 'analisar-produto',
    })
    const result = aiRes.result
    const responseText = result.response.text()
    const jsonMatch = responseText.match(/\{[\s\S]*\}/)
    if (!jsonMatch) {
      throw new Error('A IA não retornou um formato JSON válido.')
    }

    const rawParsed = JSON.parse(jsonMatch[0])
    const nome = cleanString(rawParsed.nome, 160)
    const marca = cleanString(rawParsed.marca, 100)
    const setor = cleanString(rawParsed.setor, 100)
    const volumePeso = cleanString(rawParsed.volume_peso, 60)
    const caracteristicas = cleanString(rawParsed.caracteristicas, 180)
    const dataValidade = normalizeDate(rawParsed.data_validade)

    const setorNorm = normalizeText(setor)
    const marcaNorm = normalizeText(marca)

    const setorMatch = setorNorm
      ? setores.find(
        (s) => normalizeText(s.nome) === setorNorm
          || normalizeText(s.nome).includes(setorNorm)
          || setorNorm.includes(normalizeText(s.nome)),
      )
      : null

    const marcaMatch = marcaNorm
      ? marcas.find((m) => {
        const matchNome = normalizeText(m.nome) === marcaNorm
          || normalizeText(m.nome).includes(marcaNorm)
          || marcaNorm.includes(normalizeText(m.nome))
        if (!matchNome) return false
        return setorMatch ? m.setor_id === setorMatch.id : true
      }) || marcas.find((m) => normalizeText(m.nome) === marcaNorm)
      : null

    const resolvedSetorId = setorMatch?.id || marcaMatch?.setor_id || null

    const tokenCount = Number(result.response.usageMetadata?.totalTokenCount) || 400
    try {
      await supabase.rpc('verificar_e_registrar_uso_ia', {
        p_tokens: tokenCount,
        p_somente_verificar: false,
      })
    } catch (usageErr) {
      console.warn('Não foi possível registrar consumo de tokens da análise visual:', usageErr)
    }

    return res.status(200).json({
      nome,
      marca,
      setor,
      volume_peso: volumePeso,
      caracteristicas,
      data_validade: dataValidade,
      setor_id_sugerido: resolvedSetorId,
      marca_id_sugerida: marcaMatch?.id || null,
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
