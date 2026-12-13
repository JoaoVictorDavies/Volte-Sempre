export {
  DEMO_SEGMENTS,
  VOLTE_REP_DOMAIN,
  getDemoSegmentById,
  isVolteRepEmail,
} from '../../lib/demoSeedData'

export const DEMO_STAGES = [
  {
    step: 1,
    titulo: 'Estoque & Validades',
    subtitulo: 'Ordem fixa guiada: primeiro Estoque, depois Controle de Validades',
    route: '/estoque',
    subSteps: [
      {
        subStep: 1,
        titulo: 'Estoque',
        route: '/estoque',
        dicaFala: 'Passo 1A: Mostre a visão de Estoque organizada por setor, marca e fotos reais de cada produto.',
      },
      {
        subStep: 2,
        titulo: 'Controle de Validades',
        route: '/validades',
        dicaFala: 'Passo 1B: Em seguida, mostre os lotes ordenados por vencimento para evitar perdas na prateleira.',
      },
    ],
    dicaFala: 'Mostre primeiro a visão de Estoque e, na sequência, o Controle de Validades.',
  },
  {
    step: 2,
    titulo: 'Uau ao Vivo — Bento Foto',
    subtitulo: 'Fotografe um produto da prateleira na frente do dono',
    route: '/registro-ia?aba=foto',
    dicaFala: 'Peça um produto da prateleira do lojista, fotografe no tablet e mostre o Bento preenchendo nome, setor e marca na hora.',
  },
  {
    step: 3,
    titulo: 'PDV + Controle no Bolso',
    subtitulo: 'Passe o item no caixa e mostre o Financeiro com Bento',
    route: '/pdv',
    secondaryRoute: '/financeiro',
    dicaFala: 'Passe o produto no PDV (divisão exata / controle de desconto) e depois abra o Financeiro para mostrar olho de privacidade e Bento.',
  },
  {
    step: 4,
    titulo: 'Fechamento & Planos',
    subtitulo: 'Investimento transparente vs. prejuízos do dia a dia',
    route: '/apresentacao/planos',
    dicaFala: 'Compare R$ 197,90/mês com perdas de estoque e desconto sem controle. Deixe claro: não há teste grátis e a ativação leva até 5 horas.',
  },
]
