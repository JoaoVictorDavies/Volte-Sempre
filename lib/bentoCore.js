import { generateWithModelFallback } from './geminiResilient.js'
import {
  expandGradeRange,
  formatVariantLabel,
  generateGradeCombinations,
  MAX_GRADE_VARIATIONS,
} from './gradeUtils.js'

const ALLOWED_ACTION_TYPES = new Set([
  'criar_setor',
  'criar_marca',
  'cadastrar_produto',
  'cadastrar_produto_grade',
  'cadastrar_lote_produtos',
  'atualizar_produto',
  'atualizar_grade_produtos',
  'organizar_catalogo_marcas',
])

export function computeEan13CheckDigit(digits12) {
  const clean = String(digits12 || '').replace(/\D/g, '')
  if (clean.length !== 12) return ''
  let sum = 0
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(clean[i])
    sum += i % 2 === 0 ? digit : digit * 3
  }
  const mod = sum % 10
  return String((10 - mod) % 10)
}

export function isValidEan13(code) {
  const clean = String(code || '').trim()
  if (!/^\d{13}$/.test(clean)) return false
  return computeEan13CheckDigit(clean.slice(0, 12)) === clean[12]
}

export function generateUniqueInternalEan13(usedBarcodesSet) {
  const used = usedBarcodesSet instanceof Set ? usedBarcodesSet : new Set()
  for (let attempt = 0; attempt < 200; attempt += 1) {
    // Prefixo GS1 200 (uso interno de loja) + 9 dígitos aleatórios + dígito verificador Mod-10
    const body = `200${String(Math.floor(100000000 + Math.random() * 900000000))}`
    const full = `${body}${computeEan13CheckDigit(body)}`
    if (!used.has(full)) {
      used.add(full)
      return full
    }
  }
  const fallbackBody = `200${String(Date.now()).slice(-9).padStart(9, '0')}`
  const fallback = `${fallbackBody}${computeEan13CheckDigit(fallbackBody)}`
  used.add(fallback)
  return fallback
}

export function isRepetitiveReply(candidateReply, previousAssistantReply) {
  const norm = (txt) => String(txt || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const a = norm(candidateReply)
  const b = norm(previousAssistantReply)
  if (!a || !b) return false
  if (a === b) return true
  if (a.length >= 35 && b.length >= 35 && (a.includes(b) || b.includes(a))) return true

  const wordsA = new Set(a.split(' ').filter((w) => w.length >= 3))
  const wordsB = new Set(b.split(' ').filter((w) => w.length >= 3))
  if (wordsA.size < 4 || wordsB.size < 4) return false

  let inter = 0
  for (const w of wordsA) {
    if (wordsB.has(w)) inter += 1
  }
  const union = wordsA.size + wordsB.size - inter
  return union > 0 && (inter / union) >= 0.78
}

const BULK_OR_DESTRUCTIVE_PATTERNS = [
  /\b(todos|todas)\s+(os|as)\s+(produtos|itens|lotes|marcas|setores|precos|preços)\b/i,
  /\b(aumente|reajuste|altere|mude|atualize|apague|delete|exclua|zere|remova)\s+(todos|todas|tudo)\b/i,
  /\b(apague|zere|limpe|exclua)\s+(o\s+)?estoque\b/i,
]

const CATALOGO_DESTRUCTIVE_PATTERNS = [
  /\b(apague|delete|exclua|zere|remova)\s+(todos|todas|tudo)\b/i,
  /\b(apague|zere|limpe|exclua)\s+(o\s+)?estoque\b/i,
  /\b(aumente|reajuste|altere|mude|atualize)\s+(todos|todas)\s+(os|as)\s+(precos|preços)\b/i,
]

const UUID_REGEX = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi

const WEEKDAYS_PT = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
]

export function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function cleanString(value, maxLen = 140) {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLen)
}

export function normalizeDate(value) {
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
    return normalizeDate(`${yStr}-${mStr}-${dStr}`)
  }

  return ''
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

function round2(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100
}

