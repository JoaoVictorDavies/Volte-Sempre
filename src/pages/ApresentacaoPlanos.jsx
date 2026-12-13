import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  Clock,
  Compass,
  ShieldAlert,
  TrendingDown,
  UserPlus,
} from 'lucide-react'
import BrandWordmark from '../components/BrandWordmark'
import AppByVolte from '../components/AppByVolte'
import { BentoBadge } from '../components/BentoIdentity'
import { useDemoPresentation } from '../context/useDemoPresentation'
import { PLANS } from '../constants/plans'

const PERDAS_COMPARATIVAS = [
  'Descontos concedidos sem padrão no balcão ou após dividir a conta.',
  'Mercadoria vencendo na prateleira ou furo de estoque sem alerta imediato.',
  'Horas perdidas cadastrando nota por nota em planilhas ou sistemas lentos.',
  'Dúvida sobre quanto sobra de margem líquida após taxas de cartão.',
]

export default function ApresentacaoPlanos() {
  const navigate = useNavigate()
  const {
    selectedSegment,
    enableFreeExplore,
    exitToCreateMerchantAccount,
  } = useDemoPresentation()

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] px-4 py-6 pb-28 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/financeiro')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-white px-3.5 py-2 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] transition-colors cursor-pointer"
          >
            <ArrowLeft size={14} /> Voltar ao Financeiro
          </button>

          <BentoBadge>Etapa 4 · Fechamento Estratégico ({selectedSegment.lojaNome})</BentoBadge>
        </div>

        {/* Comparativo Valor vs Prejuízo Diário */}
        <section className="rounded-3xl border border-black/[0.08] bg-white p-6 sm:p-8 shadow-2xs space-y-5">
          <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#9B7413]">
                Investimento que se paga no balcão
              </p>
              <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#1D1D1F]">
                Quanto custa continuar sem controle na {selectedSegment.lojaNome}?
              </h1>
              <p className="mt-2.5 text-sm leading-relaxed text-[#6E6E73]">
                O <BrandWordmark variant="light" /> substitui controles manuais e sistemas rígidos por uma fração do que a loja perde mensalmente com erros operacionais.
              </p>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 space-y-2">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-rose-800">
                <TrendingDown size={14} /> Onde o lucro vaza hoje
              </p>
              <ul className="space-y-1.5">
                {PERDAS_COMPARATIVAS.map((item) => (
                  <li key={item} className="text-xs leading-relaxed text-rose-950">
                    • {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Dois Planos */}
          <div className="grid gap-4 md:grid-cols-2 pt-2">
            {[PLANS.essencial, PLANS.escala].map((plan) => {
              const isEscala = plan.codigo === 'escala'
              return (
                <article
                  key={plan.codigo}
                  className={`flex flex-col justify-between rounded-3xl border p-6 ${
                    isEscala
                      ? 'border-[#E6B800] bg-[#1D1D1F] text-white'
                      : 'border-black/[0.08] bg-[#F5F5F7] text-[#1D1D1F]'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <h2 className="text-lg font-bold">{plan.nome}</h2>
                      <span className={`text-xl font-extrabold ${isEscala ? 'text-[#FFD60A]' : 'text-[#1D1D1F]'}`}>
                        {plan.precoLabel}
                      </span>
                    </div>
                    <p className={`mt-1.5 text-xs ${isEscala ? 'text-white/70' : 'text-[#6E6E73]'}`}>
                      {plan.subtitulo}
                    </p>
                    <ul className="mt-4 space-y-2">
                      {plan.destaques.map((dest) => (
                        <li key={dest} className="flex items-start gap-2 text-xs leading-relaxed">
                          <Check
                            size={14}
                            className={`mt-0.5 shrink-0 ${isEscala ? 'text-[#FFD60A]' : 'text-emerald-700'}`}
                          />
                          <span>{dest}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </article>
              )
            })}
          </div>

          {/* Transparência obrigatória: sem teste grátis + 5 horas para ativação */}
          <div className="rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#9B7413]">
                <ShieldAlert size={14} /> Política transparente para o lojista
              </p>
              <p className="text-xs sm:text-sm font-semibold text-[#1D1D1F]">
                Não trabalhamos com teste grátis. Após criar a conta e confirmar o plano, a criação e ativação completa da loja acontecem em até <strong>5 horas</strong>.
              </p>
              <p className="inline-flex items-center gap-1.5 text-[11px] text-[#6E6E73]">
                <Clock size={12} /> Recorrência mensal via Pix Automático ou Cartão de Crédito.
              </p>
            </div>
          </div>

          {/* Ações finais */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void exitToCreateMerchantAccount()}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#FFD60A] hover:bg-[#f5ca00] border border-[#E6B800] px-6 py-4 text-sm font-extrabold text-[#17140A] shadow-sm transition-colors cursor-pointer"
            >
              <UserPlus size={17} />
              Criar conta da loja na hora
            </button>

            <button
              type="button"
              onClick={() => enableFreeExplore('/admin-home')}
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-black/[0.12] bg-white hover:bg-[#F5F5F7] px-5 py-4 text-xs sm:text-sm font-bold text-[#1D1D1F] transition-colors cursor-pointer"
            >
              <Compass size={16} />
              Explorar sistema livremente
            </button>
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 px-2 py-2 text-xs text-[#6E6E73]">
          <span>© 2024 <BrandWordmark variant="light" /></span>
          <AppByVolte />
        </footer>
      </div>
    </div>
  )
}
