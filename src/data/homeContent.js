import { Boxes, ShieldCheck, Smartphone, Sparkles } from 'lucide-react'

const rawSupportNumber = (import.meta.env.VITE_WHATSAPP_SUPPORT_NUMBER || '').replace(/\D/g, '')

export function getSupportLink(message) {
  return `https://wa.me/${rawSupportNumber}?text=${encodeURIComponent(message)}`
}

export const SEGMENTS = [
  {
    id: 'volte-perfumaria',
    lojaNome: 'Volte Perfumaria',
    segmento: 'Perfumaria e Cosméticos',
    tagline: 'Lotes, fragrâncias, kits presenteáveis e giro rápido por marca.',
    setores: ['Perfumaria', 'Skincare', 'Cabelos', 'Presentes'],
    exemploProduto: 'Colônia Volte Essências 100ml',
    exemploPreco: 'R$ 89,90',
    exemploValidade: 'Validade 09/2027',
    exemploBentoPergunta: 'Quanto faturei no setor de Perfumaria este mês e qual marca saiu mais?',
    exemploBentoResposta: 'Perfumaria somou R$ 18.420,00 no período, liderada pela linha Volte Essências (142 un.).',
    destaqueOperacional: 'Controle de validade por lote e busca instantânea por código de barras na câmera.',
    metricaEstoque: 'R$ 84.300 em estoque',
    metricaVendas: '38 vendas hoje',
  },
  {
    id: 'volte-construcoes',
    lojaNome: 'Volte Construções',
    segmento: 'Materiais e Ferragens',
    tagline: 'Balcão ágil, vendas no fiado controlado e entrada rápida de notas em PDF.',
    setores: ['Elétrica', 'Hidráulica', 'Tintas', 'Ferragens'],
    exemploProduto: 'Tinta Acrílica Volte Premium 18L',
    exemploPreco: 'R$ 249,00',
    exemploValidade: 'Lote 14 · Galpão B',
    exemploBentoPergunta: 'Quanto tenho a receber nas fichas de empreiteiros este mês?',
    exemploBentoResposta: 'Há R$ 6.340,00 em fichas a prazo ativas, com 2 contas vencendo esta semana.',
    destaqueOperacional: 'Pagamento dividido em Pix + Cartão + Dinheiro com arredondamento exato de centavos.',
    metricaEstoque: 'R$ 168.500 em estoque',
    metricaVendas: '24 vendas hoje',
  },
  {
    id: 'drogarias-volte',
    lojaNome: 'Drogarias Volte',
    segmento: 'Farmácia e Bem-Estar',
    tagline: 'Vigilância automática de vencimentos, alertas no celular e caixa multi-operador.',
    setores: ['Dermocosméticos', 'Suplementos', 'Higiene', 'Infantil'],
    exemploProduto: 'Vitamina C Volte Saúde 60 cáps.',
    exemploPreco: 'R$ 49,90',
    exemploValidade: 'Vence em 18 dias',
    exemploBentoPergunta: 'Quais lotes precisam de atenção de validade nos próximos 30 dias?',
    exemploBentoResposta: 'Encontrei 7 lotes vencendo em até 30 dias no setor Suplementos, ordenados do mais urgente.',
    destaqueOperacional: 'Tela exclusiva de Controle de Validades + alertas diários direto no celular do dono.',
    metricaEstoque: 'R$ 142.900 em estoque',
    metricaVendas: '74 vendas hoje',
  },
  {
    id: 'mercadinho-volte',
    lojaNome: 'Mercadinho Volte',
    segmento: 'Mercados e Mercearias',
    tagline: 'Frente de caixa veloz na hora do pico, com comprovante térmico e troco claro.',
    setores: ['Mercearia', 'Bebidas', 'Padaria', 'Limpeza'],
    exemploProduto: 'Café Torrado Volte Manhã 500g',
    exemploPreco: 'R$ 19,90',
    exemploValidade: 'Validade 03/2027',
    exemploBentoPergunta: 'Qual foi o melhor dia da semana e quanto dei de desconto no mês?',
    exemploBentoResposta: 'Sábado liderou com 29% do faturamento semanal. Descontos concedidos somam R$ 412,50.',
    destaqueOperacional: 'Aviso imediato para toda a equipe sempre que um item zera no estoque durante a venda.',
    metricaEstoque: 'R$ 61.200 em estoque',
    metricaVendas: '112 vendas hoje',
  },
  {
    id: 'volte-moda',
    lojaNome: 'Volte Moda',
    segmento: 'Vestuário e Acessórios',
    tagline: 'Cadastro por foto da peça, divisão de conta no balcão e visão real de margem.',
    setores: ['Feminino', 'Masculino', 'Calçados', 'Acessórios'],
    exemploProduto: 'Camisa Linho Volte Studio',
    exemploPreco: 'R$ 139,90',
    exemploValidade: 'Coleção Atual',
    exemploBentoPergunta: 'Quanto deixei de margem líquida simulando as taxas de crédito parcelado?',
    exemploBentoResposta: 'Sobre R$ 22.800 em cartão, o líquido estimado após taxas é de R$ 21.751,20.',
    destaqueOperacional: 'Bento analisa fotos da embalagem ou etiqueta e preenche o cadastro para revisão em segundos.',
    metricaEstoque: 'R$ 95.400 em estoque',
    metricaVendas: '29 vendas hoje',
  },
  {
    id: 'volte-variedades',
    lojaNome: 'Volte Variedades',
    segmento: 'Variedades, Papelaria e Pet',
    tagline: 'Centenas de itens organizados por setor e marca, sem depender de planilhas.',
    setores: ['Utilidades', 'Papelaria', 'Pet Shop', 'Presentes'],
    exemploProduto: 'Kit Escolar Volte Essencial',
    exemploPreco: 'R$ 54,90',
    exemploValidade: 'Giro Rápido',
    exemploBentoPergunta: 'Quais itens estão com estoque zerado ou parado há mais tempo?',
    exemploBentoResposta: 'Você tem 4 itens zerados para reposição imediata e R$ 48.200 imobilizados em estoque.',
    destaqueOperacional: 'Funcionários entram em segundos escaneando um QR Code único, com permissões sob medida.',
    metricaEstoque: 'R$ 48.200 em estoque',
    metricaVendas: '51 vendas hoje',
  },
]

