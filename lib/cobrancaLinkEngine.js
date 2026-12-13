export const MIN_COBRANCA_LINK_VALOR = 5
export const DEFAULT_SPLIT_PERCENT = 5

export function roundMoney(value) {
  const num = Number(value || 0)
  if (!Number.isFinite(num)) return 0
  return Math.round((num + Number.EPSILON) * 100) / 100
}

export function cleanDigits(value) {
  return String(value || '').replace(/\D/g, '')
}

export function isValidCpf(raw) {
  const digits = cleanDigits(raw)
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false
  let sum = 0
  for (let i = 0; i < 9; i += 1) sum += Number(digits[i]) * (10 - i)
  let c1 = (sum * 10) % 11
  if (c1 === 10) c1 = 0
  if (c1 !== Number(digits[9])) return false
  sum = 0
  for (let i = 0; i < 10; i += 1) sum += Number(digits[i]) * (11 - i)
  let c2 = (sum * 10) % 11
  if (c2 === 10) c2 = 0
  return c2 === Number(digits[10])
}

export function isValidCnpj(raw) {
  const digits = cleanDigits(raw)
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  let sum = 0
  for (let i = 0; i < 12; i += 1) sum += Number(digits[i]) * w1[i]
  let rem = sum % 11
  if ((rem < 2 ? 0 : 11 - rem) !== Number(digits[12])) return false
  sum = 0
  for (let i = 0; i < 13; i += 1) sum += Number(digits[i]) * w2[i]
  rem = sum % 11
  return (rem < 2 ? 0 : 11 - rem) === Number(digits[13])
}

export function isValidCpfCnpj(raw) {
  const digits = cleanDigits(raw)
  if (digits.length === 11) return isValidCpf(digits)
  if (digits.length === 14) return isValidCnpj(digits)
  return false
}

export function formatCpfCnpjInput(value) {
  const d = cleanDigits(value).slice(0, 14)
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2')
  }
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2')
}

export function formatBRL(value) {
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}

export function calculateLinkPricing({
  valorBase,
  repassarTaxa = false,
  splitPercent = DEFAULT_SPLIT_PERCENT,
}) {
  const base = Math.max(0, roundMoney(valorBase))
  const rate = Math.max(0, Math.min(50, roundMoney(splitPercent)))
  const repassar = Boolean(repassarTaxa) && rate > 0

  if (base <= 0) {
    return {
      valorBase: 0,
      repassarTaxa: repassar,
      taxaPercentual: rate,
      valorTaxaRepassada: 0,
      valorCobrado: 0,
      valorSplitVolte: 0,
      valorLiquidoLojista: 0,
    }
  }

  if (repassar) {
    // Gross-up para que, após o split de 5%, o lojista receba 100% do valorBase
    const valorCobrado = roundMoney(base / (1 - rate / 100))
    const valorTaxaRepassada = roundMoney(Math.max(0, valorCobrado - base))
    const valorSplitVolte = roundMoney((valorCobrado * rate) / 100)
    return {
      valorBase: base,
      repassarTaxa: true,
      taxaPercentual: rate,
      valorTaxaRepassada,
      valorCobrado,
      valorSplitVolte,
      valorLiquidoLojista: roundMoney(valorCobrado - valorSplitVolte),
    }
  }

  const valorSplitVolte = roundMoney((base * rate) / 100)
  return {
    valorBase: base,
    repassarTaxa: false,
    taxaPercentual: rate,
    valorTaxaRepassada: 0,
    valorCobrado: base,
    valorSplitVolte,
    valorLiquidoLojista: roundMoney(base - valorSplitVolte),
  }
}

export function buildWhatsappChargeUrl({
  telefone = '',
  lojaNome = 'nossa loja',
  clienteNome = '',
  valorCobrado = 0,
  linkUrl = '',
  origem = 'pdv',
}) {
  const digits = cleanDigits(telefone)
  const phoneNormalized = digits.length === 10 || digits.length === 11
    ? `55${digits}`
    : digits

  const saudacao = clienteNome ? `Olá, ${String(clienteNome).trim()}!` : 'Olá!'
  const valorTexto = formatBRL(valorCobrado)
  const contextoTexto = origem === 'fiado'
    ? `segue o link seguro para acerto do seu saldo na ${lojaNome}`
    : `segue o link seguro para pagamento da sua compra na ${lojaNome}`

  const mensagem = [
    `${saudacao} Tudo bem?`,
    `Aqui está o link para pagamento na *${lojaNome}*, no valor de *${valorTexto}* (${contextoTexto}):`,
    '',
    linkUrl,
    '',
    'Você pode pagar via Pix ou Cartão de Crédito. Qualquer dúvida, estamos à disposição.',
  ].join('\n')

  const encoded = encodeURIComponent(mensagem)
  return phoneNormalized
    ? `https://wa.me/${phoneNormalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`
}
