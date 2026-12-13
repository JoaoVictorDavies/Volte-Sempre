import { useState } from 'react'
import { Check, Loader2, Pause, Play, Plus, Sparkles, Tag, Trash2, X } from 'lucide-react'
import { authorizedFetch } from '../../services/apiAuth'
import { VIP_PROMO_TEMPLATES } from '../../../lib/sitePromocoesEngine'

function toDateTimeLocalInput(iso) {
  if (!iso) return ''
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`
}

const EMPTY_FORM = {
  id: null,
  nome: '',
  selo_vip: 'VIP',
  descricao: '',
  tipo: 'desconto_percentual',
  aplicacao: 'automatica',
  codigo_cupom: '',
  valor_beneficio: '10',
  valor_minimo_pedido: '0',
  produtos_ids: [],
  limite_usos: '',
  inicio_em: '',
  fim_em: '',
  ativa: true,
}

export default function SitePromocoesTab({ promocoes = [], produtos = [], onRecarregar }) {
  const [formAberto, setFormAberto] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [sucesso, setSucesso] = useState('')

  const aplicarModelo = (modelo) => {
    const agora = new Date()
    const fim = modelo.duracao_horas
      ? new Date(agora.getTime() + modelo.duracao_horas * 3600000)
      : null

    setForm({
      id: null,
      nome: modelo.nome,
      selo_vip: modelo.selo_vip,
      descricao: modelo.descricao,
      tipo: modelo.tipo,
      aplicacao: modelo.aplicacao,
      codigo_cupom: modelo.codigo_cupom || '',
      valor_beneficio: String(modelo.valor_beneficio ?? 0),
      valor_minimo_pedido: String(modelo.valor_minimo_pedido ?? 0),
      produtos_ids: [],
      limite_usos: modelo.limite_usos ? String(modelo.limite_usos) : '',
      inicio_em: toDateTimeLocalInput(agora.toISOString()),
      fim_em: fim ? toDateTimeLocalInput(fim.toISOString()) : '',
      ativa: true,
    })
    setErro('')
    setSucesso('')
    setFormAberto(true)
  }

  const editarPromocao = (promo) => {
    setForm({
      id: promo.id,
      nome: promo.nome || '',
      selo_vip: promo.selo_vip || 'VIP',
      descricao: promo.descricao || '',
      tipo: promo.tipo || 'desconto_percentual',
      aplicacao: promo.aplicacao || 'automatica',
      codigo_cupom: promo.codigo_cupom || '',
      valor_beneficio: String(promo.valor_beneficio ?? 0),
      valor_minimo_pedido: String(promo.valor_minimo_pedido ?? 0),
      produtos_ids: Array.isArray(promo.produtos_ids) ? promo.produtos_ids : [],
      limite_usos: promo.limite_usos ? String(promo.limite_usos) : '',
      inicio_em: toDateTimeLocalInput(promo.inicio_em),
      fim_em: toDateTimeLocalInput(promo.fim_em),
      ativa: promo.ativa !== false,
    })
    setErro('')
    setSucesso('')
    setFormAberto(true)
  }

  const toggleProdutoParticipante = (prodId) => {
    setForm((prev) => {
      const exists = prev.produtos_ids.includes(prodId)
      return {
        ...prev,
        produtos_ids: exists
          ? prev.produtos_ids.filter((id) => id !== prodId)
          : [...prev.produtos_ids, prodId],
      }
    })
  }

  const handleSalvar = async (e) => {
    e.preventDefault()
    if (salvando) return
    setErro('')
    setSucesso('')
    setSalvando(true)
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'salvar_promocao',
          ...form,
          valor_beneficio: Number(String(form.valor_beneficio || '0').replace(',', '.')),
          valor_minimo_pedido: Number(String(form.valor_minimo_pedido || '0').replace(',', '.')),
          limite_usos: form.limite_usos ? Number.parseInt(form.limite_usos, 10) : null,
          inicio_em: form.inicio_em ? new Date(form.inicio_em).toISOString() : null,
          fim_em: form.fim_em ? new Date(form.fim_em).toISOString() : null,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível salvar a promoção VIP.')

      setFormAberto(false)
      setSucesso('Promoção VIP salva e validada para o seu site!')
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao salvar promoção VIP.')
    } finally {
      setSalvando(false)
    }
  }

  const alternarAtiva = async (promo) => {
    try {
      await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'alternar_promocao',
          promocao_id: promo.id,
          ativa: !promo.ativa,
        }),
      })
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Não foi possível alterar status da promoção.')
    }
  }

  const excluirPromocao = async (promoId) => {
    try {
      await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'excluir_promocao', promocao_id: promoId }),
      })
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao excluir promoção.')
    }
  }

  return (
    <div className="space-y-6">
      {/* Modelos Prontos de Sugestões VIP */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-[#1D1D1F]">Modelos de Promoções VIPs</h2>
              <span className="rounded-full bg-[#FFD60A] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#17140A]">
                1 clique para adaptar
              </span>
            </div>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              Escolha um modelo testado no varejo ou crie sua própria regra personalizada.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setForm(EMPTY_FORM)
              setErro('')
              setFormAberto(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-[#1D1D1F] hover:bg-black px-4 py-2.5 text-xs font-bold text-[#FFD60A] shrink-0 cursor-pointer"
          >
            <Plus size={14} /> Nova promoção VIP
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {VIP_PROMO_TEMPLATES.map((tpl) => (
            <button
              key={tpl.key}
              type="button"
              onClick={() => aplicarModelo(tpl)}
              className="text-left rounded-2xl border border-black/[0.08] bg-[#F5F5F7] hover:bg-[#FFFDF2] hover:border-[#E6B800] p-4 transition-all flex flex-col justify-between gap-2.5 cursor-pointer"
            >
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-white border border-black/[0.08] px-2 py-0.5 text-[10px] font-bold text-[#1D1D1F] mb-2">
                  <Sparkles size={10} className="text-[#D9A700]" /> {tpl.selo_vip}
                </span>
                <h3 className="text-xs font-bold text-[#1D1D1F]">{tpl.tituloModelo}</h3>
                <p className="text-[11px] text-[#6E6E73] mt-1 leading-relaxed">{tpl.resumoModelo}</p>
              </div>
              <span className="text-[11px] font-bold text-[#1D1D1F]">Usar este modelo →</span>
            </button>
          ))}
        </div>
      </div>

      {sucesso && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <Check size={14} /> {sucesso}
        </div>
      )}

      {/* Lista de Promoções Configuradas */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 shadow-2xs space-y-4">
        <h3 className="text-base font-bold text-[#1D1D1F]">
          Promoções cadastradas ({promocoes.length})
        </h3>

        {promocoes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-black/[0.12] bg-[#F5F5F7] p-8 text-center text-xs text-[#6E6E73]">
            Nenhuma promoção VIP criada ainda. Clique em um dos modelos acima para lançar sua primeira oferta VIP.
          </div>
        ) : (
          <div className="space-y-3">
            {promocoes.map((promo) => (
              <div
                key={promo.id}
                className="rounded-2xl border border-black/[0.08] bg-[#FAFAFA] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#FFD60A] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17140A]">
                      {promo.selo_vip || 'VIP'}
                    </span>
                    <h4 className="text-sm font-bold text-[#1D1D1F]">{promo.nome}</h4>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        promo.ativa
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-gray-200 text-[#6E6E73]'
                      }`}
                    >
                      {promo.ativa ? 'Ativa' : 'Pausada'}
                    </span>
                  </div>

                  <p className="text-xs text-[#6E6E73]">
                    {promo.aplicacao === 'cupom'
                      ? `Cupom VIP: ${promo.codigo_cupom}`
                      : 'Aplicação automática no carrinho/vitrine'}
                    {Number(promo.valor_minimo_pedido || 0) > 0
                      ? ` • Pedido mínimo: R$ ${Number(promo.valor_minimo_pedido).toFixed(2).replace('.', ',')}`
                      : ''}
                    {promo.limite_usos
                      ? ` • Usos: ${promo.usos_atuais || 0}/${promo.limite_usos}`
                      : ` • Usos: ${promo.usos_atuais || 0}`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void alternarAtiva(promo)}
                    className="inline-flex items-center gap-1 rounded-xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] cursor-pointer"
                  >
                    {promo.ativa ? <Pause size={12} /> : <Play size={12} />}
                    <span>{promo.ativa ? 'Pausar' : 'Ativar'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => editarPromocao(promo)}
                    className="rounded-xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] cursor-pointer"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => void excluirPromocao(promo.id)}
                    className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 p-2 text-rose-700 cursor-pointer"
                    title="Excluir promoção"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal Editor de Promoção VIP */}
      {formAberto && (
        <div className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSalvar}
            className="bg-white rounded-3xl border border-black/[0.1] shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden"
          >
            <header className="px-6 py-4 border-b border-black/[0.08] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tag size={18} className="text-[#1D1D1F]" />
                <h3 className="text-base font-bold text-[#1D1D1F]">
                  {form.id ? 'Editar Promoção VIP' : 'Nova Promoção VIP'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFormAberto(false)}
                className="p-1.5 rounded-xl text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                <X size={18} />
              </button>
            </header>

            <div className="p-6 overflow-y-auto space-y-4">
              {erro && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                  {erro}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Nome da promoção *</label>
                  <input
                    type="text"
                    required
                    value={form.nome}
                    onChange={(e) => setForm((p) => ({ ...p, nome: e.target.value }))}
                    placeholder="Ex: Semana VIP Perfumaria"
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs sm:text-sm outline-none focus:bg-white focus:border-[#1D1D1F]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Selo VIP *</label>
                  <input
                    type="text"
                    required
                    maxLength={24}
                    value={form.selo_vip}
                    onChange={(e) => setForm((p) => ({ ...p, selo_vip: e.target.value }))}
                    placeholder="VIP"
                    className="w-full rounded-xl border border-black/[0.1] bg-[#FFFDF2] px-3 py-2 text-xs sm:text-sm font-bold outline-none focus:border-[#E6B800]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Tipo de benefício</label>
                  <select
                    value={form.tipo}
                    onChange={(e) => setForm((p) => ({ ...p, tipo: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs sm:text-sm font-semibold outline-none focus:bg-white"
                  >
                    <option value="desconto_percentual">Desconto percentual (%)</option>
                    <option value="desconto_fixo">Desconto fixo (R$)</option>
                    <option value="frete_gratis">Entrega local grátis</option>
                    <option value="preco_promocional">Preço promocional nos itens (R$)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Forma de aplicação</label>
                  <select
                    value={form.aplicacao}
                    onChange={(e) => setForm((p) => ({ ...p, aplicacao: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs sm:text-sm font-semibold outline-none focus:bg-white"
                  >
                    <option value="automatica">Automática na vitrine / carrinho</option>
                    <option value="cupom">Código de Cupom VIP</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {form.aplicacao === 'cupom' && (
                  <div>
                    <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Código do Cupom VIP *</label>
                    <input
                      type="text"
                      required
                      value={form.codigo_cupom}
                      onChange={(e) => setForm((p) => ({ ...p, codigo_cupom: e.target.value.toUpperCase() }))}
                      placeholder="VIP10"
                      className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs sm:text-sm font-mono font-bold uppercase outline-none focus:bg-white"
                    />
                  </div>
                )}

                {form.tipo !== 'frete_gratis' && (
                  <div>
                    <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                      {form.tipo === 'desconto_percentual'
                        ? 'Percentual (%)'
                        : form.tipo === 'preco_promocional'
                          ? 'Preço VIP unitário (R$)'
                          : 'Desconto (R$)'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.valor_beneficio}
                      onChange={(e) => setForm((p) => ({ ...p, valor_beneficio: e.target.value }))}
                      className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs sm:text-sm font-bold outline-none focus:bg-white"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Pedido mínimo (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.valor_minimo_pedido}
                    onChange={(e) => setForm((p) => ({ ...p, valor_minimo_pedido: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs sm:text-sm outline-none focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Limite de usos</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Ilimitado"
                    value={form.limite_usos}
                    onChange={(e) => setForm((p) => ({ ...p, limite_usos: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs sm:text-sm outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Início (opcional)</label>
                  <input
                    type="datetime-local"
                    value={form.inicio_em}
                    onChange={(e) => setForm((p) => ({ ...p, inicio_em: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs sm:text-sm outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Expiração (opcional)</label>
                  <input
                    type="datetime-local"
                    value={form.fim_em}
                    onChange={(e) => setForm((p) => ({ ...p, fim_em: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-xs sm:text-sm outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                  Produtos participantes ({form.produtos_ids.length === 0 ? 'Toda a loja' : `${form.produtos_ids.length} selecionado(s)`})
                </label>
                <div className="max-h-36 overflow-y-auto rounded-xl border border-black/[0.08] bg-[#F5F5F7] p-2 space-y-1">
                  {produtos.map((prod) => {
                    const selected = form.produtos_ids.includes(prod.id)
                    return (
                      <label
                        key={prod.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-1.5 text-xs cursor-pointer"
                      >
                        <span className="truncate font-medium text-[#1D1D1F]">{prod.nome}</span>
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleProdutoParticipante(prod.id)}
                          className="accent-[#1D1D1F]"
                        />
                      </label>
                    )
                  })}
                </div>
                <p className="text-[11px] text-[#6E6E73] mt-1">
                  Se nenhum item for marcado, a promoção vale para toda a loja.
                </p>
              </div>
            </div>

            <footer className="px-6 py-4 bg-[#FAFAFA] border-t border-black/[0.08] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormAberto(false)}
                className="rounded-xl border border-black/[0.1] bg-white px-4 py-2 text-xs font-semibold text-[#6E6E73]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvando}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black px-5 py-2 text-xs font-bold text-[#FFD60A] disabled:opacity-50"
              >
                {salvando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                <span>{salvando ? 'Salvando...' : 'Salvar Promoção VIP'}</span>
              </button>
            </footer>
          </form>
        </div>
      )}
    </div>
  )
}