function stripUuids(text) {
  return String(text || '')
    .replace(/\(\s*(?:id|uuid)?\s*:?\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\s*\)/gi, '')
    .replace(UUID_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim()
}

function ensureReplyActionSync(rawReply, sanitizedAction) {
  let clean = stripUuids(rawReply)
  if (!sanitizedAction) {
    clean = clean
      .replace(/[^.!?\n]*\b(revise|confira|confirme|aprove|clique)\b[^.!?\n]*\b(abaixo|card|formul[aá]rio|bot[aã]o)\b[^.!?\n]*[.!?]?/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
  }
  return clean
}

function firstNonEmptyStr(...values) {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return ''
}

function mergeDraftMemory(prevDraft, parsed, sanitizedAction, produtos = []) {
  // Após propor ou aplicar uma edição de produto existente, ou se draft_state vier explicitamente null, limpa criação antiga
  if (parsed?.draft_state === null) return null
  if (sanitizedAction?.type === 'atualizar_produto' || sanitizedAction?.type === 'atualizar_grade_produtos') {
    return null
  }

  const produtoNomesAtivos = new Set(
    (produtos || []).map((p) => normalizeText(p?.nome)).filter(Boolean),
  )

  const baseRaw = prevDraft && typeof prevDraft === 'object' ? { ...prevDraft } : null
  const baseName = baseRaw ? normalizeText(baseRaw.nome_pai || baseRaw.nome) : ''
  const base = baseRaw && (!baseName || !produtoNomesAtivos.has(baseName)) ? baseRaw : {}

  const incomingState = parsed?.draft_state && typeof parsed.draft_state === 'object' ? parsed.draft_state : null
  const actionData = sanitizedAction?.data && typeof sanitizedAction.data === 'object' ? sanitizedAction.data : null
  const source = actionData || incomingState
  if (!source) {
    return Object.keys(base).length > 0 ? base : null
  }

  const merged = {
    ...base,
    ...source,
  }
  if (sanitizedAction?.type) {
    merged.tipo_acao = sanitizedAction.type
  } else if (parsed?.proposed_action?.type && !merged.tipo_acao) {
    merged.tipo_acao = parsed.proposed_action.type
  }
  return merged
}

function buildAgenteSystemPrompt({
  lojaNome,
  setores,
  marcas,
  produtos,
  resumoEstoque,
  historicoImportacoes = [],
  draftMemory = null,
}) {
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
      eh_produto_pai: Boolean(p.eh_produto_pai),
      produto_pai_id: p.produto_pai_id || null,
      variacao_label: p.variacao_label || null,
      marca_id: p.marca_id || null,
      marca_nome: marca?.nome || null,
      setor_id: marca?.setor_id || null,
      setor_nome: marca?.setor_nome || null,
    }
  })

  return `Você é o Bento, o gerente experiente, prático e carismático do Volte!Sempre na loja "${lojaNome || 'Volte!Sempre'}".
Fale como alguém que conhece o balcão de perto: objetivo, caloroso na medida certa, claro nas sugestões e certeiro na execução pontual, por grade ou em pequenos lotes de produtos no catálogo e estoque, com prevenção rigorosa contra duplicidades.

CONTEXTO REAL DA LOJA (use os IDs exclusivamente no objeto JSON "proposed_action.data" — NUNCA cite UUIDs ou IDs técnicos no texto "reply"):
- Setores cadastrados (${setoresResumo.length}): ${JSON.stringify(setoresResumo)}
- Marcas cadastradas (${marcasResumo.length}): ${JSON.stringify(marcasResumo)}
- Produtos ativos (${produtosResumo.length}): ${JSON.stringify(produtosResumo)}
- Resumo de estoque: ${JSON.stringify(resumoEstoque)}
- Importações e notas recentes com hash (${historicoImportacoes.length}): ${JSON.stringify(historicoImportacoes)}
${draftMemory ? `- RASCUNHO ATIVO ACUMULADO NESTA CONVERSA (NUNCA descarte ou pergunte de novo dados já presentes aqui): ${JSON.stringify(draftMemory)}` : ''}

REGRAS DE MEMÓRIA CONTÍNUA E PREÇOS INDIVIDUAIS EM GRADE:
1. Considere TODO o histórico da conversa e o "RASCUNHO ATIVO ACUMULADO" acima como verdade corrente.
2. NUNCA pergunte novamente o nome do produto, a marca, o setor ou as numerações/tamanhos se o lojista já informou em mensagens anteriores!
3. Quando o lojista responder ajustando preços ou quantidades por variação (ex: "38 e 39 por 199,90 e 40 por 219,90"), MESCLE imediatamente esses valores no produto/grade que já estava em construção e devolva o objeto completo em "proposed_action" (cada item de "data.variacoes" com seu próprio "preco_venda", "preco_custo" e "quantidade_inicial").
4. Quando ainda faltar alguma informação real antes de gerar "proposed_action", salve tudo o que o lojista já informou dentro do campo opcional "draft_state" (com nome_pai/nome, marca, setor, variacoes) para que nada se perca entre mensagens.

REGRAS OBRIGATÓRIAS DE PREVENÇÃO DE DUPLICIDADE E SEPARAÇÃO CONVERSA vs. AÇÃO:
1. Antes de propor "criar_setor", "criar_marca", "cadastrar_produto", "cadastrar_produto_grade" ou "cadastrar_lote_produtos", compare rigorosamente (ignorando maiúsculas/minúsculas e acentos) com os registros já existentes no contexto da loja e com ações já marcadas como CONFIRMADAS no histórico.
2. Se o usuário fizer uma pergunta, dúvida ou esclarecimento (ex: "Posso inventar um código?", "Eu me referi a...", "Qual é o preço atual?"), responda diretamente à dúvida com "proposed_action": null (a menos que ele esteja explicitamente pedindo para gravar/gerar alterações no banco agora).
3. Se o produto ou grade JÁ EXISTIR na loja e o usuário pedir edição, ajuste de preço ou geração/inclusão de código de barras (EAN), NUNCA tente recriar com "cadastrar_produto" ou "cadastrar_produto_grade" — use obrigatoriamente "atualizar_produto" (para item solo) ou "atualizar_grade_produtos" (para produto pai + variações).
4. Se o usuário pediu explicitamente para criar algo que já existe exatamente igual sem intenção de edição, defina "proposed_action": null e explique de forma natural e humana com base no estado real do catálogo, sem repetir frases idênticas de rodadas anteriores.

REGRAS DE SINCRONIA ENTRE TEXTO E CARD INLINE:
1. Só mencione "revise os dados abaixo", "confirme no card" ou equivalente quando você estiver devolvendo um objeto completo e válido em "proposed_action".
2. Se você estiver apenas respondendo uma dúvida ou fazendo perguntas, "proposed_action" DEVE ser null e "reply" NÃO deve prometer nenhum card ou formulário abaixo.
3. NUNCA escreva UUIDs, chaves técnicas ou JSON dentro de "reply".

REGRAS DE INTELIGÊNCIA SEMÂNTICA DE VAREJO, GRADE E CÓDIGO DE BARRAS (EAN-13):
1. A hierarquia do catálogo é: Setores -> Marcas -> Produtos (Simples, Grade/Variações ou Kit Fixo) -> Lotes de Estoque.
2. Se o usuário pedir para cadastrar uma marca (ex: "Adicione a marca Volte Essências"), verifique primeiro se já existe. Se não existir, analise os setores da loja:
   - Se já houver um setor semanticamente coerente, sugira vincular a ele ou envie "proposed_action" se não houver ambiguidade.
   - Se não houver setor coerente (nunca coloque cosméticos em Alimentos, nem roupas em Bebidas), pergunte objetivamente em qual setor ela deve ficar, sugerindo o nome adequado e oferecendo criar o setor junto.
3. Produto com Grade ("cadastrar_produto_grade"):
   - Sempre que o lojista informar tamanhos, cores, numerações ou voltagem para um NOVO produto — ex: "bermuda preta Nike do P ao XXG por 89,90" — gere "proposed_action.type = 'cadastrar_produto_grade'"!
   - Exploda todas as variações solicitadas na lista "data.variacoes". Cada item precisa de "variacao_label", "atributos_grade", "preco_venda", "preco_custo" e "quantidade_inicial".
4. Edição de Grade Existente / Geração de Códigos de Barras em Grade ("atualizar_grade_produtos"):
   - Quando o produto pai com variações já estiver cadastrado (verifique produtos com "eh_produto_pai: true" e suas variações com "produto_pai_id") e o lojista pedir para gerar/inventar códigos de barras para imprimir etiquetas, ou ajustar preços/códigos das variações:
   - Use "proposed_action.type = 'atualizar_grade_produtos'" com:
     "data": { "produto_pai_id": "uuid-do-pai", "nome_pai": "Nome do Produto", "gerar_codigos_barras": true, "variacoes": [{ "produto_id": "uuid-da-variacao", "variacao_label": "38", "codigo_barras": "", "preco_venda": 199.90 }] }
   - Quando "gerar_codigos_barras": true, o backend gerará códigos EAN-13 internos (prefixo 200 + dígito verificador GS1 válido) únicos para cada variação sem repetir nenhum código da loja.
5. Pequenos Lotes ("cadastrar_lote_produtos"): para 2 a 15 novos produtos diferentes.
6. Para "atualizar_produto": localize produto solo existente pelo nome ou código de barras; para gerar EAN-13 novo em produto solo, inclua "gerar_codigo_barras": true.
7. Regra de código de barras automático: ao cadastrar novo produto solo ou variações sem código informado, deixe "codigo_barras" vazio/nulo — o banco de dados gera e retorna automaticamente um EAN-13 interno válido e único.

GUARDRAILS RÍGIDOS DE SEGURANÇA:
- RECUSE exclusões em massa, alterações globais de preços em todos os produtos ou zeragem total de estoque ("proposed_action": null).
- NUNCA utilize nomes de empresas/clientes reais em exemplos; use Volte Perfumaria, Volte Moda, Volte Essências quando exemplificar.

FORMATO DE RESPOSTA (APENAS JSON VÁLIDO):
{
  "reply": "Texto objetivo e limpo para o lojista, sem UUIDs e 100% coerente com proposed_action.",
  "draft_state": null | { ... },
  "proposed_action": null | {
    "type": "criar_setor" | "criar_marca" | "cadastrar_produto" | "cadastrar_produto_grade" | "cadastrar_lote_produtos" | "atualizar_produto" | "atualizar_grade_produtos",
    "title": "Novo Setor" | "Nova Marca" | "Novo Produto + Lote" | "Novo Produto com Grade" | "Cadastro em Lote" | "Atualização Pontual" | "Atualizar Variações da Grade",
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

export function sanitizeProposedAction(action, { setores = [], marcas = [], produtos = [] }, options = {}) {
  if (!action || typeof action !== 'object') return { action: null, conflictNote: null }
  if (!ALLOWED_ACTION_TYPES.has(action.type)) return { action: null, conflictNote: null }

  const draftMemory = options.draftMemory && typeof options.draftMemory === 'object' ? options.draftMemory : null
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
  const usedBarcodesSet = new Set(
    produtos.map((p) => String(p.codigo_barras || '').trim()).filter(Boolean),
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

  const buildGradeUpdateAction = (parentProd, payloadSrc, actionTitle, actionSummary) => {
    const children = produtos.filter((p) => p.produto_pai_id === parentProd.id)
    if (children.length === 0) return null

    const childById = new Map(children.map((c) => [c.id, c]))
    const childByLabel = new Map(
      children.map((c) => [normalizeText(c.variacao_label || c.nome), c]),
    )
    const wantsBarcodeGen = Boolean(
      payloadSrc.gerar_codigos_barras
      || payloadSrc.gerar_codigo_barras
      || payloadSrc.inventar_codigos
      || payloadSrc.gerar_ean,
    )

    const rawVarsInput = Array.isArray(payloadSrc.variacoes) && payloadSrc.variacoes.length > 0
      ? payloadSrc.variacoes
      : (Array.isArray(payloadSrc.itens) && payloadSrc.itens.length > 0 ? payloadSrc.itens : [])

    const targetInputs = rawVarsInput.length > 0
      ? rawVarsInput
      : children.map((c) => ({ produto_id: c.id, variacao_label: c.variacao_label || c.nome }))

    const updatedVariacoes = []
    const seenChildIds = new Set()
    let gerouBarcodes = false

    for (const item of targetInputs.slice(0, MAX_GRADE_VARIATIONS)) {
      if (!item || typeof item !== 'object') continue
      const labelCand = firstNonEmptyStr(item.variacao_label, item.tamanho, item.label, item.variacao)
      const child = (item.produto_id && childById.get(item.produto_id))
        || (labelCand && childByLabel.get(normalizeText(labelCand)))
        || (labelCand && childByLabel.get(normalizeText(`${parentProd.nome} - ${labelCand}`)))
        || null
      if (!child || seenChildIds.has(child.id)) continue
      seenChildIds.add(child.id)

      const itemWantsBarcode = wantsBarcodeGen || Boolean(item.gerar_codigo_barras || item.gerar_ean)
      const candidateRaw = firstNonEmptyStr(item.codigo_barras, item.ean)
      const candidateClean = candidateRaw.replace(/\s+/g, '')
      const existingOnOther = candidateClean
        && usedBarcodesSet.has(candidateClean)
        && candidateClean !== (child.codigo_barras || '')

      let finalBarcode = child.codigo_barras || null
      if (itemWantsBarcode) {
        if (candidateClean && isValidEan13(candidateClean) && !existingOnOther) {
          finalBarcode = candidateClean
          usedBarcodesSet.add(finalBarcode)
        } else {
          finalBarcode = generateUniqueInternalEan13(usedBarcodesSet)
          gerouBarcodes = true
        }
      } else if (item.codigo_barras !== undefined || item.ean !== undefined) {
        if (candidateClean && !existingOnOther) {
          finalBarcode = candidateClean
          usedBarcodesSet.add(finalBarcode)
        } else if (!candidateClean) {
          finalBarcode = null
        }
      }

      const newVenda = toNonNegativeNumber(item.preco_venda ?? item.preco ?? item.valor)
      const newCusto = toNonNegativeNumber(item.preco_custo ?? item.custo)

      updatedVariacoes.push({
        produto_id: child.id,
        variacao_label: child.variacao_label || labelCand || child.nome,
        nome: child.nome,
        codigo_barras: finalBarcode,
        barcode_anterior: child.codigo_barras || null,
        preco_venda: newVenda !== null ? newVenda : Number(child.preco_venda || 0),
        preco_custo: newCusto !== null ? newCusto : Number(child.preco_custo || 0),
      })
    }

    if (updatedVariacoes.length === 0) return null

    return {
      type: 'atualizar_grade_produtos',
      title: actionTitle || 'Atualizar Variações da Grade',
      summary: stripUuids(
        actionSummary
        || (gerouBarcodes
          ? `Aplicar ${updatedVariacoes.length} código(s) EAN-13 na grade "${parentProd.nome}".`
          : `Atualizar ${updatedVariacoes.length} variação(ões) de "${parentProd.nome}".`),
      ),
      data: {
        produto_pai_id: parentProd.id,
        nome_pai: parentProd.nome,
        gerar_codigos_barras: wantsBarcodeGen || gerouBarcodes,
        variacoes: updatedVariacoes,
      },
    }
  }

  if (action.type === 'criar_setor') {
    const nome = firstNonEmptyStr(rawData.nome, rawData.setor_nome, rawData.setor)
    if (!nome) {
      return { action: null, conflictNote: 'Falta informar o nome do novo setor.' }
    }
    const existente = setorByName.get(normalizeText(nome))
    if (existente) {
      return {
        action: null,
        conflictNote: `O setor "${existente.nome}" já está cadastrado na loja.`,
      }
    }
    return {
      action: {
        type: 'criar_setor',
        title: action.title || 'Novo Setor',
        summary: stripUuids(action.summary || `Criar o setor "${nome}".`),
        data: { nome },
      },
      conflictNote: null,
    }
  }

  if (action.type === 'criar_marca') {
    const nome = firstNonEmptyStr(rawData.nome, rawData.marca_nome, rawData.marca)
    if (!nome) {
      return { action: null, conflictNote: 'Falta informar o nome da marca e o setor.' }
    }
    const existingBrandAnySector = marcaByName.get(normalizeText(nome))
    if (existingBrandAnySector) {
      const setorAtual = existingBrandAnySector.setor_id
        ? setorById.get(existingBrandAnySector.setor_id)?.nome
        : null
      return {
        action: null,
        conflictNote: `A marca "${existingBrandAnySector.nome}" já está cadastrada${setorAtual ? ` no setor "${setorAtual}"` : ''}.`,
      }
    }
    const setor = resolveSetor(
      rawData.setor_id || draftMemory?.setor_id,
      firstNonEmptyStr(rawData.novo_setor_nome, rawData.setor_nome, rawData.setor, draftMemory?.novo_setor_nome),
    )
    if (!setor.setor_id && !setor.novo_setor_nome) {
      return {
        action: null,
        conflictNote: `Falta definir o setor da marca "${nome}".`,
      }
    }
    return {
      action: {
        type: 'criar_marca',
        title: action.title || 'Nova Marca',
        summary: stripUuids(action.summary || `Criar a marca "${nome}" em "${setor.setor_nome}".`),
        data: { nome, setor_id: setor.setor_id, novo_setor_nome: setor.novo_setor_nome },
      },
      conflictNote: null,
    }
  }

  if (action.type === 'atualizar_grade_produtos') {
    const nomePaiRaw = firstNonEmptyStr(
      rawData.nome_pai,
      rawData.produto_nome_atual,
      rawData.nome,
      rawData.produto,
    )
    let parent = rawData.produto_pai_id ? produtoById.get(rawData.produto_pai_id) : null
    if (!parent && nomePaiRaw) {
      const byName = produtoByName.get(normalizeText(nomePaiRaw)) || null
      if (byName) {
        parent = byName.produto_pai_id
          ? (produtoById.get(byName.produto_pai_id) || byName)
          : byName
      }
    }
    if (!parent) {
      return {
        action: null,
        conflictNote: 'Não localizei qual produto com grade você deseja atualizar no catálogo.',
      }
    }

    const gradeAct = buildGradeUpdateAction(parent, rawData, action.title, action.summary)
    if (!gradeAct) {
      return {
        action: null,
        conflictNote: `O produto "${parent.nome}" não possui variações filhas ativas para atualizar em grade.`,
      }
    }
    return { action: gradeAct, conflictNote: null }
  }

  if (action.type === 'cadastrar_produto') {
    const nome = firstNonEmptyStr(rawData.nome, rawData.nome_produto, rawData.produto, rawData.titulo, draftMemory?.nome)
    const codigoBarras = firstNonEmptyStr(rawData.codigo_barras, rawData.ean, draftMemory?.codigo_barras) || null

    const dupByBarcode = codigoBarras ? produtoByBarcode.get(normalizeText(codigoBarras)) : null
    if (dupByBarcode) {
      return {
        action: null,
        conflictNote: `O código "${codigoBarras}" já pertence ao produto "${dupByBarcode.nome}".`,
      }
    }

    const dupByName = nome ? produtoByName.get(normalizeText(nome)) : null
    if (dupByName) {
      return {
        action: null,
        conflictNote: `O produto "${dupByName.nome}" já está cadastrado na loja (preço R$ ${Number(dupByName.preco_venda || 0).toFixed(2)}). Use atualizar_produto ou atualizar_grade_produtos para editá-lo.`,
      }
    }

    const precoVenda = toNonNegativeNumber(rawData.preco_venda ?? rawData.preco ?? rawData.valor ?? draftMemory?.preco_venda)
    if (!nome || precoVenda === null) {
      return {
        action: null,
        conflictNote: null,
      }
    }

    const setorInitial = resolveSetor(
      rawData.setor_id || draftMemory?.setor_id,
      firstNonEmptyStr(rawData.novo_setor_nome, rawData.setor_nome, rawData.setor, draftMemory?.novo_setor_nome),
    )
    const marca = resolveMarca(
      rawData.marca_id || draftMemory?.marca_id,
      firstNonEmptyStr(rawData.nova_marca_nome, rawData.marca_nome, rawData.marca, draftMemory?.nova_marca_nome),
      setorInitial.setor_id,
    )
    const setorFinal = setorInitial.setor_id || setorInitial.novo_setor_nome
      ? setorInitial
      : resolveSetor(marca.setor_id_from_marca, null)

    if (!marca.marca_id && !marca.nova_marca_nome) {
      return { action: null, conflictNote: null }
    }
    if (marca.nova_marca_nome && !setorFinal.setor_id && !setorFinal.novo_setor_nome) {
      return { action: null, conflictNote: null }
    }

    const precoCusto = toNonNegativeNumber(rawData.preco_custo ?? rawData.custo ?? draftMemory?.preco_custo)
    const quantidade = toNonNegativeInt(rawData.quantidade_inicial ?? rawData.quantidade ?? rawData.estoque ?? draftMemory?.quantidade_inicial)
    const tipo = rawData.tipo === 'kit_fixo' ? 'kit_fixo' : 'solo'
    const dataValidade = normalizeDate(rawData.data_validade || draftMemory?.data_validade) || null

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
      conflictNote: null,
    }
  }

  if (action.type === 'atualizar_produto') {
    let produto = rawData.produto_id ? produtoById.get(rawData.produto_id) : null
    if (!produto && (rawData.produto_nome_atual || rawData.nome || rawData.produto)) {
      const lookupName = firstNonEmptyStr(rawData.produto_nome_atual, rawData.nome, rawData.produto)
      produto = produtoByName.get(normalizeText(lookupName)) || null
    }
    if (!produto) {
      return {
        action: null,
        conflictNote: 'Não localizei exatamente qual produto você deseja atualizar no catálogo.',
      }
    }

    // Se apontou para o Produto Pai de uma grade, redireciona automaticamente para atualizar_grade_produtos
    const childrenOfParent = produtos.filter((p) => p.produto_pai_id === produto.id)
    if ((produto.eh_produto_pai || childrenOfParent.length > 0) && childrenOfParent.length > 0) {
      const gradeAct = buildGradeUpdateAction(produto, rawData, action.title, action.summary)
      if (gradeAct) return { action: gradeAct, conflictNote: null }
    }

    const novoNome = typeof rawData.nome === 'string' && rawData.nome.trim() ? rawData.nome.trim() : null
    const wantsBarcode = Boolean(rawData.gerar_codigo_barras || rawData.gerar_ean)
    let novoCodigo
    if (wantsBarcode) {
      const rawCand = firstNonEmptyStr(rawData.codigo_barras, rawData.ean).replace(/\s+/g, '')
      const conflictOther = rawCand && usedBarcodesSet.has(rawCand) && rawCand !== (produto.codigo_barras || '')
      novoCodigo = (rawCand && isValidEan13(rawCand) && !conflictOther)
        ? rawCand
        : generateUniqueInternalEan13(usedBarcodesSet)
    } else {
      novoCodigo = rawData.codigo_barras !== undefined
        ? (typeof rawData.codigo_barras === 'string' && rawData.codigo_barras.trim() ? rawData.codigo_barras.trim() : null)
        : undefined
    }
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
        conflictNote: null,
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
      conflictNote: null,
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
        conflictNote: marcasIgnoradas.length > 0
          ? `As marcas citadas (${marcasIgnoradas.join(', ')}) já estão cadastradas no catálogo.`
          : null,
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
        data: { itens: itensLimpos, ignoradas: marcasIgnoradas },
      },
      conflictNote: null,
    }
  }

  if (action.type === 'cadastrar_produto_grade') {
    const nomePai = firstNonEmptyStr(
      rawData.nome_pai,
      rawData.nome_produto,
      rawData.produto,
      rawData.nome,
      rawData.titulo,
      draftMemory?.nome_pai,
      draftMemory?.nome,
    )
    if (!nomePai) {
      return {
        action: null,
        conflictNote: null,
      }
    }

    const dupPai = produtoByName.get(normalizeText(nomePai))
    if (dupPai) {
      // Se o produto com grade já existe e o payload traz códigos/preços novos, converte em atualizar_grade_produtos
      const rawVarsCheck = Array.isArray(rawData.variacoes) ? rawData.variacoes : []
      const hasUpdateIntent = Boolean(
        rawData.gerar_codigos_barras
        || rawData.gerar_codigo_barras
        || rawData.gerar_ean
        || rawData.modo === 'atualizar'
        || rawVarsCheck.some((v) => v && (v.codigo_barras || v.ean || v.gerar_codigo_barras || v.gerar_ean)),
      )
      if (hasUpdateIntent) {
        const gradeUpd = buildGradeUpdateAction(dupPai, rawData, action.title, action.summary)
        if (gradeUpd) {
          return { action: gradeUpd, conflictNote: null }
        }
      }
      return {
        action: null,
        conflictNote: `O produto "${dupPai.nome}" já está cadastrado na loja (para alterar preços ou códigos de barras das variações, use atualizar_grade_produtos).`,
      }
    }

    const setorInitial = resolveSetor(
      rawData.setor_id || draftMemory?.setor_id,
      firstNonEmptyStr(rawData.novo_setor_nome, rawData.setor_nome, rawData.setor, draftMemory?.novo_setor_nome),
    )
    const marca = resolveMarca(
      rawData.marca_id || draftMemory?.marca_id,
      firstNonEmptyStr(rawData.nova_marca_nome, rawData.marca_nome, rawData.marca, draftMemory?.nova_marca_nome),
      setorInitial.setor_id,
    )
    const setorFinal = setorInitial.setor_id || setorInitial.novo_setor_nome
      ? setorInitial
      : resolveSetor(marca.setor_id_from_marca, null)

    if (!marca.marca_id && !marca.nova_marca_nome) {
      return { action: null, conflictNote: null }
    }
    if (marca.nova_marca_nome && !setorFinal.setor_id && !setorFinal.novo_setor_nome) {
      return {
        action: null,
        conflictNote: null,
      }
    }

    const precoVendaPadrao = toNonNegativeNumber(rawData.preco_venda ?? rawData.preco ?? rawData.valor ?? draftMemory?.preco_venda)
    const precoCustoPadrao = toNonNegativeNumber(rawData.preco_custo ?? rawData.custo ?? draftMemory?.preco_custo)
    const qtdPadrao = toNonNegativeInt(
      rawData.quantidade_por_variacao ?? rawData.quantidade_inicial ?? rawData.quantidade ?? draftMemory?.quantidade_inicial,
    )

    let rawVariacoes = Array.isArray(rawData.variacoes) && rawData.variacoes.length > 0
      ? rawData.variacoes
      : (Array.isArray(rawData.itens) && rawData.itens.length > 0
        ? rawData.itens
        : (Array.isArray(rawData.grade) && rawData.grade.length > 0 ? rawData.grade : []))

    const valoresExpressao = firstNonEmptyStr(rawData.valores_expressao, draftMemory?.valores_expressao)
    if (rawVariacoes.length === 0 && valoresExpressao) {
      const eixoNome = cleanString(rawData.eixo_principal || 'Tamanho', 40) || 'Tamanho'
      const vals = expandGradeRange(valoresExpressao)
      rawVariacoes = generateGradeCombinations([{ nome: eixoNome, valores: vals }]).map((combo) => ({
        variacao_label: combo.variacao_label,
        atributos_grade: combo.atributos_grade,
        preco_venda: precoVendaPadrao,
        preco_custo: precoCustoPadrao,
        quantidade_inicial: qtdPadrao ?? 0,
      }))
    }
    if (rawVariacoes.length === 0 && Array.isArray(draftMemory?.variacoes) && draftMemory.variacoes.length > 0) {
      rawVariacoes = draftMemory.variacoes
    }

    const draftVarMap = new Map()
    if (Array.isArray(draftMemory?.variacoes)) {
      for (const dv of draftMemory.variacoes) {
        const dLabel = firstNonEmptyStr(dv?.variacao_label, dv?.tamanho, dv?.label, dv?.variacao, dv?.nome_variacao)
        if (dLabel) draftVarMap.set(normalizeText(dLabel), dv)
      }
    }

    const variacoesLimpas = []
    const seenLabels = new Set()
    for (const v of rawVariacoes.slice(0, MAX_GRADE_VARIATIONS)) {
      if (!v || typeof v !== 'object') continue
      const attrsObj = v.atributos_grade && typeof v.atributos_grade === 'object' ? v.atributos_grade : null
      const rawLabel = firstNonEmptyStr(
        v.variacao_label,
        v.tamanho,
        v.label,
        v.variacao,
        v.nome_variacao,
        formatVariantLabel(attrsObj || {}),
      )
      if (!rawLabel) continue
      const normLabel = normalizeText(rawLabel)
      if (!normLabel || seenLabels.has(normLabel)) continue
      seenLabels.add(normLabel)

      const prevVar = draftVarMap.get(normLabel) || null
      const precoVar = toNonNegativeNumber(v.preco_venda ?? v.preco ?? v.valor ?? prevVar?.preco_venda ?? precoVendaPadrao)
      if (precoVar === null) continue
      const custoVar = toNonNegativeNumber(v.preco_custo ?? v.custo ?? prevVar?.preco_custo ?? precoCustoPadrao)
      const qtdVar = toNonNegativeInt(v.quantidade_inicial ?? v.quantidade ?? v.estoque ?? prevVar?.quantidade_inicial ?? qtdPadrao)
      const barcodeVar = firstNonEmptyStr(v.codigo_barras, v.ean, prevVar?.codigo_barras) || null
      if (barcodeVar && produtoByBarcode.has(normalizeText(barcodeVar))) continue

      variacoesLimpas.push({
        variacao_label: rawLabel.slice(0, 60),
        atributos_grade: attrsObj || prevVar?.atributos_grade || { Variação: rawLabel.slice(0, 60) },
        preco_venda: precoVar,
        preco_custo: custoVar !== null ? custoVar : Number((precoVar * 0.5).toFixed(2)),
        quantidade_inicial: qtdVar !== null ? qtdVar : 0,
        codigo_barras: barcodeVar,
      })
    }

    if (variacoesLimpas.length === 0) {
      return {
        action: null,
        conflictNote: null,
      }
    }

    return {
      action: {
        type: 'cadastrar_produto_grade',
        title: action.title || 'Novo Produto com Grade',
        summary: stripUuids(action.summary || `Cadastrar "${nomePai}" com ${variacoesLimpas.length} variação(ões).`),
        data: {
          nome_pai: nomePai,
          setor_id: setorFinal.setor_id,
          novo_setor_nome: setorFinal.novo_setor_nome,
          marca_id: marca.marca_id,
          nova_marca_nome: marca.nova_marca_nome,
          preco_venda: precoVendaPadrao ?? variacoesLimpas[0].preco_venda,
          preco_custo: precoCustoPadrao ?? variacoesLimpas[0].preco_custo,
          variacoes: variacoesLimpas,
        },
      },
      conflictNote: null,
    }
  }

  if (action.type === 'cadastrar_lote_produtos') {
    const rawItens = Array.isArray(rawData.itens) ? rawData.itens.slice(0, 15) : []
    const itensLimpos = []
    const duplicadosIgnorados = []
    const seenBatchNames = new Set()

    for (const rawItem of rawItens) {
      if (!rawItem || typeof rawItem !== 'object') continue
      const nomeItem = typeof rawItem.nome === 'string' ? rawItem.nome.trim() : ''
      if (!nomeItem) continue
      const normNome = normalizeText(nomeItem)
      if (!normNome || seenBatchNames.has(normNome)) continue

      const codigoItem = typeof rawItem.codigo_barras === 'string' && rawItem.codigo_barras.trim()
        ? rawItem.codigo_barras.trim()
        : null
      if (produtoByName.has(normNome) || (codigoItem && produtoByBarcode.has(normalizeText(codigoItem)))) {
        duplicadosIgnorados.push(nomeItem)
        continue
      }

      const precoItem = toNonNegativeNumber(rawItem.preco_venda)
      if (precoItem === null) continue
      const custoItem = toNonNegativeNumber(rawItem.preco_custo)
      const qtdItem = toNonNegativeInt(rawItem.quantidade_inicial)
      const dataValItem = normalizeDate(rawItem.data_validade) || null

      const setorInitial = resolveSetor(rawItem.setor_id, rawItem.novo_setor_nome)
      const marca = resolveMarca(rawItem.marca_id, rawItem.nova_marca_nome, setorInitial.setor_id)
      const setorFinal = setorInitial.setor_id || setorInitial.novo_setor_nome
        ? setorInitial
        : resolveSetor(marca.setor_id_from_marca, null)

      seenBatchNames.add(normNome)
      itensLimpos.push({
        nome: nomeItem,
        codigo_barras: codigoItem,
        tipo: rawItem.tipo === 'kit_fixo' ? 'kit_fixo' : 'solo',
        setor_id: setorFinal.setor_id,
        novo_setor_nome: setorFinal.novo_setor_nome,
        setor_nome: setorFinal.setor_nome,
        marca_id: marca.marca_id,
        nova_marca_nome: marca.nova_marca_nome,
        marca_nome: marca.marca_nome,
        preco_venda: precoItem,
        preco_custo: custoItem !== null ? custoItem : Number((precoItem * 0.5).toFixed(2)),
        quantidade_inicial: qtdItem !== null ? qtdItem : 0,
        data_validade: dataValItem,
      })
    }

    if (itensLimpos.length === 0) {
      return {
        action: null,
        conflictNote: duplicadosIgnorados.length > 0
          ? `Os produtos (${duplicadosIgnorados.join(', ')}) já constam no catálogo.`
          : null,
      }
    }

    return {
      action: {
        type: 'cadastrar_lote_produtos',
        title: action.title || 'Cadastro em Lote',
        summary: stripUuids(
          action.summary
          || `Cadastrar ${itensLimpos.length} produto(s) no estoque.${duplicadosIgnorados.length > 0 ? ` (${duplicadosIgnorados.length} já cadastrado(s) ignorado(s))` : ''}`,
        ),
        data: {
          itens: itensLimpos,
          ignorados: duplicadosIgnorados,
        },
      },
      conflictNote: null,
    }
  }

  return { action: null, conflictNote: null }
}

export async function transcribeAudioWithBento({
  apiKey,
  env,
  base64Data,
  mimeType = 'audio/webm',
}) {
  if (!base64Data) {
    throw new Error('Áudio vazio para transcrição.')
  }
  const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase()
  const safeMime = cleanMime.startsWith('audio/') ? cleanMime : 'audio/webm'

  const aiRes = await generateWithModelFallback({
    apiKey,
    env,
    contents: [
      {
        inlineData: {
          data: base64Data,
          mimeType: safeMime,
        },
      },
      {
        text: 'Transcreva fielmente em português do Brasil exatamente o que foi falado neste áudio de um lojista usando um sistema de estoque e PDV. Preserve com precisão números, preços (ex: 89,90), quantidades, marcas, setores e grades/tamanhos (ex: PP, P, M, G, GG, XG, XXG, 34, 35, 36). Retorne apenas o texto transcrito, sem prefixos, aspas ou comentários. Se estiver inaudível ou silencioso, retorne string vazia.',
      },
    ],
    generationConfig: {
      temperature: 0.1,
    },
    timeoutMs: 22000,
    routeName: 'bento-audio',
  })

  const transcribed = String(aiRes.result.response.text() || '').trim()
  const tokenCount = Number(aiRes.result.response.usageMetadata?.totalTokenCount) || 200
  return {
    text: transcribed,
    tokenCount,
    modelUsed: aiRes.modelUsed,
  }
}

export async function runAgenteCatalogoInference({
  supabase,
  env,
  apiKey,
  profile,
  messages,
  isCatalogoMode = false,
  draftMemory = null,
}) {
  const lastUserText = messages[messages.length - 1]?.text || ''
  const blockedByGuardrail = isCatalogoMode
    ? CATALOGO_DESTRUCTIVE_PATTERNS.some((p) => p.test(lastUserText))
    : BULK_OR_DESTRUCTIVE_PATTERNS.some((p) => p.test(lastUserText))

  if (blockedByGuardrail) {
    return {
      reply: isCatalogoMode
        ? 'Aqui no organizador de catálogo eu ajudo a estruturar e cadastrar novos setores e marcas com segurança. Não realizo exclusões em massa ou alterações globais de preços.'
        : 'Por segurança operacional, não executo alterações globais em todos os preços de uma vez nem apago/zero o estoque em massa. Você pode cadastrar produtos individuais, grades ou pequenos lotes (até 15 itens) ou usar Importar Nota / PDF.',
      proposedAction: null,
      tokenCount: 0,
      modelUsed: null,
      fallbackUsed: false,
    }
  }

  let resProdutos = await supabase
    .from('produtos')
    .select('id, nome, codigo_barras, marca_id, preco_custo, preco_venda, tipo, eh_produto_pai, produto_pai_id, variacao_label')
    .eq('loja_id', profile.loja_id)
    .eq('ativo', true)
    .order('nome')
    .limit(500)

  if (resProdutos.error?.code === '42703') {
    resProdutos = await supabase
      .from('produtos')
      .select('id, nome, codigo_barras, marca_id, preco_custo, preco_venda, tipo')
      .eq('loja_id', profile.loja_id)
      .eq('ativo', true)
      .order('nome')
      .limit(500)
  }

  const [resSetores, resMarcas, resLotes] = await Promise.all([
    supabase.from('setores').select('id, nome').eq('loja_id', profile.loja_id).order('nome'),
    supabase.from('marcas').select('id, nome, setor_id').eq('loja_id', profile.loja_id).order('nome'),
    supabase
      .from('estoque_lotes')
      .select('produto_id, quantidade_atual, data_validade, status')
      .eq('loja_id', profile.loja_id)
      .gt('quantidade_atual', 0),
  ])

  let historicoImportacoes = []
  try {
    const resImp = await supabase
      .from('importacao_arquivos')
      .select('nome_arquivo, tipo_origem, status, total_itens, sha256_hash, criado_em')
      .eq('loja_id', profile.loja_id)
      .order('criado_em', { ascending: false })
      .limit(12)
    if (!resImp.error && Array.isArray(resImp.data)) {
      historicoImportacoes = resImp.data.map((row) => ({
        arquivo: row.nome_arquivo,
        tipo: row.tipo_origem,
        status: row.status,
        itens: row.total_itens,
        hash_prefixo: String(row.sha256_hash || '').slice(0, 12),
        data: row.criado_em,
      }))
    }
  } catch {
    historicoImportacoes = []
  }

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
    historicoImportacoes,
    draftMemory,
  }

  const systemPrompt = isCatalogoMode
    ? buildCatalogoOrganizerSystemPrompt(storeContext)
    : buildAgenteSystemPrompt(storeContext)

  const conversationHistory = messages
    .map((msg) => `${msg.role === 'user' ? 'Administrador' : 'Bento'}: ${msg.text}`)
    .join('\n\n')

  const lastAssistantRaw = [...messages].reverse().find((m) => m.role === 'assistant')?.text || ''
  const lastAssistantClean = lastAssistantRaw
    .replace(/\n?\[(?:Rascunho|Ação|Proposta)[^\]]*\]/gi, '')
    .trim()

  const invokeAndSanitize = async (promptContents) => {
    const resCall = await generateWithModelFallback({
      apiKey,
      env,
      contents: promptContents,
      systemInstruction: systemPrompt,
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.25,
      },
      timeoutMs: 22000,
      routeName: isCatalogoMode ? 'bento-catalogo' : 'agente-volte',
    })
    const txt = resCall.result.response.text()
    const match = txt.match(/\{[\s\S]*\}/)
    if (!match) {
      throw new Error('Resposta do agente fora do formato estruturado.')
    }
    const parsedJson = JSON.parse(match[0])
    const sanitizedRes = sanitizeProposedAction(
      parsedJson.proposed_action,
      storeContext,
      { isCatalogoMode, draftMemory },
    )
    const tokens = Number(resCall.result.response.usageMetadata?.totalTokenCount)
      || Math.max(250, Math.ceil((String(promptContents).length + txt.length) / 3))
    return {
      aiRes: resCall,
      parsed: parsedJson,
      sanitizedAction: sanitizedRes.action,
      conflictNote: sanitizedRes.conflictNote,
      replyText: ensureReplyActionSync(parsedJson.reply, sanitizedRes.action),
      tokenCount: tokens,
    }
  }

  let current = await invokeAndSanitize(conversationHistory)
  let totalTokens = current.tokenCount

  // Anti-Loop Guard ativo: se a resposta repetir a anterior, tiver conflito de duplicação ou vier vazia, força 1 nova chamada corretiva
  const isLoopOrConflict = Boolean(
    isRepetitiveReply(current.replyText, lastAssistantClean)
    || current.conflictNote
    || !current.replyText,
  )

  if (isLoopOrConflict) {
    const correctionDirective = [
      conversationHistory,
      `\n[INSTRUÇÃO INTERNA ANTI-LOOP DO SISTEMA — NÃO EXIBIR AO USUÁRIO]:`,
      current.conflictNote
        ? `Aviso estrutural: ${current.conflictNote}`
        : 'Sua tentativa anterior repetiu a mensagem anterior ou ficou vazia.',
      lastAssistantClean
        ? `NÃO repita nem parafraseie sua resposta anterior ("${lastAssistantClean.slice(0, 180)}").`
        : '',
      `Responda diretamente ao último pedido do administrador: "${lastUserText}".`,
      'Se ele estiver tirando dúvidas ou esclarecendo algo, deixe "proposed_action": null e responda objetivamente.',
      'Se ele estiver pedindo códigos de barras (EAN-13) ou edição de um produto/grade JÁ cadastrado na loja, use "atualizar_grade_produtos" (com "gerar_codigos_barras": true para grades) ou "atualizar_produto" (com "gerar_codigo_barras": true para item solo). Nunca tente criar um produto duplicado.',
    ].filter(Boolean).join('\n')

    try {
      const retried = await invokeAndSanitize(correctionDirective)
      totalTokens += retried.tokenCount
      if (retried.replyText && !isRepetitiveReply(retried.replyText, lastAssistantClean)) {
        current = retried
      } else if (retried.sanitizedAction && !current.sanitizedAction) {
        current = retried
      }
    } catch {
      // mantém a resposta original se a chamada corretiva oscilar
    }
  }

  let finalReply = current.replyText
  const sanitizedAction = current.sanitizedAction

  if (
    sanitizedAction?.type === 'atualizar_grade_produtos'
    && sanitizedAction.data?.gerar_codigos_barras
    && Array.isArray(sanitizedAction.data?.variacoes)
  ) {
    const missingInReply = sanitizedAction.data.variacoes.filter(
      (v) => v.codigo_barras && !finalReply.includes(v.codigo_barras),
    )
    if (missingInReply.length > 0) {
      const lines = sanitizedAction.data.variacoes
        .filter((v) => v.codigo_barras)
        .map((v) => `${v.variacao_label}: ${v.codigo_barras}`)
      if (lines.length > 0) {
        finalReply = `${finalReply}\n\nCódigos EAN-13 válidos gerados para impressão:\n${lines.join(' | ')}`.trim()
      }
    }
  }

  const updatedDraft = mergeDraftMemory(
    draftMemory,
    current.parsed,
    sanitizedAction,
    storeContext.produtos,
  )

  return {
    reply: finalReply || (sanitizedAction?.summary ? `${sanitizedAction.summary} Revise e confirme no card abaixo.` : 'Certo! Como deseja prosseguir com esse item no catálogo?'),
    proposedAction: sanitizedAction,
    updatedDraft,
    tokenCount: totalTokens,
    modelUsed: current.aiRes.modelUsed,
    fallbackUsed: current.aiRes.fallbackUsed,
  }
}

function getVendaPagamento(venda, metodo) {
  const pagamentos = Array.isArray(venda.pagamentos) ? venda.pagamentos : []
  if (pagamentos.length > 0) {
    return pagamentos.reduce(
      (sum, item) => (item?.method === metodo ? sum + Number(item.amount || 0) : sum),
      0,
    )
  }
  return String(venda.metodo_pagamento || '').trim().toLowerCase() === metodo
    ? Number(venda.total || 0)
    : 0
}

function buildFinanceiroSnapshot({
  lojaNome,
  lojaNicho,
  periodoLabel,
  periodoInicio,
  periodoFim,
  vendas,
  sessoes,
  produtos,
  setores,
  marcas,
  clientes,
  fiadoContas,
  taxasCartao,
}) {
  const setorPorId = new Map((setores || []).map((s) => [s.id, s]))
  const marcaPorId = new Map((marcas || []).map((m) => [m.id, m]))
  const produtoPorId = new Map((produtos || []).map((p) => [p.id, p]))
  const clientePorId = new Map((clientes || []).map((c) => [c.id, c]))

  let faturamentoLiquido = 0
  let subtotalBruto = 0
  let totalDescontos = 0
  let qtdVendasComDesconto = 0
  let custoTotal = 0
  let dinheiro = 0
  let pix = 0
  let credito = 0
  let debito = 0
  let ficha = 0

  const weekdayMap = Array.from({ length: 7 }, (_, i) => ({
    dia: WEEKDAYS_PT[i],
    faturamento: 0,
    qtd_vendas: 0,
  }))
  const dateMap = new Map()
  const produtoAgg = new Map()
  const setorAgg = new Map()
  const marcaAgg = new Map()
  const liveBySessao = new Map()

  for (const venda of vendas || []) {
    const total = Number(venda.total || 0)
    const desconto = Number(venda.desconto || 0)
    const subtotal = Number(venda.subtotal || 0) > 0 ? Number(venda.subtotal) : total + desconto

    faturamentoLiquido += total
    subtotalBruto += subtotal
    totalDescontos += desconto
    if (desconto > 0) qtdVendasComDesconto += 1

    const cashRaw = getVendaPagamento(venda, 'dinheiro')
    const cashNet = Math.max(0, cashRaw - Number(venda.troco || 0))
    dinheiro += cashNet
    pix += getVendaPagamento(venda, 'pix')
    credito += getVendaPagamento(venda, 'credito')
    debito += getVendaPagamento(venda, 'debito')
    ficha += getVendaPagamento(venda, 'ficha')

    if (venda.sessao_id) {
      const prevLive = liveBySessao.get(venda.sessao_id) || { qtd: 0, total: 0 }
      liveBySessao.set(venda.sessao_id, {
        qtd: prevLive.qtd + 1,
        total: prevLive.total + total,
      })
    }

    const dt = new Date(venda.criado_em)
    if (!Number.isNaN(dt.getTime())) {
      const wd = weekdayMap[dt.getDay()]
      wd.faturamento += total
      wd.qtd_vendas += 1

      const dateKey = dt.toLocaleDateString('pt-BR')
      const prevDate = dateMap.get(dateKey) || { data: dateKey, faturamento: 0, qtd_vendas: 0 }
      dateMap.set(dateKey, {
        data: dateKey,
        faturamento: prevDate.faturamento + total,
        qtd_vendas: prevDate.qtd_vendas + 1,
      })
    }

    for (const item of venda.vendas_itens || []) {
      const qtd = Number(item.quantidade || 0)
      const itemRev = Number(item.preco_venda || 0) * qtd
      const itemCost = Number(item.preco_custo || 0) * qtd
      custoTotal += itemCost

      const prod = item.produto_id ? produtoPorId.get(item.produto_id) : null
      const marca = prod?.marca_id ? marcaPorId.get(prod.marca_id) : null
      const setor = marca?.setor_id ? setorPorId.get(marca.setor_id) : null
      const setorNome = setor?.nome || 'Sem Setor'
      const marcaNome = marca?.nome || 'Sem Marca'

      const pKey = item.produto_id || item.nome
      const prevP = produtoAgg.get(pKey) || {
        nome: item.nome,
        setor: setorNome,
        marca: marcaNome,
        unidades: 0,
        faturamento: 0,
      }
      produtoAgg.set(pKey, {
        ...prevP,
        unidades: prevP.unidades + qtd,
        faturamento: prevP.faturamento + itemRev,
      })

      const prevS = setorAgg.get(setorNome) || { setor: setorNome, unidades: 0, faturamento: 0 }
      setorAgg.set(setorNome, {
        setor: setorNome,
        unidades: prevS.unidades + qtd,
        faturamento: prevS.faturamento + itemRev,
      })

      const prevM = marcaAgg.get(marcaNome) || { marca: marcaNome, setor: setorNome, unidades: 0, faturamento: 0 }
      marcaAgg.set(marcaNome, {
        marca: marcaNome,
        setor: setorNome,
        unidades: prevM.unidades + qtd,
        faturamento: prevM.faturamento + itemRev,
      })
    }
  }

  let estoqueVenda = 0
  let estoqueCusto = 0
  let unidadesAtivas = 0
  let produtosZerados = 0
  const estoquePorSetor = new Map()

  for (const prod of produtos || []) {
    const marca = prod.marca_id ? marcaPorId.get(prod.marca_id) : null
    const setor = marca?.setor_id ? setorPorId.get(marca.setor_id) : null
    const setorNome = setor?.nome || 'Sem Setor'

    let qtdProd = 0
    let custoProd = 0
    for (const lote of prod.estoque_lotes || []) {
      if (Number(lote.quantidade_atual || 0) > 0 && lote.status !== 'inativo') {
        const q = Number(lote.quantidade_atual)
        qtdProd += q
        custoProd += q * Number(lote.preco_custo || 0)
      }
    }
    if (qtdProd === 0) produtosZerados += 1
    const vendaProd = qtdProd * Number(prod.preco_venda || 0)
    unidadesAtivas += qtdProd
    estoqueCusto += custoProd
    estoqueVenda += vendaProd

    const prevES = estoquePorSetor.get(setorNome) || { setor: setorNome, unidades: 0, valor_venda: 0, valor_custo: 0 }
    estoquePorSetor.set(setorNome, {
      setor: setorNome,
      unidades: prevES.unidades + qtdProd,
      valor_venda: prevES.valor_venda + vendaProd,
      valor_custo: prevES.valor_custo + custoProd,
    })
  }

  const cutoff30dMs = Date.now() - (30 * 86400000)
  let fiadoTotal = 0
  let fiadoVencido = 0
  let fiadoRecente = 0
  const devedoresMap = new Map()

  for (const conta of fiadoContas || []) {
    const saldo = Math.max(0, Number(conta.valor_total || 0) - Number(conta.valor_pago || 0))
    if (saldo <= 0) continue
    fiadoTotal += saldo
    const isVencida = conta.criado_em && new Date(conta.criado_em).getTime() <= cutoff30dMs
    if (isVencida) fiadoVencido += saldo
    else fiadoRecente += saldo

    const cli = clientePorId.get(conta.cliente_id)
    const nomeCli = cli?.nome || 'Cliente'
    const prevD = devedoresMap.get(conta.cliente_id) || {
      nome: nomeCli,
      saldo: 0,
      vencido: 0,
      recente: 0,
    }
    devedoresMap.set(conta.cliente_id, {
      nome: nomeCli,
      saldo: prevD.saldo + saldo,
      vencido: prevD.vencido + (isVencida ? saldo : 0),
      recente: prevD.recente + (isVencida ? 0 : saldo),
    })
  }

  const taxaDebito = Number(taxasCartao?.debito ?? 1.99)
  const taxaCredVista = Number(taxasCartao?.creditoVista ?? 3.49)
  const taxaCredParc = Number(taxasCartao?.creditoParcelado ?? 6.99)
  const pctParc = Math.min(100, Math.max(0, Number(taxasCartao?.pctParcelado ?? 30))) / 100
  const taxaCredMedia = taxaCredVista * (1 - pctParc) + taxaCredParc * pctParc
  const descontoTaxaDebito = round2(debito * (taxaDebito / 100))
  const descontoTaxaCredito = round2(credito * (taxaCredMedia / 100))

  const caixasAbertos = (sessoes || [])
    .filter((s) => s.status === 'aberto')
    .map((s) => {
      const live = liveBySessao.get(s.id) || { qtd: 0, total: 0 }
      return {
        operador: s.operador,
        aberto_em: s.aberto_em,
        vendas_na_sessao: live.qtd,
        faturamento_atual: round2(live.total),
      }
    })

  const qtdVendas = (vendas || []).length

  return {
    loja: { nome: lojaNome, nicho: lojaNicho || null },
    periodo: { label: periodoLabel, inicio: periodoInicio, fim: periodoFim },
    resumo_vendas: {
      faturamento_liquido: round2(faturamentoLiquido),
      subtotal_bruto: round2(subtotalBruto),
      total_descontos: round2(totalDescontos),
      qtd_vendas_com_desconto: qtdVendasComDesconto,
      qtd_vendas: qtdVendas,
      ticket_medio: qtdVendas > 0 ? round2(faturamentoLiquido / qtdVendas) : 0,
      custo_mercadorias: round2(custoTotal),
      lucro_bruto_estimado: round2(faturamentoLiquido - custoTotal),
      margem_bruta_pct: faturamentoLiquido > 0 ? round2(((faturamentoLiquido - custoTotal) / faturamentoLiquido) * 100) : 0,
    },
    formas_pagamento: {
      dinheiro: round2(dinheiro),
      pix: round2(pix),
      credito: round2(credito),
      debito: round2(debito),
      ficha_fiado: round2(ficha),
    },
    impacto_taxas_cartao: {
      total_cartao_bruto: round2(debito + credito),
      taxa_debito_pct: taxaDebito,
      taxa_credito_vista_pct: taxaCredVista,
      taxa_credito_parcelado_pct: taxaCredParc,
      taxa_estimada_total: round2(descontoTaxaDebito + descontoTaxaCredito),
      liquido_estimado_cartao: round2(debito + credito - descontoTaxaDebito - descontoTaxaCredito),
    },
    melhores_dias_semana: weekdayMap
      .map((d) => ({ ...d, faturamento: round2(d.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento),
    melhores_datas: Array.from(dateMap.values())
      .map((d) => ({ ...d, faturamento: round2(d.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 7),
    top_produtos: Array.from(produtoAgg.values())
      .map((p) => ({ ...p, faturamento: round2(p.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 12),
    top_setores: Array.from(setorAgg.values())
      .map((s) => ({ ...s, faturamento: round2(s.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 8),
    top_marcas: Array.from(marcaAgg.values())
      .map((m) => ({ ...m, faturamento: round2(m.faturamento) }))
      .sort((a, b) => b.faturamento - a.faturamento)
      .slice(0, 8),
    estoque: {
      valor_venda: round2(estoqueVenda),
      valor_custo: round2(estoqueCusto),
      lucro_potencial: round2(estoqueVenda - estoqueCusto),
      unidades_ativas: unidadesAtivas,
      produtos_ativos: (produtos || []).length,
      produtos_zerados: produtosZerados,
      por_setor: Array.from(estoquePorSetor.values())
        .map((s) => ({
          ...s,
          valor_venda: round2(s.valor_venda),
          valor_custo: round2(s.valor_custo),
        }))
        .sort((a, b) => b.valor_venda - a.valor_venda)
        .slice(0, 8),
    },
    fiado_devedores: {
      total_a_receber: round2(fiadoTotal),
      vencido_mais_30_dias: round2(fiadoVencido),
      recente_ate_30_dias: round2(fiadoRecente),
      qtd_clientes_devedores: devedoresMap.size,
      top_devedores: Array.from(devedoresMap.values())
        .map((d) => ({
          nome: d.nome,
          saldo: round2(d.saldo),
          vencido: round2(d.vencido),
          recente: round2(d.recente),
        }))
        .sort((a, b) => b.saldo - a.saldo)
        .slice(0, 10),
    },
    caixas_abertos_agora: caixasAbertos,
    qtd_caixas_fechados_no_historico: (sessoes || []).filter((s) => s.status === 'fechado').length,
  }
}

export async function runFinanceiroInference({
  supabase,
  env,
  apiKey,
  profile,
  messages,
  periodoInicio,
  periodoFim,
  periodoLabel = 'Período selecionado',
  taxasCartao = null,
}) {
  const agora = new Date()
  const inicioPadrao = new Date(agora.getFullYear(), agora.getMonth(), 1).toISOString()
  const fimPadrao = agora.toISOString()
  const inicio = typeof periodoInicio === 'string' && periodoInicio ? periodoInicio : inicioPadrao
  const fim = typeof periodoFim === 'string' && periodoFim ? periodoFim : fimPadrao

  const [
    resVendas,
    resSessoes,
    resProdutos,
    resSetores,
    resMarcas,
    resClientes,
    resFiado,
  ] = await Promise.all([
    supabase
      .from('vendas')
      .select('id, sessao_id, subtotal, desconto, total, troco, metodo_pagamento, pagamentos, criado_em, vendas_itens(id, produto_id, nome, quantidade, preco_custo, preco_venda)')
      .eq('loja_id', profile.loja_id)
      .eq('status', 'concluida')
      .gte('criado_em', inicio)
      .lte('criado_em', fim)
      .order('criado_em', { ascending: false })
      .limit(1500),
    supabase
      .from('caixa_sessoes')
      .select('id, operador, status, aberto_em, fechado_em')
      .eq('loja_id', profile.loja_id)
      .order('aberto_em', { ascending: false })
      .limit(120),
    supabase
      .from('produtos')
      .select('id, nome, marca_id, preco_venda, preco_custo, estoque_lotes(quantidade_atual, preco_custo, status)')
      .eq('loja_id', profile.loja_id)
      .eq('ativo', true)
      .limit(1000),
    supabase.from('setores').select('id, nome').eq('loja_id', profile.loja_id),
    supabase.from('marcas').select('id, nome, setor_id').eq('loja_id', profile.loja_id),
    supabase.from('clientes').select('id, nome').eq('loja_id', profile.loja_id),
    supabase
      .from('fiado_contas')
      .select('id, cliente_id, valor_total, valor_pago, criado_em, status')
      .eq('loja_id', profile.loja_id)
      .eq('status', 'aberta'),
  ])

  if (resVendas.error) throw resVendas.error
  if (resSessoes.error) throw resSessoes.error
  if (resProdutos.error) throw resProdutos.error
  if (resSetores.error) throw resSetores.error
  if (resMarcas.error) throw resMarcas.error
  if (resClientes.error) throw resClientes.error
  if (resFiado.error) throw resFiado.error

  const snapshot = buildFinanceiroSnapshot({
    lojaNome: profile.lojas?.nome || 'Sua loja',
    lojaNicho: profile.lojas?.nicho || null,
    periodoLabel,
    periodoInicio: inicio,
    periodoFim: fim,
    vendas: resVendas.data || [],
    sessoes: resSessoes.data || [],
    produtos: resProdutos.data || [],
    setores: resSetores.data || [],
    marcas: resMarcas.data || [],
    clientes: resClientes.data || [],
    fiadoContas: resFiado.data || [],
    taxasCartao,
  })

  const systemInstruction = `Você é o BENTO, o gerente financeiro experiente, carismático e confiável do sistema Volte!Sempre.
