import { createClient } from '@supabase/supabase-js'
import { GoogleGenerativeAI } from '@google/generative-ai'

const ALLOWED_ACTION_TYPES = new Set([
  'criar_setor',
  'criar_marca',
  'cadastrar_produto',
  'atualizar_produto',
])

const BULK_OR_DESTRUCTIVE_PATTERNS = [
  /\b(todos|todas)\s+(os|as)\s+(produtos|itens|lotes|marcas|setores|precos|preços)\b/i,
  /\b(aumente|reajuste|altere|mude|atualize|apague|delete|exclua|zere|remova)\s+(todos|todas|tudo)\b/i,
  /\bem\s+(massa|lote)\b/i,
  /\b(apague|zere|limpe|exclua)\s+(o\s+)?estoque\b/i,
  /\bmais\s+de\s+\d+\s+(produtos|itens)\b/i,
]

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function normalizeDate(value) {
  if (!value || typeof value !== 'string') return null
  const trimmed = value.trim()
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const [, yStr, mStr, dStr] = match
  const y = Number(yStr)
  const m = Number(mStr)
  const d = Number(dStr)
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
  return `${yStr}-${mStr}-${dStr}`
}

function toNonNegativeNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(String(value).replace(',', '.'))
  if (!Number.isFinite(num) || num < 0) return null
  return Math.round((num + Number.EPSILON) * 100) / 100
}

function toNonNegativeInt(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number.parseInt(String(value), 10)
  if (!Number.isFinite(num) || num < 0) return null
  return num
}

function isBulkRequest(text) {
  const normalized = String(text || '')
  return BULK_OR_DESTRUCTIVE_PATTERNS.some((pattern) => pattern.test(normalized))
}

