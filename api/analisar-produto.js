import { createClient } from '@supabase/supabase-js'
import { GoogleGenerativeAI } from '@google/generative-ai'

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

function buildPrompt({ setores, marcas, codigoBarras }) {
  const setoresLista = setores.map((s) => s.nome).filter(Boolean)
  const marcasLista = marcas.map((m) => m.nome).filter(Boolean)

  return `Você é um analista de catálogo de varejo/perfumaria/cosméticos.
Analise a foto da embalagem do produto enviada pelo lojista.
${codigoBarras ? `Código de barras bipado pelo operador: ${codigoBarras}` : 'Nenhum código de barras foi informado.'}

Setores já cadastrados nesta loja: ${setoresLista.length > 0 ? setoresLista.join(', ') : '(nenhum ainda)'}
Marcas já cadastradas nesta loja: ${marcasLista.length > 0 ? marcasLista.join(', ') : '(nenhuma ainda)'}

REGRAS RÍGIDAS DE EXTRAÇÃO:
1. Extraia APENAS informações que estejam claramente visíveis na imagem da embalagem/rótulo.
2. NUNCA invente, adivinhe ou suponha dados não visíveis. Se um campo não estiver legível na imagem, retorne "".
3. Para "setor", prefira escolher o nome exato de um dos setores já cadastrados na loja se houver compatibilidade clara; se não houver compatibilidade, sugira o nome mais coerente (ex: "Perfumaria", "Cosméticos", "Cuidados Pessoais", "Maquiagem", "Suplementos", "Alimentos", "Bebidas", "Limpeza", etc.) ou "" se não for possível identificar o tipo de produto.
4. Para "marca", prefira o nome exato da marca já cadastrada na loja se corresponder ao rótulo visível; se for uma marca nova visível no rótulo, retorne o nome dela; se nenhuma marca estiver legível, retorne "".
5. Para "data_validade", retorne no formato YYYY-MM-DD somente se a validade estiver claramente legível na embalagem; caso contrário retorne "".

Retorne EXCLUSIVAMENTE um objeto JSON válido com estas exatas 6 chaves:
{
  "nome": "Nome completo visível do produto (ex: Colônia Volte Essências 100ml), ou string vazia se ilegível",
  "marca": "Marca visível na embalagem, ou string vazia se ilegível",
  "setor": "Setor correspondente da loja ou sugerido, ou string vazia se incerto",
  "volume_peso": "Conteúdo líquido visível (ex: 100ml, 200g, 60 cápsulas), ou string vazia",
  "caracteristicas": "Breve observação útil visível (ex: Desodorante Colônia, Hidratante Corporal, Sem Açúcar), ou string vazia",
  "data_validade": "YYYY-MM-DD se visível e legível, ou string vazia"
}`
}

async function gerarComFallback(genAI, primaryModel, parts) {
  try {
    const model = genAI.getGenerativeModel({
      model: primaryModel,
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    })
    return await model.generateContent(parts)
  } catch (err) {
    const msg = String(err?.message || '')
    const isModelMissing = /not found|404|unsupported/i.test(msg)
    if (isModelMissing && primaryModel !== 'gemini-2.5-flash') {
      const fallbackModel = genAI.getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      })
      return await fallbackModel.generateContent(parts)
    }
    throw err
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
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
  const geminiApiKey = env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY
  const geminiModel = env.GEMINI_MODEL || 'gemini-3.5-flash'

  if (!supabaseUrl || !supabaseAnonKey) {
    return res.status(500).json({ error: 'Configuração do Supabase incompleta no servidor.' })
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
  if (imageBase64.length > 14_000_000) {
    return res.status(413).json({ error: 'A imagem enviada é muito grande. Tente aproximar e fotografar novamente.' })
  }

  const safeMimeType = typeof mimeType === 'string' && mimeType.startsWith('image/')
    ? mimeType
    : 'image/jpeg'

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token)
    if (authError || !authData?.user) {
      return res.status(401).json({ error: 'Sessão inválida ou expirada.' })
    }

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

    const genAI = new GoogleGenerativeAI(geminiApiKey)
    const prompt = buildPrompt({
      setores,
      marcas,
      codigoBarras: cleanString(codigoBarras, 64),
    })

    const imagePart = {
      inlineData: {
        data: imageBase64,
        mimeType: safeMimeType,
      },
    }

    const result = await gerarComFallback(genAI, geminiModel, [prompt, imagePart])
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
    })
  } catch (error) {
    console.error('Erro na análise visual de produto:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível analisar a imagem do produto.',
    })
  }
}
