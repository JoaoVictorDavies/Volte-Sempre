import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Download, Share, ShieldCheck, Smartphone, X } from 'lucide-react'
import BrandLogo from './BrandLogo'
import BrandWordmark from './BrandWordmark'

const INSTALL_STEPS_BY_PLATFORM = {
  ios: {
    badge: 'iPhone / iPad (Safari)',
    title: 'Instale o Volte!Sempre em 2 toques',
    subtitle: 'O Safari do iOS pede instalação direta pelo botão Compartilhar:',
    steps: [
      'Toque no ícone Compartilhar (quadrado com seta para cima) na barra inferior ou superior do Safari.',
      'Role a lista e toque em "Adicionar à Tela de Início", depois confirme em "Adicionar".',
    ],
    icon: Share,
  },
  android: {
    badge: 'Android (Chrome / Edge)',
    title: 'Instale o aplicativo na tela inicial',
    subtitle: 'Caso a janela automática não tenha aparecido, faça pelo menu do navegador:',
    steps: [
      'Toque no menu de três pontos (⋮) no canto superior direito do navegador.',
      'Toque em "Instalar aplicativo" ou "Adicionar à tela inicial" e confirme.',
    ],
    icon: Smartphone,
  },
  desktop: {
    badge: 'Computador (Chrome / Edge)',
    title: 'Instale o Volte!Sempre no seu PC',
    subtitle: 'Use o sistema como aplicativo dedicado fora das abas comuns:',
    steps: [
      'Clique no ícone de instalação na barra de endereços (ou no menu ⋮ do navegador).',
      'Clique em "Instalar Volte!Sempre" para fixar na área de trabalho ou barra de tarefas.',
    ],
    icon: Download,
  },
}

export default function HomeTermsInstallFlow({
  showTermsModal,
  showInstallGuide,
  platform = 'desktop',
  onAcceptTerms,
  onCloseInstallGuide,
}) {
  if (!showTermsModal && !showInstallGuide) return null

  const guide = INSTALL_STEPS_BY_PLATFORM[platform] || INSTALL_STEPS_BY_PLATFORM.desktop
  const GuideIcon = guide.icon

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center sm:p-5">
      {showTermsModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="home-terms-title"
          className="w-full max-w-md overflow-hidden rounded-[1.75rem] border border-black/[0.08] bg-white shadow-[0_32px_90px_rgba(0,0,0,0.42)]"
        >
          <div className="bg-[#1D1D1F] px-6 py-5 text-white">
            <div className="flex items-center gap-3">
              <BrandLogo className="h-10 w-10 shrink-0" />
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#FFD60A]">
                  Transparência e Segurança
                </p>
                <h2 id="home-terms-title" className="mt-0.5 text-lg font-bold tracking-tight">
                  Antes de começar no <BrandWordmark variant="dark" />
                </h2>
              </div>
            </div>
          </div>

          <div className="space-y-4 px-6 py-5 text-[#1D1D1F]">
            <p className="text-xs sm:text-sm leading-relaxed text-[#6E6E73]">
              Para proteger os dados da sua loja e liberar a experiência completa (incluindo instalação como aplicativo neste aparelho), confirme a leitura dos nossos documentos:
            </p>

            <div className="space-y-2 rounded-2xl border border-black/[0.07] bg-[#F5F5F7] p-3.5 text-xs">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-700" />
                <p className="text-[#1D1D1F]/85 leading-relaxed">
                  <strong>Isolamento por loja:</strong> estoque, vendas e financeiro da sua empresa ficam protegidos por autenticação e regras multitenant.
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-700" />
                <p className="text-[#1D1D1F]/85 leading-relaxed">
                  <strong>IA com revisão humana:</strong> o Bento auxilia nos cadastros e análises sem alterar seus dados sem confirmação.
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-[#6E6E73]">
              Consulte na íntegra os{' '}
              <Link
                to="/politicas?aba=termos"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#9B7413] underline underline-offset-2"
              >
                Termos de Uso
              </Link>{' '}
              e a{' '}
              <Link
                to="/politicas?aba=privacidade"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#9B7413] underline underline-offset-2"
              >
                Política de Privacidade
              </Link>
              .
            </p>

            <button
              type="button"
              onClick={onAcceptTerms}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#FFD60A] hover:bg-[#ffe45c] active:scale-[0.99] px-5 py-3.5 text-sm font-bold text-[#17140A] border border-[#E6B800] shadow-sm transition-all cursor-pointer"
            >
              <span>Aceitar os termos e continuar</span>
              <ArrowRight size={16} />
            </button>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-[#86868B]">
              <ShieldCheck size={13} />
              Ao aceitar, você também poderá instalar o app na tela inicial.
            </p>
          </div>
        </div>
      ) : (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="home-install-guide-title"
          className="w-full max-w-md overflow-hidden rounded-[1.75rem] border border-black/[0.08] bg-white shadow-[0_32px_90px_rgba(0,0,0,0.42)]"
        >
          <div className="flex items-start justify-between gap-3 bg-[#1D1D1F] px-6 py-5 text-white">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FFD60A] text-[#17140A]">
                <GuideIcon size={20} />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#FFD60A]">
                  {guide.badge}
                </p>
                <h2 id="home-install-guide-title" className="mt-0.5 text-base sm:text-lg font-bold tracking-tight">
                  {guide.title}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseInstallGuide}
              aria-label="Fechar guia de instalação"
              className="rounded-xl p-1.5 text-white/55 hover:bg-white/10 hover:text-white transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          <div className="space-y-4 px-6 py-5 text-[#1D1D1F]">
            <p className="text-xs sm:text-sm leading-relaxed text-[#6E6E73]">
              {guide.subtitle}
            </p>

            <ol className="space-y-2.5">
              {guide.steps.map((step, index) => (
                <li
                  key={step}
                  className="flex items-start gap-3 rounded-2xl border border-black/[0.07] bg-[#F5F5F7] p-3.5"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1D1D1F] text-xs font-bold text-[#FFD60A]">
                    {index + 1}
                  </span>
                  <span className="text-xs sm:text-sm font-medium leading-relaxed text-[#1D1D1F]">
                    {step}
                  </span>
                </li>
              ))}
            </ol>

            <button
              type="button"
              onClick={onCloseInstallGuide}
              className="w-full rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-3 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              Continuar no navegador
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
