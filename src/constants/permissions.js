export const PERMISSION_MODULES = [
  {
    key: 'pdv',
    label: 'PDV / Caixa',
    description: 'Abrir caixa próprio, registrar vendas e imprimir fechamento.',
    group: 'operacao',
  },
  {
    key: 'fiado',
    label: 'Fichas / Vendas a Prazo',
    description: 'Consultar fichas de clientes, vincular vendas e receber pagamentos.',
    group: 'operacao',
  },
  {
    key: 'financeiro',
    label: 'Financeiro',
    description: 'Acessar relatórios diários, estoque valorizado e faturamento.',
    group: 'gestao',
  },
  {
    key: 'estoque',
    label: 'Visão de Estoque',
    description: 'Visualizar produtos, lotes e ajustar quantidades em estoque.',
    group: 'gestao',
  },
  {
    key: 'validades',
    label: 'Controle de Validades',
    description: 'Acompanhar vencimentos por setor e editar validade de lotes.',
    group: 'gestao',
  },
  {
    key: 'cadastro_produto',
    label: 'Cadastro Rápido de Produtos',
    description: 'Cadastrar novos produtos ou adicionar novas remessas de lote.',
    group: 'gestao',
  },
  {
    key: 'organizacao_catalogo',
    label: 'Organização do Catálogo',
    description: 'Criar, renomear e organizar setores e marcas da loja.',
    group: 'gestao',
  },
  {
    key: 'agente_ia',
    label: 'Agente Volte AI',
    description: 'Operar o assistente pontual e importar notas via foto ou PDF.',
    group: 'gestao',
  },
  {
    key: 'equipe',
    label: 'Gerenciar Equipe',
    description: 'Visualizar equipe e gerar/revogar convites de funcionários.',
    group: 'gestao',
  },
  {
    key: 'site_proprio',
    label: 'Site Próprio da Loja',
    description: 'Criar e gerenciar o site próprio, catálogo online, promoções VIPs, entrega e pedidos.',
    group: 'gestao',
  },
]

export const DEFAULT_EMPLOYEE_PERMISSIONS = {
  pdv: true,
  fiado: true,
}

export const ALL_DELEGABLE_PERMISSIONS = PERMISSION_MODULES.reduce((acc, mod) => {
  acc[mod.key] = true
  return acc
}, {})

export function sanitizeEmployeePermissions(raw) {
  const source = raw && typeof raw === 'object' ? raw : DEFAULT_EMPLOYEE_PERMISSIONS
  const clean = {}
  for (const mod of PERMISSION_MODULES) {
    if (mod.key in source) {
      clean[mod.key] = Boolean(source[mod.key])
    } else if (mod.key in DEFAULT_EMPLOYEE_PERMISSIONS) {
      clean[mod.key] = DEFAULT_EMPLOYEE_PERMISSIONS[mod.key]
    } else {
      clean[mod.key] = false
    }
  }
  return clean
}

export function hasPermission(profile, moduleKey) {
  if (!profile?.ativo) return false
  if (profile.role === 'dono') return true
  if (!moduleKey || moduleKey === 'planos') return false
  const perms = sanitizeEmployeePermissions(profile.permissoes)
  return Boolean(perms[moduleKey])
}

export function hasAnyAdminPermission(profile) {
  if (!profile?.ativo) return false
  if (profile.role === 'dono') return true
  const perms = sanitizeEmployeePermissions(profile.permissoes)
  return PERMISSION_MODULES
    .filter((mod) => mod.group === 'gestao')
    .some((mod) => Boolean(perms[mod.key]))
}

export function getDefaultHomeRoute(profile) {
  if (profile?.ativo) return '/inicio'
  return '/inicio'
}
