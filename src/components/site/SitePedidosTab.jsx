import { useMemo, useState } from 'react'
import { MapPin, MessageCircle, Package, ShoppingBag, Truck } from 'lucide-react'
import { authorizedFetch } from '../../services/apiAuth'

function formatBRL(v) {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

const ORDER_STATUS_META = {
  aguardando_pagamento: { label: 'Aguardando pagamento', cls: 'bg-amber-50 text-amber-800 border border-amber-200' },
  pago: { label: 'Pago', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  em_separacao: { label: 'Em separação', cls: 'bg-[#FFFDF2] text-[#7A5D00] border border-[#F4D03F]' },
  pronto_para_retirada: { label: 'Pronto p/ retirada', cls: 'bg-sky-50 text-sky-700 border border-sky-200' },
  saiu_para_entrega: { label: 'Saiu p/ entrega', cls: 'bg-indigo-50 text-indigo-700 border border-indigo-200' },
  entregue: { label: 'Entregue', cls: 'bg-emerald-100 text-emerald-900 border border-emerald-300' },
  cancelado: { label: 'Cancelado', cls: 'bg-rose-50 text-rose-700 border border-rose-200' },
}

export default function SitePedidosTab({ pedidos = [], onRecarregar }) {
  const [filtroStatus, setFiltroStatus] = useState('todos')
  const [atualizandoId, setAtualizandoId] = useState('')
  const [erro, setErro] = useState('')

  const pedidosFiltrados = useMemo(() => {
    if (filtroStatus === 'todos') return pedidos
    return pedidos.filter((p) => p.status_pedido === filtroStatus)
  }, [filtroStatus, pedidos])

  const atualizarStatus = async (pedidoId, novoStatus) => {
    setAtualizandoId(pedidoId)
    setErro('')
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'atualizar_status_pedido',
          pedido_id: pedidoId,
          status_pedido: novoStatus,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível atualizar o pedido.')
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao atualizar status do pedido.')
    } finally {
      setAtualizandoId('')
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-3xl border border-black/[0.06] p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#1D1D1F]">Pedidos Online ({pedidos.length})</h2>
          <p className="text-xs text-[#6E6E73]">
            Pagamentos confirmados no Asaas entram automaticamente no seu relatório de vendas.
          </p>
        </div>

        <select
          value={filtroStatus}
          onChange={(e) => setFiltroStatus(e.target.value)}
          className="rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs font-semibold text-[#1D1D1F] outline-none"
        >
          <option value="todos">Todos os status</option>
          <option value="aguardando_pagamento">Aguardando pagamento</option>
          <option value="pago">Pago</option>
          <option value="em_separacao">Em separação</option>
          <option value="pronto_para_retirada">Pronto para retirada</option>
          <option value="saiu_para_entrega">Saiu para entrega</option>
          <option value="entregue">Entregue</option>
          <option value="cancelado">Cancelado</option>
        </select>
      </div>

      {erro && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {erro}
        </div>
      )}

      {pedidosFiltrados.length === 0 ? (
        <div className="bg-white rounded-3xl border border-dashed border-black/[0.12] p-10 text-center space-y-2">
          <ShoppingBag size={28} className="mx-auto text-[#86868B]" />
          <p className="text-sm font-bold text-[#1D1D1F]">Nenhum pedido encontrado neste filtro</p>
          <p className="text-xs text-[#6E6E73]">
            Compartilhe o link da sua vitrine para começar a receber vendas locais.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {pedidosFiltrados.map((pedido) => {
            const meta = ORDER_STATUS_META[pedido.status_pedido] || ORDER_STATUS_META.aguardando_pagamento
            const itens = Array.isArray(pedido.itens) ? pedido.itens : []
            const telDigits = String(pedido.cliente_telefone || '').replace(/\D/g, '')
            const whatsappUrl = telDigits ? `https://wa.me/55${telDigits}` : null
            const busy = atualizandoId === pedido.id

            return (
              <div
                key={pedido.id}
                className="bg-white rounded-3xl border border-black/[0.06] p-5 sm:p-6 shadow-2xs space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-black/[0.06]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#1D1D1F]">
                        {pedido.codigo_pedido}
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${meta.cls}`}>
                        {meta.label}
                      </span>
                      <span className="rounded-full bg-[#F5F5F7] px-2.5 py-0.5 text-[10px] font-semibold text-[#1D1D1F]">
                        {pedido.metodo_pagamento} • Pgto: {pedido.status_pagamento}
                      </span>
                    </div>
                    <p className="text-xs text-[#6E6E73] mt-1">
                      Cliente: <strong className="text-[#1D1D1F]">{pedido.cliente_nome}</strong> •{' '}
                      {new Date(pedido.criado_em).toLocaleString('pt-BR')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                      >
                        <MessageCircle size={13} /> WhatsApp
                      </a>
                    )}
                    <div className="text-right">
                      <p className="text-base font-bold text-[#1D1D1F]">{formatBRL(pedido.total)}</p>
                      {Number(pedido.split_volte_valor || 0) > 0 && (
                        <p className="text-[10px] text-[#6E6E73]">
                          Split Volte: {formatBRL(pedido.split_volte_valor)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Itens e Entrega */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-2xl bg-[#F5F5F7] p-3.5 space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#6E6E73] flex items-center gap-1">
                      <Package size={11} /> Itens reservados
                    </p>
                    {itens.map((it, idx) => (
                      <div key={`${pedido.id}-${idx}`} className="flex justify-between gap-2 text-[#1D1D1F]">
                        <span className="truncate">
                          {it.quantidade}x {it.nome}
                        </span>
                        <span className="font-semibold shrink-0">
                          {formatBRL(Number(it.preco_unitario_final || it.preco_unitario || 0) * Number(it.quantidade || 1))}
                        </span>
                      </div>
                    ))}
                    {Number(pedido.desconto_vip || 0) > 0 && (
                      <div className="flex justify-between text-emerald-700 font-semibold pt-1 border-t border-black/[0.06]">
                        <span>
                          Desconto VIP {pedido.cupom_codigo ? `(${pedido.cupom_codigo})` : ''}
                        </span>
                        <span>-{formatBRL(pedido.desconto_vip)}</span>
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl bg-[#F5F5F7] p-3.5 space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#6E6E73] flex items-center gap-1">
                      {pedido.modalidade_entrega === 'entrega' ? <Truck size={11} /> : <MapPin size={11} />}
                      {pedido.modalidade_entrega === 'entrega' ? 'Entrega Regional' : 'Retirada no Local'}
                    </p>
                    {pedido.modalidade_entrega === 'entrega' && pedido.endereco_entrega ? (
                      <p className="text-[#1D1D1F] leading-relaxed">
                        {pedido.endereco_entrega.logradouro}, {pedido.endereco_entrega.numero}
                        {pedido.endereco_entrega.complemento ? ` — ${pedido.endereco_entrega.complemento}` : ''}
                        <br />
                        {pedido.endereco_entrega.bairro ? `${pedido.endereco_entrega.bairro} • ` : ''}
                        {pedido.endereco_entrega.cidade}
                        {Number(pedido.taxa_entrega || 0) > 0
                          ? ` • Frete: ${formatBRL(pedido.taxa_entrega)}`
                          : ' • Frete Grátis'}
                      </p>
                    ) : (
                      <p className="text-[#1D1D1F]">Cliente irá retirar diretamente no balcão da loja.</p>
                    )}
                  </div>
                </div>

                {/* Botões rápidos de andamento */}
                {pedido.status_pedido !== 'cancelado' && pedido.status_pedido !== 'entregue' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {pedido.status_pagamento === 'pendente' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void atualizarStatus(pedido.id, 'pago')}
                        className="rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        Confirmar pago manual
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void atualizarStatus(pedido.id, 'em_separacao')}
                      className="rounded-xl border border-black/[0.1] bg-white hover:bg-[#FFFDF2] px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] cursor-pointer"
                    >
                      Em separação
                    </button>
                    {pedido.modalidade_entrega === 'retirada' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void atualizarStatus(pedido.id, 'pronto_para_retirada')}
                        className="rounded-xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] cursor-pointer"
                      >
                        Pronto para retirada
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void atualizarStatus(pedido.id, 'saiu_para_entrega')}
                        className="rounded-xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] cursor-pointer"
                      >
                        Saiu para entrega
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void atualizarStatus(pedido.id, 'entregue')}
                      className="rounded-xl bg-[#1D1D1F] hover:bg-black px-3 py-1.5 text-xs font-bold text-[#FFD60A] cursor-pointer"
                    >
                      Marcar entregue
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void atualizarStatus(pedido.id, 'cancelado')}
                      className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-semibold text-rose-700 ml-auto cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