export const CORE_PILLARS = [
  {
    id: 'adaptavel',
    icon: Smartphone,
    eyebrow: 'Zero barreira técnica',
    title: 'Tecnologia que se adapta ao lojista',
    description:
      'Rode no celular, tablet ou computador que a sua loja já usa hoje — sem comprar equipamentos caros nem esperar semanas de implantação.',
    bullets: [
      'Acesso da equipe por QR Code individual, sem exigir Gmail do funcionário',
      'Leitor de código de barras direto pela câmera do celular ou leitor USB',
    ],
    isBento: false,
  },
  {
    id: 'pdv',
    icon: ShieldCheck,
    eyebrow: 'Balcão sem travamentos',
    title: 'PDV ultrarrápido e blindado',
    description:
      'Feche vendas em segundos com divisão exata de conta, controle rigoroso de desconto, pagamentos múltiplos e impressão térmica.',
    bullets: [
      'Divisão por pessoas em centavos inteiros — sem nunca sobrar R$ 0,01',
      'Trava de desconto após dividir a conta e venda permitida com alerta de saldo',
    ],
    isBento: false,
  },
  {
    id: 'bento',
    icon: Sparkles,
    eyebrow: 'Pede para o Bento',
    title: 'Gerente de IA dentro da operação',
    description:
      'Fotografe embalagens, importe notas e PDFs em lote ou pergunte ao Bento no Financeiro para enxergar faturamento, descontos e lucro real.',
    bullets: [
      'Cadastro por foto com leitura assistida de marca, setor, código e validade',
      'Consultas financeiras reais da loja com revisão humana antes de salvar qualquer dado',
    ],
    isBento: true,
  },
  {
    id: 'controle',
    icon: Boxes,
    eyebrow: 'Tudo sob comando',
    title: 'Controle total sem planilha',
    description:
      'Acompanhe estoque valorizado em reais, alertas de validade, fichas de fiado, caixas ao vivo e relatórios mensais em PDF no seu bolso.',
    bullets: [
      'Notificações em tempo real com som e vibração em todos os aparelhos do dono',
      'Botão de privacidade bancária (R$ •••••) e simulador de taxas de cartão',
    ],
    isBento: false,
  },
]

