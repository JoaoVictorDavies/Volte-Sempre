import { useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Download,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Store,
} from 'lucide-react'
import BrandLogo from '../BrandLogo'
import BrandWordmark, { VolteText } from '../BrandWordmark'
import AppByVolte from '../AppByVolte'
import LegalAcceptance from '../LegalAcceptance'
import { BentoAvatar, BentoBadge } from '../BentoIdentity'
import HomeInteractivePreview from './HomeInteractivePreview'
import {
  COMPARISON_ROWS,
  CORE_PILLARS,
  HOME_FAQS,
  SEGMENTS,
  getSupportLink,
} from '../../data/homeContent'
import { PLANS } from '../../constants/plans'

export default function HomeDesktop({
  isStandalone,
  aceitouTermos,
  setAceitouTermos,
  erro,
  entrando,
  onEntrarComGoogle,
  onInstalarClick,
  onScrollToAcesso,
}) {
  const [segmentId, setSegmentId] = useState(SEGMENTS[0].id)
  const activeSegment = SEGMENTS.find((s) => s.id === segmentId) || SEGMENTS[0]

  return (
    <main className="min-h-screen bg-[#11100e] text-[#f8f6ef] overflow-x-clip">
      {/* Cabeçalho executivo */}
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#11100e]/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-6 px-8 py-4">
          <a href="/" className="flex items-center gap-3" aria-label="Volte!Sempre, início">
            <BrandLogo className="h-10 w-10" />
            <BrandWordmark variant="dark" className="text-base" />
          </a>

          <nav className="flex items-center gap-7 text-xs font-medium text-white/65">
            <a className="transition hover:text-white" href="#recursos">Recursos</a>
            <a className="transition hover:text-white" href="#segmentos">Segmentos</a>
            <a className="transition hover:text-white" href="#comparativo">Antes vs. Depois</a>
            <a className="transition hover:text-white" href="#planos">Planos</a>
            <a className="transition hover:text-white" href="#perguntas">Dúvidas</a>
          </nav>

          <div className="flex items-center gap-3">
            {!isStandalone && (
              <button
                type="button"
                onClick={onInstalarClick}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-white/85 transition hover:border-[#FFD60A]/60 hover:text-[#FFD60A] cursor-pointer"
              >
                <Download size={14} />
                Instalar Aplicativo
              </button>
            )}
            <button
              type="button"
              onClick={onScrollToAcesso}
              className="rounded-full bg-[#FFD60A] px-5 py-2 text-xs font-bold text-[#17140A] transition hover:bg-[#ffe45c] cursor-pointer"
            >
              Fazer login
            </button>
          </div>
        </div>
      </header>

      {/* Hero Executivo em duas colunas */}
      <section className="relative mx-auto grid min-h-[calc(100svh-76px)] w-full max-w-7xl grid-cols-[0.95fr_1.05fr] items-center gap-12 px-8 py-14">
        <div className="pointer-events-none absolute -left-44 top-16 h-[32rem] w-[32rem] rounded-full bg-[#FFD60A]/[0.08] blur-[130px]" />

        <div className="relative z-10 max-w-xl space-y-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#FFD60A]/25 bg-[#FFD60A]/[0.08] px-4 py-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#FFD60A]">
            <Sparkles size={14} /> Sistema completo para varejo de qualquer segmento
          </span>

          <h1 className="text-6xl font-semibold leading-[1.01] tracking-[-0.045em]">
            Controle real do balcão{' '}
            <span className="block text-[#FFD60A]">ao fechamento.</span>
          </h1>

          <p className="text-lg leading-relaxed text-white/65">
            O <BrandWordmark variant="dark" /> une frente de caixa ultrarrápida, estoque com validades, gestão de fiado e o{' '}
            <strong className="text-[#FFD60A]">Bento</strong> — sua IA operacional para cadastrar produtos por foto e analisar seus números — funcionando no PC ou celular que você já tem.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onScrollToAcesso}
              className="inline-flex items-center gap-2 rounded-full bg-[#FFD60A] px-7 py-3.5 text-sm font-bold text-[#17140A] shadow-lg transition hover:bg-[#ffe45c] cursor-pointer"
            >
              Começar agora
              <ArrowRight size={16} />
            </button>
            <a
              href="#recursos"
              className="inline-flex items-center gap-2 rounded-full border border-white/15 px-5 py-3.5 text-sm font-medium text-white/80 transition hover:border-white/35 hover:text-white"
            >
              Ver recursos <ArrowDown size={15} />
            </a>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-white/10 pt-5 text-xs text-white/60">
            <div>
              <p className="font-bold text-white">Qualquer nicho</p>
              <p className="mt-0.5">Setores e marcas prontos no onboarding</p>
            </div>
            <div>
              <p className="font-bold text-white">Equipe em 1 minuto</p>
              <p className="mt-0.5">QR Code único sem exigir Gmail</p>
            </div>
            <div>
              <p className="font-bold text-white">Alertas no bolso</p>
              <p className="mt-0.5">Vendas, caixa e item zerado ao vivo</p>
            </div>
          </div>
        </div>

        <HomeInteractivePreview segment={activeSegment} />
      </section>

      {/* Grade de benefícios + destaque oficial do Bento */}
      <section id="recursos" className="scroll-mt-20 bg-[#f7f6f1] px-8 py-24 text-[#1D1D1F]">
        <div className="mx-auto max-w-7xl space-y-12">
          <div className="flex items-end justify-between gap-8">
            <div className="max-w-2xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#9B7413]">
                Construído para a rotina real da loja
              </p>
              <h2 className="mt-3 text-4xl font-semibold tracking-[-0.04em]">
                Menos improviso. Decisão rápida com números reais.
              </h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-[#6E6E73]">
              Cada ferramenta foi pensada para economizar tempo no atendimento e proteger o caixa contra erros operacionais.
            </p>
          </div>

          <div className="grid grid-cols-4 gap-4">
            {CORE_PILLARS.map((pillar) => {
              const Icon = pillar.icon
              return (
                <article
                  key={pillar.id}
                  className={`flex flex-col justify-between rounded-3xl border p-6 transition hover:-translate-y-1 hover:shadow-lg ${
                    pillar.isBento
                      ? 'border-[#E6B800] bg-[#1D1D1F] text-white'
                      : 'border-black/[0.07] bg-white text-[#1D1D1F]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      {pillar.isBento ? (
                        <BentoAvatar size="md" />
                      ) : (
                        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FFF3C4] text-[#8A6708]">
                          <Icon size={20} strokeWidth={1.8} />
                        </span>
                      )}
                      {pillar.isBento && <BentoBadge dark>Pede para o Bento</BentoBadge>}
                    </div>

                    <p
                      className={`mt-5 text-[10px] font-bold uppercase tracking-wider ${
                        pillar.isBento ? 'text-[#FFD60A]' : 'text-[#9B7413]'
                      }`}
                    >
                      {pillar.eyebrow}
                    </p>
                    <h3 className="mt-1.5 text-lg font-bold tracking-tight">{pillar.title}</h3>
                    <p
                      className={`mt-2.5 text-sm leading-relaxed ${
                        pillar.isBento ? 'text-white/70' : 'text-[#6E6E73]'
                      }`}
                    >
                      {pillar.description}
                    </p>
                  </div>

                  <ul className="mt-5 space-y-2 border-t border-current/10 pt-4">
                    {pillar.bullets.map((bullet) => (
                      <li
                        key={bullet}
                        className={`flex items-start gap-2 text-xs leading-relaxed ${
                          pillar.isBento ? 'text-white/85' : 'text-[#1D1D1F]/85'
                        }`}
                      >
                        <Check
                          size={14}
                          className={`mt-0.5 shrink-0 ${pillar.isBento ? 'text-[#FFD60A]' : 'text-emerald-700'}`}
                        />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              )
            })}
          </div>
        </div>
      </section>

      {/* Vitrine interativa de Segmentos (exemplos fictícios Volte) */}
      <section id="segmentos" className="scroll-mt-20 bg-white px-8 py-24 text-[#1D1D1F]">
        <div className="mx-auto grid max-w-7xl grid-cols-[0.85fr_1.15fr] items-start gap-12">
          <div className="space-y-5">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#9B7413]">
                Adaptação automática por ramo
              </p>
              <h2 className="mt-3 text-4xl font-semibold tracking-[-0.04em]">
                A tecnologia se molda ao seu comércio
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#6E6E73]">
                Clique em um segmento para visualizar como o <VolteText variant="light" /> prepara setores, acompanhamento de estoque e respostas do Bento.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {SEGMENTS.map((seg) => {
                const selected = seg.id === activeSegment.id
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => setSegmentId(seg.id)}
                    className={`rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white shadow-md'
                        : 'border-black/[0.08] bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#EBEBED]'
                    }`}
                  >
                    <p className="text-xs font-bold">{seg.lojaNome}</p>
                    <p className={`mt-0.5 text-[11px] ${selected ? 'text-white/70' : 'text-[#6E6E73]'}`}>
                      {seg.segmento}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="rounded-[2rem] border border-black/[0.08] bg-[#F5F5F7] p-7 space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-black/[0.08] pb-5">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1D1D1F] text-[#FFD60A]">
                  <Store size={22} />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#9B7413]">
                    {activeSegment.segmento}
                  </p>
                  <h3 className="text-2xl font-bold tracking-tight">{activeSegment.lojaNome}</h3>
                </div>
              </div>
              <div className="text-right">
                <p className="text-xs font-bold text-[#1D1D1F]">{activeSegment.metricaEstoque}</p>
                <p className="text-[11px] text-[#6E6E73]">{activeSegment.metricaVendas}</p>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-[#1D1D1F]/85">{activeSegment.tagline}</p>

            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                Setores prontos no painel
              </p>
              <div className="flex flex-wrap gap-2">
                {activeSegment.setores.map((setor) => (
                  <span
                    key={setor}
                    className="rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-xs font-semibold text-[#1D1D1F]"
                  >
                    {setor}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E6B800]/60 bg-[#FFFDF2] p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <BentoBadge>Pede para o Bento</BentoBadge>
                <span className="text-[11px] font-medium text-[#6E6E73]">
                  Pergunta real da operação
                </span>
              </div>
              <p className="text-xs font-semibold text-[#6E6E73]">
                “{activeSegment.exemploBentoPergunta}”
              </p>
              <p className="text-sm font-bold text-[#1D1D1F]">
                {activeSegment.exemploBentoResposta}
              </p>
            </div>

            <p className="text-xs font-medium text-[#6E6E73]">
              <strong className="text-[#1D1D1F]">Destaque operacional:</strong> {activeSegment.destaqueOperacional}
            </p>
          </div>
        </div>
      </section>

      {/* Comparativo Antes vs Com Volte!Sempre */}
      <section id="comparativo" className="scroll-mt-20 bg-[#11100e] px-8 py-24">
        <div className="mx-auto max-w-7xl space-y-10">
          <div className="flex items-end justify-between gap-8">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FFD60A]">
                Evolução operacional
              </p>
              <h2 className="mt-3 text-4xl font-semibold tracking-[-0.04em]">
                Antes vs. Com <BrandWordmark variant="dark" />
              </h2>
            </div>
            <p className="max-w-md text-sm text-white/60">
              Veja o que muda já nos primeiros dias ao sair de controles manuais para uma operação conectada.
            </p>
          </div>

          <div className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.03]">
            <div className="grid grid-cols-[0.9fr_1fr_1.1fr] border-b border-white/10 bg-white/[0.04] px-6 py-4 text-xs font-bold uppercase tracking-wider text-white/60">
              <span>Rotina da loja</span>
              <span>Antes (manual / sistemas rígidos)</span>
              <span className="text-[#FFD60A]">Com Volte!Sempre</span>
            </div>
            <div className="divide-y divide-white/10">
              {COMPARISON_ROWS.map((row) => (
                <div
                  key={row.aspect}
                  className="grid grid-cols-[0.9fr_1fr_1.1fr] items-center gap-6 px-6 py-5 text-sm"
                >
                  <p className="font-semibold text-white">{row.aspect}</p>
                  <p className="text-white/55">{row.before}</p>
                  <p className="flex items-start gap-2.5 font-medium text-emerald-200">
                    <Check size={16} className="mt-0.5 shrink-0 text-[#FFD60A]" />
                    <span>{row.after}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Planos transparentes */}
          <div id="planos" className="scroll-mt-24 pt-12">
            <div className="flex items-end justify-between gap-6">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FFD60A]">
                  Planos sob medida para o tamanho do estoque
                </p>
                <h2 className="mt-2 text-3xl font-semibold tracking-tight">
                  5 horas iniciais liberadas ao criar a loja
                </h2>
              </div>
              <p className="text-xs text-white/55">
                Recorrência mensal via Pix Automático ou Cartão de Crédito.
              </p>
            </div>

            <div className="mt-7 grid grid-cols-2 gap-6">
              {[PLANS.essencial, PLANS.escala].map((plan) => (
                <article
                  key={plan.codigo}
                  className={`flex flex-col justify-between rounded-3xl border p-7 ${
                    plan.codigo === 'escala'
                      ? 'border-[#FFD60A]/55 bg-[#FFD60A]/[0.07]'
                      : 'border-white/12 bg-white/[0.03]'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-4">
                      <h3 className="text-xl font-bold text-white">{plan.nome}</h3>
                      <span className="text-xl font-extrabold text-[#FFD60A]">{plan.precoLabel}</span>
                    </div>
                    <p className="mt-2 text-sm text-white/65">{plan.subtitulo}</p>
                    <ul className="mt-5 space-y-2.5">
                      {plan.destaques.map((item) => (
                        <li key={item} className="flex items-start gap-2.5 text-sm text-white/85">
                          <Check size={16} className="mt-0.5 shrink-0 text-[#FFD60A]" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={onScrollToAcesso}
                    className={`mt-7 inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-xs font-bold transition cursor-pointer ${
                      plan.codigo === 'escala'
                        ? 'bg-[#FFD60A] text-[#17140A] hover:bg-[#ffe45c]'
                        : 'border border-white/20 bg-white/10 text-white hover:bg-white/15'
                    }`}
                  >
                    Começar com {plan.nome}
                    <ArrowRight size={15} />
                  </button>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="perguntas" className="scroll-mt-20 bg-[#171612] px-8 py-24">
        <div className="mx-auto grid max-w-7xl grid-cols-[0.75fr_1.25fr] gap-12">
          <div>
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-[#FFD60A]">
              <CircleHelp size={15} /> Respostas diretas
            </p>
            <h2 className="mt-3 text-4xl font-semibold tracking-[-0.04em]">
              Dúvidas frequentes
            </h2>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/60">
              Tudo esclarecido antes de criar sua loja no <BrandWordmark variant="dark" />.
            </p>
            <a
              href={getSupportLink('Olá, tenho uma dúvida sobre o Volte!Sempre.')}
              target="_blank"
              rel="noreferrer"
              className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-[#FFD60A] hover:underline"
            >
              <MessageCircle size={15} /> Falar no WhatsApp com a equipe
            </a>
          </div>

          <div className="divide-y divide-white/10 border-y border-white/10">
            {HOME_FAQS.map((item, idx) => (
              <details key={item.question} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-white/90 marker:hidden">
                  <span>
                    <span className="mr-3 font-mono text-[10px] text-[#FFD60A]/65">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    {item.question}
                  </span>
                  <ChevronDown size={17} className="shrink-0 text-white/45 transition group-open:rotate-180" />
                </summary>
                <p className="pl-8 pr-6 pt-3 text-sm leading-relaxed text-white/60">{item.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Card final de login / cadastro */}
      <section id="acesso" className="scroll-mt-12 bg-[#f7f6f1] px-8 py-20 text-[#1D1D1F]">
        <div className="mx-auto grid max-w-5xl grid-cols-[0.9fr_1.1fr] items-center gap-10 rounded-[2rem] border border-black/[0.07] bg-white p-10 shadow-[0_28px_90px_rgba(0,0,0,0.08)]">
          <div>
            <BrandLogo className="h-12 w-12" />
            <h2 className="mt-5 text-3xl font-semibold tracking-[-0.04em]">
              Leve o <BrandWordmark variant="light" /> para a sua loja.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#6E6E73]">
              Entre com sua conta Google, escolha o nicho do seu negócio e comece a vender em poucos minutos.
            </p>
          </div>

          <div>
            <LegalAcceptance checked={aceitouTermos} onChange={setAceitouTermos} light />
            {erro && <p role="alert" className="mt-3 text-sm font-medium text-rose-700">{erro}</p>}

            <button
              type="button"
              onClick={onEntrarComGoogle}
              disabled={entrando}
              className="mt-5 flex w-full items-center justify-center gap-3 rounded-full bg-[#FFD60A] px-6 py-4 text-sm font-bold text-[#17140A] border border-[#E6B800] transition hover:bg-[#ffe45c] disabled:cursor-wait disabled:opacity-60 cursor-pointer"
            >
              {entrando ? 'Conectando com Google...' : 'Entrar ou criar minha loja'}
              {!entrando && <ArrowRight size={17} />}
            </button>

            <p className="mt-3 flex items-center justify-center gap-2 text-[11px] text-[#6E6E73]">
              <ShieldCheck size={13} /> Aceite registrado com segurança na sua conta.
            </p>
          </div>
        </div>
      </section>

      {/* Rodapé executivo com © 2024 e botão discreto de instalar app */}
      <footer className="bg-[#11100e] px-8 py-7 text-xs text-white/45">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6">
            <span>© 2024 <BrandWordmark variant="dark" /></span>
            <a href="/politicas?aba=privacidade" className="transition hover:text-white">
              Política de Privacidade
            </a>
            <a href="/politicas?aba=termos" className="transition hover:text-white">
              Termos de Uso
            </a>
            {!isStandalone && (
              <button
                type="button"
                onClick={onInstalarClick}
                className="inline-flex items-center gap-1.5 font-semibold text-[#FFD60A] hover:underline cursor-pointer"
              >
                <Download size={13} /> Instalar Aplicativo
              </button>
            )}
          </div>
          <AppByVolte dark />
        </div>
      </footer>
    </main>
  )
}
