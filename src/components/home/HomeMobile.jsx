import { useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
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

export default function HomeMobile({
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
    <main className="min-h-screen bg-[#11100e] pb-24 text-[#f8f6ef] overflow-x-clip">
      {/* Cabeçalho compacto fixo para polegar */}
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-white/[0.08] bg-[#11100e]/90 px-4 py-3 backdrop-blur-md">
        <a href="/" className="flex items-center gap-2.5 min-w-0" aria-label="Volte!Sempre, início">
          <BrandLogo className="h-8 w-8 shrink-0" />
          <BrandWordmark variant="dark" className="text-sm" />
        </a>

        <div className="flex items-center gap-2 shrink-0">
          {!isStandalone && (
            <button
              type="button"
              onClick={onInstalarClick}
              className="inline-flex items-center gap-1 rounded-full border border-[#FFD60A]/40 bg-[#FFD60A]/10 px-3 py-1.5 text-[11px] font-semibold text-[#FFD60A]"
            >
              <Download size={12} />
              Instalar
            </button>
          )}
          <button
            type="button"
            onClick={onScrollToAcesso}
            className="rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white"
          >
            Entrar
          </button>
        </div>
      </header>

      {/* Hero mobile enxuto + Preview nativo */}
      <section className="relative px-4 pt-6 pb-9 space-y-6">
        <div className="pointer-events-none absolute -left-24 top-4 h-64 w-64 rounded-full bg-[#FFD60A]/10 blur-[90px]" />

        <div className="relative space-y-3.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FFD60A]/25 bg-[#FFD60A]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#FFD60A]">
            <Sparkles size={12} /> Para qualquer loja ou negócio
          </span>
          <h1 className="text-[2.35rem] font-semibold leading-[1.04] tracking-[-0.045em]">
            O sistema que se adapta{' '}
            <span className="text-[#FFD60A]">à sua loja.</span>
          </h1>
          <p className="text-sm leading-relaxed text-white/65">
            PDV ágil no celular ou PC, controle de estoque e validades, fiado organizado e o{' '}
            <strong className="text-[#FFD60A]">Bento</strong> (gerente de IA) para cadastrar por foto e responder seus números.
          </p>

          <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-white/70">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1">
              <Check size={12} className="text-[#FFD60A]" /> Sem equipamento caro
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1">
              <Check size={12} className="text-[#FFD60A]" /> Equipe via QR Code
            </span>
          </div>
        </div>

        <HomeInteractivePreview segment={activeSegment} compact />
      </section>

      {/* Vitrine deslizável de segmentos (somente marcas fictícias Volte) */}
      <section className="bg-[#f7f6f1] px-4 py-10 text-[#1D1D1F]">
        <div className="space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#9B7413]">
            Sob medida por segmento
          </p>
          <h2 className="text-2xl font-bold tracking-tight">
            Do mercadinho à loja de construção
          </h2>
          <p className="text-xs leading-relaxed text-[#6E6E73]">
            Escolha um ramo abaixo para ver como o <VolteText variant="light" /> estrutura setores, estoque e o Bento para aquela operação.
          </p>
        </div>

        <div className="mt-4 flex gap-2 overflow-x-auto pb-2 snap-x">
          {SEGMENTS.map((seg) => {
            const selected = seg.id === activeSegment.id
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => setSegmentId(seg.id)}
                className={`snap-start shrink-0 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
                  selected
                    ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                    : 'bg-white text-[#1D1D1F] border-black/[0.1]'
                }`}
              >
                {seg.lojaNome}
              </button>
            )
          })}
        </div>

        <article className="mt-3 rounded-3xl border border-black/[0.08] bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9B7413]">
                {activeSegment.segmento}
              </p>
              <h3 className="text-lg font-bold text-[#1D1D1F]">{activeSegment.lojaNome}</h3>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-2.5 py-1 text-[10px] font-semibold text-[#1D1D1F]">
              <Store size={11} /> {activeSegment.metricaVendas}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-[#6E6E73]">{activeSegment.tagline}</p>

          <div className="flex flex-wrap gap-1.5">
            {activeSegment.setores.map((setor) => (
              <span
                key={setor}
                className="rounded-lg bg-[#F5F5F7] px-2.5 py-1 text-[11px] font-medium text-[#1D1D1F]"
              >
                {setor}
              </span>
            ))}
          </div>

          <div className="rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] p-3 space-y-1.5">
            <BentoBadge>Pede para o Bento</BentoBadge>
            <p className="text-xs font-medium text-[#1D1D1F]">
              “{activeSegment.exemploBentoResposta}”
            </p>
          </div>

          <p className="text-[11px] font-medium text-[#6E6E73]">
            {activeSegment.destaqueOperacional}
          </p>
        </article>
      </section>

      {/* Pilares operacionais em cards escaneáveis */}
      <section className="bg-[#f7f6f1] px-4 pb-10 pt-2 text-[#1D1D1F]">
        <div className="space-y-3">
          {CORE_PILLARS.map((pillar) => {
            const Icon = pillar.icon
            return (
              <article
                key={pillar.id}
                className={`rounded-3xl border p-5 space-y-3 ${
                  pillar.isBento
                    ? 'border-[#E6B800] bg-[#1D1D1F] text-white'
                    : 'border-black/[0.08] bg-white text-[#1D1D1F]'
                }`}
              >
                <div className="flex items-center gap-3">
                  {pillar.isBento ? (
                    <BentoAvatar size="md" />
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FFF3C4] text-[#8A6708]">
                      <Icon size={19} />
                    </span>
                  )}
                  <div>
                    <p
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        pillar.isBento ? 'text-[#FFD60A]' : 'text-[#9B7413]'
                      }`}
                    >
                      {pillar.eyebrow}
                    </p>
                    <h3 className="text-base font-bold leading-snug">{pillar.title}</h3>
                  </div>
                </div>

                <p className={`text-xs leading-relaxed ${pillar.isBento ? 'text-white/75' : 'text-[#6E6E73]'}`}>
                  {pillar.description}
                </p>

                <ul className="space-y-1.5 pt-1">
                  {pillar.bullets.map((bullet) => (
                    <li
                      key={bullet}
                      className={`flex items-start gap-2 text-xs ${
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
      </section>

      {/* Comparativo Antes vs Com Volte!Sempre */}
      <section className="bg-[#11100e] px-4 py-10">
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#FFD60A]">
          Na prática do balcão
        </p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight">
          Antes vs. Com <BrandWordmark variant="dark" />
        </h2>

        <div className="mt-5 space-y-3">
          {COMPARISON_ROWS.map((row) => (
            <article key={row.aspect} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-white/80">
                {row.aspect}
              </h3>
              <div className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <strong className="block text-[10px] uppercase tracking-wider text-rose-300">Antes</strong>
                {row.before}
              </div>
              <div className="rounded-xl bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
                <strong className="block text-[10px] uppercase tracking-wider text-[#FFD60A]">
                  Com Volte!Sempre
                </strong>
                {row.after}
              </div>
            </article>
          ))}
        </div>

        {/* Planos objetivos */}
        <div className="mt-10 space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#FFD60A]">
            Planos transparentes · 5h iniciais de ativação
          </p>
          {[PLANS.essencial, PLANS.escala].map((plan) => (
            <article
              key={plan.codigo}
              className={`rounded-2xl border p-4 space-y-2.5 ${
                plan.codigo === 'escala'
                  ? 'border-[#FFD60A]/50 bg-[#FFD60A]/[0.06]'
                  : 'border-white/12 bg-white/[0.03]'
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-base font-bold text-white">{plan.nome}</h3>
                <span className="text-sm font-extrabold text-[#FFD60A]">{plan.precoLabel}</span>
              </div>
              <p className="text-xs text-white/65">{plan.subtitulo}</p>
              <ul className="space-y-1.5 pt-1">
                {plan.destaques.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-xs text-white/80">
                    <Check size={13} className="mt-0.5 shrink-0 text-[#FFD60A]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        {/* FAQ */}
        <div className="mt-10">
          <h2 className="text-xl font-bold tracking-tight">Dúvidas frequentes</h2>
          <div className="mt-4 divide-y divide-white/10 border-y border-white/10">
            {HOME_FAQS.map((item) => (
              <details key={item.question} className="group py-3.5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-white/90 marker:hidden">
                  <span>{item.question}</span>
                  <ChevronDown size={16} className="shrink-0 text-white/45 transition group-open:rotate-180" />
                </summary>
                <p className="pt-2.5 text-xs leading-relaxed text-white/60">{item.answer}</p>
              </details>
            ))}
          </div>
          <a
            href={getSupportLink('Olá, tenho uma dúvida sobre o Volte!Sempre.')}
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex items-center gap-2 text-xs font-semibold text-[#FFD60A]"
          >
            <MessageCircle size={14} /> Falar com a equipe no WhatsApp
          </a>
        </div>
      </section>

      {/* Bloco de acesso */}
      <section id="acesso" className="scroll-mt-16 bg-[#f7f6f1] px-4 py-10 text-[#1D1D1F]">
        <div className="rounded-3xl border border-black/[0.08] bg-white p-5 shadow-md space-y-4">
          <div className="flex items-center gap-3">
            <BrandLogo className="h-11 w-11 shrink-0" />
            <div>
              <h2 className="text-lg font-bold leading-tight">
                Comece com o <BrandWordmark variant="light" />
              </h2>
              <p className="text-xs text-[#6E6E73]">
                Entre com sua conta Google para criar ou acessar sua loja.
              </p>
            </div>
          </div>

          <LegalAcceptance checked={aceitouTermos} onChange={setAceitouTermos} light />
          {erro && <p role="alert" className="text-xs font-semibold text-rose-700">{erro}</p>}

          <button
            type="button"
            onClick={onEntrarComGoogle}
            disabled={entrando}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#FFD60A] hover:bg-[#ffe45c] px-5 py-3.5 text-sm font-bold text-[#17140A] border border-[#E6B800] transition-colors disabled:opacity-60"
          >
            {entrando ? 'Conectando com Google...' : 'Entrar ou criar minha loja'}
            {!entrando && <ArrowRight size={16} />}
          </button>

          <p className="flex items-center justify-center gap-1.5 text-[10px] text-[#6E6E73]">
            <ShieldCheck size={12} /> Login protegido e dados isolados por loja.
          </p>
        </div>
      </section>

      {/* Rodapé com © 2024 + botão discreto Instalar Aplicativo */}
      <footer className="space-y-4 bg-[#11100e] px-4 py-7 text-xs text-white/50">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>
            © 2024 <BrandWordmark variant="dark" />
          </span>
          <AppByVolte dark />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <a href="/politicas?aba=privacidade" className="hover:text-white">
            Privacidade
          </a>
          <a href="/politicas?aba=termos" className="hover:text-white">
            Termos de Uso
          </a>
          {!isStandalone && (
            <button
              type="button"
              onClick={onInstalarClick}
              className="inline-flex items-center gap-1.5 font-semibold text-[#FFD60A]"
            >
              <Download size={12} /> Instalar Aplicativo
            </button>
          )}
        </div>
      </footer>

      {/* Barra inferior fixa thumb-friendly */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#11100e]/95 px-4 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-md items-center gap-2.5">
          <button
            type="button"
            onClick={onScrollToAcesso}
            className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#FFD60A] px-4 py-3 text-xs font-extrabold text-[#17140A] shadow-sm active:scale-[0.99]"
          >
            Começar agora
            <ArrowRight size={15} />
          </button>
          {!isStandalone && (
            <button
              type="button"
              onClick={onInstalarClick}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-xs font-semibold text-white"
            >
              <Download size={14} />
              Instalar App
            </button>
          )}
        </div>
      </div>
    </main>
  )
}
