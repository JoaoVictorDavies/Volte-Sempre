import { useState } from 'react'
import { Check, Loader2, MapPin, Plus, Save, Trash2, Truck, X } from 'lucide-react'
import { authorizedFetch } from '../../services/apiAuth'

const EMPTY_AREA = {
  id: null,
  cidade: '',
  bairros_regiao: '',
  taxa_entrega: '0',
  valor_minimo_pedido: '0',
  prazo_estimado: '',
  ativa: true,
}

export default function SiteEntregaTab({ site, areasEntrega = [], onSiteAtualizado, onRecarregar }) {
  const [retiradaAtiva, setRetiradaAtiva] = useState(site?.retirada_ativa !== false)
  const [enderecoRetirada, setEnderecoRetirada] = useState(site?.endereco_retirada || '')
  const [instrucoesRetirada, setInstrucoesRetirada] = useState(site?.instrucoes_retirada || '')
  const [salvandoRetirada, setSalvandoRetirada] = useState(false)

  const [areaFormAberto, setAreaFormAberto] = useState(false)
  const [areaForm, setAreaForm] = useState(EMPTY_AREA)
  const [salvandoArea, setSalvandoArea] = useState(false)
  const [erro, setErro] = useState('')
  const [sucesso, setSucesso] = useState('')

  const handleSalvarRetirada = async (e) => {
    e.preventDefault()
    if (salvandoRetirada || !site) return
    setErro('')
    setSucesso('')
    setSalvandoRetirada(true)
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'atualizar_site',
          nome_exibicao: site.nome_exibicao,
          slug: site.slug,
          bio: site.bio,
          banner_url: site.banner_url,
          logo_url: site.logo_url,
          whatsapp: site.whatsapp,
          instagram: site.instagram,
          publicado: site.publicado !== false,
          retirada_ativa: retiradaAtiva,
          endereco_retirada: enderecoRetirada,
          instrucoes_retirada: instrucoesRetirada,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível salvar configurações de retirada.')
      onSiteAtualizado?.(data.site)
      setSucesso('Configurações de retirada atualizadas!')
    } catch (error) {
      setErro(error?.message || 'Erro ao salvar retirada no local.')
    } finally {
      setSalvandoRetirada(false)
    }
  }

  const handleSalvarArea = async (e) => {
    e.preventDefault()
    if (salvandoArea) return
    setErro('')
    setSalvandoArea(true)
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'salvar_area_entrega',
          ...areaForm,
          taxa_entrega: Number(String(areaForm.taxa_entrega || '0').replace(',', '.')),
          valor_minimo_pedido: Number(String(areaForm.valor_minimo_pedido || '0').replace(',', '.')),
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Erro ao salvar área de entrega.')
      setAreaFormAberto(false)
      setSucesso('Área de entrega salva com sucesso!')
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao salvar região de entrega.')
    } finally {
      setSalvandoArea(false)
    }
  }

  const handleExcluirArea = async (areaId) => {
    try {
      await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'excluir_area_entrega', area_id: areaId }),
      })
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao excluir região.')
    }
  }

  return (
    <div className="space-y-6">
      {/* Retirada no Local */}
      <form onSubmit={handleSalvarRetirada} className="bg-white rounded-3xl border border-black/[0.06] p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center shrink-0">
              <MapPin size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#1D1D1F]">Retirada no Local</h2>
              <p className="text-xs text-[#6E6E73]">
                Permita que clientes próximos comprem pelo site e retirem sem custo no balcão.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRetiradaAtiva((prev) => !prev)}
            className={`rounded-2xl px-4 py-2 text-xs font-bold transition-colors shrink-0 cursor-pointer ${
              retiradaAtiva
                ? 'bg-[#1D1D1F] text-[#FFD60A]'
                : 'bg-[#F5F5F7] text-[#6E6E73] border border-black/[0.08]'
            }`}
          >
            {retiradaAtiva ? 'Retirada Ativa' : 'Retirada Desativada'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div>
            <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
              Endereço completo para retirada
            </label>
            <input
              type="text"
              value={enderecoRetirada}
              onChange={(e) => setEnderecoRetirada(e.target.value)}
              placeholder="Ex: Rua das Flores, 240 — Centro"
              className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:border-[#1D1D1F]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
              Horário e orientações de retirada
            </label>
            <input
              type="text"
              value={instrucoesRetirada}
              onChange={(e) => setInstrucoesRetirada(e.target.value)}
              placeholder="Ex: Seg a Sáb das 9h às 18h. Apresente o código do pedido."
              className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3.5 py-2.5 text-sm outline-none focus:bg-white focus:border-[#1D1D1F]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={salvandoRetirada}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-2.5 text-xs font-bold text-[#FFD60A] cursor-pointer"
          >
            {salvandoRetirada ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            <span>Salvar retirada</span>
          </button>
        </div>
      </form>

      {erro && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {erro}
        </div>
      )}
      {sucesso && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <Check size={14} /> {sucesso}
        </div>
      )}

      {/* Áreas de Entrega Local */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#FFFDF2] border border-[#F4D03F] text-[#9B7413] flex items-center justify-center shrink-0">
              <Truck size={18} />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#1D1D1F]">Áreas de Entrega Regional</h3>
              <p className="text-xs text-[#6E6E73]">
                Defina cidades atendidas, taxa de entrega (ou R$ 0 para grátis) e pedido mínimo opcional por região.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setAreaForm(EMPTY_AREA)
              setAreaFormAberto(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-[#1D1D1F] hover:bg-black px-4 py-2.5 text-xs font-bold text-[#FFD60A] shrink-0 cursor-pointer"
          >
            <Plus size={14} /> Adicionar cidade / área
          </button>
        </div>

        {areasEntrega.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-black/[0.12] bg-[#F5F5F7] p-7 text-center text-xs text-[#6E6E73]">
            Nenhuma área de entrega cadastrada ainda. O site exibirá apenas Retirada no Local até você adicionar regiões atendidas.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {areasEntrega.map((area) => (
              <div
                key={area.id}
                className="rounded-2xl border border-black/[0.08] bg-[#FAFAFA] p-4 flex items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-[#1D1D1F]">{area.cidade}</h4>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        area.ativa
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-gray-200 text-[#6E6E73]'
                      }`}
                    >
                      {area.ativa ? 'Ativa' : 'Pausada'}
                    </span>
                  </div>
                  {area.bairros_regiao && (
                    <p className="text-xs text-[#6E6E73]">Região/bairros: {area.bairros_regiao}</p>
                  )}
                  <p className="text-xs font-semibold text-[#1D1D1F]">
                    {Number(area.taxa_entrega || 0) === 0
                      ? 'Entrega Grátis'
                      : `Taxa: R$ ${Number(area.taxa_entrega).toFixed(2).replace('.', ',')}`}
                    {Number(area.valor_minimo_pedido || 0) > 0
                      ? ` • Mínimo R$ ${Number(area.valor_minimo_pedido).toFixed(2).replace('.', ',')}`
                      : ' • Sem pedido mínimo'}
                  </p>
                  {area.prazo_estimado && (
                    <p className="text-[11px] text-[#6E6E73]">Prazo: {area.prazo_estimado}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setAreaForm({
                        id: area.id,
                        cidade: area.cidade || '',
                        bairros_regiao: area.bairros_regiao || '',
                        taxa_entrega: String(area.taxa_entrega ?? 0),
                        valor_minimo_pedido: String(area.valor_minimo_pedido ?? 0),
                        prazo_estimado: area.prazo_estimado || '',
                        ativa: area.ativa !== false,
                      })
                      setAreaFormAberto(true)
                    }}
                    className="rounded-xl border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1D1D1F] cursor-pointer"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExcluirArea(area.id)}
                    className="rounded-xl border border-rose-200 bg-rose-50 p-1.5 text-rose-700 cursor-pointer"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {areaFormAberto && (
        <div className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSalvarArea}
            className="bg-white rounded-3xl border border-black/[0.1] shadow-2xl w-full max-w-md overflow-hidden"
          >
            <header className="px-6 py-4 border-b border-black/[0.08] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1D1D1F]">
                {areaForm.id ? 'Editar Área de Entrega' : 'Nova Área de Entrega'}
              </h3>
              <button
                type="button"
                onClick={() => setAreaFormAberto(false)}
                className="p-1.5 rounded-xl text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                <X size={18} />
              </button>
            </header>

            <div className="p-6 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Cidade atendida *</label>
                <input
                  type="text"
                  required
                  value={areaForm.cidade}
                  onChange={(e) => setAreaForm((p) => ({ ...p, cidade: e.target.value }))}
                  placeholder="Ex: Curitiba"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                  Bairros ou região (opcional)
                </label>
                <input
                  type="text"
                  value={areaForm.bairros_regiao}
                  onChange={(e) => setAreaForm((p) => ({ ...p, bairros_regiao: e.target.value }))}
                  placeholder="Ex: Centro, Batel, Água Verde (deixe vazio para toda a cidade)"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Taxa de entrega (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={areaForm.taxa_entrega}
                    onChange={(e) => setAreaForm((p) => ({ ...p, taxa_entrega: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm font-bold outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Pedido mínimo (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={areaForm.valor_minimo_pedido}
                    onChange={(e) => setAreaForm((p) => ({ ...p, valor_minimo_pedido: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm font-bold outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Prazo estimado</label>
                <input
                  type="text"
                  value={areaForm.prazo_estimado}
                  onChange={(e) => setAreaForm((p) => ({ ...p, prazo_estimado: e.target.value }))}
                  placeholder="Ex: Entrega no mesmo dia ou em até 2 horas"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-[#1D1D1F] pt-1">
                <input
                  type="checkbox"
                  checked={areaForm.ativa}
                  onChange={(e) => setAreaForm((p) => ({ ...p, ativa: e.target.checked }))}
                  className="accent-[#1D1D1F]"
                />
                Área ativa para receber pedidos
              </label>
            </div>

            <footer className="px-6 py-4 bg-[#FAFAFA] border-t border-black/[0.08] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAreaFormAberto(false)}
                className="rounded-xl border border-black/[0.1] bg-white px-4 py-2 text-xs font-semibold text-[#6E6E73]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvandoArea}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black px-5 py-2 text-xs font-bold text-[#FFD60A]"
              >
                {salvandoArea ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                <span>Salvar área</span>
              </button>
            </footer>
          </form>
        </div>
      )}
    </div>
  )
}
