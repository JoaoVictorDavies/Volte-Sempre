import { useEffect } from 'react'
import {
  ArrowRight,
  BookOpenCheck,
  Check,
  Loader2,
  LogOut,
  Play,
  RotateCcw,
  Store,
  UserPlus,
} from 'lucide-react'
import BrandLogo from '../components/BrandLogo'
import BrandWordmark from '../components/BrandWordmark'
import AppByVolte from '../components/AppByVolte'
import { useAuth } from '../context/useAuth'
import { useDemoPresentation } from '../context/useDemoPresentation'
import { DEMO_SEGMENTS } from '../constants/demoMode'

export default function ApresentacaoPreparo() {
  const { user, signOut } = useAuth()
  const {
    selectedSegmentId,
    setSelectedSegmentId,
    bootstrappingDemo,
    resettingDemo,
    demoError,
    lastResetMessage,
    ensureDemoResetForLogin,
    startPresentation,
    resetDemo,
    exitToCreateMerchantAccount,
  } = useDemoPresentation()

  useEffect(() => {
    void ensureDemoResetForLogin()
  }, [ensureDemoResetForLogin])

  const ocupado = bootstrappingDemo || resettingDemo

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F5F7] text-[#1D1D1F]">
      {/* Cabeçalho do representante */}
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/90 px-4 py-3.5 backdrop-blur-md sm:px-8">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo className="h-9 w-9 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <BrandWordmark variant="light" className="text-sm sm:text-base" />
                <span className="rounded-full bg-[#1D1D1F] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#FFD60A]">
                  Modo Apresentação Comercial
                </span>
              </div>
              <p className="truncate text-[11px] text-[#6E6E73]">
                Conta de prospecção: {user?.email || 'representante@usevolte.com.br'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void resetDemo(selectedSegmentId)}
              disabled={ocupado}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-[#EBEBED] px-3 py-2 text-xs font-semibold text-[#1D1D1F] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw size={13} className={resettingDemo ? 'animate-spin' : ''} />
              Reiniciar Demo
            </button>
            <button
              type="button"
              onClick={() => void exitToCreateMerchantAccount()}
              disabled={ocupado}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFD60A] hover:bg-[#f5ca00] border border-[#E6B800] px-3.5 py-2 text-xs font-bold text-[#17140A] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <UserPlus size={13} />
              Criar conta da loja na hora
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-white hover:bg-rose-50 hover:text-rose-700 px-3 py-2 text-xs font-medium text-[#6E6E73] transition-colors cursor-pointer"
            >
              <LogOut size={13} />
              Sair
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        {bootstrappingDemo && (
          <div className="flex items-center gap-3 rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] px-4 py-3 text-xs font-semibold text-[#1D1D1F]">
            <Loader2 size={16} className="animate-spin text-[#9B7413] shrink-0" />
            <span>Preparando e restaurando ambiente sandbox limpo para este atendimento...</span>
          </div>
        )}

        {lastResetMessage && !bootstrappingDemo && (
          <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
            <Check size={15} className="shrink-0" />
            <span>{lastResetMessage}</span>
          </div>
        )}

        {demoError && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
            {demoError}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
          {/* Guia de Rotina em Texto Corrido */}
          <section className="rounded-3xl border border-black/[0.07] bg-white p-6 shadow-2xs sm:p-8 space-y-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFF3C4] text-[#8A6708]">
                <BookOpenCheck size={18} />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#9B7413]">
                  Guia de Rotina de Campo
                </p>
                <h1 className="text-xl font-bold tracking-tight text-[#1D1D1F]">
                  Como conduzir a visita na loja
                </h1>
              </div>
            </div>

            <div className="space-y-3.5 text-sm leading-relaxed text-[#3A3A3C]">
              <p>
                Ao chegar na loja, observe o movimento por alguns segundos e aproxime-se do balcão com postura tranquila, sorriso aberto e o tablet em mãos sem parecer apressado. Cumprimente quem estiver atendendo, apresente-se em uma frase curta dizendo que é da <BrandWordmark variant="light" /> e pergunte com naturalidade se o proprietário ou responsável pelas decisões está na loja no momento.
              </p>

              <p>
                Se o proprietário não estiver, não queime a apresentação completa para quem não decide a compra. Converse com a equipe com respeito, elogie a organização do espaço, descubra em qual horário o dono costuma passar por lá ou pegue o nome e o melhor contato para falar com ele, agradecendo antes de sair e anotando tudo para retornar no horário certo.
              </p>

              <p>
                Quando o dono estiver presente, respeite o tempo dele: pergunte qual é a maior dor hoje entre fila no caixa, cadastro demorado, validade ou controle financeiro, e peça de 3 a 5 minutos ali no balcão mesmo para mostrar o sistema funcionando ao vivo no tablet, adaptado para o segmento exato daquela loja. Conduza a demonstração de forma objetiva, sem abrir telas aleatórias: mostre o cadastro ao vivo com foto de um produto real da prateleira usando o Bento, passe esse produto no PDV e mostre os números claros no Financeiro.
              </p>

              <p>
                No fechamento, siga conforme a resposta do lojista. Se ele decidir fechar na hora, toque em <strong>“Criar conta da loja na hora”</strong> para abrir o QR Code no tablet e acompanhe o proprietário enquanto ele escaneia com o próprio celular, entra com o e-mail Google dele, escolhe o plano e conclui o pagamento (mantendo a demonstração intacta no seu tablet) — deixando sempre transparente que <strong>não trabalhamos com teste grátis</strong> e que o prazo para criação e liberação completa da loja é de até <strong>5 horas</strong> após a confirmação. Se ele preferir não fechar naquele momento, responda às dúvidas com calma, não faça pressão, deixe seu contato e mantenha a porta aberta para um próximo retorno.
              </p>

              <p className="rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] px-4 py-3 text-xs sm:text-sm font-medium text-[#1D1D1F]">
                <strong>Regra obrigatória ao encerrar qualquer atendimento:</strong> fechando a venda ou não, preencha imediatamente os dados da loja e o status real da visita no <strong>CRM da Volte</strong> logo após sair do estabelecimento para manter o histórico da rota atualizado.
              </p>
            </div>
          </section>

          {/* Seletor Rápido de Segmento + Iniciar Apresentação */}
          <section className="rounded-3xl border border-black/[0.07] bg-white p-6 shadow-2xs sm:p-8 space-y-5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#9B7413]">
                Preparação em 1 toque
              </p>
              <h2 className="mt-1 text-xl font-bold tracking-tight text-[#1D1D1F]">
                Escolha o segmento da loja visitada
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6E73]">
                Ao iniciar, o ambiente sandbox será restaurado com setores, produtos de exemplo, histórico de vendas e caixa aberto para o segmento escolhido.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {DEMO_SEGMENTS.map((seg) => {
                const selected = seg.id === selectedSegmentId
                return (
                  <button
                    key={seg.id}
                    type="button"
                    disabled={ocupado}
                    onClick={() => setSelectedSegmentId(seg.id)}
                    className={`rounded-2xl border p-3.5 text-left transition-all cursor-pointer disabled:opacity-60 ${
                      selected
                        ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white shadow-sm'
                        : 'border-black/[0.08] bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#EBEBED]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                        <Store size={13} className={selected ? 'text-[#FFD60A]' : 'text-[#6E6E73]'} />
                        {seg.lojaNome}
                      </span>
                      {selected && <Check size={14} className="text-[#FFD60A] shrink-0" />}
                    </div>
                    <p className={`mt-1 text-[11px] leading-snug ${selected ? 'text-white/75' : 'text-[#6E6E73]'}`}>
                      {seg.nicho}
                    </p>
                  </button>
                )
              })}
            </div>

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                disabled={ocupado}
                onClick={() => void startPresentation(selectedSegmentId)}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-4 text-sm font-bold text-[#FFD60A] shadow-md transition-all disabled:opacity-60 cursor-pointer"
              >
                {resettingDemo ? (
                  <>
                    <Loader2 size={17} className="animate-spin" />
                    Preparando loja demonstrativa...
                  </>
                ) : (
                  <>
                    <Play size={16} />
                    Iniciar Apresentação no Tablet
                    <ArrowRight size={16} />
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={ocupado}
                onClick={() => void exitToCreateMerchantAccount()}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E6B800] bg-[#FFD60A] hover:bg-[#f5ca00] px-5 py-3 text-xs sm:text-sm font-bold text-[#17140A] transition-colors disabled:opacity-60 cursor-pointer"
              >
                <UserPlus size={15} />
                Fechou na hora? Criar conta da loja na hora
              </button>
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-black/[0.06] bg-white px-4 py-5 text-xs text-[#6E6E73] sm:px-8">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3">
          <span>© 2024 <BrandWordmark variant="light" /></span>
          <AppByVolte />
        </div>
      </footer>
    </div>
  )
}