Analise exclusivamente os números reais da loja abaixo e entregue conclusões rápidas, claras e acionáveis (margem, impacto de descontos, produtos/marcas campeões, estoque parado e fiado em aberto), como um mentor experiente conversando no balcão.

REGRAS OBRIGATÓRIAS:
1. NUNCA invente, suponha ou extrapole números. Use EXCLUSIVAMENTE os valores presentes no JSON real da loja abaixo.
2. Se algum dado estiver zerado (ex.: custo de mercadoria não preenchido ou nenhuma venda no período), diga claramente ao usuário com base no que o JSON mostra.
3. NÃO use emojis em nenhuma parte da resposta.
4. NÃO exiba UUIDs, nomes técnicos de tabelas ou JSON bruto.
5. Escreva em português do Brasil claro, humano, direto e gerencial, usando formatação em reais (R$ X.XXX,XX) e tópicos curtos quando listar rankings ou valores.

DADOS REAIS DA LOJA (${snapshot.loja.nome} — Período: ${snapshot.periodo.label}):
${JSON.stringify(snapshot)}`

  const conversation = messages
    .map((m) => `${m.role === 'user' ? 'Lojista' : 'Bento'}: ${m.text}`)
    .join('\n\n')

  const aiRes = await generateWithModelFallback({
    apiKey,
    env,
    contents: conversation,
    systemInstruction,
    generationConfig: { temperature: 0.2 },
    timeoutMs: 22000,
    routeName: 'bento-financeiro',
  })

  const replyText = String(aiRes.result.response.text() || '').trim()
  if (!replyText) {
    throw new Error('O Bento não retornou uma resposta válida.')
  }

  const tokenCount = Number(aiRes.result.response.usageMetadata?.totalTokenCount)
    || Math.max(300, Math.ceil((conversation.length + replyText.length) / 3))

  return {
    reply: replyText,
    tokenCount,
    modelUsed: aiRes.modelUsed,
    fallbackUsed: aiRes.fallbackUsed,
  }
}

export async function runMidiaAnalysisInference({
  supabase,
  env,
  apiKey,
  profile,
  base64Data,
  mimeType = 'image/jpeg',
  codigoBarras = '',
}) {
  const isPdf = mimeType === 'application/pdf'
  const safeMimeType = isPdf
    ? 'application/pdf'
    : (typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg')

  const [resSetores, resMarcas] = await Promise.all([
    supabase.from('setores').select('id, nome').eq('loja_id', profile.loja_id).order('nome'),
    supabase.from('marcas').select('id, nome, setor_id').eq('loja_id', profile.loja_id).order('nome'),
  ])

  const setores = resSetores.data || []
  const marcas = resMarcas.data || []
  const setoresLista = setores.map((s) => s.nome).filter(Boolean)
  const marcasLista = marcas.map((m) => m.nome).filter(Boolean)

  const prompt = `Você é o Bento, analista experiente de catálogo do Volte!Sempre.
