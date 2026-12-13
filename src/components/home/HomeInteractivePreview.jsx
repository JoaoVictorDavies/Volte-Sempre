import { useState } from 'react'
import {
  Banknote,
  Camera,
  CreditCard,
  Eye,
  EyeOff,
  FileDown,
  Lock,
  QrCode,
  ScanBarcode,
  ShieldCheck,
  Users,
} from 'lucide-react'
import BrandLogo from '../BrandLogo'
import { BentoAvatar, BentoBadge } from '../BentoIdentity'
import { SEGMENTS } from '../../data/homeContent'

const PREVIEW_TABS = [
  { id: 'pdv', label: 'PDV & Divisão' },
  { id: 'bento', label: 'Pede para o Bento' },
  { id: 'financeiro', label: 'Financeiro' },
]

function formatSplitDemo(totalCents, pessoas) {
  const base = Math.floor(totalCents / pessoas)
  const resto = totalCents - (base * pessoas)
  const format = (cents) =>
    (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  return {
    baseLabel: format(base),
    lastLabel: format(base + resto),
    hasDiff: resto > 0,
  }
}

export default function HomeInteractivePreview({
  segment = SEGMENTS[0],
  compact = false,
}) {
  const [activeTab, setActiveTab] = useState('pdv')
  const [splitCount, setSplitCount] = useState(3)
  const [hideValues, setHideValues] = useState(false)

  const splitDemo = formatSplitDemo(10000, splitCount)
  const sampleCentavosDemo = formatSplitDemo(1000, 3)

  return (
    <div className="relative w-full">
      {!compact && (
        <div className="pointer-events-none absolute -inset-6 rounded-[2.75rem] bg-[#FFD60A]/15 blur-3xl" />
      )}
      <div
        className={`relative overflow-hidden border border-white/12 bg-[#1A1916] shadow-[0_32px_90px_rgba(0,0,0,0.42)] ${
          compact ? 'rounded-[1.75rem] p-2.5' : 'rounded-[2.2rem] p-3.5'
        }`}
      >
        <div className="overflow-hidden rounded-[1.45rem] bg-[#F5F5F7] text-[#1D1D1F]">
          {/* Barra superior do sistema */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] bg-white px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo className="h-8 w-8 shrink-0" />
              <div className="min-w-0">
                <p className="truncate text-xs sm:text-sm font-bold text-[#1D1D1F]">
                  {segment.lojaNome}
                </p>
                <p className="truncate text-[10px] text-[#6E6E73]">
                  {segment.segmento} · {segment.metricaVendas}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-[#F5F5F7] p-1">
              {PREVIEW_TABS.map((tab) => {
                const selected = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                      selected
                        ? tab.id === 'bento'
                          ? 'bg-[#FFD60A] text-[#17140A] shadow-2xs'
                          : 'bg-[#1D1D1F] text-white shadow-2xs'
                        : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Conteúdo interativo */}
          <div className={compact ? 'p-3.5 space-y-3' : 'p-5 space-y-4'}>
            {activeTab === 'pdv' && (
              <>
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-black/[0.07] bg-white p-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-black/[0.06] bg-[#F5F5F7]">
                      <BrandLogo className="h-7 w-7" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs sm:text-sm font-bold text-[#1D1D1F]">
                        {segment.exemploProduto}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-[#6E6E73]">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <ScanBarcode size={11} /> Leitura rápida
                        </span>
                        <span>• {segment.exemploValidade}</span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#86868B]">
                      Item
                    </p>
                    <p className="text-sm sm:text-base font-extrabold tabular-nums text-[#1D1D1F]">
                      {segment.exemploPreco}
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-black/[0.07] bg-white p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F]">
                      <Users size={14} className="text-[#6E6E73]" />
                      Dividir conta (ex.: R$ 100,00)
                    </span>
                    <div className="flex items-center gap-1">
                      {[2, 3, 4].map((qtd) => (
                        <button
                          key={qtd}
                          type="button"
                          onClick={() => setSplitCount(qtd)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border transition-colors cursor-pointer ${
                            splitCount === qtd
                              ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                              : 'bg-[#F5F5F7] text-[#1D1D1F] border-black/[0.08]'
                          }`}
                        >
                          {qtd}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#F5F5F7] px-3 py-2.5 text-xs text-[#1D1D1F]">
                    {splitDemo.hasDiff ? (
                      <p className="font-medium">
                        {splitCount - 1}x de <strong className="tabular-nums">{splitDemo.baseLabel}</strong> + última de{' '}
                        <strong className="tabular-nums">{splitDemo.lastLabel}</strong>{' '}
                        <span className="text-[#6E6E73]">(fecha 100% sem sobrar R$ 0,01)</span>
                      </p>
                    ) : (
                      <p className="font-medium">
                        {splitCount}x de <strong className="tabular-nums">{splitDemo.baseLabel}</strong>{' '}
                        <span className="text-[#6E6E73]">(ex.: R$ 10,00 ÷ 3 = {sampleCentavosDemo.baseLabel} + {sampleCentavosDemo.baseLabel} + {sampleCentavosDemo.lastLabel})</span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.08] bg-[#F5F5F7] px-2.5 py-1 text-[10px] font-semibold text-[#6E6E73]">
                      <Lock size={11} /> Desconto travado após dividir
                    </span>
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#6E6E73]">
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-emerald-800">
                        <QrCode size={11} /> Pix
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#F5F5F7] px-2 py-1 text-[#1D1D1F]">
                        <CreditCard size={11} /> Cartão
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#F5F5F7] px-2 py-1 text-[#1D1D1F]">
                        <Banknote size={11} /> Dinheiro
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'bento' && (
              <>
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] p-3.5">
                  <div className="flex items-center gap-2.5">
                    <BentoAvatar size="md" />
                    <div>
                      <BentoBadge>Pede para o Bento</BentoBadge>
                      <p className="mt-1 text-xs font-bold text-[#1D1D1F]">
                        Gerente inteligente de {segment.lojaNome}
                      </p>
                    </div>
                  </div>
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-xl bg-white border border-black/[0.08] px-2.5 py-1.5 text-[10px] font-semibold text-[#1D1D1F]">
                    <Camera size={12} /> Foto ou PDF
                  </span>
                </div>

                <div className="space-y-2.5 rounded-2xl border border-black/[0.07] bg-white p-3.5">
                  <div className="ml-auto max-w-[90%] rounded-2xl rounded-br-sm bg-[#1D1D1F] px-3.5 py-2.5 text-xs text-white">
                    {segment.exemploBentoPergunta}
                  </div>
                  <div className="flex items-start gap-2.5">
                    <BentoAvatar size="sm" className="mt-0.5" />
                    <div className="rounded-2xl rounded-tl-sm border border-[#F4D03F] bg-[#FFFBEB] px-3.5 py-2.5 text-xs leading-relaxed text-[#1D1D1F]">
                      {segment.exemploBentoResposta}
                    </div>
                  </div>
                  <p className="flex items-center gap-1.5 pt-1 text-[10px] font-medium text-[#6E6E73]">
                    <ShieldCheck size={12} className="text-emerald-700 shrink-0" />
                    Consulta isolada por loja · Cadastros sempre passam pela sua revisão.
                  </p>
                </div>
              </>
            )}

            {activeTab === 'financeiro' && (
              <>
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-black/[0.07] bg-white px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span className="text-xs font-semibold text-[#1D1D1F]">
                      Caixa ao vivo · Turno ativo
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHideValues((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.08] bg-[#F5F5F7] px-2.5 py-1 text-[10px] font-semibold text-[#1D1D1F] hover:bg-[#EBEBED] cursor-pointer"
                  >
                    {hideValues ? <EyeOff size={12} /> : <Eye size={12} />}
                    {hideValues ? 'Mostrar' : 'Ocultar R$'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-2xl border border-black/[0.07] bg-white p-3">
                    <p className="text-[10px] font-semibold text-[#6E6E73]">Faturamento</p>
                    <p className="mt-1 text-xs sm:text-sm font-extrabold tabular-nums text-[#1D1D1F]">
                      {hideValues ? 'R$ •••••' : 'R$ 34.890'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-black/[0.07] bg-white p-3">
                    <p className="text-[10px] font-semibold text-[#6E6E73]">Descontos</p>
                    <p className="mt-1 text-xs sm:text-sm font-extrabold tabular-nums text-emerald-700">
                      {hideValues ? 'R$ •••••' : 'R$ 412,50'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-black/[0.07] bg-white p-3">
                    <p className="text-[10px] font-semibold text-[#6E6E73]">Em estoque</p>
                    <p className="mt-1 text-xs sm:text-sm font-extrabold tabular-nums text-[#1D1D1F]">
                      {hideValues ? 'R$ •••••' : segment.metricaEstoque.replace(' em estoque', '')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-2xl border border-black/[0.07] bg-white px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-[#6E6E73]">
                    Simulador de taxas de cartão e fichas a prazo
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-[#1D1D1F] px-2.5 py-1 text-[10px] font-semibold text-white">
                    <FileDown size={11} /> PDF Mensal
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
