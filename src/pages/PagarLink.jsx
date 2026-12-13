import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  MessageCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Store,
} from 'lucide-react'
import BrandWordmark from '../components/BrandWordmark'
import { formatBRL, formatCpfCnpjInput, isValidCpfCnpj } from '../../lib/cobrancaLinkEngine'

export default function PagarLink() {
  const { token } = useParams()

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [erroForm, setErroForm] = useState('')
  const [link, setLink] = useState(null)

  const [nome, setNome] = useState('')
  const [cpf, setCpf] = useState('')
  const [metodo, setMetodo] = useState('PIX') // Pix pré-selecionado no topo (sem Boleto)
  const [parcelas, setParcelas] = useState(1)
  const [submetendo, setSubmetendo] = useState(false)
  const [verificando, setVerificando] = useState(false)
  const [pixCopiado, setPixCopiado] = useState(false)

  const preencherDadosIniciais = useCallback((dados) => {
    if (!dados) return
    setNome((prev) => prev || dados.cliente_nome || '')
    setCpf((prev) => prev || (dados.cliente_cpf_mascarado ? formatCpfCnpjInput(dados.cliente_cpf_mascarado) : ''))
    if (dados.metodo_pagamento === 'CREDIT_CARD' || dados.metodo_pagamento === 'PIX') {
      setMetodo(dados.metodo_pagamento)
    }
    if (Number(dados.parcelas || 0) >= 1) {
      setParcelas(Number(dados.parcelas))
    }
  }, [])

  const carregarLink = useCallback(async ({ silencioso = false } = {}) => {
    if (!token) return
    if (!silencioso) setErro('')
    try {
      const response = await fetch(`/api/cobranca-link?action=obter_link_publico&token=${encodeURIComponent(token)}`)
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data?.error || 'Link de pagamento não encontrado.')
      }
      setLink(data.link)
      preencherDadosIniciais(data.link)
    } catch (error) {
      if (!silencioso) {
        setErro(error?.message || 'Não foi possível carregar os dados desta cobrança.')
      }
    } finally {
      setCarregando(false)
    }
  }, [preencherDadosIniciais, token])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      await carregarLink()
    })
    return () => { active = false }
  }, [carregarLink])

  const consultarStatusPagamento = useCallback(async ({ manual = false } = {}) => {
    if (!token) return
    if (manual) setVerificando(true)
    try {
      const response = await fetch('/api/cobranca-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'consultar_pagamento_link',
          token,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (response.ok && data?.link) {
        setLink(data.link)
      }
    } catch {
      // ignora erro transitório em polling
    } finally {
      if (manual) setVerificando(false)
    }
  }, [token])

  // Polling automático enquanto aguarda pagamento Pix/Cartão
  useEffect(() => {
    if (!link || link.status !== 'aguardando_pagamento') return undefined
    const intervalMs = link.metodo_pagamento === 'PIX' ? 4000 : 5000
    const timer = window.setInterval(() => {
      void consultarStatusPagamento({ manual: false })
    }, intervalMs)
    return () => window.clearInterval(timer)
  }, [consultarStatusPagamento, link])

  const handleGerarPagamento = async (e) => {
    if (e) e.preventDefault()
    if (submetendo || !link) return

    setErroForm('')
    const nomeLimpo = String(nome || '').trim()
    if (nomeLimpo.length < 3) {
      setErroForm('Informe seu nome completo para continuar.')
      return
    }
    if (!isValidCpfCnpj(cpf)) {
      setErroForm('Informe um CPF válido (11 dígitos).')
      return
    }

    setSubmetendo(true)
    try {
      const response = await fetch('/api/cobranca-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'gerar_pagamento_link',
          token,
          nome: nomeLimpo,
          cpf,
          metodo_pagamento: metodo,
          parcelas: metodo === 'CREDIT_CARD' ? parcelas : 1,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (data?.ja_pago) {
          await carregarLink()
          return
        }
        throw new Error(data?.error || 'Não foi possível gerar o pagamento.')
      }
      setLink(data.link)
      if (data.link?.metodo_pagamento === 'CREDIT_CARD' && data.link?.asaas_invoice_url) {
        window.open(data.link.asaas_invoice_url, '_blank', 'noopener,noreferrer')
      }
    } catch (error) {
      setErroForm(error?.message || 'Erro ao iniciar pagamento.')
    } finally {
      setSubmetendo(false)
    }
  }

  const handleCopiarPix = async () => {
    if (!link?.pix_copia_cola) return
    try {
      await navigator.clipboard.writeText(link.pix_copia_cola)
      setPixCopiado(true)
      window.setTimeout(() => setPixCopiado(false), 2400)
    } catch {
      // ignora erro de clipboard
    }
  }

  const installmentOptions = Array.isArray(link?.installment_options) ? link.installment_options : []
  const selectedPlan = installmentOptions.find((o) => o.parcelas === Number(parcelas))
    || installmentOptions[0]
    || { parcelas: 1, semJuros: true, totalComJuros: Number(link?.valor_cobrado || 0), valorParcela: Number(link?.valor_cobrado || 0) }

  const storeName = link?.loja?.nome_exibicao || 'Loja Volte!Sempre'
  const storeWhatsappDigits = String(link?.loja?.whatsapp || '').replace(/\D/g, '')
  const storeWhatsappUrl = storeWhatsappDigits
    ? `https://wa.me/${storeWhatsappDigits.length <= 11 ? `55${storeWhatsappDigits}` : storeWhatsappDigits}`
    : null

  if (carregando) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-black/[0.06] px-8 py-7 flex items-center gap-3 shadow-sm">
          <Loader2 size={20} className="animate-spin text-[#1D1D1F]" />
          <span className="text-sm font-semibold text-[#1D1D1F]">Carregando cobrança segura...</span>
        </div>
      </div>
    )
  }

  if (erro || !link) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-black/[0.06] p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle size={24} />
          </div>
          <h1 className="text-lg font-bold text-[#1D1D1F]">Link indisponível</h1>
          <p className="text-sm text-[#6E6E73]">
            {erro || 'Este link de pagamento não foi encontrado ou não está mais disponível.'}
          </p>
        </div>
        <footer className="mt-8 text-xs text-[#86868B]">
          <BrandWordmark variant="light" /> • Pagamento protegido • © 2024
        </footer>
      </div>
    )
  }

  const isPago = link.status === 'pago'
  const isInativo = ['expirado', 'cancelado', 'estornado'].includes(link.status)
  const isAguardandoPgto = link.status === 'aguardando_pagamento'
  const valorExibicaoTotal = metodo === 'CREDIT_CARD'
    ? selectedPlan.totalComJuros
    : Number(link.valor_cobrado || 0)

  return (
    <div className="min-h-screen bg-[#F5F5F7] px-4 py-6 sm:py-10 flex flex-col justify-between">
      <div className="max-w-lg w-full mx-auto space-y-5">
        {/* Cabeçalho da Loja */}
        <header className="bg-white rounded-3xl border border-black/[0.06] p-5 sm:p-6 shadow-2xs flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {link.loja?.logo_url ? (
              <img
                src={link.loja.logo_url}
                alt={storeName}
                className="w-12 h-12 rounded-2xl object-cover border border-black/[0.06] shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center shrink-0">
                <Store size={22} />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#86868B]">
                Pagamento para
              </p>
              <h1 className="text-lg font-bold text-[#1D1D1F] truncate">{storeName}</h1>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 shrink-0">
            <Lock size={11} /> Seguro
          </span>
        </header>

        {/* Resumo do Pedido / Cobrança */}
        <section className="bg-white rounded-3xl border border-black/[0.06] p-5 sm:p-6 shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#86868B]">
                {link.origem === 'fiado' ? 'Acerto de conta' : 'Resumo da compra'} • {link.codigo}
              </span>
              {link.descricao && (
                <p className="text-sm font-semibold text-[#1D1D1F] mt-0.5">{link.descricao}</p>
              )}
            </div>
          </div>

          {link.origem === 'pdv' && Array.isArray(link.itens) && link.itens.length > 0 && (
            <div className="rounded-2xl bg-[#F5F5F7] p-3.5 space-y-2 max-h-52 overflow-y-auto">
              {link.itens.map((item, idx) => (
                <div key={`${item.produto_id || idx}`} className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#1D1D1F] font-medium truncate">
                    {item.quantidade}x {item.nome}
                  </span>
                  <span className="font-bold text-[#1D1D1F] tabular-nums shrink-0">
                    {formatBRL(item.subtotal)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1.5 pt-2 border-t border-black/[0.06] text-xs">
            {link.desconto > 0 && (
              <>
                <div className="flex justify-between text-[#6E6E73]">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatBRL(link.subtotal)}</span>
                </div>
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Desconto concedido</span>
                  <span className="tabular-nums">- {formatBRL(link.desconto)}</span>
                </div>
              </>
            )}

            {link.repassar_taxa && link.valor_taxa_repassada > 0 && (
              <>
                <div className="flex justify-between text-[#6E6E73]">
                  <span>Valor {link.origem === 'fiado' ? 'do acerto' : 'dos itens'}</span>
                  <span className="tabular-nums">{formatBRL(link.valor_base)}</span>
                </div>
                <div className="flex justify-between text-[#6E6E73]">
                  <span>Taxa de pagamento online ({link.taxa_percentual}%)</span>
                  <span className="tabular-nums">+ {formatBRL(link.valor_taxa_repassada)}</span>
                </div>
              </>
            )}

            {!isPago && metodo === 'CREDIT_CARD' && selectedPlan.valorJuros > 0 && (
              <div className="flex justify-between text-[#6E6E73]">
                <span>Encargos de parcelamento ({selectedPlan.parcelas}x)</span>
                <span className="tabular-nums">+ {formatBRL(selectedPlan.valorJuros)}</span>
              </div>
            )}

            <div className="flex items-baseline justify-between pt-2 border-t border-black/[0.06]">
              <span className="text-sm font-bold text-[#1D1D1F]">Total a pagar</span>
              <span className="text-2xl font-extrabold text-[#1D1D1F] tabular-nums">
                {formatBRL(isPago ? (link.valor_total_pago || link.valor_cobrado) : valorExibicaoTotal)}
              </span>
            </div>
          </div>
        </section>

        {/* ESTADO: JÁ PAGO (bloqueia pagamento duplicado) */}
        {isPago && (
          <section className="bg-white rounded-3xl border border-emerald-200 p-6 sm:p-8 text-center space-y-4 shadow-2xs">
            <div className="w-14 h-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 size={32} />
            </div>
            <div>
              <span className="inline-flex items-center rounded-full bg-emerald-100 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                Pagamento confirmado
              </span>
              <h2 className="text-xl font-bold text-[#1D1D1F] mt-2">
                Tudo certo! Sua cobrança foi paga.
              </h2>
              <p className="text-xs sm:text-sm text-[#6E6E73] mt-1 leading-relaxed">
                Valor de <strong>{formatBRL(link.valor_total_pago || link.valor_cobrado)}</strong> confirmado via{' '}
                <strong>{link.metodo_pagamento === 'CREDIT_CARD' ? 'Cartão de Crédito' : 'Pix'}</strong>
                {link.pago_em ? ` em ${new Date(link.pago_em).toLocaleString('pt-BR')}` : ''}.
              </p>
            </div>
            <div className="rounded-2xl bg-[#F5F5F7] px-4 py-3 text-xs text-[#6E6E73]">
              {link.origem === 'fiado'
                ? 'O valor já foi abatido automaticamente da sua ficha na loja.'
                : 'A loja já recebeu a confirmação do seu pagamento.'}
            </div>
          </section>
        )}

        {/* ESTADO: EXPIRADO / CANCELADO */}
        {isInativo && (
          <section className="bg-white rounded-3xl border border-black/[0.08] p-6 sm:p-8 text-center space-y-4 shadow-2xs">
            <div className="w-12 h-12 rounded-2xl bg-[#F5F5F7] text-[#6E6E73] flex items-center justify-center mx-auto">
              <Clock size={24} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#1D1D1F]">
                {link.status === 'expirado' ? 'Este link expirou' : 'Link cancelado pela loja'}
              </h2>
              <p className="text-xs sm:text-sm text-[#6E6E73] mt-1 leading-relaxed">
                Solicite um novo link de pagamento diretamente com {storeName}.
              </p>
            </div>
            {storeWhatsappUrl && (
              <a
                href={storeWhatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 px-5 py-3 text-xs font-bold text-white transition-colors"
              >
                <MessageCircle size={15} /> Falar com a loja no WhatsApp
              </a>
            )}
          </section>
        )}

        {/* ESTADO: CHECKOUT ABERTO (Nome + CPF + Pix no topo / Cartão sem boleto) */}
        {!isPago && !isInativo && (
          <section className="bg-white rounded-3xl border border-black/[0.06] p-5 sm:p-6 shadow-2xs space-y-5">
            {erroForm && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{erroForm}</span>
              </div>
            )}

            {/* Se já gerou PIX aguardando pagamento */}
            {isAguardandoPgto && link.metodo_pagamento === 'PIX' && link.pix_copia_cola ? (
              <div className="space-y-4 text-center">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-bold text-emerald-800">
                  <QrCode size={13} /> Pix pronto para pagamento
                </div>

                <h2 className="text-lg font-bold text-[#1D1D1F]">
                  Escaneie o QR Code ou copie o código Pix
                </h2>

                {link.pix_qr_code && (
                  <div className="inline-block rounded-2xl border border-black/[0.08] bg-white p-3 shadow-2xs">
                    <img
                      src={`data:image/png;base64,${link.pix_qr_code}`}
                      alt="QR Code Pix"
                      className="w-48 h-48 mx-auto"
                    />
                  </div>
                )}

                <div className="rounded-2xl bg-[#F5F5F7] p-3 text-left">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#86868B] mb-1">
                    Pix Copia e Cola
                  </p>
                  <p className="font-mono text-[11px] text-[#1D1D1F] break-all line-clamp-3">
                    {link.pix_copia_cola}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleCopiarPix()}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-4 py-3 text-xs font-bold text-[#FFD60A] cursor-pointer transition-colors"
                  >
                    {pixCopiado ? <Check size={15} /> : <Copy size={15} />}
                    <span>{pixCopiado ? 'Código Pix copiado!' : 'Copiar código Pix'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={verificando}
                    onClick={() => void consultarStatusPagamento({ manual: true })}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200 px-4 py-3 text-xs font-bold text-[#1D1D1F] cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={verificando ? 'animate-spin' : ''} />
                    <span>{verificando ? 'Verificando...' : 'Já paguei / Verificar'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setMetodo('CREDIT_CARD')
                    setLink((prev) => (prev ? { ...prev, status: 'aguardando_cliente' } : prev))
                  }}
                  className="text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] underline cursor-pointer"
                >
                  Prefere pagar com Cartão de Crédito? Clique aqui
                </button>
              </div>
            ) : isAguardandoPgto && link.metodo_pagamento === 'CREDIT_CARD' && link.asaas_invoice_url ? (
              <div className="space-y-4 text-center">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FFFDF2] border border-[#F4D03F] px-3 py-1 text-[11px] font-bold text-[#9B7413]">
                  <CreditCard size={13} /> Checkout seguro de Cartão gerado
                </div>

                <h2 className="text-lg font-bold text-[#1D1D1F]">
                  Conclua o pagamento no ambiente seguro do cartão
                </h2>
                <p className="text-xs text-[#6E6E73]">
                  Total: <strong>{formatBRL(link.valor_total_pago || link.valor_cobrado)}</strong>
                  {link.parcelas > 1 ? ` em ${link.parcelas}x` : ' à vista'}.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <a
                    href={link.asaas_invoice_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-4 py-3.5 text-xs font-bold text-[#FFD60A] transition-colors"
                  >
                    <span>Pagar com Cartão agora</span>
                    <ExternalLink size={14} />
                  </a>

                  <button
                    type="button"
                    disabled={verificando}
                    onClick={() => void consultarStatusPagamento({ manual: true })}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200 px-4 py-3.5 text-xs font-bold text-[#1D1D1F] cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={verificando ? 'animate-spin' : ''} />
                    <span>{verificando ? 'Verificando...' : 'Já paguei / Verificar'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setMetodo('PIX')
                    setLink((prev) => (prev ? { ...prev, status: 'aguardando_cliente' } : prev))
                  }}
                  className="text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] underline cursor-pointer"
                >
                  Trocar para pagamento via Pix
                </button>
              </div>
            ) : (
              <form onSubmit={handleGerarPagamento} className="space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#1D1D1F]">1. Seus dados</h2>
                  <p className="text-xs text-[#6E6E73] mt-0.5">
                    Apenas nome e CPF para emissão segura da cobrança.
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Nome completo *</label>
                    <input
                      type="text"
                      required
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      placeholder="Seu nome completo"
                      className="w-full rounded-2xl border border-black/[0.1] bg-[#F5F5F7] px-4 py-3 text-sm font-medium text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1D1D1F] mb-1">CPF *</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={cpf}
                      onChange={(e) => setCpf(formatCpfCnpjInput(e.target.value))}
                      placeholder="000.000.000-00"
                      className="w-full rounded-2xl border border-black/[0.1] bg-[#F5F5F7] px-4 py-3 text-sm font-mono text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <h2 className="text-base font-bold text-[#1D1D1F] mb-2.5">2. Forma de pagamento</h2>

                  {/* PIX EM DESTAQUE NO TOPO (PRÉ-SELECIONADO) */}
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setMetodo('PIX')}
                      className={`w-full rounded-2xl border p-4 text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        metodo === 'PIX'
                          ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white shadow-sm'
                          : 'border-black/[0.1] bg-[#F5F5F7] text-[#1D1D1F] hover:bg-gray-200/70'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          metodo === 'PIX' ? 'bg-[#FFD60A] text-[#1D1D1F]' : 'bg-white text-[#1D1D1F]'
                        }`}>
                          <QrCode size={18} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold">Pix</span>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                              metodo === 'PIX' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-50 text-emerald-700'
                            }`}>
                              Aprovação imediata
                            </span>
                          </div>
                          <p className={`text-xs mt-0.5 ${metodo === 'PIX' ? 'text-white/75' : 'text-[#6E6E73]'}`}>
                            Pague com QR Code ou Copia e Cola em segundos
                          </p>
                        </div>
                      </div>

                      <span className="text-sm font-extrabold tabular-nums shrink-0">
                        {formatBRL(link.valor_cobrado)}
                      </span>
                    </button>

                    {/* CARTÃO DE CRÉDITO */}
                    <button
                      type="button"
                      onClick={() => setMetodo('CREDIT_CARD')}
                      className={`w-full rounded-2xl border p-4 text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        metodo === 'CREDIT_CARD'
                          ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white shadow-sm'
                          : 'border-black/[0.1] bg-[#F5F5F7] text-[#1D1D1F] hover:bg-gray-200/70'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          metodo === 'CREDIT_CARD' ? 'bg-[#FFD60A] text-[#1D1D1F]' : 'bg-white text-[#1D1D1F]'
                        }`}>
                          <CreditCard size={18} />
                        </div>
                        <div>
                          <span className="text-sm font-bold block">Cartão de Crédito</span>
                          <p className={`text-xs mt-0.5 ${metodo === 'CREDIT_CARD' ? 'text-white/75' : 'text-[#6E6E73]'}`}>
                            Parcele em até {installmentOptions[installmentOptions.length - 1]?.parcelas || 1}x (até 2x sem juros)
                          </p>
                        </div>
                      </div>
                    </button>
                  </div>

                  {/* Seletor de parcelas (Cartão) */}
                  {metodo === 'CREDIT_CARD' && installmentOptions.length > 0 && (
                    <div className="mt-3 rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-3.5 space-y-1.5">
                      <label className="block text-xs font-bold text-[#1D1D1F]">
                        Parcelamento
                      </label>
                      <select
                        value={parcelas}
                        onChange={(e) => setParcelas(Number(e.target.value))}
                        className="w-full rounded-xl border border-black/[0.1] bg-white px-3 py-2.5 text-sm font-semibold text-[#1D1D1F] outline-none"
                      >
                        {installmentOptions.map((opt) => (
                          <option key={opt.parcelas} value={opt.parcelas}>
                            {opt.parcelas}x de {formatBRL(opt.valorParcela)}
                            {opt.semJuros
                              ? ' (sem juros)'
                              : ` (total ${formatBRL(opt.totalComJuros)})`}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submetendo}
                  className="w-full rounded-2xl bg-[#1D1D1F] hover:bg-black py-4 text-sm font-bold text-[#FFD60A] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {submetendo ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>Gerando cobrança segura...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={16} />
                      <span>
                        {metodo === 'PIX'
                          ? `Gerar Pix de ${formatBRL(link.valor_cobrado)}`
                          : `Pagar ${formatBRL(selectedPlan.totalComJuros)} no Cartão`}
                      </span>
                    </>
                  )}
                </button>
              </form>
            )}
          </section>
        )}
      </div>

      <footer className="mt-8 text-center text-xs text-[#86868B]">
        <BrandWordmark variant="light" /> • Pagamento protegido • © 2024
      </footer>
    </div>
  )
}