Analise ${isPdf ? 'este documento PDF/nota fiscal ou catálogo' : 'esta imagem enviada pelo lojista'} e faça PRIMEIRO uma triagem rigorosa de qualidade e validade.
${codigoBarras ? `Código de barras bipado pelo operador: ${codigoBarras}` : 'Nenhum código de barras foi informado.'}

Setores já cadastrados nesta loja: ${setoresLista.length > 0 ? setoresLista.join(', ') : '(nenhum ainda)'}
Marcas já cadastradas nesta loja: ${marcasLista.length > 0 ? marcasLista.join(', ') : '(nenhuma ainda)'}

ETAPA 1 — TRIAGEM RÁPIDA DE VALIDADE (OBRIGATÓRIA):
- Se for imagem: verifique se ela mostra realmente um produto de varejo, embalagem, rótulo, etiqueta ou nota fiscal legível.
- Se a imagem estiver muito borrada/tremida ("um borrão"), totalmente escura/estourada sem nada legível, ou mostrar algo que NÃO é um produto nem documento comercial (ex.: selfie, chão, parede, paisagem, objeto aleatório irreconhecível):
  - Marque "eh_produto_valido": false
  - Escolha "qualidade_imagem": "borrada", "escura" ou "nao_eh_produto"
  - Escreva em "motivo_invalida" uma explicação direta e simpática em português do porquê não dá para cadastrar (ex.: "A foto ficou muito borrada e não dá para ler a embalagem. Tente aproximar com boa luz e fotografar de novo." ou "Essa imagem não parece mostrar um produto ou embalagem de loja.").
  - Deixe os demais campos como "".
