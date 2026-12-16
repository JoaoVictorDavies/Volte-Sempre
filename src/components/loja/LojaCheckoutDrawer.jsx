import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  MapPin,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react'
import {
  CARD_INTEREST_FREE_MAX,
  computeCardInstallmentOptions,
  computeCardInstallmentPlan,
  evaluateStoreCart,
  matchDeliveryArea,
} from '../../../lib/sitePromocoesEngine'

function formatBRL(v) {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export default function LojaCheckoutDrawer({
  aberto,
  onFechar,
  site,
  produtos = [],
  promocoes = [],
  areasEntrega = [],
  carrinho = [],
  onAlterarQtd,
  onRemoverItem,
  onLimparCarrinho,
  onRefreshVitrine,
}) {
  const [modalidade, setModalidade] = useState(() => (site?.retirada_valida ? 'retirada' : 'entrega'))
  const [cidadeInput, setCidadeInput] = useState('')
  const [bairroInput, setBairroInput] = useState('')
  const [cupomInput, setCupomInput] = useState('')
  const [cupomAplicadoInput, setCupomAplicadoInput] = useState('')

  const [clienteNome, setClienteNome] = useState('')
  const [clienteCpfCnpj, setClienteCpfCnpj] = useState('')
  const [clienteTelefone, setClienteTelefone] = useState('')
  const [clienteEmail, setClienteEmail] = useState('')
  const [logradouro, setLogradouro] = useState('')
  const [numero, setNumero] = useState('')
  const [complemento, setComplemento] = useState('')
  const [cep, setCep] = useState('')

  const [metodoPagamento, setMetodoPagamento] = useState('PIX')
  const [parcelas, setParcelas] = useState(1)
  const [validacaoRemota, setValidacaoRemota] = useState(null)
  const [criandoPedido, setCriandoPedido] = useState(false)
  const [erroCheckout, setErroCheckout] = useState('')
  const [pedidoGerado, setPedidoGerado] = useState(null)
  const [copiadoPix, setCopiadoPix] = useState(false)
  const [consultandoStatus, setConsultandoStatus] = useState(false)

  const productsById = useMemo(() => {
    const map = new Map()
    for (const p of produtos) {
      map.set(p.id, p)
      if (Array.isArray(p.variacoes)) {
        for (const v of p.variacoes) map.set(v.id, v)
      }
    }
    return map
  }, [produtos])

  const entregaMatch = useMemo(
    () => matchDeliveryArea(areasEntrega, cidadeInput, bairroInput),
    [areasEntrega, bairroInput, cidadeInput],
  )
  const areaEntregaSelecionada = entregaMatch.matched

  const avaliacaoLocal = useMemo(
    () => evaluateStoreCart({
      items: carrinho.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade })),
      productsById,
      promocoes,
      cupomCodigo: cupomAplicadoInput,
      modalidade,
      areaEntrega: areaEntregaSelecionada,
    }),
    [areaEntregaSelecionada, carrinho, cupomAplicadoInput, modalidade, productsById, promocoes],
  )

  const resumo = validacaoRemota || avaliacaoLocal
  const opcoesParcelamento = useMemo(
    () => computeCardInstallmentOptions(resumo.total),
    [resumo.total],
  )
  const planoCartao = useMemo(
    () => computeCardInstallmentPlan(resumo.total, parcelas),
    [parcelas, resumo.total],
  )
  const totalFinalComPagamento = metodoPagamento === 'CREDIT_CARD'
    ? planoCartao.totalComJuros
    : resumo.total

  // Validação autoritativa no backend sempre que sacola, cupom ou região mudar
  useEffect(() => {
    if (!aberto || !site?.slug || carrinho.length === 0 || pedidoGerado) return undefined
    let active = true
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/site-publico', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'validar_carrinho',
            slug: site.slug,
            itens: carrinho.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade })),
            cupom_codigo: cupomAplicadoInput,
            modalidade,
            area_entrega_id: areaEntregaSelecionada?.id || null,
            cidade: cidadeInput,
            bairro: bairroInput,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (active && res.ok && data?.resumo) {
          setValidacaoRemota(data.resumo)
        }
      } catch {
        // fallback permanece com avaliacaoLocal
      }
    }, 280)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [
    aberto,
    areaEntregaSelecionada?.id,
    bairroInput,
    carrinho,
    cidadeInput,
    cupomAplicadoInput,
    modalidade,
    pedidoGerado,
    site?.slug,
  ])

  const consultarStatusPedido = useCallback(async ({ quiet = false } = {}) => {
    if (!pedidoGerado?.id || !pedidoGerado?.token_acesso) return
    if (!quiet) setConsultandoStatus(true)
    try {
      const res = await fetch('/api/site-publico', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'consultar_pedido',
          pedido_id: pedidoGerado.id,
          token_acesso: pedidoGerado.token_acesso,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data?.pedido) {
        setPedidoGerado(data.pedido)
        if (data.pedido.status_pagamento === 'pago') {
          onLimparCarrinho?.()
          onRefreshVitrine?.()
        }
      }
    } finally {
      if (!quiet) setConsultandoStatus(false)
    }
  }, [onLimparCarrinho, onRefreshVitrine, pedidoGerado?.id, pedidoGerado?.token_acesso])

  useEffect(() => {
    if (!aberto || !pedidoGerado || pedidoGerado.status_pagamento !== 'pendente') return undefined
    const timer = window.setInterval(() => {
      void consultarStatusPedido({ quiet: true })
    }, 5000)
    return () => window.clearInterval(timer)
  }, [aberto, consultarStatusPedido, pedidoGerado])

  if (!aberto) return null

  const handleFinalizarPedido = async (e) => {
    e.preventDefault()
    if (criandoPedido || carrinho.length === 0) return
    setErroCheckout('')
    setCriandoPedido(true)

    try {
      const response = await fetch('/api/site-publico', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'criar_checkout',
          slug: site.slug,
          itens: carrinho.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade })),
          cupom_codigo: cupomAplicadoInput,
          modalidade,
          area_entrega_id: areaEntregaSelecionada?.id || null,
          metodo_pagamento: metodoPagamento,
          parcelas: metodoPagamento === 'CREDIT_CARD' ? planoCartao.parcelas : 1,
          cliente: {
            nome: clienteNome,
            cpf_cnpj: clienteCpfCnpj,
            telefone: clienteTelefone,
            email: clienteEmail,
          },
          endereco: {
            cidade: cidadeInput || areaEntregaSelecionada?.cidade || '',
            bairro: bairroInput,
            logradouro,
            numero,
            complemento,
            cep,
          },
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (response.status === 409) {
          onRefreshVitrine?.()
        }
        throw new Error(data?.error || 'Não foi possível concluir o checkout agora.')
      }

      setPedidoGerado(data.pedido)
      onLimparCarrinho?.()
      onRefreshVitrine?.()
    } catch (error) {
      setErroCheckout(error?.message || 'Erro ao finalizar pedido.')
    } finally {
      setCriandoPedido(false)
    }
  }

  const copiarPix = async () => {
    if (!pedidoGerado?.pix_copia_cola) return
    try {
      await navigator.clipboard.writeText(pedidoGerado.pix_copia_cola)
      setCopiadoPix(true)
      window.setTimeout(() => setCopiadoPix(false), 2200)
    } catch {
      // ignore
    }
  }

  const comprasLiberadas = Boolean(site?.compras_liberadas)
  const podePagar = Boolean(
    comprasLiberadas
    && carrinho.length > 0
    && resumo.stockErrors?.length === 0
    && ((modalidade === 'retirada' && site?.retirada_valida)
      || (modalidade === 'entrega' && areaEntregaSelecionada && resumo.entregaLiberada)),
  )

  return (
    <div className="fixed inset-0 z-[100] flex justify-end">
      <div onClick={onFechar} className="absolute inset-0 bg-black/50 backdrop-blur-xs" />

      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl border-l border-black/[0.08]">
        <header className="px-5 py-4 border-b border-black/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center">
              <ShoppingBag size={17} />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#1D1D1F]">
                {pedidoGerado ? `Pedido ${pedidoGerado.codigo_pedido}` : 'Sua Sacola'}
              </h2>
              <p className="text-[11px] text-[#6E6E73]">
                {pedidoGerado
                  ? 'Pagamento seguro processado com estoque reservado'
                  : `${carrinho.reduce((s, i) => s + i.quantidade, 0)} item(ns) • ${site?.nome_exibicao}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onFechar}
            className="p-2 rounded-xl text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7] cursor-pointer"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
          {pedidoGerado ? (
            /* TELA DE PAGAMENTO / CONFIRMAÇÃO DO PEDIDO */
            <div className="space-y-5">
              {pedidoGerado.status_pagamento === 'pago' ? (
                <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-6 text-center space-y-3">
                  <CheckCircle2 size={38} className="mx-auto text-emerald-600" />
                  <h3 className="text-lg font-bold text-emerald-950">Pagamento Confirmado!</h3>
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    Seu pedido <strong>{pedidoGerado.codigo_pedido}</strong> já entrou em preparo na loja{' '}
                    <strong>{site?.nome_exibicao}</strong>.
                  </p>
                </div>
              ) : pedidoGerado.status_pagamento === 'expirado' || pedidoGerado.status_pagamento === 'cancelado' ? (
                <div className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-center space-y-2">
                  <AlertTriangle size={34} className="mx-auto text-rose-600" />
                  <h3 className="text-base font-bold text-rose-900">Pedido cancelado ou expirado</h3>
                  <p className="text-xs text-rose-800">
                    Os itens reservados retornaram ao estoque da loja. Você pode montar uma nova sacola se desejar.
                  </p>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] p-4 flex items-start gap-3">
                    <QrCode size={20} className="text-[#9B7413] shrink-0 mt-0.5" />
                    <div className="text-xs text-[#1D1D1F] leading-relaxed">
                      <p className="font-bold">Estoque reservado para você!</p>
                      <p className="text-[#6E6E73] mt-0.5">
                        Conclua o pagamento abaixo para confirmar o pedido de <strong>{formatBRL(pedidoGerado.total)}</strong>.
                      </p>
                    </div>
                  </div>

                  {pedidoGerado.metodo_pagamento === 'PIX' && (pedidoGerado.pix_qr_code || pedidoGerado.pix_copia_cola) && (
                    <div className="rounded-3xl border border-black/[0.08] bg-white p-5 text-center space-y-4">
                      {pedidoGerado.pix_qr_code && (
                        <img
                          src={`data:image/png;base64,${pedidoGerado.pix_qr_code}`}
                          alt="QR Code Pix"
                          className="w-48 h-48 mx-auto rounded-2xl border border-black/[0.08] p-2 bg-white"
                        />
                      )}
                      {pedidoGerado.pix_copia_cola && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                            Pix Copia e Cola
                          </p>
                          <div className="rounded-xl bg-[#F5F5F7] p-2.5 text-[11px] font-mono break-all text-[#1D1D1F] max-h-20 overflow-y-auto">
                            {pedidoGerado.pix_copia_cola}
                          </div>
                          <button
                            type="button"
                            onClick={() => void copiarPix()}
                            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black py-3 text-xs font-bold text-[#FFD60A] cursor-pointer"
                          >
                            {copiadoPix ? <Check size={14} /> : <Copy size={14} />}
                            <span>{copiadoPix ? 'Código Pix copiado!' : 'Copiar código Pix'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {(pedidoGerado.asaas_invoice_url || pedidoGerado.asaas_bank_slip_url) && (
                    <a
                      href={pedidoGerado.asaas_invoice_url}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black py-3.5 px-5 text-xs sm:text-sm font-bold text-[#FFD60A]"
                    >
                      <span>
                        {pedidoGerado.metodo_pagamento === 'CREDIT_CARD'
                          ? 'Abrir checkout seguro de Cartão (Asaas)'
                          : 'Abrir fatura externa'}
                      </span>
                      <ExternalLink size={15} />
                    </a>
                  )}

                  <button
                    type="button"
                    disabled={consultandoStatus}
                    onClick={() => void consultarStatusPedido()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200 py-3 text-xs font-bold text-[#1D1D1F] cursor-pointer"
                  >
                    {consultandoStatus ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    <span>Já paguei • Verificar confirmação</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setPedidoGerado(null)
                  onFechar()
                }}
                className="w-full rounded-2xl border border-black/[0.08] py-3 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] cursor-pointer"
              >
                Voltar para a vitrine
              </button>
            </div>
          ) : carrinho.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <ShoppingBag size={36} className="mx-auto text-[#86868B]" />
              <p className="text-sm font-bold text-[#1D1D1F]">Sua sacola está vazia</p>
              <p className="text-xs text-[#6E6E73]">
                Adicione produtos disponíveis da loja para calcular desconto VIP e entrega.
              </p>
            </div>
          ) : (
            <form id="loja-checkout-form" onSubmit={handleFinalizarPedido} className="space-y-5">
              {!comprasLiberadas && (
                <div className="rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] p-3.5 text-xs text-[#1D1D1F] leading-relaxed">
                  <p className="font-bold">Compras online em liberação</p>
                  <p className="text-[#6E6E73] mt-0.5">
                    {site?.motivo_bloqueio_compras
                      || 'Esta loja está concluindo a ativação dos pagamentos online e será liberada para compras em breve.'}
                  </p>
                </div>
              )}

              {/* Lista de Itens */}
              <div className="space-y-2.5">
                {carrinho.map((item) => {
                  const prod = productsById.get(item.produto_id) || item
                  const maxEstoque = Number(prod.estoque || 0)
                  const unitPrice = prod.preco_vip && prod.preco_vip < prod.preco_venda
                    ? prod.preco_vip
                    : prod.preco_venda

                  return (
                    <div
                      key={item.produto_id}
                      className="rounded-2xl border border-black/[0.08] bg-[#FAFAFA] p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#1D1D1F] truncate">{prod.nome}</p>
                        <p className="text-[11px] text-[#6E6E73] mt-0.5">
                          {formatBRL(unitPrice)} un. • Saldo: {maxEstoque}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="inline-flex items-center rounded-xl bg-white border border-black/[0.08]">
                          <button
                            type="button"
                            onClick={() => onAlterarQtd(item.produto_id, item.quantidade - 1)}
                            className="p-1.5 text-[#1D1D1F] cursor-pointer"
                          >
                            <Minus size={12} />
                          </button>
                          <span className="w-6 text-center text-xs font-bold">{item.quantidade}</span>
                          <button
                            type="button"
                            disabled={item.quantidade >= maxEstoque}
                            onClick={() => onAlterarQtd(item.produto_id, item.quantidade + 1)}
                            className="p-1.5 text-[#1D1D1F] disabled:opacity-30 cursor-pointer"
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoverItem(item.produto_id)}
                          className="p-1.5 text-[#86868B] hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              {resumo.stockErrors?.length > 0 && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                  {resumo.stockErrors[0]}
                </div>
              )}

              {/* Cupom VIP */}
              <div className="rounded-2xl border border-[#F4D03F]/70 bg-[#FFFDF2] p-3.5 space-y-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#7A5D00] flex items-center gap-1.5">
                  <Sparkles size={12} /> Cupom VIP
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#86868B]" />
                    <input
                      type="text"
                      value={cupomInput}
                      onChange={(e) => setCupomInput(e.target.value.toUpperCase())}
                      placeholder="Digite seu código VIP"
                      className="w-full rounded-xl border border-black/[0.1] bg-white py-2 pl-8 pr-3 text-xs font-mono font-bold uppercase outline-none focus:border-[#1D1D1F]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setCupomAplicadoInput(cupomInput.trim().toUpperCase())}
                    className="rounded-xl bg-[#1D1D1F] px-3.5 py-2 text-xs font-bold text-[#FFD60A] cursor-pointer"
                  >
                    Aplicar
                  </button>
                </div>
                {resumo.cupomAplicado && (
                  <p className="text-[11px] font-bold text-emerald-700">
                    Cupom {resumo.cupomAplicado} aplicado com sucesso!
                  </p>
                )}
                {resumo.cupomErro && (
                  <p className="text-[11px] font-semibold text-amber-800">{resumo.cupomErro}</p>
                )}
              </div>

              {/* Retirada vs Entrega Local */}
              <div className="space-y-3">
                <p className="text-xs font-bold text-[#1D1D1F]">Como deseja receber?</p>
                {!site?.retirada_valida && areasEntrega.length === 0 ? (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                    Esta loja ainda está finalizando as configurações de retirada no local e entrega regional.
                  </div>
                ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {site?.retirada_valida && (
                    <button
                      type="button"
                      onClick={() => setModalidade('retirada')}
                      className={`rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                        modalidade === 'retirada'
                          ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                          : 'border-black/[0.1] bg-[#F5F5F7] text-[#1D1D1F]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <MapPin size={14} /> Retirada no local
                      </div>
                      <p className={`text-[10px] mt-1 ${modalidade === 'retirada' ? 'text-white/75' : 'text-[#6E6E73]'}`}>
                        Grátis na loja
                      </p>
                    </button>
                  )}

                  {areasEntrega.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setModalidade('entrega')}
                      className={`rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                        modalidade === 'entrega'
                          ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                          : 'border-black/[0.1] bg-[#F5F5F7] text-[#1D1D1F]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Truck size={14} /> Entrega local
                      </div>
                      <p className={`text-[10px] mt-1 ${modalidade === 'entrega' ? 'text-white/75' : 'text-[#6E6E73]'}`}>
                        Consulte sua cidade
                      </p>
                    </button>
                  )}
                </div>
                )}

                {modalidade === 'retirada' && site?.endereco_retirada && (
                  <div className="rounded-2xl bg-[#F5F5F7] p-3 text-xs text-[#1D1D1F]">
                    <p className="font-semibold">Retirar em: {site.endereco_retirada}</p>
                    {site.instrucoes_retirada && (
                      <p className="text-[11px] text-[#6E6E73] mt-0.5">{site.instrucoes_retirada}</p>
                    )}
                  </div>
                )}

                {modalidade === 'entrega' && (
                  <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-3.5 space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {areasEntrega.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setCidadeInput(a.cidade)}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            areaEntregaSelecionada?.id === a.id
                              ? 'bg-[#1D1D1F] text-[#FFD60A]'
                              : 'bg-white border border-black/[0.08] text-[#1D1D1F]'
                          }`}
                        >
                          {a.cidade}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={cidadeInput}
                        onChange={(e) => setCidadeInput(e.target.value)}
                        placeholder="Sua cidade *"
                        className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs outline-none"
                      />
                      <input
                        type="text"
                        value={bairroInput}
                        onChange={(e) => setBairroInput(e.target.value)}
                        placeholder="Seu bairro"
                        className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs outline-none"
                      />
                    </div>

                    {cidadeInput.trim() && !areaEntregaSelecionada && (
                      <p className="text-xs font-semibold text-rose-700">
                        Ainda não realizamos entrega local para "{cidadeInput}". Selecione uma cidade atendida acima ou opte por Retirada no Local.
                      </p>
                    )}

                    {areaEntregaSelecionada && (
                      <div className="rounded-xl bg-white border border-black/[0.08] p-2.5 text-xs space-y-1">
                        <div className="flex justify-between font-semibold text-[#1D1D1F]">
                          <span>Entrega em {areaEntregaSelecionada.cidade}</span>
                          <span>
                            {resumo.freteGratisAplicado || Number(areaEntregaSelecionada.taxa_entrega || 0) === 0
                              ? 'Grátis'
                              : formatBRL(areaEntregaSelecionada.taxa_entrega)}
                          </span>
                        </div>
                        {!resumo.entregaLiberada && resumo.faltaParaMinimoEntrega > 0 && (
                          <p className="text-[11px] font-bold text-amber-800">
                            Falta {formatBRL(resumo.faltaParaMinimoEntrega)} em produtos para liberar entrega nesta região (mínimo {formatBRL(areaEntregaSelecionada.valor_minimo_pedido)}).
                          </p>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        value={logradouro}
                        onChange={(e) => setLogradouro(e.target.value)}
                        placeholder="Rua / Avenida *"
                        className="col-span-2 rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs outline-none"
                      />
                      <input
                        type="text"
                        required
                        value={numero}
                        onChange={(e) => setNumero(e.target.value)}
                        placeholder="Número *"
                        className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={complemento}
                        onChange={(e) => setComplemento(e.target.value)}
                        placeholder="Complemento"
                        className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs outline-none"
                      />
                      <input
                        type="text"
                        value={cep}
                        onChange={(e) => setCep(e.target.value)}
                        placeholder="CEP"
                        className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Dados do Comprador */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold text-[#1D1D1F]">Seus dados para o pedido</p>
                <input
                  type="text"
                  required
                  value={clienteNome}
                  onChange={(e) => setClienteNome(e.target.value)}
                  placeholder="Nome completo *"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2.5 text-xs sm:text-sm outline-none focus:bg-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={clienteCpfCnpj}
                    onChange={(e) => setClienteCpfCnpj(e.target.value)}
                    placeholder="CPF ou CNPJ *"
                    className="rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2.5 text-xs font-mono outline-none focus:bg-white"
                  />
                  <input
                    type="text"
                    required
                    value={clienteTelefone}
                    onChange={(e) => setClienteTelefone(e.target.value)}
                    placeholder="WhatsApp (DDD) *"
                    className="rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2.5 text-xs outline-none focus:bg-white"
                  />
                </div>
                <input
                  type="email"
                  value={clienteEmail}
                  onChange={(e) => setClienteEmail(e.target.value)}
                  placeholder="E-mail (opcional para comprovante)"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2.5 text-xs outline-none focus:bg-white"
                />
              </div>

              {/* Forma de Pagamento (Pix em destaque no topo + Cartão sem Boleto) */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold text-[#1D1D1F]">Pagamento</p>

                <button
                  type="button"
                  onClick={() => setMetodoPagamento('PIX')}
                  className={`w-full rounded-2xl border p-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    metodoPagamento === 'PIX'
                      ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                      : 'border-black/[0.1] bg-[#FFFDF2] text-[#1D1D1F]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        metodoPagamento === 'PIX'
                          ? 'bg-[#FFD60A] text-[#17140A]'
                          : 'bg-[#1D1D1F] text-[#FFD60A]'
                      }`}
                    >
                      <QrCode size={17} />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold">Pix</span>
                        <span className="rounded-full bg-[#FFD60A] px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#17140A]">
                          Recomendado
                        </span>
                      </div>
                      <p className={`text-[11px] mt-0.5 ${metodoPagamento === 'PIX' ? 'text-white/75' : 'text-[#6E6E73]'}`}>
                        Aprovação imediata com QR Code e Copia e Cola
                      </p>
                    </div>
                  </div>
                  <span className={`text-xs font-bold shrink-0 ${metodoPagamento === 'PIX' ? 'text-[#FFD60A]' : 'text-[#1D1D1F]'}`}>
                    {formatBRL(resumo.total)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setMetodoPagamento('CREDIT_CARD')}
                  className={`w-full rounded-2xl border p-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    metodoPagamento === 'CREDIT_CARD'
                      ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                      : 'border-black/[0.08] bg-[#F5F5F7] text-[#1D1D1F]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        metodoPagamento === 'CREDIT_CARD'
                          ? 'bg-[#FFD60A] text-[#17140A]'
                          : 'bg-white border border-black/[0.08] text-[#1D1D1F]'
                      }`}
                    >
                      <CreditCard size={17} />
                    </div>
                    <div>
                      <span className="text-xs sm:text-sm font-bold">Cartão de Crédito</span>
                      <p className={`text-[11px] mt-0.5 ${metodoPagamento === 'CREDIT_CARD' ? 'text-white/75' : 'text-[#6E6E73]'}`}>
                        Sem juros em até {CARD_INTEREST_FREE_MAX}x • Parcelado em até {opcoesParcelamento[opcoesParcelamento.length - 1]?.parcelas || 1}x com juros do cartão
                      </p>
                    </div>
                  </div>
                </button>

                {metodoPagamento === 'CREDIT_CARD' && opcoesParcelamento.length > 0 && (
                  <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-3.5 space-y-2">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                      Escolha o parcelamento
                    </label>
                    <select
                      value={planoCartao.parcelas}
                      onChange={(e) => setParcelas(Number(e.target.value) || 1)}
                      className="w-full rounded-xl border border-black/[0.1] bg-white px-3 py-2.5 text-xs font-semibold text-[#1D1D1F] outline-none"
                    >
                      {opcoesParcelamento.map((opt) => (
                        <option key={opt.parcelas} value={opt.parcelas}>
                          {opt.parcelas}x de {formatBRL(opt.valorParcela)}{' '}
                          {opt.semJuros
                            ? 'sem juros'
                            : `(com encargos • total ${formatBRL(opt.totalComJuros)})`}
                        </option>
                      ))}
                    </select>
                    {!planoCartao.semJuros && planoCartao.valorJuros > 0 && (
                      <p className="text-[11px] text-[#6E6E73]">
                        Parcelamentos acima de {CARD_INTEREST_FREE_MAX}x incluem acréscimo de {planoCartao.taxaJurosPercent}% ({formatBRL(planoCartao.valorJuros)}) da operadora.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {erroCheckout && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                  {erroCheckout}
                </div>
              )}
            </form>
          )}
        </div>

        {/* Rodapé do Carrinho */}
        {!pedidoGerado && carrinho.length > 0 && (
          <footer className="border-t border-black/[0.08] bg-white p-5 space-y-3 shrink-0">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-[#6E6E73]">
                <span>Subtotal</span>
                <span>{formatBRL(resumo.subtotal)}</span>
              </div>
              {resumo.descontoVip > 0 && (
                <div className="flex justify-between font-bold text-emerald-700">
                  <span>
                    Benefício VIP {resumo.promocaoAplicada?.nome ? `(${resumo.promocaoAplicada.nome})` : ''}
                  </span>
                  <span>-{formatBRL(resumo.descontoVip)}</span>
                </div>
              )}
              {modalidade === 'entrega' && (
                <div className="flex justify-between text-[#6E6E73]">
                  <span>Entrega</span>
                  <span>{resumo.freteGratisAplicado || resumo.taxaEntrega === 0 ? 'Grátis' : formatBRL(resumo.taxaEntrega)}</span>
                </div>
              )}
              {metodoPagamento === 'CREDIT_CARD' && planoCartao.valorJuros > 0 && (
                <div className="flex justify-between text-[#6E6E73]">
                  <span>Encargos de parcelamento ({planoCartao.parcelas}x)</span>
                  <span>+{formatBRL(planoCartao.valorJuros)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-[#1D1D1F] pt-1.5 border-t border-black/[0.06]">
                <span>Total</span>
                <span>{formatBRL(totalFinalComPagamento)}</span>
              </div>
            </div>

            <button
              type="submit"
              form="loja-checkout-form"
              disabled={!podePagar || criandoPedido}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black py-3.5 px-5 text-xs sm:text-sm font-bold text-[#FFD60A] transition-colors disabled:opacity-45 cursor-pointer"
            >
              {criandoPedido ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
              <span>
                {!comprasLiberadas
                  ? 'Compras online em ativação'
                  : criandoPedido
                    ? 'Reservando estoque e gerando pagamento...'
                    : metodoPagamento === 'CREDIT_CARD' && planoCartao.parcelas > 1
                      ? `Pagar ${planoCartao.parcelas}x de ${formatBRL(planoCartao.valorParcela)}`
                      : `Finalizar pedido • ${formatBRL(totalFinalComPagamento)}`}
              </span>
            </button>
          </footer>
        )}
      </aside>
    </div>
  )
}
