export const VOLTE_REP_DOMAIN = '@usevolte.com.br'

export function isVolteRepEmail(email) {
  if (typeof email !== 'string') return false
  return email.trim().toLowerCase().endsWith(VOLTE_REP_DOMAIN)
}

export const DEMO_SEGMENTS = [
  {
    id: 'mercadinho-volte',
    lojaNome: 'Mercadinho Volte',
    nicho: 'Mercadinho e Minimercado',
    usaGrade: false,
    tagline: 'Frente de caixa ágil no horário de pico, controle de validade e alerta de item zerado.',
    dorPrincipal: 'Fila no caixa, perda por vencimento na prateleira e furo de estoque sem aviso.',
    setores: ['Mercearia', 'Bebidas', 'Padaria e Café', 'Higiene e Limpeza'],
    marcas: [
      { nome: 'Volte Manhã', setorIndex: 2 },
      { nome: 'Volte Bebidas', setorIndex: 1 },
      { nome: 'Volte Casa', setorIndex: 3 },
      { nome: 'Volte Seleção', setorIndex: 0 },
    ],
    produtos: [
      { nome: 'Café Torrado Volte Manhã 500g', codigo_barras: '7891001001011', preco_custo: 12.4, preco_venda: 19.9, quantidade: 28, diasValidade: 120, marcaIndex: 0, imagemSlug: 'mercadinho-cafe.jpg' },
      { nome: 'Água Mineral Volte Fresh 500ml', codigo_barras: '7891001001028', preco_custo: 1.15, preco_venda: 3.0, quantidade: 64, diasValidade: 240, marcaIndex: 1, imagemSlug: 'mercadinho-agua.jpg' },
      { nome: 'Detergente Concentrado Volte Casa 500ml', codigo_barras: '7891001001035', preco_custo: 2.1, preco_venda: 3.9, quantidade: 35, diasValidade: 320, marcaIndex: 2, imagemSlug: 'mercadinho-detergente.jpg' },
      { nome: 'Arroz Tipo 1 Volte Seleção 5kg', codigo_barras: '7891001001042', preco_custo: 19.5, preco_venda: 28.9, quantidade: 16, diasValidade: 14, marcaIndex: 3, imagemSlug: 'mercadinho-arroz.jpg' },
      { nome: 'Suco Integral Volte Pomar 1L', codigo_barras: '7891001001059', preco_custo: 6.2, preco_venda: 10.9, quantidade: 12, diasValidade: 9, marcaIndex: 1, imagemSlug: 'mercadinho-suco.jpg' },
      { nome: 'Biscoito Amanteigado Volte Manhã 200g', codigo_barras: '7891001001066', preco_custo: 3.4, preco_venda: 6.5, quantidade: 22, diasValidade: 45, marcaIndex: 0, imagemSlug: 'mercadinho-biscoito.jpg' },
    ],
    vendasHistorico: [
      { diasAtras: 0, metodo: 'Pix', pagamentos: [{ metodo: 'pix', valor: 58.6 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 2 }, { prodIdx: 1, qtd: 4 }, { prodIdx: 5, qtd: 1 }] },
      { diasAtras: 1, metodo: 'Dinheiro', pagamentos: [{ metodo: 'dinheiro', valor: 40.0 }], desconto: 2.0, troco: 0, itens: [{ prodIdx: 3, qtd: 1 }, { prodIdx: 2, qtd: 3 }, { prodIdx: 1, qtd: 1 }] },
      { diasAtras: 2, metodo: 'Crédito', pagamentos: [{ metodo: 'credito', valor: 73.5 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 2 }, { prodIdx: 4, qtd: 3 }, { prodIdx: 1, qtd: 1 }] },
      { diasAtras: 4, metodo: 'Pix + Débito', pagamentos: [{ metodo: 'pix', valor: 30.0 }, { metodo: 'debito', valor: 24.7 }], desconto: 3.0, itens: [{ prodIdx: 3, qtd: 1 }, { prodIdx: 0, qtd: 1 }, { prodIdx: 2, qtd: 2 }] },
      { diasAtras: 6, metodo: 'Débito', pagamentos: [{ metodo: 'debito', valor: 42.3 }], desconto: 0, itens: [{ prodIdx: 4, qtd: 2 }, { prodIdx: 5, qtd: 3 }, { prodIdx: 1, qtd: 1 }] },
    ],
    clientesFiado: [
      { nome: 'Carlos Mendes (Padaria Esquina)', telefone: '(11) 98888-1101', valorAberto: 124.5, descricao: 'Compra semanal mercadoria' },
      { nome: 'Helena Souza', telefone: '(11) 97777-2202', valorAberto: 0, descricao: 'Cliente balcão' },
    ],
  },
  {
    id: 'volte-perfumaria',
    lojaNome: 'Volte Perfumaria',
    nicho: 'Perfumaria e Cosméticos',
    usaGrade: false,
    tagline: 'Lotes com validade organizada, catálogo visual por foto e margem por marca.',
    dorPrincipal: 'Lançamentos parados, falta de controle por marca/setor e descontos sem critério no balcão.',
    setores: ['Perfumaria', 'Skincare', 'Cabelos', 'Presentes'],
    marcas: [
      { nome: 'Volte Essências', setorIndex: 0 },
      { nome: 'Volte Botanica', setorIndex: 1 },
      { nome: 'Volte Capilar', setorIndex: 2 },
      { nome: 'Volte Atelier', setorIndex: 3 },
    ],
    produtos: [
      { nome: 'Colônia Volte Essências Bloom 100ml', codigo_barras: '7892002001012', preco_custo: 44.0, preco_venda: 89.9, quantidade: 14, diasValidade: 360, marcaIndex: 0, imagemSlug: 'perfumaria-colonia.jpg' },
      { nome: 'Sérum Facial Volte Botanica 30ml', codigo_barras: '7892002001029', preco_custo: 29.0, preco_venda: 64.9, quantidade: 18, diasValidade: 22, marcaIndex: 1, imagemSlug: 'perfumaria-serum.jpg' },
      { nome: 'Máscara Nutritiva Volte Capilar 300g', codigo_barras: '7892002001036', preco_custo: 22.0, preco_venda: 49.9, quantidade: 20, diasValidade: 190, marcaIndex: 2, imagemSlug: 'perfumaria-mascara.jpg' },
      { nome: 'Kit Presente Volte Atelier Trio', codigo_barras: '7892002001043', preco_custo: 58.0, preco_venda: 129.9, quantidade: 9, diasValidade: 280, marcaIndex: 3, imagemSlug: 'perfumaria-kit.jpg' },
      { nome: 'Body Splash Volte Essências Vanilla 200ml', codigo_barras: '7892002001050', preco_custo: 21.5, preco_venda: 48.0, quantidade: 25, diasValidade: 12, marcaIndex: 0, imagemSlug: 'perfumaria-bodysplash.jpg' },
      { nome: 'Hidratante Corporal Volte Botanica 250ml', codigo_barras: '7892002001067', preco_custo: 18.0, preco_venda: 42.9, quantidade: 16, diasValidade: 145, marcaIndex: 1, imagemSlug: 'perfumaria-hidratante.jpg' },
    ],
    vendasHistorico: [
      { diasAtras: 0, metodo: 'Pix', pagamentos: [{ metodo: 'pix', valor: 154.8 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 1 }, { prodIdx: 1, qtd: 1 }] },
      { diasAtras: 1, metodo: 'Crédito', pagamentos: [{ metodo: 'credito', valor: 119.9 }], desconto: 10.0, itens: [{ prodIdx: 3, qtd: 1 }] },
      { diasAtras: 2, metodo: 'Pix + Dinheiro', pagamentos: [{ metodo: 'pix', valor: 50.0 }, { metodo: 'dinheiro', valor: 47.9 }], desconto: 0, troco: 0, itens: [{ prodIdx: 2, qtd: 1 }, { prodIdx: 4, qtd: 1 }] },
      { diasAtras: 4, metodo: 'Débito', pagamentos: [{ metodo: 'debito', valor: 85.8 }], desconto: 0, itens: [{ prodIdx: 5, qtd: 2 }] },
      { diasAtras: 5, metodo: 'Crédito', pagamentos: [{ metodo: 'credito', valor: 179.8 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 2 }] },
    ],
    clientesFiado: [
      { nome: 'Beatriz Almeida', telefone: '(11) 98111-3303', valorAberto: 179.8, descricao: 'Combo perfumaria mensal' },
      { nome: 'Mariana Costa', telefone: '(11) 98222-4404', valorAberto: 0, descricao: 'Cliente VIP' },
    ],
  },
  {
    id: 'volte-construcoes',
    lojaNome: 'Volte Construções',
    nicho: 'Utilidades, Ferragens e Construção Leve',
    usaGrade: true,
    tagline: 'Balcão rápido para itens variados, divisão de conta exata e controle de fichas a prazo.',
    dorPrincipal: 'Centenas de miudezas sem preço atualizado, contas de empreiteiros em caderno e erro no rateio.',
    setores: ['Elétrica', 'Hidráulica', 'Tintas e Acabamento', 'Ferramentas'],
    marcas: [
      { nome: 'Volte Volt', setorIndex: 0 },
      { nome: 'Volte Hidro', setorIndex: 1 },
      { nome: 'Volte Tintas', setorIndex: 2 },
      { nome: 'Volte Pro', setorIndex: 3 },
    ],
    produtos: [
      { nome: 'Tinta Acrílica Fosca Volte Tintas 18L', codigo_barras: '7893003001013', preco_custo: 165.0, preco_venda: 249.0, quantidade: 10, diasValidade: 365, marcaIndex: 2, imagemSlug: 'construcoes-tinta.jpg' },
      { nome: 'Fio Flexível 2,5mm Volte Volt Rolo 100m', codigo_barras: '7893003001020', preco_custo: 112.0, preco_venda: 169.9, quantidade: 14, diasValidade: null, marcaIndex: 0, imagemSlug: 'construcoes-fio.jpg' },
      { nome: 'Registro de Pressão Volte Hidro 3/4', codigo_barras: '7893003001037', preco_custo: 24.0, preco_venda: 42.9, quantidade: 30, diasValidade: null, marcaIndex: 1, imagemSlug: 'construcoes-registro.jpg' },
      { nome: 'Jogo de Chaves Volte Pro 12 Peças', codigo_barras: '7893003001044', preco_custo: 52.0, preco_venda: 89.9, quantidade: 12, diasValidade: null, marcaIndex: 3, imagemSlug: 'construcoes-chaves.jpg' },
      { nome: 'Massa Corrida PVA Volte Tintas 25kg', codigo_barras: '7893003001051', preco_custo: 46.0, preco_venda: 74.9, quantidade: 18, diasValidade: 19, marcaIndex: 2, imagemSlug: 'construcoes-massa.jpg' },
      { nome: 'Disjuntor Bipolar 32A Volte Volt', codigo_barras: '7893003001068', preco_custo: 19.5, preco_venda: 36.0, quantidade: 26, diasValidade: null, marcaIndex: 0, imagemSlug: 'construcoes-disjuntor.jpg' },
    ],
    vendasHistorico: [
      { diasAtras: 0, metodo: 'Pix', pagamentos: [{ metodo: 'pix', valor: 323.9 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 1 }, { prodIdx: 4, qtd: 1 }] },
      { diasAtras: 1, metodo: 'Crédito', pagamentos: [{ metodo: 'credito', valor: 249.8 }], desconto: 10.0, itens: [{ prodIdx: 1, qtd: 1 }, { prodIdx: 3, qtd: 1 }] },
      { diasAtras: 3, metodo: 'Dinheiro', pagamentos: [{ metodo: 'dinheiro', valor: 121.8 }], desconto: 0, troco: 0, itens: [{ prodIdx: 2, qtd: 2 }, { prodIdx: 5, qtd: 1 }] },
      { diasAtras: 4, metodo: 'Débito', pagamentos: [{ metodo: 'debito', valor: 149.8 }], desconto: 0, itens: [{ prodIdx: 4, qtd: 2 }] },
      { diasAtras: 6, metodo: 'Pix + Cartão', pagamentos: [{ metodo: 'pix', valor: 100.0 }, { metodo: 'credito', valor: 149.0 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 1 }] },
    ],
    clientesFiado: [
      { nome: 'Construtora Silva & Obras', telefone: '(11) 98333-5505', valorAberto: 418.9, descricao: 'Material reforma sala 04' },
      { nome: 'Pedro Henrique (Eletricista)', telefone: '(11) 98444-6606', valorAberto: 0, descricao: 'Conta quitada' },
    ],
  },
  {
    id: 'drogarias-volte',
    lojaNome: 'Drogarias Volte',
    nicho: 'Farmácia e Drogaria',
    usaGrade: false,
    tagline: 'Controle rigoroso de vencimentos por lote e atendimento ágil no balcão.',
    dorPrincipal: 'Prejuízo silencioso com lotes vencidos e falta de visibilidade do giro por categoria.',
    setores: ['Dermocosméticos', 'Vitaminas e Suplementos', 'Higiene Pessoal', 'Primeiros Socorros'],
    marcas: [
      { nome: 'Volte Derma', setorIndex: 0 },
      { nome: 'Volte Saúde', setorIndex: 1 },
      { nome: 'Volte Cuidado', setorIndex: 2 },
      { nome: 'Volte Farma', setorIndex: 3 },
    ],
    produtos: [
      { nome: 'Vitamina C + Zinco Volte Saúde 60 cáps.', codigo_barras: '7894004001014', preco_custo: 22.0, preco_venda: 49.9, quantidade: 24, diasValidade: 18, marcaIndex: 1, imagemSlug: 'drogaria-vitaminac.jpg' },
      { nome: 'Protetor Solar FPS 60 Volte Derma 50g', codigo_barras: '7894004001021', preco_custo: 38.0, preco_venda: 79.9, quantidade: 15, diasValidade: 210, marcaIndex: 0, imagemSlug: 'drogaria-protetor.jpg' },
      { nome: 'Antisséptico Bucal Volte Cuidado 500ml', codigo_barras: '7894004001038', preco_custo: 9.8, preco_venda: 21.9, quantidade: 30, diasValidade: 160, marcaIndex: 2, imagemSlug: 'drogaria-antisseptico.jpg' },
      { nome: 'Curativo Hipoalergênico Volte Farma 30un', codigo_barras: '7894004001045', preco_custo: 6.5, preco_venda: 14.9, quantidade: 40, diasValidade: 420, marcaIndex: 3, imagemSlug: 'drogaria-curativo.jpg' },
      { nome: 'Magnésio Quelato Volte Saúde 60 cáps.', codigo_barras: '7894004001052', preco_custo: 27.0, preco_venda: 58.9, quantidade: 14, diasValidade: 11, marcaIndex: 1, imagemSlug: 'drogaria-magnesio.jpg' },
      { nome: 'Sabonete Líquido Facial Volte Derma 200ml', codigo_barras: '7894004001069', preco_custo: 21.0, preco_venda: 46.9, quantidade: 18, diasValidade: 185, marcaIndex: 0, imagemSlug: 'drogaria-sabonete.jpg' },
    ],
    vendasHistorico: [
      { diasAtras: 0, metodo: 'Pix', pagamentos: [{ metodo: 'pix', valor: 129.8 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 1 }, { prodIdx: 1, qtd: 1 }] },
      { diasAtras: 1, metodo: 'Débito', pagamentos: [{ metodo: 'debito', valor: 73.8 }], desconto: 0, itens: [{ prodIdx: 4, qtd: 1 }, { prodIdx: 3, qtd: 1 }] },
      { diasAtras: 2, metodo: 'Crédito', pagamentos: [{ metodo: 'credito', valor: 93.8 }], desconto: 0, itens: [{ prodIdx: 5, qtd: 2 }] },
      { diasAtras: 4, metodo: 'Dinheiro', pagamentos: [{ metodo: 'dinheiro', valor: 43.8 }], desconto: 0, troco: 0, itens: [{ prodIdx: 2, qtd: 2 }] },
      { diasAtras: 5, metodo: 'Pix', pagamentos: [{ metodo: 'pix', valor: 99.8 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 2 }] },
    ],
    clientesFiado: [
      { nome: 'José Augusto Ferreira', telefone: '(11) 98555-7707', valorAberto: 108.8, descricao: 'Suplementação contínua mensal' },
      { nome: 'Lúcia Helena', telefone: '(11) 98666-8808', valorAberto: 0, descricao: 'Cadastro regular' },
    ],
  },
  {
    id: 'volte-moda',
    lojaNome: 'Volte Moda',
    nicho: 'Vestuário, Calçados e Acessórios',
    usaGrade: true,
    tagline: 'Grade por tamanho e numeração, cadastro rápido por foto e lucro líquido transparente.',
    dorPrincipal: 'Controle de tamanhos/numerações soltos, cadastro lento de coleções e taxas de cartão.',
    setores: ['Feminino', 'Masculino', 'Calçados', 'Acessórios'],
    marcas: [
      { nome: 'Volte Studio', setorIndex: 0 },
      { nome: 'Volte Urbano', setorIndex: 1 },
      { nome: 'Volte Passos', setorIndex: 2 },
      { nome: 'Volte Couro', setorIndex: 3 },
    ],
    produtos: [
      {
        nome: 'Camisa Linho Volte Studio Off-White',
        codigo_barras: null,
        preco_custo: 62.0,
        preco_venda: 139.9,
        diasValidade: null,
        marcaIndex: 0,
        imagemSlug: 'moda-camisa.jpg',
        eixoGrade: 'Tamanho',
        variacoes: [
          { variacao_label: 'P', codigo_barras: '7895005001015', quantidade: 0 },
          { variacao_label: 'M', codigo_barras: '7895005001114', quantidade: 5 },
          { variacao_label: 'G', codigo_barras: '7895005001121', quantidade: 4 },
          { variacao_label: 'GG', codigo_barras: '7895005001138', quantidade: 2 },
        ],
      },
      {
        nome: 'Calça Chino Volte Urbano Areia',
        codigo_barras: null,
        preco_custo: 74.0,
        preco_venda: 169.9,
        diasValidade: null,
        marcaIndex: 1,
        imagemSlug: 'moda-calca.jpg',
        eixoGrade: 'Tamanho',
        variacoes: [
          { variacao_label: '38', codigo_barras: '7895005001022', quantidade: 3 },
          { variacao_label: '40', codigo_barras: '7895005001213', quantidade: 4 },
          { variacao_label: '42', codigo_barras: '7895005001220', quantidade: 3 },
          { variacao_label: '44', codigo_barras: '7895005001237', quantidade: 1 },
        ],
      },
      {
        nome: 'Tênis Casual Volte Passos Couro',
        codigo_barras: null,
        preco_custo: 110.0,
        preco_venda: 239.9,
        diasValidade: null,
        marcaIndex: 2,
        imagemSlug: 'moda-tenis.jpg',
        eixoGrade: 'Numeração',
        variacoes: [
          { variacao_label: '37', codigo_barras: '7895005001039', quantidade: 2 },
          { variacao_label: '38', codigo_barras: '7895005001312', quantidade: 3 },
          { variacao_label: '39', codigo_barras: '7895005001329', quantidade: 2 },
          { variacao_label: '40', codigo_barras: '7895005001336', quantidade: 0 },
          { variacao_label: '41', codigo_barras: '7895005001343', quantidade: 3 },
          { variacao_label: '42', codigo_barras: '7895005001350', quantidade: 2 },
        ],
      },
      { nome: 'Bolsa Transversal Volte Couro Preta', codigo_barras: '7895005001046', preco_custo: 82.0, preco_venda: 189.9, quantidade: 9, diasValidade: null, marcaIndex: 3, imagemSlug: 'moda-bolsa.jpg' },
      {
        nome: 'Camiseta Pima Volte Urbano Grafite',
        codigo_barras: null,
        preco_custo: 35.0,
        preco_venda: 89.9,
        diasValidade: null,
        marcaIndex: 1,
        imagemSlug: 'moda-camiseta.jpg',
        eixoGrade: 'Tamanho',
        variacoes: [
          { variacao_label: 'P', codigo_barras: '7895005001053', quantidade: 4 },
          { variacao_label: 'M', codigo_barras: '7895005001411', quantidade: 6 },
          { variacao_label: 'G', codigo_barras: '7895005001428', quantidade: 5 },
          { variacao_label: 'GG', codigo_barras: '7895005001435', quantidade: 3 },
          { variacao_label: 'XXG', codigo_barras: '7895005001442', quantidade: 2 },
        ],
      },
      { nome: 'Cinto Dupla Face Volte Couro', codigo_barras: '7895005001060', preco_custo: 24.0, preco_venda: 59.9, quantidade: 15, diasValidade: null, marcaIndex: 3, imagemSlug: 'moda-cinto.jpg' },
    ],
    vendasHistorico: [
      { diasAtras: 0, metodo: 'Crédito', pagamentos: [{ metodo: 'credito', valor: 309.8 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 1 }, { prodIdx: 1, qtd: 1 }] },
      { diasAtras: 1, metodo: 'Pix', pagamentos: [{ metodo: 'pix', valor: 229.9 }], desconto: 10.0, itens: [{ prodIdx: 2, qtd: 1 }] },
      { diasAtras: 3, metodo: 'Pix + Crédito', pagamentos: [{ metodo: 'pix', valor: 100.0 }, { metodo: 'credito', valor: 149.8 }], desconto: 0, itens: [{ prodIdx: 3, qtd: 1 }, { prodIdx: 5, qtd: 1 }] },
      { diasAtras: 4, metodo: 'Débito', pagamentos: [{ metodo: 'debito', valor: 179.8 }], desconto: 0, itens: [{ prodIdx: 4, qtd: 2 }] },
      { diasAtras: 6, metodo: 'Crédito', pagamentos: [{ metodo: 'credito', valor: 139.9 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 1 }] },
    ],
    clientesFiado: [
      { nome: 'Fernanda Oliveira', telefone: '(11) 98777-9909', valorAberto: 189.9, descricao: 'Condicional / Ficha coleção nova' },
      { nome: 'Rafael Lima', telefone: '(11) 98999-1010', valorAberto: 0, descricao: 'Cliente recorrente' },
    ],
  },
  {
    id: 'volte-variedades',
    lojaNome: 'Volte Variedades',
    nicho: 'Loja de Variedades e Presentes',
    usaGrade: false,
    tagline: 'Milhares de possibilidades organizadas por setor, preço claro e entrada ágil por nota.',
    dorPrincipal: 'Mix gigante de itens difíceis de localizar, falta de organização por setor e cadernos soltos.',
    setores: ['Utilidades do Lar', 'Papelaria', 'Presentes', 'Pet & Cuidados'],
    marcas: [
      { nome: 'Volte Casa', setorIndex: 0 },
      { nome: 'Volte Papel', setorIndex: 1 },
      { nome: 'Volte Presente', setorIndex: 2 },
      { nome: 'Volte Pet', setorIndex: 3 },
    ],
    produtos: [
      { nome: 'Kit Organizador Modular Volte Casa 4un', codigo_barras: '7896006001016', preco_custo: 26.0, preco_venda: 54.9, quantidade: 20, diasValidade: null, marcaIndex: 0, imagemSlug: 'variedades-organizador.jpg' },
      { nome: 'Caderno Executivo Volte Papel 120 fls', codigo_barras: '7896006001023', preco_custo: 16.0, preco_venda: 34.9, quantidade: 32, diasValidade: null, marcaIndex: 1, imagemSlug: 'variedades-caderno.jpg' },
      { nome: 'Caneca Térmica Volte Presente 450ml', codigo_barras: '7896006001030', preco_custo: 32.0, preco_venda: 69.9, quantidade: 18, diasValidade: null, marcaIndex: 2, imagemSlug: 'variedades-caneca.jpg' },
      { nome: 'Petisco Natural Volte Pet 150g', codigo_barras: '7896006001047', preco_custo: 9.5, preco_venda: 22.9, quantidade: 24, diasValidade: 17, marcaIndex: 3, imagemSlug: 'variedades-petisco.jpg' },
      { nome: 'Garrafa Squeeze Volte Casa 1L', codigo_barras: '7896006001054', preco_custo: 15.0, preco_venda: 36.9, quantidade: 25, diasValidade: null, marcaIndex: 0, imagemSlug: 'variedades-squeeze.jpg' },
      { nome: 'Estojo Organizador Volte Papel', codigo_barras: '7896006001061', preco_custo: 11.0, preco_venda: 26.9, quantidade: 28, diasValidade: null, marcaIndex: 1, imagemSlug: 'variedades-estojo.jpg' },
    ],
    vendasHistorico: [
      { diasAtras: 0, metodo: 'Pix', pagamentos: [{ metodo: 'pix', valor: 124.8 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 1 }, { prodIdx: 2, qtd: 1 }] },
      { diasAtras: 1, metodo: 'Débito', pagamentos: [{ metodo: 'debito', valor: 61.8 }], desconto: 0, itens: [{ prodIdx: 1, qtd: 1 }, { prodIdx: 5, qtd: 1 }] },
      { diasAtras: 2, metodo: 'Dinheiro', pagamentos: [{ metodo: 'dinheiro', valor: 59.8 }], desconto: 0, troco: 0, itens: [{ prodIdx: 3, qtd: 1 }, { prodIdx: 4, qtd: 1 }] },
      { diasAtras: 4, metodo: 'Crédito', pagamentos: [{ metodo: 'credito', valor: 109.8 }], desconto: 0, itens: [{ prodIdx: 0, qtd: 2 }] },
      { diasAtras: 5, metodo: 'Pix', pagamentos: [{ metodo: 'pix', valor: 69.9 }], desconto: 0, itens: [{ prodIdx: 2, qtd: 1 }] },
    ],
    clientesFiado: [
      { nome: 'Escritório Central Ltda.', telefone: '(11) 98000-1212', valorAberto: 139.6, descricao: 'Material de papelaria mensal' },
      { nome: 'Camila Martins', telefone: '(11) 98123-4567', valorAberto: 0, descricao: 'Cliente balcão' },
    ],
  },
]

export const ALL_DEMO_PRODUCT_IMAGES = DEMO_SEGMENTS.flatMap((seg) =>
  seg.produtos.flatMap((p) => {
    const entries = []
    if (p.codigo_barras) {
      entries.push({
        segmentId: seg.id,
        codigo_barras: p.codigo_barras,
        imagemSlug: p.imagemSlug,
      })
    }
    if (Array.isArray(p.variacoes)) {
      for (const v of p.variacoes) {
        if (v.codigo_barras) {
          entries.push({
            segmentId: seg.id,
            codigo_barras: v.codigo_barras,
            imagemSlug: p.imagemSlug,
          })
        }
      }
    }
    return entries
  }),
)

export function getDemoSegmentById(segmentId) {
  return DEMO_SEGMENTS.find((item) => item.id === segmentId) || DEMO_SEGMENTS[0]
}