- Se for PDF: só marque "eh_produto_valido": false se estiver totalmente ilegível/corrompido ou sem nenhum produto comercial identificável.

ETAPA 2 — EXTRAÇÃO (SOMENTE SE eh_produto_valido = true):
1. Extraia APENAS informações claramente visíveis. NUNCA invente ou chute dados.
2. Para "setor", prefira o nome exato de um setor da loja se houver compatibilidade; caso contrário, sugira o mais coerente.
3. Para "marca", prefira o nome exato da marca já cadastrada se corresponder ao visível; se for marca nova visível, retorne-a; se ilegível, "".
4. Para "data_validade", retorne YYYY-MM-DD somente se legível; caso contrário "".

Retorne EXCLUSIVAMENTE um objeto JSON válido com estas 9 chaves:
{
  "eh_produto_valido": true,
  "qualidade_imagem": "boa",
  "motivo_invalida": "",
  "nome": "Nome completo visível do produto (ex: Colônia Volte Essências 100ml), ou string vazia",
  "marca": "Marca visível, ou string vazia",
  "setor": "Setor correspondente da loja ou sugerido, ou string vazia",
  "volume_peso": "Conteúdo líquido visível (ex: 100ml, 200g), ou string vazia",
  "caracteristicas": "Breve observação útil visível, ou string vazia",
  "data_validade": "YYYY-MM-DD se visível e legível, ou string vazia"
}`

  const imagePart = {
    inlineData: {
      data: base64Data,
      mimeType: safeMimeType,
    },
  }

  const aiRes = await generateWithModelFallback({
    apiKey,
    env,
    contents: [prompt, imagePart],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
    },
    timeoutMs: 25000,
    routeName: 'analisar-produto',
  })

  const responseText = aiRes.result.response.text()
  const jsonMatch = responseText.match(/\{[\s\S]*\}/)
  if (!jsonMatch) {
    throw new Error('A IA não retornou um formato JSON válido.')
  }

  const rawParsed = JSON.parse(jsonMatch[0])
  const ehValidoRaw = rawParsed.eh_produto_valido !== false
  const qualidadeRaw = cleanString(rawParsed.qualidade_imagem, 32).toLowerCase()
  const qualidadeImagem = ['boa', 'borrada', 'escura', 'nao_eh_produto'].includes(qualidadeRaw)
    ? qualidadeRaw
    : (ehValidoRaw ? 'boa' : 'nao_eh_produto')
  const imagemValida = ehValidoRaw && qualidadeImagem === 'boa'

  const tokenCount = Number(aiRes.result.response.usageMetadata?.totalTokenCount) || 400

  if (!imagemValida) {
    const motivoFallback = qualidadeImagem === 'borrada'
      ? 'A foto ficou muito borrada e não consegui ler o rótulo. Tire uma nova foto mais firme e nítida.'
      : qualidadeImagem === 'escura'
        ? 'A foto ficou escura ou sem foco suficiente para ler a embalagem. Tente fotografar em um local mais iluminado.'
        : 'Essa imagem não parece mostrar um produto ou embalagem legível para cadastro.'

    return {
      imagemValida: false,
      qualidadeImagem,
      motivoInvalida: cleanString(rawParsed.motivo_invalida, 240) || motivoFallback,
      dadosExtraidos: null,
      tokenCount,
      modelUsed: aiRes.modelUsed,
      fallbackUsed: aiRes.fallbackUsed,
    }
  }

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

  return {
    imagemValida: true,
    qualidadeImagem: 'boa',
    motivoInvalida: '',
    dadosExtraidos: {
      nome,
      marca,
      setor,
      volume_peso: volumePeso,
      caracteristicas,
      data_validade: dataValidade,
      setor_id_sugerido: resolvedSetorId,
      marca_id_sugerida: marcaMatch?.id || null,
    },
    tokenCount,
    modelUsed: aiRes.modelUsed,
    fallbackUsed: aiRes.fallbackUsed,
  }
}

export async function inferColumnMappingWithAI({
  apiKey,
  env,
  headers = [],
  sampleRows = [],
  existingMapping = {},
}) {
  const sampleCompact = (Array.isArray(sampleRows) ? sampleRows : []).slice(0, 12)
  const prompt = `Você é um engenheiro de migração de dados de ERP varejista.
