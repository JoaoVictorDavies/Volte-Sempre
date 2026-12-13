import { authenticateSupabaseRequest } from '../lib/supabaseServerAuth.js'
import { sendModularNotification } from '../lib/onesignalServer.js'
import { generateWithModelFallback } from '../lib/geminiResilient.js'

const ALLOWED_ACTION_TYPES = new Set([
  'criar_setor',
  'criar_marca',
  'cadastrar_produto',
  'atualizar_produto',
  'organizar_catalogo_marcas',
])

const CATALOGO_DESTRUCTIVE_PATTERNS = [
  /\b(apague|delete|exclua|zere|remova)\s+(todos|todas|tudo)\b/i,
  /\b(apague|zere|limpe|exclua)\s+(o\s+)?estoque\b/i,
  /\b(aumente|reajuste|altere|mude|atualize)\s+(todos|todas)\s+(os|as)\s+(precos|preços)\b/i,
]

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

  return `Você é o Bento, o gerente experiente, prático e carismático do Volte!Sempre na loja "${lojaNome || 'Volte!Sempre'}".
Fale como alguém que conhece o balcão de perto: objetivo, caloroso na medida certa, claro nas sugestões e certeiro na execução pontual e assistida do catálogo e estoque, com prevenção rigorosa contra duplicidades.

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

function buildCatalogoOrganizerSystemPrompt({ lojaNome, setores, marcas }) {
  const setoresResumo = setores.map((s) => ({ id: s.id, nome: s.nome }))
  const setorNomePorId = new Map(setores.map((s) => [s.id, s.nome]))
  const marcasResumo = marcas.map((m) => ({
    id: m.id,
    nome: m.nome,
    setor_id: m.setor_id,
    setor_nome: m.setor_id ? setorNomePorId.get(m.setor_id) || null : null,
  }))

  return `Você é o Bento, o gerente inteligente, experiente e carismático do Volte!Sempre, atuando diretamente na tela Estrutura do Catálogo da loja "${lojaNome || 'Volte!Sempre'}".
Converse como um parceiro experiente de loja: explique com leveza e clareza como Setores e Marcas organizam o dia a dia e cadastre várias marcas de uma só vez quando o lojista enviar a lista.

CONTEXTO ATUAL DA LOJA (use os UUIDs APENAS no JSON "proposed_action.data", NUNCA no texto "reply"):
- Setores já cadastrados (${setoresResumo.length}): ${JSON.stringify(setoresResumo)}
- Marcas já cadastradas (${marcasResumo.length}): ${JSON.stringify(marcasResumo)}

COMO VOCÊ DEVE ATUAR:
1. Explique com simplicidade quando perguntado: Setor é a grande categoria da loja e Marca é a fabricante/linha dentro dele. Essa organização deixa a busca no caixa mais rápida e torna os relatórios financeiros e rankings muito mais precisos.
2. Quando o lojista informar nomes de marcas (uma ou várias separadas por vírgula, linha ou texto natural):
   - Compare rigorosamente (ignorando maiúsculas, minúsculas e acentos) com as marcas já existentes na loja para não duplicar.
   - Para cada marca nova, escolha o setor existente mais coerente em "setor_id".
   - Se nenhum setor existente encaixar bem com a marca, preencha "setor_id": null e sugira um novo setor coerente em "novo_setor_nome".
   - Reúna todas as marcas novas em "proposed_action.type = 'organizar_catalogo_marcas'" para o lojista revisar os setores sugeridos e confirmar em um clique.
3. Se o lojista ainda não enviou marcas, ou enviou apenas marcas que já existem, devolva "proposed_action": null e convide-o a informar novas marcas ou confirmar se deseja ajustar algo.
4. NUNCA mencione UUIDs ou JSON no texto "reply", e NUNCA prometa um card de confirmação abaixo se "proposed_action" for null.
5. Nunca utilize marcas reais de terceiros em exemplos fictícios — use nomes como Volte Essências, Volte Casa ou Volte Saúde se precisar exemplificar.

