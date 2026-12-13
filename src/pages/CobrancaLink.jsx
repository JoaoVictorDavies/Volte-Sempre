import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  ExternalLink,
  Link2,
  Loader2,
  MessageCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { hasPermission } from '../constants/permissions'
import { authorizedFetch } from '../services/apiAuth'
import { buildWhatsappChargeUrl, formatBRL } from '../../lib/cobrancaLinkEngine'
import BrandWordmark from '../components/BrandWordmark'
import SiteRecebimentosTab from '../components/site/SiteRecebimentosTab'

const STATUS_LINK_UI = {
  aguardando_cliente: {
    label: 'Aguardando cliente',
    cls: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  aguardando_pagamento: {
    label: 'Aguardando pagamento',
    cls: 'bg-blue-50 text-blue-800 border border-blue-200',
  },
  pago: {
    label: 'Pago',
    cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  expirado: {
    label: 'Expirado',
    cls: 'bg-gray-100 text-[#6E6E73] border border-black/[0.06]',
  },
  cancelado: {
    label: 'Cancelado',
    cls: 'bg-gray-100 text-[#6E6E73] border border-black/[0.06]',
  },
  estornado: {
    label: 'Estornado',
    cls: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
}

function WhatsAppIcon({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
      <path d="M9.5 9.2c.2-.4.4-.5.7-.5h.5c.2 0 .4.1.5.4l.7 1.6c.1.2 0 .5-.2.7l-.4.4c-.1.1-.2.3-.1.5.4.8 1.2 1.6 2 2 .2.1.4 0 .5-.1l.4-.4c.2-.2.5-.3.7-.2l1.6.7c.3.1.4.3.4.5v.5c0 .3-.1.5-.5.7-.5.3-1.3.4-2.1.1-1.9-.6-3.7-2.4-4.3-4.3-.3-.8-.2-1.6.1-2.1Z" />
    </svg>
  )
}

export default function CobrancaLink() {
  const { profile } = useAuth()
  const isOwner = profile?.role === 'dono'
  const podePdv = isOwner || hasPermission(profile, 'pdv')
  const podeFiado = isOwner || hasPermission(profile, 'fiado')
  const temAcesso = isOwner || podePdv || podeFiado

  const [carregando, setCarregando] = useState(temAcesso)
  const [erro, setErro] = useState('')
  const [painel, setPainel] = useState(null)
  const [copiadoId, setCopiadoId] = useState('')
  const [cancelandoId, setCancelandoId] = useState('')
  const [verConfigAsaas, setVerConfigAsaas] = useState(false)
  const ativacaoRef = useRef(null)

  const carregarPainel = useCallback(async () => {
    setErro('')
    try {
      const response = await authorizedFetch('/api/cobranca-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'obter_painel_link' }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data?.error || 'Não foi possível carregar o painel de Cobrança por Link.')
      }
      setPainel(data)
    } catch (error) {
      setErro(error?.message || 'Erro ao carregar Cobrança por Link.')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    if (!temAcesso) {
      return undefined
    }
    let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      await carregarPainel()
    })
    return () => { active = false }
  }, [carregarPainel, temAcesso])

  const handleCopiar = async (link) => {
    try {
      await navigator.clipboard.writeText(link.url_pagamento)
      setCopiadoId(link.id)
      window.setTimeout(() => {
        setCopiadoId((prev) => (prev === link.id ? '' : prev))
      }, 2200)
    } catch {
      // ignora erro de clipboard em contexto restrito
    }
  }

  const handleCancelarLink = async (link) => {
    if (!link?.id || cancelandoId) return
    setCancelandoId(link.id)
    setErro('')
    try {
      const response = await authorizedFetch('/api/cobranca-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancelar_link', link_id: link.id }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data?.error || 'Não foi possível cancelar o link.')
      }
      await carregarPainel()
    } catch (error) {
      setErro(error?.message || 'Erro ao cancelar o link.')
    } finally {
      setCancelandoId('')
    }
  }

  const rolarParaAtivacao = () => {
    ativacaoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (!temAcesso) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] px-4 py-12">
        <div className="max-w-xl mx-auto bg-white rounded-3xl border border-black/[0.06] p-8 text-center shadow-2xs space-y-4">
          <h1 className="text-xl font-bold text-[#1D1D1F]">Acesso não liberado</h1>
          <p className="text-sm text-[#6E6E73]">
            Peça ao proprietário da loja permissão de PDV ou Fiado para utilizar a Cobrança por Link.
          </p>
          <Link
            to="/admin-home"
            className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] px-5 py-3 text-xs font-bold text-white"
          >
            <ArrowLeft size={14} /> Voltar para Gerenciar
          </Link>
        </div>
      </div>
    )
  }

  const ativa = Boolean(painel?.ativa)
  const splitPercentual = Number(painel?.split_percentual ?? 5)
  const links = Array.isArray(painel?.links) ? painel.links : []

  return (
    <div className="min-h-screen bg-[#F5F5F7] px-4 py-8 sm:py-12">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Topo de navegação */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/admin-home"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6E6E73] hover:text-[#1D1D1F] transition-colors"
          >
            <ArrowLeft size={16} />
            <span>Voltar para Gerenciar</span>
          </Link>

          <button
            type="button"
            disabled={carregando}
            onClick={() => void carregarPainel()}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-black/[0.08] bg-white px-4 py-2 text-xs font-bold text-[#1D1D1F] hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={carregando ? 'animate-spin' : ''} />
            <span>Atualizar</span>
          </button>
        </div>

        {/* Hero / Convencimento WhatsApp */}
        <section
          className="rounded-3xl bg-white border border-black/[0.06] p-6 sm:p-9 space-y-7"
          style={{ boxShadow: '0 4px 28px rgba(0,0,0,0.06)' }}
        >
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
            <div className="space-y-3.5 max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                <WhatsAppIcon size={14} />
                <span>Cobrança por Link • WhatsApp</span>
              </div>

              <h1
                className="text-3xl sm:text-4xl font-bold text-[#1D1D1F] leading-tight"
                style={{ letterSpacing: '-0.025em' }}
              >
                Mande o link da cobrança no WhatsApp
              </h1>

              <p className="text-sm sm:text-base text-[#6E6E73] leading-relaxed">
                Gere links direto do PDV e envie aos clientes no WhatsApp. Perfeito para cobrar clientes devedores no fiado ou fechar vendas à distância com Pix e Cartão de Crédito.
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="w-16 h-16 rounded-3xl bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center shadow-lg">
                <WhatsAppIcon size={30} />
              </div>
            </div>
          </div>

          {/* Pilares de Transparência Comercial */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-black/[0.06] bg-[#F5F5F7] p-5 space-y-2">
              <div className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white text-[#1D1D1F] shadow-2xs">
                <ShieldCheck size={18} />
              </div>
              <h2 className="text-sm font-bold text-[#1D1D1F]">Zero mensalidade extra</h2>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Nenhuma assinatura adicional para usar no PDV ou no Fiado. Você só paga quando o cliente pagar o link.
              </p>
            </div>

            <div className="rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] p-5 space-y-2">
              <div className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#1D1D1F] text-[#FFD60A]">
                <CreditCard size={18} />
              </div>
              <h2 className="text-sm font-bold text-[#1D1D1F]">Apenas {splitPercentual}% por cobrança paga</h2>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                A própria Volte absorve todas as taxas do Asaas para você. Sem tarifas escondidas nem surpresas no extrato.
              </p>
            </div>

            <div className="rounded-2xl border border-black/[0.06] bg-[#F5F5F7] p-5 space-y-2">
              <div className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white text-emerald-700 shadow-2xs">
                <Sparkles size={18} />
              </div>
              <h2 className="text-sm font-bold text-[#1D1D1F]">Repasse os {splitPercentual}% se quiser</h2>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Em cada cobrança você escolhe absorver ou repassar os {splitPercentual}% ao cliente — perfeito para receber fiado sem perder margem.
              </p>
            </div>
          </div>

          {/* CTA de status / Ativação */}
          {!carregando && (
            ativa ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <CheckCircle2 size={20} />
                    </div>
                    <div>
                      <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                        Função liberada na loja
                      </span>
                      <h3 className="text-base font-bold text-[#1D1D1F] mt-1">
                        Cobrança por Link ativa no PDV e no Fiado
                      </h3>
                      <p className="text-xs text-emerald-950/80 mt-0.5 leading-relaxed">
                        {painel?.tem_site
                          ? 'Sua subconta Asaas já está aprovada e integrada automaticamente entre o Site Próprio, PDV e Fiado.'
                          : 'Sua conta de recebimentos Asaas está aprovada e pronta para receber Pix e Cartão de Crédito.'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Atalhos prontos para usar na prática */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {podePdv && (
                    <Link
                      to="/caixa"
                      className="group flex items-center justify-between gap-3 rounded-2xl bg-[#1D1D1F] hover:bg-black p-4 text-white transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-white/10 text-[#FFD60A] flex items-center justify-center shrink-0">
                          <ShoppingBag size={18} />
                        </div>
                        <div>
                          <p className="text-sm font-bold">Usar agora no PDV</p>
                          <p className="text-xs text-white/70">Finalize vendas com link, WhatsApp e QR Code</p>
                        </div>
                      </div>
                      <ArrowRight size={16} className="text-[#FFD60A] shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  )}

                  {podeFiado && (
                    <Link
                      to="/fiado"
                      className="group flex items-center justify-between gap-3 rounded-2xl bg-white border border-black/[0.08] hover:border-black/25 p-4 text-[#1D1D1F] transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                          <Users size={18} />
                        </div>
                        <div>
                          <p className="text-sm font-bold">Cobrar no Fiado</p>
                          <p className="text-xs text-[#6E6E73]">Envie link no WhatsApp com baixa automática</p>
                        </div>
                      </div>
                      <ArrowRight size={16} className="text-[#1D1D1F] shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#9B7413]">
                    {painel?.asaas_conta?.recebimento_pronto
                      ? 'Subconta criada — aguardando aprovação no Asaas'
                      : 'Ativação rápida em 2 minutos'}
                  </p>
                  <p className="text-sm font-semibold text-[#1D1D1F] mt-1">
                    {isOwner
                      ? 'Configure sua subconta Asaas abaixo uma única vez para liberar links no PDV, no Fiado e no Site.'
                      : 'Solicite ao proprietário da loja a ativação da conta Asaas nesta tela para liberar os botões de link.'}
                  </p>
                </div>

                {isOwner && (
                  <button
                    type="button"
                    onClick={rolarParaAtivacao}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-3 text-xs font-bold text-[#FFD60A] shrink-0 cursor-pointer transition-colors"
                  >
                    <span>Ver na prática e ativar</span>
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            )
          )}
        </section>

        {erro && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-xs font-semibold text-rose-800">
            {erro}
          </div>
        )}

        {carregando ? (
          <div className="bg-white rounded-3xl border border-black/[0.06] p-10 flex items-center justify-center gap-3 text-sm font-semibold text-[#6E6E73]">
            <Loader2 size={18} className="animate-spin text-[#1D1D1F]" />
            <span>Carregando status dos recebimentos...</span>
          </div>
        ) : (
          <>
            {/* Fluxo de Ativação Asaas (reutilizado do Site Próprio) */}
            <div ref={ativacaoRef} className="space-y-4">
              {ativa ? (
                isOwner && (
                  <div className="bg-white rounded-3xl border border-black/[0.06] overflow-hidden shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setVerConfigAsaas((prev) => !prev)}
                      className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-[#FAFAFA] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center">
                          <CreditCard size={16} />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-[#1D1D1F]">Conta de Recebimentos Asaas (Configuração e Acesso)</p>
                          <p className="text-xs text-[#6E6E73]">
                            Titular: {painel?.asaas_conta?.nome_titular || painel?.loja_nome || 'Configurado'} • Split automático {splitPercentual}%
                          </p>
                        </div>
                      </div>
                      {verConfigAsaas ? <ChevronUp size={18} className="text-[#6E6E73]" /> : <ChevronDown size={18} className="text-[#6E6E73]" />}
                    </button>

                    {verConfigAsaas && (
                      <div className="p-6 pt-2 border-t border-black/[0.06]">
                        <SiteRecebimentosTab
                          asaasConta={painel?.asaas_conta}
                          lojaNome={painel?.loja_nome || ''}
                          ownerEmail={painel?.owner_email || ''}
                          splitPercentual={splitPercentual}
                          contexto="cobranca_link"
                          onAtualizado={carregarPainel}
                        />
                      </div>
                    )}
                  </div>
                )
              ) : isOwner ? (
                <SiteRecebimentosTab
                  asaasConta={painel?.asaas_conta}
                  lojaNome={painel?.loja_nome || ''}
                  ownerEmail={painel?.owner_email || ''}
                  splitPercentual={splitPercentual}
                  contexto="cobranca_link"
                  onAtualizado={carregarPainel}
                />
              ) : null}
            </div>

            {/* Histórico Recente de Links Gerados */}
            <section className="bg-white rounded-3xl border border-black/[0.06] overflow-hidden shadow-2xs">
              <header className="px-6 py-4 border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-2 bg-[#FAFAFA]">
                <div className="flex items-center gap-2.5">
                  <Link2 size={16} className="text-[#1D1D1F]" />
                  <h2 className="text-sm font-bold text-[#1D1D1F]">
                    Últimos links de cobrança gerados
                  </h2>
                </div>
                <span className="text-xs font-medium text-[#86868B]">
                  {links.length} registro(s) recente(s)
                </span>
              </header>

              {links.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-[#F5F5F7] text-[#86868B] flex items-center justify-center mx-auto">
                    <QrCode size={22} />
                  </div>
                  <p className="text-sm font-bold text-[#1D1D1F]">Nenhum link gerado ainda</p>
                  <p className="text-xs text-[#6E6E73] max-w-md mx-auto">
                    Assim que sua subconta Asaas estiver aprovada, você poderá gerar links em 1 clique no PDV ou na ficha de qualquer cliente do Fiado.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.06]">
                  {links.map((item) => {
                    const st = STATUS_LINK_UI[item.status] || STATUS_LINK_UI.aguardando_cliente
                    const pendente = item.status === 'aguardando_cliente' || item.status === 'aguardando_pagamento'
                    const whatsUrl = buildWhatsappChargeUrl({
                      telefone: item.cliente_telefone || '',
                      lojaNome: painel?.loja_nome || 'nossa loja',
                      clienteNome: item.cliente_nome || '',
                      valorCobrado: item.valor_cobrado,
                      linkUrl: item.url_pagamento,
                      origem: item.origem,
                    })

                    return (
                      <div key={item.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FAFAFA] transition-colors">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#1D1D1F]">{item.codigo}</span>
                            <span className="rounded-full bg-[#F5F5F7] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#6E6E73]">
                              {item.origem === 'fiado' ? 'Fiado' : 'PDV'}
                            </span>
                            <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${st.cls}`}>
                              {st.label}
                            </span>
                            {item.repassar_taxa && (
                              <span className="rounded-full bg-[#FFFDF2] border border-[#F4D03F] px-2 py-0.5 text-[10px] font-bold text-[#9B7413]">
                                Taxa {item.taxa_percentual}% repassada
                              </span>
                            )}
                          </div>

                          <p className="text-sm font-semibold text-[#1D1D1F] truncate">
                            {item.cliente_nome
                              ? `${item.cliente_nome} — ${item.descricao || ''}`
                              : (item.descricao || 'Cobrança PDV')}
                          </p>

                          <p className="text-xs text-[#6E6E73] tabular-nums">
                            Valor cobrado: <strong className="text-[#1D1D1F]">{formatBRL(item.valor_cobrado)}</strong>
                            {item.repassar_taxa && (
                              <span> (base loja: {formatBRL(item.valor_base)})</span>
                            )}
                            {' • '}
                            {new Date(item.criado_em).toLocaleString('pt-BR')}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {pendente && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleCopiar(item)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] px-3 py-2 text-xs font-bold text-[#1D1D1F] cursor-pointer"
                              >
                                {copiadoId === item.id ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                                <span>{copiadoId === item.id ? 'Copiado' : 'Copiar link'}</span>
                              </button>

                              <a
                                href={whatsUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-bold text-white transition-colors"
                              >
                                <MessageCircle size={13} />
                                <span>WhatsApp</span>
                              </a>

                              <button
                                type="button"
                                disabled={cancelandoId === item.id}
                                onClick={() => void handleCancelarLink(item)}
                                title="Cancelar link"
                                className="p-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer disabled:opacity-50"
                              >
                                {cancelandoId === item.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                              </button>
                            </>
                          )}

                          <a
                            href={item.url_pagamento}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-xl border border-black/[0.08] bg-[#F5F5F7] hover:bg-gray-200 px-3 py-2 text-xs font-semibold text-[#1D1D1F]"
                          >
                            <span>Abrir</span>
                            <ExternalLink size={12} />
                          </a>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </>
        )}

        <footer className="text-center text-[11px] text-[#86868B] pt-2 pb-6">
          <BrandWordmark variant="light" /> • Cobrança por Link • © 2024
        </footer>
      </div>
    </div>
  )
}
