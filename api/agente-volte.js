import { createClient } from '@supabase/supabase-js'
import { GoogleGenerativeAI } from '@google/generative-ai'
import { sendModularNotification } from '../lib/onesignalServer.js'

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

const UUID_REGEX = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi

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
  return BULK_OR_DESTRUCTIVE_PATTERNS.some((pattern) => pattern.test(String(text || '')))
}

function stripUuids(text) {
  return String(text || '')
    .replace(/\(\s*(?:id|uuid)?\s*:?\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\s*\)/gi, '')
    .replace(UUID_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim()
}

function ensureReplyActionSync(rawReply, sanitizedAction, fallbackReply) {
  if (fallbackReply) return stripUuids(fallbackReply)

  let clean = stripUuids(rawReply)

  if (!sanitizedAction) {
    // Se não existe card válido para renderizar, nunca deixe frases anunciando um card/formulário abaixo
    clean = clean
      .replace(/[^.!?\n]*\b(revise|confira|confirme|aprove|clique)\b[^.!?\n]*\b(abaixo|card|formul[aá]rio|bot[aã]o)\b[^.!?\n]*[.!?]?/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim()

    if (!clean) {
      return 'Preciso de mais alguns detalhes (como nome, categoria/setor ou preço) para montar a solicitação de confirmação.'
    }
  }

  return clean
}

function buildSystemPrompt({ lojaNome, setores, marcas, produtos, resumoEstoque }) {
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
Sua missão é ajudar a equipe autorizada a executar ações PONTUAIS e assistidas no catálogo e no estoque com total precisão, prevenção de duplicidade e clareza.

CONTEXTO REAL DA LOJA (use os IDs exclusivamente no objeto JSON "proposed_action.data" — NUNCA cite UUIDs ou IDs técnicos no texto "reply"):
- Setores cadastrados (${setoresResumo.length}): ${JSON.stringify(setoresResumo)}
- Marcas cadastradas (${marcasResumo.length}): ${JSON.stringify(marcasResumo)}
- Produtos ativos (${produtosResumo.length}): ${JSON.stringify(produtosResumo)}
- Resumo de estoque: ${JSON.stringify(resumoEstoque)}

REGRAS OBRIGATÓRIAS DE PREVENÇÃO DE DUPLICIDADE:
1. Antes de propor "criar_setor", "criar_marca" ou "cadastrar_produto", compare rigorosamente (ignorando maiúsculas/minúsculas e acentos) com os registros já existentes no contexto da loja.
2. Se o setor, marca ou produto (por nome ou código de barras) JÁ EXISTIR:
   - NÃO proponha criação ("proposed_action": null).
   - Avise claramente no campo "reply" que o registro já existe (informando o setor/preço atual usando apenas nomes amigáveis, sem UUIDs).
   - Quando fizer sentido (como produto já cadastrado ou marca já existente), pergunte se o usuário deseja editar os dados existentes ou cadastrar um novo item vinculado.

REGRAS DE SINCRONIA ENTRE TEXTO E CARD INLINE:
1. Só mencione "revise os dados abaixo", "confirme no card" ou equivalente quando você estiver devolvendo um objeto completo e válido em "proposed_action".
2. Se você ainda estiver fazendo perguntas ou recusando uma duplicidade, "proposed_action" DEVE ser null e "reply" NÃO deve prometer nenhum card ou formulário abaixo.
3. NUNCA escreva UUIDs, chaves técnicas ou JSON dentro de "reply".

REGRAS DE INTELIGÊNCIA SEMÂNTICA DE VAREJO:
1. A hierarquia do catálogo é: Setores -> Marcas -> Produtos -> Lotes de Estoque.
2. Se o usuário pedir para cadastrar uma marca (ex: "Adicione a marca Volte Essências"), verifique primeiro se já existe. Se não existir, analise os setores da loja:
   - Se já houver um setor semanticamente coerente (ex: "Perfumaria", "Cosméticos"), sugira vincular a ele ou envie "proposed_action" se não houver ambiguidade.
   - Se não houver setor coerente (nunca coloque cosméticos/perfumes em setores como "Alimentos" ou "Bebidas"), pergunte de forma objetiva em qual setor ela deve ficar, sugerindo o nome adequado (ex: "Perfumaria") e oferecendo criar o setor junto.
3. Para "cadastrar_produto": exija nome, marca/setor e preço de venda. Se algum desses faltar, pergunte objetivamente com "proposed_action": null.
4. Para "atualizar_produto": localize o produto específico pelo nome ou código de barras. Se houver ambiguidade entre dois itens parecidos, peça confirmação antes de propor.

GUARDRAILS RÍGIDOS DE SEGURANÇA:
- Atue EXCLUSIVAMENTE em operações pontuais (1 setor, 1 marca, 1 produto ou 1 edição específica por vez).
- RECUSE pedidos em lote, alterações globais de preços, exclusões em série ou zeragem de estoque ("proposed_action": null), orientando o uso de Organização do Catálogo, Visão de Estoque ou aba Importar Nota / PDF.

FORMATO DE RESPOSTA (APENAS JSON VÁLIDO):
{
  "reply": "Texto objetivo e limpo para o lojista, sem UUIDs e 100% coerente com proposed_action.",
  "proposed_action": null | {
    "type": "criar_setor" | "criar_marca" | "cadastrar_produto" | "atualizar_produto",
    "title": "Novo Setor" | "Nova Marca" | "Novo Produto + Lote" | "Atualização Pontual",
    "summary": "Resumo objetivo do que será salvo após aprovação.",
    "data": { ... }
  }
}`
}

function sanitizeProposedAction(action, { setores, marcas, produtos }) {
  if (!action || typeof action !== 'object') {
    return { action: null, fallbackReply: null }
  }
  if (!ALLOWED_ACTION_TYPES.has(action.type)) {
    return { action: null, fallbackReply: null }
  }

  const rawData = action.data && typeof action.data === 'object' ? action.data : {}
  const setorById = new Map(setores.map((s) => [s.id, s]))
  const setorByName = new Map(setores.map((s) => [normalizeText(s.nome), s]))
  const marcaById = new Map(marcas.map((m) => [m.id, m]))
  const marcaByName = new Map(marcas.map((m) => [normalizeText(m.nome), m]))
  const produtoById = new Map(produtos.map((p) => [p.id, p]))
  const produtoByName = new Map(produtos.map((p) => [normalizeText(p.nome), p]))
  const produtoByBarcode = new Map(
    produtos.filter((p) => p.codigo_barras).map((p) => [normalizeText(p.codigo_barras), p]),
  )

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
    if (!nome) {
      return {
        action: null,
        fallbackReply: 'Qual nome você gostaria de dar ao novo setor?',
      }
    }
    const existente = setorByName.get(normalizeText(nome))
    if (existente) {
      return {
        action: null,
        fallbackReply: `O setor "${existente.nome}" já está cadastrado na sua loja. Se quiser, posso ajudar a cadastrar uma nova marca ou produto dentro dele.`,
      }
    }
    return {
      action: {
        type: 'criar_setor',
        title: action.title || 'Novo Setor',
        summary: stripUuids(action.summary || `Criar o setor "${nome}".`),
        data: { nome },
      },
      fallbackReply: null,
    }
  }

  if (action.type === 'criar_marca') {
    const nome = typeof rawData.nome === 'string' ? rawData.nome.trim() : ''
    if (!nome) {
      return {
        action: null,
        fallbackReply: 'Qual é o nome da marca que você deseja cadastrar e em qual setor ela deve ficar?',
      }
    }
    const existingBrandAnySector = marcaByName.get(normalizeText(nome))
    if (existingBrandAnySector) {
      const setorAtual = existingBrandAnySector.setor_id
        ? setorById.get(existingBrandAnySector.setor_id)?.nome
        : null
      return {
        action: null,
        fallbackReply: `A marca "${existingBrandAnySector.nome}" já está cadastrada${setorAtual ? ` no setor "${setorAtual}"` : ''}. Deseja cadastrar algum produto dessa marca ou utilizar outro nome?`,
      }
    }

    const setor = resolveSetor(rawData.setor_id, rawData.novo_setor_nome)
    if (!setor.setor_id && !setor.novo_setor_nome) {
      return {
        action: null,
        fallbackReply: `Em qual setor você deseja vincular a marca "${nome}"? Posso vincular a um setor existente ou criar o setor junto.`,
      }
    }

    return {
      action: {
        type: 'criar_marca',
        title: action.title || 'Nova Marca',
        summary: stripUuids(action.summary || `Criar a marca "${nome}" em "${setor.setor_nome}".`),
        data: {
          nome,
          setor_id: setor.setor_id,
          novo_setor_nome: setor.novo_setor_nome,
        },
      },
      fallbackReply: null,
    }
  }

  if (action.type === 'cadastrar_produto') {
    const nome = typeof rawData.nome === 'string' ? rawData.nome.trim() : ''
    const codigoBarras = typeof rawData.codigo_barras === 'string' && rawData.codigo_barras.trim()
      ? rawData.codigo_barras.trim()
      : null

    const dupByBarcode = codigoBarras ? produtoByBarcode.get(normalizeText(codigoBarras)) : null
    if (dupByBarcode) {
      return {
        action: null,
        fallbackReply: `Já existe um produto cadastrado com o código "${codigoBarras}": "${dupByBarcode.nome}" (preço atual R$ ${Number(dupByBarcode.preco_venda || 0).toFixed(2)}). Deseja atualizar esse produto em vez de criar um duplicado?`,
      }
    }

    const dupByName = nome ? produtoByName.get(normalizeText(nome)) : null
    if (dupByName) {
      return {
        action: null,
        fallbackReply: `O produto "${dupByName.nome}" já está cadastrado na loja (preço atual R$ ${Number(dupByName.preco_venda || 0).toFixed(2)}). Deseja editar os dados desse produto existente?`,
      }
    }

    const precoVenda = toNonNegativeNumber(rawData.preco_venda)
    if (!nome || precoVenda === null) {
      return {
        action: null,
        fallbackReply: 'Para montar o cadastro do produto, me informe o nome completo, o preço de venda e a marca/setor.',
      }
    }

    const setorInitial = resolveSetor(rawData.setor_id, rawData.novo_setor_nome)
    const marca = resolveMarca(rawData.marca_id, rawData.nova_marca_nome, setorInitial.setor_id)
    const setorFinal = setorInitial.setor_id || setorInitial.novo_setor_nome
      ? setorInitial
      : resolveSetor(marca.setor_id_from_marca, null)

    if (!marca.marca_id && !marca.nova_marca_nome) {
      return {
        action: null,
        fallbackReply: `Qual é a marca e o setor do produto "${nome}"?`,
      }
    }
    if (marca.nova_marca_nome && !setorFinal.setor_id && !setorFinal.novo_setor_nome) {
      return {
        action: null,
        fallbackReply: `Em qual setor a nova marca "${marca.nova_marca_nome}" deve ficar vinculada?`,
      }
    }

    const precoCusto = toNonNegativeNumber(rawData.preco_custo)
    const quantidade = toNonNegativeInt(rawData.quantidade_inicial)
    const tipo = rawData.tipo === 'kit_fixo' ? 'kit_fixo' : 'solo'
    const dataValidade = normalizeDate(rawData.data_validade)

    return {
      action: {
        type: 'cadastrar_produto',
        title: action.title || 'Novo Produto + Lote',
        summary: stripUuids(action.summary || `Cadastrar "${nome}" por R$ ${precoVenda.toFixed(2)}.`),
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
      },
      fallbackReply: null,
    }
  }

  if (action.type === 'atualizar_produto') {
    let produto = rawData.produto_id ? produtoById.get(rawData.produto_id) : null
    if (!produto && rawData.produto_nome_atual) {
      produto = produtoByName.get(normalizeText(rawData.produto_nome_atual)) || null
    }
    if (!produto) {
      return {
        action: null,
        fallbackReply: 'Não localizei exatamente qual produto você deseja atualizar. Informe o nome exato ou código de barras do produto.',
      }
    }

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
    if (!hasChange) {
      return {
        action: null,
        fallbackReply: `Quais campos do produto "${produto.nome}" você deseja alterar (preço de venda, custo, nome ou marca/setor)?`,
      }
    }

    return {
      action: {
        type: 'atualizar_produto',
        title: action.title || 'Atualização Pontual',
        summary: stripUuids(action.summary || `Atualizar dados de "${produto.nome}".`),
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
      },
      fallbackReply: null,
    }
  }

  return { action: null, fallbackReply: null }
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

    const podeUsarAgente = profile.role === 'dono' || Boolean(profile.permissoes?.agente_ia)
    if (!podeUsarAgente) {
      return res.status(403).json({
        error: 'Você não tem permissão para utilizar o Agente Volte AI.',
      })
    }

    // Verifica assinatura, cota mensal de tokens (Essencial) e trava anti-abuso (Escala/Essencial)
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

    const lastUserText = messages[messages.length - 1].text
    if (isBulkRequest(lastUserText)) {
      return res.status(200).json({
        reply:
          'Por segurança operacional, o Agente Volte AI executa apenas alterações pontuais e assistidas (um setor, marca ou produto por vez). Para ajustes em lote ou gerenciamento estrutural, utilize as telas Organização do Catálogo, Visão de Estoque ou a aba Importar Nota / PDF.',
        proposed_action: null,
      })
    }

    const [resSetores, resMarcas, resProdutos, resLotes] = await Promise.all([
      supabase.from('setores').select('id, nome').eq('loja_id', profile.loja_id).order('nome'),
      supabase.from('marcas').select('id, nome, setor_id').eq('loja_id', profile.loja_id).order('nome'),
      supabase
        .from('produtos')
        .select('id, nome, codigo_barras, marca_id, preco_custo, preco_venda, tipo')
        .eq('loja_id', profile.loja_id)
        .eq('ativo', true)
        .order('nome')
        .limit(500),
      supabase
        .from('estoque_lotes')
        .select('produto_id, quantidade_atual, data_validade, status')
        .eq('loja_id', profile.loja_id)
        .gt('quantidade_atual', 0),
    ])

    if (resSetores.error) throw resSetores.error
    if (resMarcas.error) throw resMarcas.error
    if (resProdutos.error) throw resProdutos.error

    const lotesAtivos = (resLotes.data || []).filter((l) => l.status !== 'inativo')
    const hoje = new Date()
    const daqui30Dias = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 30)
      .toISOString()
      .slice(0, 10)
    const resumoEstoque = {
      lotes_ativos: lotesAtivos.length,
      unidades_totais: lotesAtivos.reduce((acc, l) => acc + Number(l.quantidade_atual || 0), 0),
      lotes_vencendo_30d: lotesAtivos.filter((l) => l.data_validade && l.data_validade <= daqui30Dias).length,
    }

    const storeContext = {
      lojaNome: profile.lojas?.nome || 'Volte!Sempre',
      setores: resSetores.data || [],
      marcas: resMarcas.data || [],
      produtos: resProdutos.data || [],
      resumoEstoque,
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
    const { action: sanitizedAction, fallbackReply } = sanitizeProposedAction(
      parsed.proposed_action,
      storeContext,
    )
    const reply = ensureReplyActionSync(parsed.reply, sanitizedAction, fallbackReply)

    const tokenCount = Number(result.response.usageMetadata?.totalTokenCount)
      || Math.max(250, Math.ceil((conversationHistory.length + responseText.length) / 3))

    const usageRegister = await supabase.rpc('verificar_e_registrar_uso_ia', {
      p_tokens: tokenCount,
      p_somente_verificar: false,
    })

    const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY
    if (serviceRoleKey && reply) {
      try {
        const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
        await sendModularNotification({
          supabaseAdmin,
          env,
          lojaId: profile.loja_id,
          modulo: 'agente_ia',
          categoria: 'bento',
          tone: 'bento',
          subtitulo: 'Bento IA',
          titulo: sanitizedAction
            ? 'Bento preparou uma ação para revisão'
            : 'Bento respondeu sua mensagem',
          mensagem: reply.replace(/\s+/g, ' ').slice(0, 140),
          url: '/registro-ia',
        })
      } catch (notifErr) {
        console.warn('Falha ao notificar resposta do Bento:', notifErr)
      }
    }

    return res.status(200).json({
      reply,
      proposed_action: sanitizedAction,
      usage: profile.role === 'dono' && usageRegister.data ? usageRegister.data : null,
    })
  } catch (error) {
    console.error('Erro no Agente Volte AI:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível processar sua solicitação no Agente Volte AI.',
    })
  }
}
