import { useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  Loader2,
  MessageCircle,
  PackageCheck,
  Percent,
  ShieldCheck,
} from 'lucide-react'
import SiteRecebimentosTab from './SiteRecebimentosTab'

export default function SiteAtivacaoWizard({
  etapa = 'convencimento',
  onMudarEtapa,
  site,
  lojaNome = '',
  validProductsCount = 0,
  criandoSite = false,
  erroSite = '',
  onCriarSite,
  asaasConta,
  ownerEmail = '',
  splitPercentual = 5,
  onAsaasAtualizado,
}) {
  const [copiado, setCopiado] = useState(false)

  const etapaAtual = !site ? 'convencimento' : etapa === 'convencimento' ? 'preview' : etapa
  const stepNumber = etapaAtual === 'convencimento' ? 1 : etapaAtual === 'preview' ? 2 : 3
  const publicPath = site?.slug ? `/loja/${site.slug}` : ''

  const copiarLink = async () => {
    if (!publicPath || typeof window === 'undefined') return
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${publicPath}`)
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2200)
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="space-y-6">
      {/* Barra de progresso das 3 etapas */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-4 sm:p-5 shadow-2xs">
        <div className="grid grid-cols-3 gap-2 text-xs">
          {[
            { num: 1, title: 'Benefícios' },
            { num: 2, title: 'Preview do site' },
            { num: 3, title: 'Subconta Asaas' },
          ].map((item) => {
            const done = stepNumber > item.num
            const active = stepNumber === item.num
            return (
              <div
                key={item.num}
                className={`rounded-2xl px-3 py-2.5 flex items-center gap-2 transition-colors ${
                  active
                    ? 'bg-[#1D1D1F] text-[#FFD60A] font-bold'
                    : done
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold'
                      : 'bg-[#F5F5F7] text-[#6E6E73] font-medium'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-[#FFD60A] text-[#17140A]'
                      : done
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white text-[#6E6E73]'
                  }`}
                >
                  {done ? <Check size={11} /> : item.num}
                </span>
                <span className="truncate">{item.title}</span>
              </div>
            )
          })}
        </div>
      </div>

      {/* ETAPA 1: TELA DE CONVENCIMENTO */}
      {etapaAtual === 'convencimento' && (
        <div className="bg-white rounded-3xl border border-black/[0.06] p-6 sm:p-10 shadow-sm space-y-8">
          <div className="max-w-2xl space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFD60A] px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#17140A]">
              Site Próprio da Loja • Risco Zero
            </span>
            <h2
              className="text-2xl sm:text-3xl font-bold text-[#1D1D1F] leading-tight"
              style={{ letterSpacing: '-0.02em' }}
            >
              Venda pelo Instagram e WhatsApp no automático, sem pagar mensalidade extra
            </h2>
            <p className="text-sm sm:text-base text-[#6E6E73] leading-relaxed">
              Seu catálogo com <strong>{validProductsCount} produtos válidos</strong> já está pronto no Volte!Sempre. Em poucos cliques sua loja ganha um link exclusivo para vender todos os dias.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-3xl border border-black/[0.06] bg-[#FAFAFA] p-5 space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center">
                <ShieldCheck size={19} />
              </div>
              <h3 className="text-sm font-bold text-[#1D1D1F]">Risco zero (só paga se vender)</h3>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Custo fixo de <strong>R$ 0,00 por mês</strong> pelo site. Você não paga nada a mais na sua assinatura para manter a vitrine publicada.
              </p>
            </div>

            <div className="rounded-3xl border border-[#F4D03F] bg-[#FFFDF2] p-5 space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-[#FFD60A] text-[#17140A] flex items-center justify-center">
                <Percent size={19} />
              </div>
              <h3 className="text-sm font-bold text-[#1D1D1F]">Taxa única de 5% e pronto</h3>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Cobrada apenas sobre vendas efetivamente pagas no site — já incluindo todas as taxas de Pix e cartão à vista (a própria Volte absorve as tarifas do Asaas).
              </p>
            </div>

            <div className="rounded-3xl border border-black/[0.06] bg-[#FAFAFA] p-5 space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-white border border-black/[0.08] text-[#1D1D1F] flex items-center justify-center">
                <MessageCircle size={19} />
              </div>
              <h3 className="text-sm font-bold text-[#1D1D1F]">Pare de perder vendas no WhatsApp</h3>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Coloque o link exclusivo na bio do Instagram e envie no WhatsApp: o cliente escolhe, paga e agenda retirada ou entrega local sem depender de atendimento manual.
              </p>
            </div>

            <div className="rounded-3xl border border-black/[0.06] bg-[#FAFAFA] p-5 space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-white border border-black/[0.08] text-[#1D1D1F] flex items-center justify-center">
                <PackageCheck size={19} />
              </div>
              <h3 className="text-sm font-bold text-[#1D1D1F]">Zero retrabalho e estoque blindado</h3>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                O site nasce pronto puxando fotos, preços e categorias direto do PDV e trava automaticamente qualquer produto que acabar na loja física.
              </p>
            </div>
          </div>

          {erroSite && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
              {erroSite}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-black/[0.06]">
            <p className="text-xs text-[#6E6E73]">
              Passo seguinte: você visualiza seu site montado e ativa sua conta Asaas de recebimentos.
            </p>
            <button
              type="button"
              disabled={criandoSite}
              onClick={() => void onCriarSite()}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-7 py-4 text-sm font-bold text-[#FFD60A] transition-colors shrink-0 cursor-pointer disabled:opacity-60"
            >
              {criandoSite ? <Loader2 size={17} className="animate-spin" /> : <Globe size={17} />}
              <span>{criandoSite ? 'Montando sua vitrine...' : 'Gerar e visualizar meu site'}</span>
              {!criandoSite && <ArrowRight size={16} />}
            </button>
          </div>
        </div>
      )}

      {/* ETAPA 2: PREVIEW DO SITE MONTADO + PASSO OBRIGATÓRIO PARA ASAAS */}
      {etapaAtual === 'preview' && site && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-black/[0.06] p-6 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                Preview ao vivo pronto
              </span>
              <h2 className="text-xl font-bold text-[#1D1D1F]">
                Veja como o site da {lojaNome || site.nome_exibicao} ficou
              </h2>
              <p className="text-xs sm:text-sm text-[#6E6E73]">
                Para liberar pagamentos online via Pix e Cartão de Crédito para seus clientes, agora falta criar/vincular sua subconta Asaas.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => void copiarLink()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200 px-3.5 py-2.5 text-xs font-semibold text-[#1D1D1F] cursor-pointer"
              >
                {copiado ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                <span>{copiado ? 'Link copiado' : publicPath}</span>
              </button>

              <a
                href={publicPath}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] px-3.5 py-2.5 text-xs font-semibold text-[#1D1D1F]"
              >
                <span>Abrir em nova aba</span>
                <ExternalLink size={13} />
              </a>

              <button
                type="button"
                onClick={() => onMudarEtapa('asaas')}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-3 text-xs sm:text-sm font-bold text-[#FFD60A] cursor-pointer"
              >
                <CreditCard size={15} />
                <span>Avançar para criar subconta Asaas</span>
                <ArrowRight size={15} />
              </button>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-black/[0.08] shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-black/[0.06] bg-[#FAFAFA] flex items-center justify-between text-[11px] text-[#6E6E73]">
              <span className="font-mono font-semibold truncate">{publicPath}</span>
              <span className="font-semibold text-[#9B7413]">Compras bloqueadas até concluir o Asaas</span>
            </div>
            <iframe
              title="Preview do Site Próprio"
              src={publicPath}
              className="w-full h-[540px] bg-[#F5F5F7] border-0"
            />
          </div>
        </div>
      )}

      {/* ETAPA 3: CRIAÇÃO OBRIGATÓRIA DA SUBCONTA ASAAS */}
      {etapaAtual === 'asaas' && site && (
        <div className="space-y-5">
          <div className="bg-white rounded-3xl border border-black/[0.06] p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center rounded-full bg-[#FFD60A] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#17140A]">
                Etapa Obrigatória de Recebimento
              </span>
              <h2 className="text-lg font-bold text-[#1D1D1F] mt-1">
                Crie sua subconta Asaas para ativar os pagamentos do site
              </h2>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                Sem a subconta Asaas configurada e aprovada, o checkout da vitrine permanece pausado para proteger suas vendas.
              </p>
            </div>

            <button
              type="button"
              onClick={() => onMudarEtapa('preview')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200 px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] shrink-0 cursor-pointer"
            >
              <ArrowLeft size={14} /> Ver preview do site
            </button>
          </div>

          <SiteRecebimentosTab
            asaasConta={asaasConta}
            lojaNome={lojaNome || site.nome_exibicao}
            ownerEmail={ownerEmail}
            splitPercentual={splitPercentual}
            onAtualizado={onAsaasAtualizado}
          />
        </div>
      )}
    </div>
  )
}
