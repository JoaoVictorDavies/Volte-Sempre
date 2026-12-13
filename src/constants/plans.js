export const PLANS = {
  essencial: {
    codigo: 'essencial',
    nome: 'Plano Essencial',
    precoMensal: 197.9,
    precoLabel: 'R$ 197,90/mês',
    limiteEstoque: 200000,
    limiteTokensMes: 300000,
    subtitulo: 'Operações com até R$ 200.000,00 em estoque ativo.',
    destaques: [
      'Indicado para lojas com até R$ 200.000,00 em estoque ativo',
      'Bento (Assistente Volte AI) com cota mensal de 300.000 tokens (não acumulativa)',
      'PDV, Controle de Validades, Fiado, Estoque e Financeiro completos',
    ],
  },
  escala: {
    codigo: 'escala',
    nome: 'Plano Escala',
    precoMensal: 497.9,
    precoLabel: 'R$ 497,90/mês',
    limiteEstoque: null,
    limiteTokensMes: null,
    subtitulo: 'Operações com mais de R$ 200.000,00 em estoque (R$ 200 mil+).',
    destaques: [
      'Indicado para operações acima de R$ 200.000,00 em estoque ativo',
      'Uso ilimitado do Bento — Assistente Volte AI (com proteção técnica anti-abuso)',
      '1 atualização pontual de desenvolvimento por mês (1 página .jsx nova ou edição completa de 1 página existente)',
    ],
  },
}

export const RECURRING_METHODS = [
  {
    codigo: 'PIX_AUTOMATICO',
    titulo: 'Pix Automático',
    descricao: 'Cobrança mensal recorrente autorizada via Pix Automático no Asaas.',
  },
  {
    codigo: 'CREDIT_CARD',
    titulo: 'Cartão de Crédito Mensal',
    descricao: 'Renovação automática todo mês no cartão de crédito.',
  },
]

export const SERVICE_POLICIES = [
  {
    titulo: 'Tokens mensais não acumulativos (Plano Essencial)',
    texto: 'No Plano Essencial (R$ 197,90/mês), a cota mensal de tokens do Bento (Assistente Volte AI) é dimensionada para operações de até R$ 200 mil em estoque e é reiniciada todo ciclo mensal, sem acúmulo de saldo não utilizado.',
  },
  {
    titulo: 'Uso ilimitado com proteção anti-abuso (Plano Escala)',
    texto: 'No Plano Escala (R$ 497,90/mês), o uso do Bento (Assistente Volte AI) é ilimitado para operação humana normal, protegido apenas por travas técnicas de rate-limit (25 req/min e 250 req/hora) contra scripts automatizados ou abuso.',
  },
  {
    titulo: 'Escopo de desenvolvimento mensal (Plano Escala)',
    texto: 'Inclui 1 atualização pontual por mês: criação de 1 nova página .jsx ou edição completa de 1 página existente (ex.: adicionar botão de desconto ou ajustar fluxo de tela). Não inclui criação de novos aplicativos ou projetos maiores fora desse escopo.',
  },
  {
    titulo: 'Janela inicial de ativação (5 horas)',
    texto: 'Toda loja recém-criada recebe 5 horas de acesso liberado a partir da criação para configurar catálogo e equipe enquanto escolhe e ativa um plano. Após as 5 horas sem assinatura ativa, o acesso operacional é pausado até a ativação.',
  },
  {
    titulo: 'Carência por inadimplência (3 dias)',
    texto: 'Se uma cobrança recorrente vencer ou falhar, a loja permanece operando com aviso de pendência por 3 dias de carência antes do bloqueio operacional automático.',
  },
  {
    titulo: 'Prazo de 7 dias ao exceder R$ 200.000,00 em estoque',
    texto: 'Caso uma loja no Plano Essencial ultrapasse R$ 200.000,00 em estoque ativo, exibimos um aviso destacado concedendo 1 semana (7 dias) para migrar para o Plano Escala (R$ 497,90/mês).',
  },
]