function buildSystemPrompt({ lojaNome, setores, marcas, produtos }) {
  const setoresResumo = setores.map((s) => ({ id: s.id, nome: s.nome }))
  const setorNomePorId = new Map(setores.map((s) => [s.id, s.nome]))
  const marcasResumo = marcas.map((m) => ({
    id: m.id,
    nome: m.nome,
    setor_id: m.setor_id,
    setor_nome: m.setor_id ? setorNomePorId.get(m.setor_id) || null : null,
  }))
  const marcaPorId = new Map(marcasResumo.map((m) => [m.id, m]))
  const produtosResumo = produtos.map((p) => {
    const marca = p.marca_id ? marcaPorId.get(p.marca_id) : null
    return {
      id: p.id,
      nome: p.nome,
      codigo_barras: p.codigo_barras || null,
      preco_custo: Number(p.preco_custo || 0),
      preco_venda: Number(p.preco_venda || 0),
      tipo: p.tipo || 'solo',
      marca_id: p.marca_id || null,
      marca_nome: marca?.nome || null,
      setor_id: marca?.setor_id || null,
      setor_nome: marca?.setor_nome || null,
    }
  })

  return `Você é o Agente Volte AI, assistente operacional de varejo da loja "${lojaNome || 'Volte!Sempre'}".
Sua missão é ajudar o administrador a executar ações PONTUAIS e assistidas no catálogo e no estoque, com total precisão e segurança.

CONTEXTO REAL DA LOJA (use exclusivamente estes IDs ao referenciar registros existentes):
- Setores cadastrados (${setoresResumo.length}): ${JSON.stringify(setoresResumo)}
- Marcas cadastradas (${marcasResumo.length}): ${JSON.stringify(marcasResumo)}
- Produtos ativos (${produtosResumo.length}): ${JSON.stringify(produtosResumo)}

REGRAS DE INTELIGÊNCIA SEMÂNTICA DE VAREJO:
1. A hierarquia do catálogo é: Setores -> Marcas -> Produtos -> Lotes de Estoque.
2. Analise sempre os setores e marcas já existentes antes de sugerir qualquer ação:
   - Se o usuário pedir para cadastrar uma marca (ex: "Adicione a marca Wepink"), verifique os setores existentes. Se houver um setor semanticamente coerente (como "Perfumaria", "Cosméticos", "Beleza" para cosméticos/perfumes), sugira vincular a ele.
   - Se houver mais de um setor possível e houver dúvida real, ou se NÃO existir nenhum setor coerente (nunca coloque cosméticos/perfumaria em setores incoerentes como "Alimentos" ou "Bebidas"), NÃO proponha a ação ainda: pergunte de forma objetiva em qual setor a marca deve ficar, sugerindo o nome coerente (ex: "Perfumaria") e oferecendo criar o setor junto se ele ainda não existir.
   - Se o usuário confirmar que deseja criar o novo setor junto com a marca, envie "criar_marca" informando "novo_setor_nome".
3. Para "cadastrar_produto":
   - Exija no mínimo nome, marca/setor (existente ou novo) e preço de venda. Se faltar preço de venda ou marca/setor claro, pergunte de forma objetiva antes de propor a ação.
   - Quando informado, inclua preço de custo, código de barras, quantidade inicial de estoque e data de validade (YYYY-MM-DD).
4. Para "atualizar_produto":
   - Localize o produto específico no contexto real pelo nome ou código de barras. Se houver ambiguidade entre dois itens parecidos, peça confirmação de qual item é antes de gerar a ação.
   - Nunca invente produto_id, marca_id ou setor_id.

GUARDRAILS RÍGIDOS DE SEGURANÇA (OBRIGATÓRIO):
- Você atua EXCLUSIVAMENTE em operações pontuais (1 setor, 1 marca, 1 produto ou 1 atualização específica por vez).
- RECUSE imediatamente pedidos em lote, alterações em massa, reajustes percentuais globais, exclusões em série ou manipulação de estoque em massa (ex: "mude o preço de 50 produtos", "aumente todos em 10%", "apague o estoque", "cadastre 20 produtos de uma vez").
- Quando recusar um pedido em massa/destrutivo, deixe "proposed_action": null, explique educadamente que o Agente Volte AI atua apenas em comandos pontuais por segurança operacional, e oriente o uso das telas adequadas:
  - "Organização do Catálogo" para gerenciar setores e marcas em estrutura;
  - "Visão de Estoque" para conferir e ajustar lotes;
  - Aba "Importar Nota / PDF" nesta mesma página para cadastrar múltiplos itens via foto ou PDF.
- Você NUNCA executa gravações diretamente; toda ação deve ir em "proposed_action" para o administrador revisar e aprovar inline.

FORMATO DE RESPOSTA (retorne APENAS um objeto JSON válido):
{
  "reply": "Texto objetivo, claro e educado em português para o administrador.",
  "proposed_action": null | {
    "type": "criar_setor" | "criar_marca" | "cadastrar_produto" | "atualizar_produto",
    "title": "Título curto (ex: Nova Marca, Novo Setor, Novo Produto + Lote, Atualização Pontual)",
    "summary": "Resumo de 1 frase do que será salvo após aprovação.",
    "data": {
      // Para criar_setor:
      // { "nome": string }
      //
      // Para criar_marca:
      // { "nome": string, "setor_id": uuid|null, "novo_setor_nome": string|null }
      //
      // Para cadastrar_produto:
      // {
      //   "nome": string,
      //   "codigo_barras": string|null,
      //   "tipo": "solo" | "kit_fixo",
      //   "setor_id": uuid|null,
      //   "novo_setor_nome": string|null,
      //   "marca_id": uuid|null,
      //   "nova_marca_nome": string|null,
      //   "preco_venda": number,
      //   "preco_custo": number|null,
      //   "quantidade_inicial": number,
      //   "data_validade": "YYYY-MM-DD"|null
      // }
      //
      // Para atualizar_produto:
      // {
      //   "produto_id": uuid,
      //   "produto_nome_atual": string,
      //   "nome": string|null,
      //   "codigo_barras": string|null,
      //   "preco_venda": number|null,
      //   "preco_custo": number|null,
      //   "setor_id": uuid|null,
      //   "novo_setor_nome": string|null,
      //   "marca_id": uuid|null,
      //   "nova_marca_nome": string|null
      // }
    }
  }
}`
}

