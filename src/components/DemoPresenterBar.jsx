import { useLocation, useNavigate } from 'react-router-dom'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Maximize2,
  RotateCcw,
  SlidersHorizontal,
  UserPlus,
} from 'lucide-react'
import { useDemoPresentation } from '../context/useDemoPresentation'
import { DEMO_STAGES } from '../constants/demoMode'

const FREE_EXPLORE_LINKS = [
  { label: 'Painel', to: '/admin-home' },
  { label: 'Bento Foto', to: '/registro-ia?aba=foto' },
  { label: 'PDV', to: '/pdv' },
  { label: 'Estoque', to: '/estoque' },
  { label: 'Validades', to: '/validades' },
  { label: 'Fiado', to: '/fiado' },
  { label: 'Financeiro', to: '/financeiro' },
  { label: 'Planos', to: '/apresentacao/planos' },
]

export default function DemoPresenterBar() {
  const location = useLocation()
  const navigate = useNavigate()
  const {
    isRepDemoAccount,
    presentationActive,
    currentStage,
    stage1SubStep,
    freeExplore,
    selectedSegment,
    minimized,
    resettingDemo,
    setMinimized,
    goToStage,
    advancePresentationStep,
    previousPresentationStep,
    enableFreeExplore,
    resetDemo,
    exitToCreateMerchantAccount,
  } = useDemoPresentation()

  if (!isRepDemoAccount || !presentationActive || location.pathname === '/apresentacao') {
    return null
  }

  const stageInfo = DEMO_STAGES.find((s) => s.step === currentStage) || DEMO_STAGES[0]
  const stage1SubInfo = currentStage === 1 && Array.isArray(stageInfo.subSteps)
    ? stageInfo.subSteps.find((sub) => sub.subStep === stage1SubStep) || stageInfo.subSteps[0]
    : null
  const stageHint = stage1SubInfo?.dicaFala || stageInfo.dicaFala

  if (minimized) {
    return (
      <div className="fixed bottom-4 right-4 z-[70] flex items-center gap-2 rounded-full border border-white/15 bg-[#1D1D1F]/95 px-3.5 py-2 text-white shadow-2xl backdrop-blur-md">
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="inline-flex items-center gap-2 text-xs font-bold text-[#FFD60A] cursor-pointer"
        >
          <Maximize2 size={14} />
          <span>
            {freeExplore
              ? 'Exploração Livre'
              : currentStage === 1
                ? `Etapa 1${stage1SubStep === 2 ? 'B' : 'A'}/4 · ${stage1SubInfo?.titulo || 'Estoque'}`
                : `Etapa ${stageInfo.step}/4`}{' '}
            · {selectedSegment.lojaNome}
          </span>
        </button>
        <button
          type="button"
          onClick={() => void exitToCreateMerchantAccount()}
          className="rounded-full bg-[#FFD60A] px-3 py-1 text-[11px] font-extrabold text-[#17140A] cursor-pointer"
        >
          Criar conta
        </button>
      </div>
    )
  }

  return (
    <aside
      aria-label="Barra guia da apresentação comercial"
      className="fixed bottom-3 left-3 right-3 z-[70] mx-auto max-w-5xl rounded-2xl border border-white/15 bg-[#1D1D1F]/95 p-3.5 text-white shadow-[0_24px_70px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[#FFD60A] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#17140A]">
            {freeExplore ? 'Exploração Livre' : `Etapa ${stageInfo.step} de 4`}
          </span>
          <span className="text-xs font-bold text-white">
            {selectedSegment.lojaNome}
          </span>
          {!freeExplore && (
            <span className="hidden sm:inline text-xs text-white/60">
              — {stageInfo.titulo}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => navigate('/apresentacao')}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white/85 cursor-pointer"
          >
            <SlidersHorizontal size={12} />
            Segmento
          </button>

          <button
            type="button"
            disabled={resettingDemo}
            onClick={() => void resetDemo(selectedSegment.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white/85 disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw size={12} className={resettingDemo ? 'animate-spin' : ''} />
            Reiniciar Demo
          </button>

          <button
            type="button"
            onClick={() => void exitToCreateMerchantAccount()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFD60A] hover:bg-[#ffe45c] px-3 py-1.5 text-[11px] font-extrabold text-[#17140A] cursor-pointer"
          >
            <UserPlus size={12} />
            Criar conta da loja na hora
          </button>

          <button
            type="button"
            onClick={() => setMinimized(true)}
            aria-label="Minimizar barra de apresentação"
            className="ml-1 inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/15 hover:bg-white/25 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-sm transition-colors cursor-pointer shrink-0"
          >
            <ChevronDown size={16} />
            <span>Minimizar</span>
          </button>
        </div>
      </div>

      {freeExplore ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {FREE_EXPLORE_LINKS.map((item) => (
              <button
                key={item.to}
                type="button"
                onClick={() => navigate(item.to)}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  location.pathname === item.to.split('?')[0]
                    ? 'bg-[#FFD60A] text-[#17140A]'
                    : 'bg-white/10 text-white/85 hover:bg-white/15'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => goToStage(currentStage)}
            className="text-[11px] font-semibold text-[#FFD60A] hover:underline cursor-pointer"
          >
            Voltar ao roteiro guiado
          </button>
        </div>
      ) : (
        <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1">
              {DEMO_STAGES.map((st) => {
                const blockedByStep1Order = currentStage === 1 && st.step > 1 && stage1SubStep < 2
                return (
                  <button
                    key={st.step}
                    type="button"
                    disabled={blockedByStep1Order}
                    onClick={() => goToStage(st.step)}
                    title={blockedByStep1Order ? 'Mostre primeiro Estoque e depois Validades antes de avançar' : st.titulo}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      blockedByStep1Order ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                    } ${
                      st.step === currentStage
                        ? 'bg-[#FFD60A] text-[#17140A]'
                        : st.step < currentStage
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : 'bg-white/10 text-white/65 hover:text-white'
                    }`}
                  >
                    {st.step}. {st.titulo}
                  </button>
                )
              })}
              {currentStage === 1 && (
                <div className="ml-1 inline-flex items-center gap-1 rounded-lg border border-[#FFD60A]/35 bg-white/5 px-1.5 py-0.5">
                  <button
                    type="button"
                    onClick={() => goToStage(1, null, 1)}
                    className={`rounded px-2 py-0.5 text-[11px] font-bold transition-colors cursor-pointer ${
                      stage1SubStep === 1
                        ? 'bg-[#FFD60A] text-[#17140A]'
                        : 'bg-emerald-500/20 text-emerald-200'
                    }`}
                  >
                    1A. Estoque
                  </button>
                  <span className="text-[10px] text-white/45">→</span>
                  <button
                    type="button"
                    onClick={() => goToStage(1, null, 2)}
                    className={`rounded px-2 py-0.5 text-[11px] font-bold transition-colors cursor-pointer ${
                      stage1SubStep === 2
                        ? 'bg-[#FFD60A] text-[#17140A]'
                        : 'bg-white/10 text-white/75 hover:text-white'
                    }`}
                  >
                    1B. Controle de Validades
                  </button>
                </div>
              )}
              {currentStage === 3 && (
                <button
                  type="button"
                  onClick={() =>
                    goToStage(3, location.pathname === '/financeiro' ? '/pdv' : '/financeiro')
                  }
                  className="ml-1 rounded-lg border border-[#FFD60A]/40 bg-[#FFD60A]/15 px-2.5 py-1 text-[11px] font-bold text-[#FFD60A] cursor-pointer"
                >
                  {location.pathname === '/financeiro' ? 'Ir para PDV' : 'Abrir Financeiro + Bento'}
                </button>
              )}
            </div>
            <p className="text-[11px] leading-snug text-white/70 truncate">
              {stageHint}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={currentStage <= 1 && stage1SubStep <= 1}
              onClick={previousPresentationStep}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 px-2.5 py-1.5 text-xs font-semibold text-white/85 disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft size={14} /> Anterior
            </button>
            {currentStage < 4 ? (
              <button
                type="button"
                onClick={advancePresentationStep}
                className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-[#1D1D1F] cursor-pointer"
              >
                {currentStage === 1 && stage1SubStep === 1 ? 'Ir para Validades' : 'Próxima etapa'}{' '}
                <ChevronRight size={14} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => enableFreeExplore('/admin-home')}
                className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-[#1D1D1F] cursor-pointer"
              >
                <Compass size={13} /> Explorar livremente
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  )
}