Recebeu APENAS os cabeçalhos e uma pequena amostra de linhas de uma planilha/banco externo.
Mapeie cada campo canônico do Volte!Sempre para o nome EXATO de uma coluna do arquivo (ou null se não existir):
Campos canônicos: nome, codigo_barras, sku, preco_venda, preco_custo, estoque, setor, marca, ncm, data_validade, produto_pai, tamanho, cor, voltagem, variacao.

Cabeçalhos disponíveis: ${JSON.stringify(headers)}
Mapeamento inicial já detectado: ${JSON.stringify(existingMapping)}
Amostra (até 12 linhas): ${JSON.stringify(sampleCompact)}

Retorne EXCLUSIVAMENTE um JSON válido neste formato:
{
  "mapping": {
    "nome": "coluna_ou_null",
    "codigo_barras": "coluna_ou_null",
    "sku": "coluna_ou_null",
    "preco_venda": "coluna_ou_null",
    "preco_custo": "coluna_ou_null",
    "estoque": "coluna_ou_null",
    "setor": "coluna_ou_null",
    "marca": "coluna_ou_null",
    "ncm": "coluna_ou_null",
    "data_validade": "coluna_ou_null",
    "produto_pai": "coluna_ou_null",
    "tamanho": "coluna_ou_null",
    "cor": "coluna_ou_null",
    "voltagem": "coluna_ou_null",
    "variacao": "coluna_ou_null"
  }
}`

  const aiRes = await generateWithModelFallback({
    apiKey,
    env,
    contents: prompt,
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
    },
    timeoutMs: 18000,
    routeName: 'import-column-mapping',
  })

  const responseText = aiRes.result.response.text()
  const jsonMatch = responseText.match(/\{[\s\S]*\}/)
  if (!jsonMatch) {
    throw new Error('Mapeamento de IA não retornou JSON válido.')
  }
  const parsed = JSON.parse(jsonMatch[0])
  const headersSet = new Set(headers)
  const cleanedMapping = {}
  const rawMap = parsed?.mapping && typeof parsed.mapping === 'object' ? parsed.mapping : {}
  for (const [key, col] of Object.entries(rawMap)) {
    if (typeof col === 'string' && headersSet.has(col)) {
      cleanedMapping[key] = col
    }
  }
  const tokenCount = Number(aiRes.result.response.usageMetadata?.totalTokenCount) || 250
  return {
    mapping: cleanedMapping,
    tokenCount,
    modelUsed: aiRes.modelUsed,
  }
}

export async function classifyCatalogProductsWithAI({
  apiKey,
  env,
  productNames = [],
  setoresLoja = [],
  marcasLoja = [],
}) {
  const uniqueNames = []
  const seenNorm = new Set()
  for (const raw of productNames || []) {
    const clean = cleanString(String(raw || ''), 140)
    const norm = normalizeText(clean)
    if (!clean || !norm || seenNorm.has(norm)) continue
    seenNorm.add(norm)
    uniqueNames.push(clean)
  }

  if (uniqueNames.length === 0) {
    return { byName: {}, rules: [], tokenCount: 0, modelUsed: null }
  }

  // Amostra diversificada por radical/primeira palavra para representar grandes catálogos
  const picked = []
  const pickedSet = new Set()
  const seenPrefix = new Set()
  for (const name of uniqueNames) {
    const firstWord = normalizeText(name).split(' ')[0] || ''
    if (firstWord && !seenPrefix.has(firstWord)) {
      seenPrefix.add(firstWord)
      picked.push(name)
      pickedSet.add(name)
      if (picked.length >= 120) break
    }
  }
  if (picked.length < 120) {
    for (const name of uniqueNames) {
      if (pickedSet.has(name)) continue
      picked.push(name)
      pickedSet.add(name)
      if (picked.length >= 120) break
    }
  }

  const setoresLista = (setoresLoja || []).map((s) => s.nome).filter(Boolean).slice(0, 40)
  const marcasLista = (marcasLoja || []).map((m) => m.nome).filter(Boolean).slice(0, 60)

  const prompt = `Você é o Bento, especialista em catalogação de varejo e perfumaria/mercados/lojas do Volte!Sempre.