export const COMPARISON_ROWS = [
  {
    aspect: 'Cadastro de novos produtos',
    before: 'Horas digitando nome, código de barras e preços item por item na planilha.',
    after: 'Fotografe o produto ou importe nota/PDF: o Bento preenche tudo para você só revisar.',
  },
  {
    aspect: 'Divisão de conta e desconto no caixa',
    before: 'Calculadora paralela, sobra de centavos e desconto aplicado por engano depois de ratear.',
    after: 'Divisão exata em centavos inteiros na tela e bloqueio automático de desconto após dividir.',
  },
  {
    aspect: 'Acompanhamento do dono à distância',
    before: 'Esperar o fim do dia para perguntar no WhatsApp quanto vendeu ou se algo acabou.',
    after: 'Caixa ao vivo, alertas de venda, abertura/fechamento e produto esgotado em tempo real.',
  },
  {
    aspect: 'Acesso dos funcionários',
    before: 'Compartilhar a senha do dono ou depender de cada operador lembrar e-mail pessoal.',
    after: 'QR Code único com nome definido pelo dono e permissões modulares por tela.',
  },
  {
    aspect: 'Validades, fiado e lucro real',
    before: 'Caderno separado para fiado, mercadoria vencendo na prateleira e dúvida sobre taxas.',
    after: 'Controle de validades por lote, painel estruturado de devedores e simulador de cartão.',
  },
]

export const HOME_FAQS = [
  {
    question: 'O Volte!Sempre serve para qualquer tipo de comércio?',
    answer:
      'Sim. No onboarding você escolhe o nicho da sua operação (perfumaria, drogaria, materiais de construção, mercadinho, moda, pet shop, papelaria, variedades ou outro segmento) e o sistema prepara setores e marcas iniciais sob medida.',
  },
  {
    question: 'Preciso comprar computador ou leitor de código de barras caro?',
    answer:
      'Não. O sistema funciona direto no celular, tablet ou computador que você já possui, inclusive usando a câmera do aparelho como leitor de código de barras ou para cadastrar produtos por foto.',
  },
  {
    question: 'O que o Bento — "Pede para o Bento" — faz na prática?',
    answer:
      'O Bento é o gerente de IA integrado ao Volte!Sempre. Ele cadastra produtos a partir de uma foto da embalagem, importa notas/PDFs em lote, ajuda a organizar setores e responde perguntas reais sobre seu faturamento, descontos, estoque e fiado.',
  },
  {
    question: 'A IA altera preços ou apaga dados do meu estoque sozinha?',
    answer:
      'Nunca. Toda sugestão gerada pelo Bento passa por um card de confirmação ou tela de revisão para você aprovar antes de gravar no banco, além de bloquear comandos destrutivos ou em massa.',
  },
  {
    question: 'Meus funcionários precisam ter conta Google para usar o caixa?',
    answer:
      'Não obrigatoriamente. Na tela Gerenciar Equipe, o proprietário informa o nome do funcionário, define exatamente quais módulos ele pode acessar e gera um QR Code de entrada única.',
  },
  {
    question: 'Como funciona a janela inicial e os planos disponíveis?',
    answer:
      'Ao criar sua loja, ela recebe 5 horas iniciais de ativação liberada para configurar catálogo e equipe. Depois você escolhe entre o Plano Essencial (R$ 197,90/mês, até R$ 200 mil em estoque) ou o Plano Escala (R$ 497,90/mês, 200 mil+ em estoque e Bento ilimitado).',
  },
  {
    question: 'O sistema já emite nota fiscal (NFC-e) ou integra com TEF?',
    answer:
      'No momento, o Volte!Sempre realiza a gestão completa do PDV, vendas, caixa, estoque, fiado e financeiro gerencial com impressão de comprovantes térmicos. Emissão fiscal (NFC-e) e TEF estão previstas para evolução futura.',
  },
]