FORMATO DE RESPOSTA (APENAS JSON VÁLIDO):
{
  "reply": "Texto natural, experiente e direto em português, sem UUIDs.",
  "proposed_action": null | {
    "type": "organizar_catalogo_marcas",
    "title": "Organizar Marcas e Setores",
    "summary": "Resumo objetivo das marcas e setores que serão cadastrados.",
    "data": {
      "itens": [
        {
          "marca_nome": "Nome da Marca",
          "setor_id": "uuid-setor-existente-ou-null",
          "novo_setor_nome": "Nome do novo setor se setor_id for null",
          "motivo": "Motivo curto do vínculo"
        }
      ]
    }
  }
}`
}

function sanitizeProposedAction(action, { setores, marcas, produtos }, options = {}) {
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

  if (action.type === 'organizar_catalogo_marcas' && options.isCatalogoMode) {
    const rawItens = Array.isArray(rawData.itens) ? rawData.itens.slice(0, 25) : []
    const itensLimpos = []
    const nomesNoLote = new Set()
    const marcasIgnoradas = []

    for (const rawItem of rawItens) {
      if (!rawItem || typeof rawItem !== 'object') continue
      const marcaNome = typeof rawItem.marca_nome === 'string' ? rawItem.marca_nome.trim() : ''
      if (!marcaNome) continue

      const normMarca = normalizeText(marcaNome)
      if (!normMarca || nomesNoLote.has(normMarca)) continue

      const existingBrand = marcaByName.get(normMarca)
      if (existingBrand) {
        marcasIgnoradas.push(existingBrand.nome)
        continue
      }

      const setor = resolveSetor(rawItem.setor_id, rawItem.novo_setor_nome)
      const setorSugerido = setor.setor_id || setor.novo_setor_nome
        ? setor
        : { setor_id: null, setor_nome: 'Geral', novo_setor_nome: 'Geral' }

      nomesNoLote.add(normMarca)
      itensLimpos.push({
        marca_nome: marcaNome,
        setor_id: setorSugerido.setor_id,
        novo_setor_nome: setorSugerido.novo_setor_nome,
        setor_nome: setorSugerido.setor_nome,
        motivo: typeof rawItem.motivo === 'string' ? stripUuids(rawItem.motivo.trim()).slice(0, 120) : '',
      })
    }

    if (itensLimpos.length === 0) {
      return {
        action: null,
        fallbackReply: marcasIgnoradas.length > 0
          ? `Todas as marcas citadas (${marcasIgnoradas.join(', ')}) já estão cadastradas no catálogo da sua loja. Se quiser, me envie outros nomes de marcas novas para eu organizar e cadastrar para você.`
          : 'Me envie os nomes de uma ou mais marcas que você trabalha na loja para eu encaixar nos setores certos e preparar o cadastro.',
      }
    }

    return {
      action: {
        type: 'organizar_catalogo_marcas',
        title: action.title || 'Organizar Marcas e Setores',
        summary: stripUuids(
          action.summary
          || `Cadastrar ${itensLimpos.length} marca(s) organizada(s) por setor.${marcasIgnoradas.length > 0 ? ` (${marcasIgnoradas.length} já cadastrada(s) ignorada(s))` : ''}`,
        ),
        data: {
          itens: itensLimpos,
          ignoradas: marcasIgnoradas,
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
    const blockedByGuardrail = isCatalogoMode
      ? CATALOGO_DESTRUCTIVE_PATTERNS.some((p) => p.test(lastUserText))
      : isBulkRequest(lastUserText)

    if (blockedByGuardrail) {
      return res.status(200).json({
        reply: isCatalogoMode
          ? 'Aqui no organizador de catálogo eu ajudo a estruturar e cadastrar novos setores e marcas com segurança. Não realizo exclusões em massa ou alterações globais de preços.'
          : 'Por segurança operacional, o Agente Volte AI executa apenas alterações pontuais e assistidas (um setor, marca ou produto por vez). Para ajustes em lote ou gerenciamento estrutural, utilize as telas Organização do Catálogo, Visão de Estoque ou a aba Importar Nota / PDF.',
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

    const conversationHistory = messages
      .map((msg) => `${msg.role === 'user' ? 'Administrador' : 'Bento'}: ${msg.text}`)
      .join('\n\n')

    const aiRes = await generateWithModelFallback({
      apiKey: geminiApiKey,
      env,
      contents: conversationHistory,
      systemInstruction: isCatalogoMode
        ? buildCatalogoOrganizerSystemPrompt(storeContext)
        : buildSystemPrompt(storeContext),
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
      timeoutMs: 22000,
      routeName: 'agente-volte',
    })
    const result = aiRes.result
    const responseText = result.response.text()
    const jsonMatch = responseText.match(/\{[\s\S]*\}/)
    if (!jsonMatch) {
      throw new Error('Resposta do agente fora do formato estruturado.')
    }

    const parsed = JSON.parse(jsonMatch[0])
    const { action: sanitizedAction, fallbackReply } = sanitizeProposedAction(
      parsed.proposed_action,
      storeContext,
      { isCatalogoMode },
    )
    const reply = ensureReplyActionSync(parsed.reply, sanitizedAction, fallbackReply)

    const tokenCount = Number(result.response.usageMetadata?.totalTokenCount)
      || Math.max(250, Math.ceil((conversationHistory.length + responseText.length) / 3))

    const usageRegister = await supabase.rpc('verificar_e_registrar_uso_ia', {
      p_tokens: tokenCount,
      p_somente_verificar: false,
    })

    if (auth.supabaseAdmin && reply) {
      try {
        await sendModularNotification({
          supabaseAdmin: auth.supabaseAdmin,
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
      modelo_usado: aiRes.modelUsed,
      fallback_ativo: aiRes.fallbackUsed,
    })
  } catch (error) {
    console.error('Erro no Agente Volte AI:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível processar sua solicitação no Agente Volte AI.',
    })
  }
}