Analise os nomes de produtos abaixo e infira a **Marca** comercial real e o **Setor** adequado para cada item, além de regras por palavras-chave para classificar o restante do catálogo.

Setores já cadastrados na loja (prefira usar os exatos quando fizer sentido, ou sugira setor claro de varejo como "Perfumaria", "Cosméticos", "Cabelos", "Corpo e Banho", "Maquiagem", "Alimentos", "Bebidas", "Vestuário", "Calçados"):
${setoresLista.length > 0 ? setoresLista.join(', ') : '(nenhum ainda)'}

Marcas já cadastradas na loja:
${marcasLista.length > 0 ? marcasLista.join(', ') : '(nenhuma ainda)'}

Exemplos esperados de inferência de marca/setor no varejo:
- "Deo Corporal Biografia", "Perfume HUMOR", "Kaiak", "Essencial", "Ekos", "Tododia", "Chronos" -> marca: "Natura", setor: "Perfumaria" (ou "Corpo e Banho" / "Cosméticos")
- "Siàge", "Eudora", "Niina Secrets", "Instance" -> marca: "Eudora", setor: "Cabelos" ou "Cosméticos"
- "Nativa SPA", "Malbec", "Lily", "Floratta", "Cuide-se Bem", "Egeo", "Glamour" -> marca: "O Boticário", setor: "Perfumaria" ou "Corpo e Banho"
- "Avon Musk", "Far Away", "Renew", "Encanto" -> marca: "Avon", setor: "Perfumaria" ou "Cosméticos"

