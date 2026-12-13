import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  Loader2,
  Package,
  Palette,
  ShoppingBag,
  Sparkles,
  Truck,
} from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { authorizedFetch } from '../services/apiAuth'
import BrandWordmark from '../components/BrandWordmark'
import SiteAparenciaTab from '../components/site/SiteAparenciaTab'
import SiteCatalogoTab from '../components/site/SiteCatalogoTab'
import SitePromocoesTab from '../components/site/SitePromocoesTab'
import SiteEntregaTab from '../components/site/SiteEntregaTab'
import SiteRecebimentosTab from '../components/site/SiteRecebimentosTab'
import SitePedidosTab from '../components/site/SitePedidosTab'

export default function GerenciarSite() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { profile } = useAuth()
  const isOwner = profile?.role === 'dono'

  const abaParam = searchParams.get('aba')
  const [abaAtiva, setAbaAtiva] = useState(() => abaParam || 'aparencia')

  const [carregando, setCarregando] = useState(true)
  const [criando, setCriando] = useState(false)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState(false)

  const [painel, setPainel] = useState({
    site: null,
    loja: null,
    produtos: [],
    produtos_config: [],
    midias: [],
    setores: [],
    marcas: [],
    promocoes: [],
    areas_entrega: [],
    asaas_conta: null,
    pedidos: [],
    split_volte_percentual: 5,
  })

  useEffect(() => {
    if (!abaParam) return undefined
    void Promise.resolve().then(() => setAbaAtiva(abaParam))
    return undefined
  }, [abaParam])

  const carregarPainel = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setCarregando(true)
    setErro('')
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'obter_painel' }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível carregar os dados do site.')
      setPainel(data)
    } catch (error) {
      setErro(error?.message || 'Erro ao carregar o ambiente do site.')
    } finally {
      if (!quiet) setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void Promise.resolve().then(() => carregarPainel())
  }, [carregarPainel])

  const handleCriarSite = async () => {
    if (criando) return
    setCriando(true)
    setErro('')
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'criar_site' }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Erro ao inicializar o site.')
      await carregarPainel({ quiet: true })
    } catch (error) {
      setErro(error?.message || 'Erro ao criar site.')
    } finally {
      setCriando(false)
    }
  }

  const selecionarAba = (novaAba) => {
    setAbaAtiva(novaAba)
    setSearchParams({ aba: novaAba }, { replace: true })
  }

  const site = painel.site
  const urlPublica = useMemo(() => {
    if (!site?.slug || typeof window === 'undefined') return ''
    return `${window.location.origin}/loja/${site.slug}`
  }, [site?.slug])

  const pedidosPendentesQtd = useMemo(
    () => (painel.pedidos || []).filter((p) => ['pago', 'em_separacao'].includes(p.status_pedido)).length,
    [painel.pedidos],
  )

  const copiarLink = async () => {
    if (!urlPublica) return
    try {
      await navigator.clipboard.writeText(urlPublica)
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2200)
    } catch {
      // ignore clipboard fallback
    }
  }

  const tabs = useMemo(() => {
    const base = [
      { id: 'aparencia', label: 'Meu Site', icon: Palette },
      { id: 'catalogo', label: 'Catálogo & Mídias', icon: Package },
      { id: 'promocoes', label: 'Promoções VIPs', icon: Sparkles },
      { id: 'entrega', label: 'Retirada & Entrega', icon: Truck },
      { id: 'pedidos', label: 'Pedidos', icon: ShoppingBag, badge: pedidosPendentesQtd },
    ]
    if (isOwner) {
      base.splice(4, 0, { id: 'recebimentos', label: 'Recebimentos Asaas', icon: CreditCard })
    }
    return base
  }, [isOwner, pedidosPendentesQtd])

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F]">
      {/* Cabeçalho isolado exclusivo de Gerenciar meu site */}
      <header className="sticky top-0 z-30 border-b border-black/[0.08] bg-white/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/admin-home')}
              className="w-10 h-10 rounded-full bg-[#F5F5F7] hover:bg-gray-200 flex items-center justify-center text-[#1D1D1F] transition-colors shrink-0 cursor-pointer"
              aria-label="Voltar ao Gerenciar"
              title="Voltar ao Gerenciar"
            >
              <ArrowLeft size={18} />
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-[#1D1D1F] tracking-tight truncate">
                  {site ? site.nome_exibicao : 'Gerenciar meu site'}
                </h1>
                {site && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      site.publicado
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-gray-100 text-[#6E6E73]'
                    }`}
                  >
                    {site.publicado ? 'No ar' : 'Pausado'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#6E6E73]">
                Ambiente exclusivo do site próprio • <BrandWordmark variant="light" />
              </p>
            </div>
          </div>

          {site && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void copiarLink()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200 px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] cursor-pointer"
              >
                {copiado ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                <span>{copiado ? 'Link copiado' : `/loja/${site.slug}`}</span>
              </button>

              <a
                href={`/loja/${site.slug}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black px-4 py-2 text-xs font-bold text-[#FFD60A] transition-colors"
              >
                <span>Ver site</span>
                <ExternalLink size={13} />
              </a>
            </div>
          )}
        </div>

        {site && (
          <nav className="max-w-5xl mx-auto px-4 sm:px-6 pb-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {tabs.map((tab) => {
              const Icon = tab.icon
              const active = abaAtiva === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selecionarAba(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#1D1D1F] text-[#FFD60A] shadow-2xs font-bold'
                      : 'bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                  {Number(tab.badge || 0) > 0 && (
                    <span className="ml-0.5 rounded-full bg-[#FFD60A] text-[#17140A] px-1.5 py-0.2 text-[10px] font-extrabold">
                      {tab.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        )}
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-7">
        {carregando ? (
          <div className="bg-white rounded-3xl border border-black/[0.06] p-12 text-center">
            <Loader2 size={28} className="animate-spin mx-auto text-[#1D1D1F] mb-3" />
            <p className="text-sm font-medium text-[#6E6E73]">Carregando ambiente do site...</p>
          </div>
        ) : erro && !site ? (
          <div className="bg-white rounded-3xl border border-rose-200 p-8 text-center space-y-4">
            <p className="text-sm font-semibold text-rose-700">{erro}</p>
            <button
              type="button"
              onClick={() => void carregarPainel()}
              className="rounded-xl bg-[#1D1D1F] px-5 py-2.5 text-xs font-bold text-white"
            >
              Tentar novamente
            </button>
          </div>
        ) : !site ? (
          <div className="bg-white rounded-3xl border border-black/[0.06] p-8 sm:p-12 text-center max-w-xl mx-auto space-y-5 shadow-sm">
            <div className="w-14 h-14 rounded-2xl bg-[#FFFDF2] border border-[#F4D03F] text-[#9B7413] flex items-center justify-center mx-auto">
              <Globe size={26} />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-[#1D1D1F]">Expanda vendas locais com um site</h2>
              <p className="text-sm text-[#6E6E73] leading-relaxed">
                Gere em segundos a vitrine exclusiva da sua loja puxando automaticamente produtos, preços, fotos e estoques do seu PDV.
              </p>
            </div>
            {erro && <p className="text-xs font-semibold text-rose-600">{erro}</p>}
            <button
              type="button"
              disabled={criando}
              onClick={() => void handleCriarSite()}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-7 py-3.5 text-sm font-bold text-[#FFD60A] cursor-pointer disabled:opacity-60"
            >
              {criando ? <Loader2 size={16} className="animate-spin" /> : <Globe size={16} />}
              <span>{criando ? 'Preparando vitrine...' : 'Criar meu site agora'}</span>
            </button>
          </div>
        ) : (
          <>
            {Array.isArray(painel.checkout_readiness?.pendenciasLojista)
              && painel.checkout_readiness.pendenciasLojista.length > 0 && (
              <div className="mb-6 space-y-2.5">
                {painel.checkout_readiness.pendenciasLojista.map((pend) => {
                  if (pend.aba === 'recebimentos' && !isOwner) return null
                  if (pend.aba === abaAtiva) return null
                  return (
                    <div
                      key={pend.tipo}
                      className="rounded-3xl border border-[#F4D03F] bg-[#FFFDF2] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-xs font-bold text-[#1D1D1F]">{pend.titulo}</p>
                        <p className="text-xs text-[#6E6E73] mt-0.5 leading-relaxed">{pend.descricao}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => selecionarAba(pend.aba)}
                        className="rounded-xl bg-[#1D1D1F] px-4 py-2 text-xs font-bold text-[#FFD60A] shrink-0 cursor-pointer"
                      >
                        {pend.cta}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            {abaAtiva === 'aparencia' && (
              <SiteAparenciaTab
                key={site.atualizado_em || site.id}
                site={site}
                lojaId={site.loja_id}
                onSiteAtualizado={(novoSite) => setPainel((p) => ({ ...p, site: novoSite }))}
              />
            )}

            {abaAtiva === 'catalogo' && (
              <SiteCatalogoTab
                lojaId={site.loja_id}
                margemSeguranca={site.margem_seguranca_estoque || 0}
                produtos={painel.produtos}
                configs={painel.produtos_config}
                midias={painel.midias}
                setores={painel.setores}
                marcas={painel.marcas}
                onRecarregar={() => carregarPainel({ quiet: true })}
                onMargemAtualizada={(novaMargem) =>
                  setPainel((p) => ({
                    ...p,
                    site: p.site ? { ...p.site, margem_seguranca_estoque: novaMargem } : p.site,
                  }))}
              />
            )}

            {abaAtiva === 'promocoes' && (
              <SitePromocoesTab
                promocoes={painel.promocoes}
                produtos={painel.produtos}
                onRecarregar={() => carregarPainel({ quiet: true })}
              />
            )}

            {abaAtiva === 'entrega' && (
              <SiteEntregaTab
                key={site.atualizado_em || site.id}
                site={site}
                areasEntrega={painel.areas_entrega}
                onSiteAtualizado={(novoSite) => {
                  setPainel((p) => ({ ...p, site: novoSite }))
                  void carregarPainel({ quiet: true })
                }}
                onRecarregar={() => carregarPainel({ quiet: true })}
              />
            )}

            {abaAtiva === 'recebimentos' && isOwner && (
              <SiteRecebimentosTab
                asaasConta={painel.asaas_conta}
                lojaNome={painel.loja?.nome || site.nome_exibicao}
                ownerEmail={profile?.email || ''}
                splitPercentual={painel.split_volte_percentual}
                onAtualizado={() => carregarPainel({ quiet: true })}
              />
            )}

            {abaAtiva === 'pedidos' && (
              <SitePedidosTab
                pedidos={painel.pedidos}
                onRecarregar={() => carregarPainel({ quiet: true })}
              />
            )}
          </>
        )}
      </main>
    </div>
  )
}