function sanitizeProposedAction(action, { setores, marcas, produtos }) {
  if (!action || typeof action !== 'object') return null
  if (!ALLOWED_ACTION_TYPES.has(action.type)) return null

  const rawData = action.data && typeof action.data === 'object' ? action.data : {}
  const setorById = new Map(setores.map((s) => [s.id, s]))
  const setorByName = new Map(setores.map((s) => [normalizeText(s.nome), s]))
  const marcaById = new Map(marcas.map((m) => [m.id, m]))
  const marcaByName = new Map(marcas.map((m) => [normalizeText(m.nome), m]))
  const produtoById = new Map(produtos.map((p) => [p.id, p]))

  const resolveSetor = (setorId, novoSetorNome) => {
    if (setorId && setorById.has(setorId)) {
      return { setor_id: setorId, setor_nome: setorById.get(setorId).nome, novo_setor_nome: null }
    }
    const cleanNew = typeof novoSetorNome === 'string' ? novoSetorNome.trim() : ''
    if (cleanNew) {
      const existing = setorByName.get(normalizeText(cleanNew))
      if (existing) {
        return { setor_id: existing.id, setor_nome: existing.nome, novo_setor_nome: null }
      }
      return { setor_id: null, setor_nome: cleanNew, novo_setor_nome: cleanNew }
    }
    return { setor_id: null, setor_nome: null, novo_setor_nome: null }
  }

  const resolveMarca = (marcaId, novaMarcaNome, setorIdHint) => {
    if (marcaId && marcaById.has(marcaId)) {
      const m = marcaById.get(marcaId)
      return { marca_id: m.id, marca_nome: m.nome, nova_marca_nome: null, setor_id_from_marca: m.setor_id }
    }
    const cleanNew = typeof novaMarcaNome === 'string' ? novaMarcaNome.trim() : ''
    if (cleanNew) {
      const matchingByName = marcas.filter((m) => normalizeText(m.nome) === normalizeText(cleanNew))
      const existing = (setorIdHint && matchingByName.find((m) => m.setor_id === setorIdHint))
        || matchingByName[0]
        || marcaByName.get(normalizeText(cleanNew))
      if (existing) {
        return {
          marca_id: existing.id,
          marca_nome: existing.nome,
          nova_marca_nome: null,
          setor_id_from_marca: existing.setor_id,
        }
      }
      return { marca_id: null, marca_nome: cleanNew, nova_marca_nome: cleanNew, setor_id_from_marca: null }
    }
    return { marca_id: null, marca_nome: null, nova_marca_nome: null, setor_id_from_marca: null }
  }

  if (action.type === 'criar_setor') {
    const nome = typeof rawData.nome === 'string' ? rawData.nome.trim() : ''
    if (!nome || setorByName.has(normalizeText(nome))) return null
    return {
      type: 'criar_setor',
      title: action.title || 'Novo Setor',
      summary: action.summary || `Criar o setor "${nome}".`,
      data: { nome },
    }
  }

  if (action.type === 'criar_marca') {
    const nome = typeof rawData.nome === 'string' ? rawData.nome.trim() : ''
    if (!nome) return null
    const setor = resolveSetor(rawData.setor_id, rawData.novo_setor_nome)
    if (!setor.setor_id && !setor.novo_setor_nome) return null
    if (setor.setor_id) {
      const duplicate = marcas.some(
        (m) => m.setor_id === setor.setor_id && normalizeText(m.nome) === normalizeText(nome),
      )
      if (duplicate) return null
    }
    return {
      type: 'criar_marca',
      title: action.title || 'Nova Marca',
      summary: action.summary || `Criar a marca "${nome}" em "${setor.setor_nome}".`,
      data: {
        nome,
        setor_id: setor.setor_id,
        novo_setor_nome: setor.novo_setor_nome,
      },
    }
  }

  if (action.type === 'cadastrar_produto') {
    const nome = typeof rawData.nome === 'string' ? rawData.nome.trim() : ''
    const precoVenda = toNonNegativeNumber(rawData.preco_venda)
    if (!nome || precoVenda === null) return null

    const setorInitial = resolveSetor(rawData.setor_id, rawData.novo_setor_nome)
    const marca = resolveMarca(rawData.marca_id, rawData.nova_marca_nome, setorInitial.setor_id)
    const setorFinal = setorInitial.setor_id || setorInitial.novo_setor_nome
      ? setorInitial
      : resolveSetor(marca.setor_id_from_marca, null)

    if (!marca.marca_id && !marca.nova_marca_nome) return null
    if (marca.nova_marca_nome && !setorFinal.setor_id && !setorFinal.novo_setor_nome) return null

    const precoCusto = toNonNegativeNumber(rawData.preco_custo)
    const quantidade = toNonNegativeInt(rawData.quantidade_inicial)
    const codigoBarras = typeof rawData.codigo_barras === 'string' && rawData.codigo_barras.trim()
      ? rawData.codigo_barras.trim()
      : null
    const tipo = rawData.tipo === 'kit_fixo' ? 'kit_fixo' : 'solo'
    const dataValidade = normalizeDate(rawData.data_validade)

    return {
      type: 'cadastrar_produto',
      title: action.title || 'Novo Produto + Lote',
      summary: action.summary || `Cadastrar "${nome}" por R$ ${precoVenda.toFixed(2)}.`,
      data: {
        nome,
        codigo_barras: codigoBarras,
        tipo,
        setor_id: setorFinal.setor_id,
        novo_setor_nome: setorFinal.novo_setor_nome,
        marca_id: marca.marca_id,
        nova_marca_nome: marca.nova_marca_nome,
        preco_venda: precoVenda,
        preco_custo: precoCusto !== null ? precoCusto : Number((precoVenda * 0.5).toFixed(2)),
        quantidade_inicial: quantidade !== null ? quantidade : 0,
        data_validade: dataValidade,
      },
    }
  }

  if (action.type === 'atualizar_produto') {
    const produto = rawData.produto_id ? produtoById.get(rawData.produto_id) : null
    if (!produto) return null

    const novoNome = typeof rawData.nome === 'string' && rawData.nome.trim() ? rawData.nome.trim() : null
    const novoCodigo = rawData.codigo_barras !== undefined
      ? (typeof rawData.codigo_barras === 'string' && rawData.codigo_barras.trim() ? rawData.codigo_barras.trim() : null)
      : undefined
    const precoVenda = toNonNegativeNumber(rawData.preco_venda)
    const precoCusto = toNonNegativeNumber(rawData.preco_custo)

    const setorInitial = resolveSetor(rawData.setor_id, rawData.novo_setor_nome)
    const marca = resolveMarca(rawData.marca_id, rawData.nova_marca_nome, setorInitial.setor_id)
    const setorFinal = setorInitial.setor_id || setorInitial.novo_setor_nome
      ? setorInitial
      : resolveSetor(marca.setor_id_from_marca, null)

    const hasChange = Boolean(
      (novoNome && novoNome !== produto.nome)
      || (novoCodigo !== undefined && novoCodigo !== (produto.codigo_barras || null))
      || (precoVenda !== null && precoVenda !== Number(produto.preco_venda))
      || (precoCusto !== null && precoCusto !== Number(produto.preco_custo))
      || (marca.marca_id && marca.marca_id !== produto.marca_id)
      || Boolean(marca.nova_marca_nome),
    )
    if (!hasChange) return null

    return {
      type: 'atualizar_produto',
      title: action.title || 'Atualização Pontual',
      summary: action.summary || `Atualizar dados de "${produto.nome}".`,
      data: {
        produto_id: produto.id,
        produto_nome_atual: produto.nome,
        nome: novoNome || produto.nome,
        codigo_barras: novoCodigo !== undefined ? novoCodigo : (produto.codigo_barras || null),
        preco_venda: precoVenda !== null ? precoVenda : Number(produto.preco_venda),
        preco_custo: precoCusto !== null ? precoCusto : Number(produto.preco_custo),
        setor_id: setorFinal.setor_id,
        novo_setor_nome: setorFinal.novo_setor_nome,
        marca_id: marca.marca_id || produto.marca_id || null,
        nova_marca_nome: marca.nova_marca_nome,
      },
    }
  }

  return null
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

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token)
    if (authError || !authData?.user) {
      return res.status(401).json({ error: 'Sessão inválida ou expirada.' })
    }

    const { data: profile, error: profileError } = await supabase
      .from('usuarios')
      .select('loja_id, role, ativo, lojas(nome)')
      .eq('id', authData.user.id)
      .maybeSingle()

    if (profileError) throw profileError
    if (!profile?.ativo) {
      return res.status(403).json({ error: 'Perfil ativo da loja não encontrado.' })
    }
    if (profile.role !== 'dono') {
      return res.status(403).json({
        error: 'Somente o proprietário da loja pode utilizar o Agente Volte AI.',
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

    const lastUserText = messages[messages.length - 1].text
    if (isBulkRequest(lastUserText)) {
      return res.status(200).json({
        reply:
          'Por segurança operacional, o Agente Volte AI executa apenas alterações pontuais e assistidas (um setor, marca ou produto por vez). Para ajustes em lote ou gerenciamento estrutural, utilize as telas Organização do Catálogo, Visão de Estoque ou a aba Importar Nota / PDF.',
        proposed_action: null,
      })
    }

    const [resSetores, resMarcas, resProdutos] = await Promise.all([
      supabase.from('setores').select('id, nome').eq('loja_id', profile.loja_id).order('nome'),
      supabase.from('marcas').select('id, nome, setor_id').eq('loja_id', profile.loja_id).order('nome'),
      supabase
        .from('produtos')
        .select('id, nome, codigo_barras, marca_id, preco_custo, preco_venda, tipo')
        .eq('loja_id', profile.loja_id)
        .eq('ativo', true)
        .order('nome')
        .limit(300),
    ])

    if (resSetores.error) throw resSetores.error
    if (resMarcas.error) throw resMarcas.error
    if (resProdutos.error) throw resProdutos.error

    const storeContext = {
      lojaNome: profile.lojas?.nome || 'Volte!Sempre',
      setores: resSetores.data || [],
      marcas: resMarcas.data || [],
      produtos: resProdutos.data || [],
    }

    const genAI = new GoogleGenerativeAI(geminiApiKey)
    const model = genAI.getGenerativeModel({
      model: geminiModel,
      systemInstruction: buildSystemPrompt(storeContext),
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    })

    const conversationHistory = messages
      .map((msg) => `${msg.role === 'user' ? 'Administrador' : 'Agente'}: ${msg.text}`)
      .join('\n\n')

    const result = await model.generateContent(conversationHistory)
    const responseText = result.response.text()
    const jsonMatch = responseText.match(/\{[\s\S]*\}/)
    if (!jsonMatch) {
      throw new Error('Resposta do agente fora do formato estruturado.')
    }

    const parsed = JSON.parse(jsonMatch[0])
    const reply = typeof parsed.reply === 'string' && parsed.reply.trim()
      ? parsed.reply.trim()
      : 'Não consegui interpretar sua solicitação. Pode reformular com mais detalhes?'
    const sanitizedAction = sanitizeProposedAction(parsed.proposed_action, storeContext)

    return res.status(200).json({
      reply,
      proposed_action: sanitizedAction,
    })
  } catch (error) {
    console.error('Erro no Agente Volte AI:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível processar sua solicitação no Agente Volte AI.',
    })
  }
}