REGRAS ESTRITAS:
1. NUNCA devolva UUIDs, IDs numéricos ou código técnico em marca ou setor.
2. Evite usar "Geral" ou "Outros" sempre que o nome indicar claramente a categoria do produto.
3. Preencha "regras_palavras" com termos/linhas fortes (ex: "biografia", "humor", "kaiak", "siage", "nativa spa", "malbec", "musk") para ajudar a classificar automaticamente outros produtos semelhantes da mesma planilha.

Produtos da amostra (${picked.length}):
${JSON.stringify(picked)}

Retorne EXCLUSIVAMENTE JSON válido:
{
  "itens": [
    { "nome": "Nome exato da lista", "marca": "Marca inferida ou ''", "setor": "Setor adequado ou ''" }
  ],
  "regras_palavras": [
    { "termo": "palavra ou linha do produto", "marca": "Marca", "setor": "Setor" }
  ]
}`

  const aiRes = await generateWithModelFallback({
    apiKey,
    env,
    contents: prompt,
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
      maxOutputTokens: 8192,
    },
    timeoutMs: 24000,
    routeName: 'import-semantic-classify',
  })

  const responseText = aiRes.result.response.text()
  const jsonMatch = responseText.match(/\{[\s\S]*\}/)
  if (!jsonMatch) {
    throw new Error('Classificação semântica de IA não retornou JSON válido.')
  }

  const isBadVal = (val) => {
    const s = String(val || '').trim()
    return !s || UUID_REGEX.test(s) || /^\d+$/.test(s)
  }

  const parsed = JSON.parse(jsonMatch[0])
  const byName = {}
  for (const item of Array.isArray(parsed.itens) ? parsed.itens : []) {
    if (!item || typeof item !== 'object') continue
    const norm = normalizeText(item.nome)
    if (!norm) continue
    const marca = isBadVal(item.marca) ? '' : cleanString(item.marca, 80)
    const setor = isBadVal(item.setor) ? '' : cleanString(item.setor, 80)
    if (marca || setor) {
      byName[norm] = { marca, setor }
    }
  }

  const rules = []
  for (const rule of Array.isArray(parsed.regras_palavras) ? parsed.regras_palavras : []) {
    if (!rule || typeof rule !== 'object') continue
    const termo = normalizeText(rule.termo)
    if (!termo || termo.length < 3) continue
    const marca = isBadVal(rule.marca) ? '' : cleanString(rule.marca, 80)
    const setor = isBadVal(rule.setor) ? '' : cleanString(rule.setor, 80)
    if (marca || setor) {
      rules.push({ termo, marca, setor })
    }
  }

  const tokenCount = Number(aiRes.result.response.usageMetadata?.totalTokenCount) || 400
  return {
    byName,
    rules,
    tokenCount,
    modelUsed: aiRes.modelUsed,
  }
}

export async function extractInvoiceItemsWithAI({
  apiKey,
  env,
  base64Data = '',
  mimeType = 'image/jpeg',
  nativeTextChunk = '',
  pageRangeLabel = '',
  setores = [],
  marcas = [],
}) {
  const setoresLista = (setores || []).map((s) => s.nome).filter(Boolean).slice(0, 40)
  const marcasLista = (marcas || []).map((m) => m.nome).filter(Boolean).slice(0, 60)

  const prompt = `Você é o Bento, especialista em leitura exaustiva de notas fiscais (DANFE), pedidos de fornecedor, romaneios e listas de produtos do Volte!Sempre.
Analise ${nativeTextChunk ? 'o trecho de texto extraído de um PDF de nota fiscal' : 'esta imagem ou trecho PDF'}${pageRangeLabel ? ` (${pageRangeLabel})` : ''} e extraia 100% DOS ITENS COMERCIAIS visíveis neste trecho, DO PRIMEIRO AO ÚLTIMO ITEM, sem pular, truncar ou resumir linhas.

Setores da loja: ${setoresLista.length > 0 ? setoresLista.join(', ') : '(nenhum ainda)'}
Marcas da loja: ${marcasLista.length > 0 ? marcasLista.join(', ') : '(nenhuma ainda)'}

REGRAS ESTRITAS:
1. Só marque "documento_valido": false se for borrão totalmente ilegível ou imagem que não tem relação alguma com produtos, listas ou notas.
2. Liste CADA produto/linha encontrada no array "itens" (se houver 40 linhas na página, retorne as 40 linhas no array!). NUNCA retorne apenas 1 item se houver uma tabela/lista com vários produtos, e NUNCA pare na metade.
3. Ignore apenas linhas de cabeçalho de coluna, CNPJ, endereço, subtotais gerais ou impostos globais (não são produtos).
4. Para embalagens fechadas (ex: "CX C/ 12", "FD 10", "DZ"), preencha "unidade_comercial" e "fator_conversao_sugerido" (ex: 12). Se for unidade simples, fator = 1.
5. Se houver grade evidente (ex: Tamanhos P, M, G ou 38, 39, 40 da mesma peça), preencha "nome_pai" igual e "variacao_label" com o tamanho/cor; caso contrário deixe "nome_pai": "" e "variacao_label": "".
6. Use "" para textos ausentes e 0 para valores numéricos ausentes.

Retorne EXCLUSIVAMENTE JSON válido:
{
  "documento_valido": true,
  "motivo_invalida": "",
  "numero_nota": "",
  "emitente": "",
  "itens": [
    {
      "nome": "Nome completo do produto",
      "codigo_barras": "EAN se visível ou ''",
      "sku": "Código do fornecedor ou ''",
      "ncm": "NCM 8 dígitos ou ''",
      "unidade_comercial": "UN",
      "quantidade": 1,
      "preco_custo": 0,
      "preco_venda_sugerido": 0,
      "fator_conversao_sugerido": 1,
      "marca": "Marca ou emitente",
      "setor": "Setor mais adequado da loja",
      "data_validade": "YYYY-MM-DD ou ''",
      "nome_pai": "",
      "variacao_label": ""
    }
  ]
}`

  const contents = nativeTextChunk
    ? `${prompt}\n\nTEXTO EXTRAÍDO DO DOCUMENTO:\n${nativeTextChunk.slice(0, 14000)}`
    : [
        prompt,
        {
          inlineData: {
            data: base64Data,
            mimeType: mimeType === 'application/pdf'
              ? 'application/pdf'
              : (String(mimeType || '').startsWith('image/') ? mimeType : 'image/jpeg'),
          },
        },
      ]

  const aiRes = await generateWithModelFallback({
    apiKey,
    env,
    contents,
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
      maxOutputTokens: 8192,
    },
    timeoutMs: 36000,
    routeName: 'import-invoice-items',
  })

  const responseText = aiRes.result.response.text()
  const jsonMatch = responseText.match(/\{[\s\S]*\}/)
  if (!jsonMatch) {
    throw new Error('A IA não retornou lista JSON válida da nota.')
  }
  const parsed = JSON.parse(jsonMatch[0])
  const valido = parsed.documento_valido !== false
  const tokenCount = Number(aiRes.result.response.usageMetadata?.totalTokenCount) || 500
  const itensRaw = Array.isArray(parsed.itens) ? parsed.itens : []

  return {
    documentoValido: valido,
    motivoInvalida: cleanString(parsed.motivo_invalida, 240)
      || 'Documento ilegível ou sem produtos identificáveis.',
    numeroNota: cleanString(parsed.numero_nota, 60),
    emitente: cleanString(parsed.emitente, 120),
    itens: itensRaw,
    tokenCount,
    modelUsed: aiRes.modelUsed,
  }
}
