import { useState } from 'react'
import { BarChart3, PieChart, Scale } from 'lucide-react'
import { formatBRL } from '../utils/financeiroAnalytics'

const PAYMENT_PALETTE = {
  Pix: '#0D9488',
  Crédito: '#1D1D1F',
  Débito: '#6366F1',
  Dinheiro: '#10B981',
  'Ficha (Prazo)': '#F59E0B',
}

export default function FinanceiroCharts({
  serieDiaria = [],
  meiosPagamentoLista = [],
  resumo = {},
  ocultarValores = false,
}) {
  const [selectedDayIdx, setSelectedDayIdx] = useState(null)

  const maxDiaFaturamento = Math.max(
    1,
    ...serieDiaria.map((d) => Number(d.faturamentoLiquido || 0)),
  )
  const peakDayKey = serieDiaria.reduce(
    (best, cur) => (cur.faturamentoLiquido > (best?.faturamentoLiquido || 0) ? cur : best),
    null,
  )?.keyIso

  const activeDay = selectedDayIdx !== null && serieDiaria[selectedDayIdx]
    ? serieDiaria[selectedDayIdx]
    : (serieDiaria[serieDiaria.length - 1] || null)

  // Donut de distribuição por método
  const totalPagamentos = meiosPagamentoLista.reduce((acc, m) => acc + Number(m.valor || 0), 0)
  const radius = 52
  const circumference = 2 * Math.PI * radius
  const segmentData = meiosPagamentoLista.reduce(
    (state, meio) => {
      const val = Math.max(0, Number(meio.valor || 0))
      const fraction = totalPagamentos > 0 ? val / totalPagamentos : 0
      const dashLen = fraction * circumference
      const item = {
        label: meio.label,
        valor: val,
        pct: Math.round(fraction * 100),
        color: PAYMENT_PALETTE[meio.label] || '#1D1D1F',
        dashLen,
        offset: state.accumulatedOffset,
      }
      return {
        accumulatedOffset: state.accumulatedOffset + dashLen,
        items: [...state.items, item],
      }
    },
    { accumulatedOffset: 0, items: [] },
  ).items

  // Comparativo Bruto × Descontos × Lucro
  const bruto = Math.max(0, Number(resumo.subtotalBruto || 0))
  const liquido = Math.max(0, Number(resumo.faturamentoLiquido || 0))
  const descontos = Math.max(0, Number(resumo.totalDescontos || 0))
  const lucro = Math.max(0, Number(resumo.lucroBruto || 0))
  const custos = Math.max(0, Number(resumo.custoTotal || 0))

  const barBase = Math.max(1, bruto, liquido)
  const descontoRatioPct = Math.min(100, Math.round((descontos / barBase) * 100))
  const custoRatioPct = Math.min(100 - descontoRatioPct, Math.round((custos / barBase) * 100))
  const lucroRatioPct = Math.max(0, 100 - descontoRatioPct - custoRatioPct)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_0.85fr] gap-4">
        {/* Gráfico 1: Evolução de Faturamento */}
        <section className="bg-white rounded-2xl border border-black/[0.08] p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#1D1D1F] flex items-center gap-2">
                <BarChart3 size={16} className="text-[#9B7413]" />
                Evolução do Faturamento
              </h2>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                Toque ou passe o cursor nas colunas para ver o detalhe de cada dia
              </p>
            </div>

            {activeDay && (
              <div className="rounded-xl border border-black/[0.08] bg-[#F5F5F7] px-3 py-1.5 text-right">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#6E6E73]">
                  {activeDay.dataLabel} · {activeDay.diaSemana}
                </p>
                <p className="text-xs font-extrabold text-[#1D1D1F] tabular-nums">
                  {formatBRL(activeDay.faturamentoLiquido, ocultarValores)}
                  <span className="ml-1.5 font-medium text-[#6E6E73]">
                    ({activeDay.qtdVendas} venda{activeDay.qtdVendas === 1 ? '' : 's'})
                  </span>
                </p>
              </div>
            )}
          </div>

          {serieDiaria.length === 0 ? (
            <div className="h-44 rounded-xl border border-dashed border-black/[0.1] bg-[#FAFAFA] flex items-center justify-center text-xs text-[#86868B]">
              Nenhuma venda concluída neste período para plotar a evolução diária.
            </div>
          ) : (
            <div className="w-full overflow-x-auto pb-1">
              <div
                className="relative flex items-end gap-2 h-48 pt-6 px-2 border-b border-black/[0.08]"
                style={{ minWidth: `${Math.max(100, serieDiaria.length * 42)}px` }}
              >
                {/* Linhas guia horizontais */}
                <div className="pointer-events-none absolute inset-x-0 top-6 bottom-6 flex flex-col justify-between">
                  <div className="border-t border-dashed border-black/[0.06]" />
                  <div className="border-t border-dashed border-black/[0.06]" />
                  <div className="border-t border-dashed border-black/[0.06]" />
                </div>

                {serieDiaria.map((dia, idx) => {
                  const pctHeight = Math.max(
                    6,
                    Math.round((dia.faturamentoLiquido / maxDiaFaturamento) * 100),
                  )
                  const isPeak = dia.keyIso === peakDayKey && dia.faturamentoLiquido > 0
                  const isSelected = activeDay?.keyIso === dia.keyIso

                  return (
                    <button
                      key={dia.keyIso}
                      type="button"
                      onMouseEnter={() => setSelectedDayIdx(idx)}
                      onClick={() => setSelectedDayIdx(idx)}
                      className="group relative z-10 flex-1 min-w-[28px] h-full flex flex-col justify-end items-center gap-1.5 cursor-pointer focus:outline-none"
                    >
                      <div className="w-full flex-1 flex items-end justify-center px-0.5">
                        <div
                          style={{ height: `${pctHeight}%` }}
                          className={`w-full max-w-[34px] rounded-t-lg transition-all duration-200 ${
                            isPeak
                              ? 'bg-[#FFD60A] border border-[#E6B800]'
                              : isSelected
                                ? 'bg-[#1D1D1F]'
                                : 'bg-[#1D1D1F]/75 group-hover:bg-[#1D1D1F]'
                          }`}
                        />
                      </div>
                      <span
                        className={`text-[10px] tabular-nums whitespace-nowrap ${
                          isSelected ? 'font-bold text-[#1D1D1F]' : 'text-[#86868B]'
                        }`}
                      >
                        {dia.labelCurta}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </section>

        {/* Gráfico 2: Distribuição por Forma de Pagamento (Donut) */}
        <section className="bg-white rounded-2xl border border-black/[0.08] p-5 flex flex-col justify-between gap-4">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#1D1D1F] flex items-center gap-2">
              <PieChart size={16} className="text-[#1D1D1F]" />
              Meios de Pagamento
            </h2>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              Participação de cada forma no faturamento
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5">
            <div className="relative h-36 w-36 shrink-0">
              <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="#F0F0F2"
                  strokeWidth="18"
                />
                {totalPagamentos > 0 && segmentData.map((seg) => (
                  <circle
                    key={seg.label}
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="18"
                    strokeDasharray={`${seg.dashLen} ${circumference}`}
                    strokeDashoffset={-seg.offset}
                    strokeLinecap="butt"
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#86868B]">
                  Recebido
                </span>
                <span className="text-xs font-extrabold text-[#1D1D1F] tabular-nums mt-0.5 truncate max-w-full">
                  {formatBRL(totalPagamentos, ocultarValores)}
                </span>
              </div>
            </div>

            <div className="w-full space-y-2">
              {segmentData.map((seg) => (
                <div key={seg.label} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="font-medium text-[#1D1D1F] truncate">{seg.label}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="text-[11px] text-[#86868B]">{seg.pct}%</span>
                    <span className="font-bold text-[#1D1D1F]">
                      {formatBRL(seg.valor, ocultarValores)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Gráfico 3: Comparativo Bruto × Custos × Descontos × Lucro */}
      <section className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#1D1D1F] flex items-center gap-2">
              <Scale size={16} className="text-emerald-700" />
              Composição: Bruto, Descontos, Custos e Lucro
            </h2>
            <p className="text-xs text-[#6E6E73]">
              Enxergue quanto virou desconto, custo de mercadoria e margem estimada no período
            </p>
          </div>
        </div>

        <div className="h-3.5 w-full rounded-full bg-[#F5F5F7] overflow-hidden flex">
          <div
            style={{ width: `${lucroRatioPct}%` }}
            className="h-full bg-emerald-500 transition-all"
            title="Lucro bruto estimado"
          />
          <div
            style={{ width: `${custoRatioPct}%` }}
            className="h-full bg-[#1D1D1F] transition-all"
            title="Custos de produtos"
          />
          <div
            style={{ width: `${descontoRatioPct}%` }}
            className="h-full bg-[#FFD60A] transition-all"
            title="Descontos concedidos"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl bg-[#F5F5F7] p-3">
            <p className="text-[11px] font-semibold text-[#6E6E73]">Subtotal Bruto</p>
            <p className="text-sm font-bold text-[#1D1D1F] tabular-nums mt-0.5">
              {formatBRL(bruto, ocultarValores)}
            </p>
          </div>
          <div className="rounded-xl bg-[#FFFDF2] border border-[#F4D03F]/60 p-3">
            <p className="text-[11px] font-semibold text-[#8A6708]">Descontos Dados</p>
            <p className="text-sm font-bold text-[#8A6708] tabular-nums mt-0.5">
              - {formatBRL(descontos, ocultarValores)}
            </p>
          </div>
          <div className="rounded-xl bg-[#F5F5F7] p-3">
            <p className="text-[11px] font-semibold text-[#6E6E73]">Custo Estimado</p>
            <p className="text-sm font-bold text-[#1D1D1F] tabular-nums mt-0.5">
              {formatBRL(custos, ocultarValores)}
            </p>
          </div>
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
            <p className="text-[11px] font-semibold text-emerald-800">Lucro Bruto</p>
            <p className="text-sm font-extrabold text-emerald-800 tabular-nums mt-0.5">
              {formatBRL(lucro, ocultarValores)}
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}
