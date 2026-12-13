import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, Globe, MessageCircle } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { supabase } from '../services/supabase'
import { hasPermission } from '../constants/permissions'
import { MIN_VALID_PRODUCTS_FOR_SITE, isValidProductForSiteCreation } from '../../lib/sitePromocoesEngine'
import BrandWordmark, { VolteText } from '../components/BrandWordmark'
import { BentoAvatar, BentoBadge } from '../components/BentoIdentity'

const BoxIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
    <path d="m3.3 7 8.7 5 8.7-5" /><path d="M12 22V12" />
  </svg>
)

const SmartphoneIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <rect width="14" height="20" x="5" y="2" rx="2" /><path d="M12 18h.01" />
  </svg>
)

const MonitorIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <rect width="20" height="14" x="2" y="3" rx="2" /><path d="M8 21h8m-4-4v4" />
  </svg>
)

const UsersIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
)

const ChevronRightIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m9 18 6-6-6-6" />
  </svg>
)

const LockIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <rect width="18" height="11" x="3" y="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
)

const DollarIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="1" x2="12" y2="23" />
    <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
  </svg>
)

const ChartIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 3v18h18" />
    <path d="M18 17V9" />
    <path d="M13 17V5" />
    <path d="M8 17v-3" />
  </svg>
)

const CalendarClockIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5" />
    <path d="M16 2v4" />
    <path d="M8 2v4" />
    <path d="M3 10h5" />
    <path d="M17.5 17.5 16 16.3V14" />
    <circle cx="16" cy="16" r="6" />
  </svg>
)

const CrownIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" />
    <path d="M5 21h14" />
  </svg>
)

function formatMinutesRemaining(totalMinutes) {
  const mins = Math.max(0, Number(totalMinutes || 0))
  const hours = Math.floor(mins / 60)
  const rest = mins % 60
  if (hours > 0) return `${hours}h ${rest}min`
  return `${rest}min`
}

export default function AdminHome() {
  const { profile, subscriptionStatus } = useAuth()
  const isOwner = profile?.role === 'dono'

  const podeFinanceiro = hasPermission(profile, 'financeiro')
  const podeEstoque = hasPermission(profile, 'estoque')
  const podeValidades = hasPermission(profile, 'validades')
  const podeAgenteIA = hasPermission(profile, 'agente_ia')
  const podeCadastroProduto = hasPermission(profile, 'cadastro_produto')
  const podeOrganizacaoCatalogo = hasPermission(profile, 'organizacao_catalogo')
  const podeEquipe = hasPermission(profile, 'equipe')
  const podePdv = hasPermission(profile, 'pdv')
  const podeFiado = hasPermission(profile, 'fiado')
  const podeSiteProprio = hasPermission(profile, 'site_proprio')

  const [siteInfo, setSiteInfo] = useState(null)
  const [produtosValidosCount, setProdutosValidosCount] = useState(0)
  const [carregandoSite, setCarregandoSite] = useState(false)

  useEffect(() => {
    if (!profile?.loja_id || !podeSiteProprio) return undefined
    let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      setCarregandoSite(true)
      try {
        const { data } = await supabase
          .from('site_lojas')
          .select('id, slug, publicado')
          .eq('loja_id', profile.loja_id)
          .maybeSingle()
        if (!active) return
        setSiteInfo(data || null)

        if (!data) {
          const { data: prods } = await supabase
            .from('produtos')
            .select('id, nome, preco_venda, ativo')
            .eq('loja_id', profile.loja_id)
            .eq('ativo', true)
          if (active) {
            const validCount = (prods || []).filter(isValidProductForSiteCreation).length
            setProdutosValidosCount(validCount)
          }
        }
      } catch {
        // tabela pode ainda não estar criada antes do SQL no Supabase
      } finally {
        if (active) setCarregandoSite(false)
      }
    })
    return () => { active = false }
  }, [podeSiteProprio, profile?.loja_id])

  const mostrarControleGeral = podeFinanceiro || podeEstoque || podeValidades
  const mostrarCadastroProdutos = podeAgenteIA || podeCadastroProduto || podeOrganizacaoCatalogo
  const mostrarOperacao = podePdv || podeFiado || isOwner
  const mostrarEquipeEPlanos = podeEquipe || isOwner

  return (
    <div className="min-h-screen bg-[#F5F5F7] px-4 py-12">
      <div className="max-w-3xl mx-auto">

        {/* Header */}
        <header className="mb-8 px-2">
          <Link
            to="/inicio"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6E6E73] hover:text-[#1D1D1F] mb-4 transition-colors"
          >
            ← Voltar ao início
          </Link>
          <p className="text-xs font-semibold tracking-widest text-[#86868B] uppercase mb-2">
            <BrandWordmark variant="light" /> · Administração
          </p>
          <h1
            className="text-4xl font-bold text-[#1D1D1F] leading-tight"
            style={{ letterSpacing: '-0.02em' }}
          >
            Painel do Administrador
          </h1>
          <p className="text-[#86868B] mt-2 text-base">
            {isOwner
              ? <>Gestão geral da sua loja <BrandWordmark variant="light" /></>
              : `Módulos liberados para ${profile?.nome || 'sua conta'}`}
          </p>
        </header>

        {/* Avisos Exclusivos do Proprietário sobre Ciclo, Carência e Upgrade */}
        {isOwner && subscriptionStatus?.aviso_tipo === 'janela_inicial' && (
          <div className="mb-8 rounded-3xl border border-amber-200 bg-white p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-700">
                Período inicial de ativação e configuração
              </p>
              <p className="text-sm text-[#1D1D1F] font-medium mt-1">
                Sua loja tem mais{' '}
                <strong>{formatMinutesRemaining(subscriptionStatus.minutos_restantes_janela)}</strong>{' '}
                de janela inicial (5h após a criação) para escolher e ativar um plano recorrente.
              </p>
            </div>
            <Link
              to="/planos"
              className="shrink-0 rounded-2xl bg-[#1D1D1F] px-5 py-3 text-xs font-semibold text-white hover:bg-black transition-colors text-center"
            >
              Escolher Plano
            </Link>
          </div>
        )}

        {isOwner && subscriptionStatus?.aviso_tipo === 'carencia_inadimplencia' && (
          <div className="mb-8 rounded-3xl border border-rose-200 bg-rose-50/70 p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-rose-700">
                Pendência de cobrança recorrente (carência de 3 dias)
              </p>
              <p className="text-sm text-rose-950 font-medium mt-1">
                Restam{' '}
                <strong>{subscriptionStatus.dias_restantes_carencia} dia(s)</strong>{' '}
                de carência antes da pausa automática do acesso operacional.
              </p>
            </div>
            <Link
              to="/planos"
              className="shrink-0 rounded-2xl bg-rose-600 px-5 py-3 text-xs font-semibold text-white hover:bg-rose-700 transition-colors text-center"
            >
              Regularizar Plano
            </Link>
          </div>
        )}

        {isOwner && subscriptionStatus?.aviso_tipo === 'upgrade_estoque' && (
          <div className="mb-8 rounded-3xl border border-amber-300 bg-amber-50/80 p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
                Limite de R$ 200.000,00 em estoque excedido — Prazo de 1 semana
              </p>
              <p className="text-sm text-amber-950 font-medium mt-1">
                Seu estoque ativo atingiu{' '}
                <strong>R$ {Number(subscriptionStatus.valor_estoque_ativo || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>.
                Você tem <strong>{subscriptionStatus.dias_restantes_upgrade} dia(s)</strong> para migrar para o Plano Escala (R$ 497,90/mês).
              </p>
            </div>
            <Link
              to="/planos"
              className="shrink-0 rounded-2xl bg-[#1D1D1F] px-5 py-3 text-xs font-semibold text-white hover:bg-black transition-colors text-center"
            >
              Migrar para Escala
            </Link>
          </div>
        )}

        {/* ── Site Próprio da Loja (Oculto até ter catálogo mínimo válido; após criado exibe apenas Gerenciar meu site) ── */}
        {podeSiteProprio && !carregandoSite && (siteInfo || produtosValidosCount >= MIN_VALID_PRODUCTS_FOR_SITE) && (
          <section className="mb-10">
            {siteInfo ? (
              <Link
                to="/meu-site"
                className="group flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl bg-white border border-black/[0.06] p-6 sm:p-7 transition-all duration-300 hover:shadow-xl hover:scale-[1.01]"
                style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center shrink-0">
                    <Globe size={22} strokeWidth={1.8} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-[#1D1D1F] tracking-tight">
                        Gerenciar meu site
                      </h2>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          siteInfo.publicado
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-gray-100 text-[#6E6E73]'
                        }`}
                      >
                        {siteInfo.publicado ? 'Publicado' : 'Pausado'}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-[#86868B] mt-0.5 truncate">
                      /loja/{siteInfo.slug}
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] px-5 py-3 text-xs font-bold text-[#FFD60A] group-hover:bg-black transition-colors shrink-0 self-start sm:self-center">
                  <span>Abrir painel do site</span>
                  <ExternalLink size={14} />
                </div>
              </Link>
            ) : (
              <div
                className="rounded-3xl bg-white border border-black/[0.06] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5"
                style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
              >
                <div className="flex items-start gap-4 max-w-xl">
                  <div className="w-12 h-12 rounded-2xl bg-[#FFFDF2] border border-[#F4D03F] text-[#9B7413] flex items-center justify-center shrink-0">
                    <Globe size={22} strokeWidth={1.8} />
                  </div>
                  <div>
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FFD60A] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#17140A] mb-2">
                      Novo • Piloto v1
                    </div>
                    <h2
                      className="text-xl font-bold text-[#1D1D1F] leading-snug"
                      style={{ letterSpacing: '-0.015em' }}
                    >
                      Expanda vendas locais com um site
                    </h2>
                    <p className="text-sm text-[#6E6E73] mt-1.5 leading-relaxed">
                      Coloque a vitrine exclusiva da sua loja no ar em segundos usando seu catálogo, preços, fotos e estoque reais do Volte!Sempre.
                    </p>
                  </div>
                </div>

                <Link
                  to="/meu-site"
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-6 py-3.5 text-sm font-bold text-[#FFD60A] transition-colors shrink-0 cursor-pointer"
                >
                  <Globe size={16} />
                  <span>Conhecer e criar meu site</span>
                </Link>
              </div>
            )}
          </section>
        )}

        {/* ── Seção: Financeiro e Controle ── */}
        {mostrarControleGeral && (
          <section className="mb-10">
            <div className="flex items-center gap-2 px-2 mb-5">
              <span className="text-[#86868B]"><DollarIcon /></span>
              <h2 className="text-xs font-semibold tracking-widest text-[#86868B] uppercase">
                Controle Geral
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {podeFinanceiro && (
                <Link
                  to="/financeiro"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                >
                  <div>
                    <div className="w-10 h-10 rounded-2xl bg-green-50 flex items-center justify-center text-green-500 mb-5">
                      <DollarIcon />
                    </div>
                    <h3 className="text-lg font-semibold text-[#1D1D1F] leading-snug" style={{ letterSpacing: '-0.01em' }}>
                      Financeiro
                      <span className="ml-2 text-xs font-medium text-green-600 bg-green-50 px-2 py-0.5 rounded-full align-middle">
                        Painel
                      </span>
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Acompanhe gráficos de faturamento, pagamentos, descontos, estoque, devedores e análises do Bento.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-green-500 text-sm font-medium gap-1 transition-all duration-300 group-hover:gap-2">
                    Acessar <ChevronRightIcon />
                  </div>
                </Link>
              )}

              {podeEstoque && (
                <Link
                  to="/estoque"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                >
                  <div>
                    <div className="w-10 h-10 rounded-2xl bg-orange-50 flex items-center justify-center text-orange-500 mb-5">
                      <ChartIcon />
                    </div>
                    <h3 className="text-lg font-semibold text-[#1D1D1F] leading-snug" style={{ letterSpacing: '-0.01em' }}>
                      Visão de Estoque
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Visualize todos os seus produtos organizados por Setor e Marca, e acompanhe o que tem na prateleira.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-orange-500 text-sm font-medium gap-1 transition-all duration-300 group-hover:gap-2">
                    Acessar <ChevronRightIcon />
                  </div>
                </Link>
              )}

              {podeValidades && (
                <Link
                  to="/validades"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                >
                  <div>
                    <div className="w-10 h-10 rounded-2xl bg-amber-50 flex items-center justify-center text-amber-600 mb-5">
                      <CalendarClockIcon />
                    </div>
                    <h3 className="text-lg font-semibold text-[#1D1D1F] leading-snug" style={{ letterSpacing: '-0.01em' }}>
                      Controle de Validades
                      <span className="ml-2 text-xs font-medium text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full align-middle">
                        Lotes
                      </span>
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Acompanhe os vencimentos dos lotes ativos por setor, do mais próximo de vencer ao mais distante.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-amber-600 text-sm font-medium gap-1 transition-all duration-300 group-hover:gap-2">
                    Acessar <ChevronRightIcon />
                  </div>
                </Link>
              )}
            </div>
          </section>
        )}

        {/* ── Seção: Estoque e Produtos ── */}
        {mostrarCadastroProdutos && (
          <section className="mb-10">
            <div className="flex items-center gap-2 px-2 mb-5">
              <span className="text-[#86868B]"><BoxIcon /></span>
              <h2 className="text-xs font-semibold tracking-widest text-[#86868B] uppercase">
                Cadastro de Produtos
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {podeAgenteIA && (
                <Link
                  to="/registro-ia"
                  className="group flex flex-col justify-between bg-[#1D1D1F] text-white border border-black rounded-3xl p-8 transition-all duration-300 ease-in-out hover:bg-black hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD60A]"
                  style={{ boxShadow: '0 8px 28px rgba(0,0,0,0.16)' }}
                  aria-label="Pede para o Bento"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3 mb-5">
                      <BentoAvatar size="md" />
                      <BentoBadge dark>Pede para o Bento</BentoBadge>
                    </div>
                    <h3
                      className="text-lg font-semibold text-white leading-snug"
                      style={{ letterSpacing: '-0.01em' }}
                    >
                      Bento — Assistente <VolteText variant="dark" />
                    </h3>
                    <p className="text-white/70 mt-2 text-sm leading-relaxed">
                      Converse com o Bento para criar setores e marcas, cadastre produtos por foto ou importe notas e PDFs.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-[#FFD60A] text-sm font-bold gap-1 transition-all duration-300 group-hover:gap-2">
                    Pede para o Bento <ChevronRightIcon />
                  </div>
                </Link>
              )}

              {podeCadastroProduto && (
                <Link
                  to="/cadastro-produto"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                  aria-label="Ir para Cadastro Rápido (Caixa)"
                >
                  <div>
                    <div className="w-10 h-10 rounded-2xl bg-blue-50 flex items-center justify-center text-blue-500 mb-5">
                      <SmartphoneIcon />
                    </div>
                    <h3
                      className="text-lg font-semibold text-[#1D1D1F] leading-snug"
                      style={{ letterSpacing: '-0.01em' }}
                    >
                      Cadastro Rápido
                      <span className="ml-2 text-xs font-medium text-blue-400 bg-blue-50 px-2 py-0.5 rounded-full align-middle">
                        Manual
                      </span>
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Passo a passo simplificado. Ideal para usar direto do celular enquanto organiza a prateleira.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-blue-500 text-sm font-medium gap-1 transition-all duration-300 group-hover:gap-2">
                    Acessar <ChevronRightIcon />
                  </div>
                </Link>
              )}

              {podeOrganizacaoCatalogo && (
                <Link
                  to="/organizacao-catalogo"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                  aria-label="Ir para Organização do Catálogo"
                >
                  <div>
                    <div className="w-10 h-10 rounded-2xl bg-purple-50 flex items-center justify-center text-purple-500 mb-5">
                      <MonitorIcon />
                    </div>
                    <h3
                      className="text-lg font-semibold text-[#1D1D1F] leading-snug"
                      style={{ letterSpacing: '-0.01em' }}
                    >
                      Organização do Catálogo
                      <span className="ml-2 text-xs font-medium text-purple-400 bg-purple-50 px-2 py-0.5 rounded-full align-middle">
                        Estrutura
                      </span>
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Crie e gerencie os Setores (categorias) e as Marcas da sua loja. O alicerce do seu estoque.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-purple-500 text-sm font-medium gap-1 transition-all duration-300 group-hover:gap-2">
                    Acessar <ChevronRightIcon />
                  </div>
                </Link>
              )}
            </div>
          </section>
        )}

        {/* ── Seção: Operação de Caixa & Vendas ── */}
        {mostrarOperacao && (
          <section className="mb-10">
            <div className="flex items-center gap-2 px-2 mb-5">
              <span className="text-[#86868B]"><MonitorIcon /></span>
              <h2 className="text-xs font-semibold tracking-widest text-[#86868B] uppercase">
                Frente de Caixa
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {podePdv && (
                <Link
                  to="/caixa"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                >
                  <div>
                    <div className="w-10 h-10 rounded-2xl bg-gray-100 flex items-center justify-center text-[#1D1D1F] mb-5">
                      <MonitorIcon />
                    </div>
                    <h3 className="text-lg font-semibold text-[#1D1D1F] leading-snug" style={{ letterSpacing: '-0.01em' }}>
                      PDV / Caixa
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Abra ou retome o caixa da loja para registrar vendas e emitir comprovantes.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-[#1D1D1F] text-sm font-medium gap-1 transition-all duration-300 group-hover:gap-2">
                    Acessar <ChevronRightIcon />
                  </div>
                </Link>
              )}

              {podeFiado && (
                <Link
                  to="/fiado"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                >
                  <div>
                    <div className="w-10 h-10 rounded-2xl bg-sky-50 flex items-center justify-center text-sky-600 mb-5">
                      <BoxIcon />
                    </div>
                    <h3 className="text-lg font-semibold text-[#1D1D1F] leading-snug" style={{ letterSpacing: '-0.01em' }}>
                      Fichas / Vendas a Prazo
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Gerencie fichas de clientes, vincule vendas e registre recebimentos.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-sky-600 text-sm font-medium gap-1 transition-all duration-300 group-hover:gap-2">
                    Acessar <ChevronRightIcon />
                  </div>
                </Link>
              )}

              {(isOwner || podePdv || podeFiado) && (
                <Link
                  to="/cobrar-link"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 border border-black/[0.06] transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 md:col-span-2"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                >
                  <div>
                    <div className="flex items-center justify-between gap-3 mb-5">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-700">
                        <MessageCircle size={20} strokeWidth={1.8} />
                      </div>
                      <span className="rounded-full bg-[#FFD60A] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#17140A]">
                        WhatsApp • Pix e Cartão
                      </span>
                    </div>
                    <h3 className="text-lg font-semibold text-[#1D1D1F] leading-snug" style={{ letterSpacing: '-0.01em' }}>
                      Cobre cliente por link
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Mande o link da cobrança no WhatsApp — gere links direto do PDV e no Fiado com opção de repassar a taxa de 5% ao cliente.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-emerald-700 text-sm font-semibold gap-1 transition-all duration-300 group-hover:gap-2">
                    Acessar <ChevronRightIcon />
                  </div>
                </Link>
              )}
            </div>
          </section>
        )}

        {/* ── Seção: Equipe e Assinatura ── */}
        {mostrarEquipeEPlanos && (
          <section>
            <div className="flex items-center gap-2 px-2 mb-5">
              <span className="text-[#86868B]"><UsersIcon /></span>
              <h2 className="text-xs font-semibold tracking-widest text-[#86868B] uppercase">
                {isOwner ? 'Equipe e Assinatura' : 'Equipe'}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {podeEquipe && (
                <Link
                  to="/equipe"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                >
                  <div>
                    <div className="w-10 h-10 rounded-2xl bg-indigo-50 flex items-center justify-center text-indigo-500 mb-5">
                      <LockIcon />
                    </div>
                    <h3
                      className="text-lg font-semibold text-[#1D1D1F] leading-snug"
                      style={{ letterSpacing: '-0.01em' }}
                    >
                      Gerenciar Equipe
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Consulte perfis, convide funcionários e controle módulos de acesso por pessoa.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-indigo-500 text-sm font-medium gap-1 transition-all duration-300 group-hover:gap-2">
                    Acessar <ChevronRightIcon />
                  </div>
                </Link>
              )}

              {/* EXCLUSIVO DO PROPRIETÁRIO: PLANOS E ASSINATURAS */}
              {isOwner && (
                <Link
                  to="/planos"
                  className="group flex flex-col justify-between bg-white rounded-3xl p-8 transition-all duration-300 ease-in-out hover:scale-[1.02] hover:shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
                >
                  <div>
                    <div className="w-10 h-10 rounded-2xl bg-[#1D1D1F] flex items-center justify-center text-white mb-5">
                      <CrownIcon />
                    </div>
                    <h3
                      className="text-lg font-semibold text-[#1D1D1F] leading-snug"
                      style={{ letterSpacing: '-0.01em' }}
                    >
                      Planos e Assinaturas
                      <span className="ml-2 text-xs font-medium text-[#1D1D1F] bg-black/[0.06] px-2 py-0.5 rounded-full align-middle">
                        Proprietário
                      </span>
                    </h3>
                    <p className="text-[#86868B] mt-2 text-sm leading-relaxed">
                      Acompanhe o plano atual da loja, consumo mensal da IA, faturas Asaas e regras de uso.
                    </p>
                  </div>
                  <div className="mt-6 flex items-center text-[#1D1D1F] text-sm font-medium gap-1 transition-all duration-300 group-hover:gap-2">
                    Gerenciar <ChevronRightIcon />
                  </div>
                </Link>
              )}
            </div>
          </section>
        )}

        {/* ── Aviso amigável quando funcionário não possui módulos administrativos extras ── */}
        {!isOwner && !mostrarControleGeral && !mostrarCadastroProdutos && !podeEquipe && (
          <section
            className="mb-10 rounded-3xl bg-white p-8 border border-black/[0.06]"
            style={{ boxShadow: '0 2px 20px rgba(0,0,0,0.06)' }}
          >
            <h2 className="text-lg font-semibold text-[#1D1D1F]">
              {mostrarOperacao
                ? 'Sem módulos administrativos adicionais'
                : 'Nenhum módulo liberado no momento'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#6E6E73]">
              {mostrarOperacao
                ? 'Sua conta está liberada apenas para a operação diária abaixo. Caso precise acessar estoque, financeiro ou cadastro de produtos, peça ao proprietário em Gerenciar Equipe.'
                : 'Solicite ao proprietário da loja a liberação dos módulos necessários em Gerenciar Equipe.'}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              {podePdv && (
                <Link
                  to="/caixa"
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] px-5 py-3 text-xs font-semibold text-white hover:bg-black transition-colors"
                >
                  Ir para Gaveta do Caixa
                </Link>
              )}
              <Link
                to="/inicio"
                className="inline-flex items-center gap-2 rounded-2xl border border-black/[0.08] bg-[#F5F5F7] px-5 py-3 text-xs font-semibold text-[#1D1D1F] hover:bg-gray-200/70 transition-colors"
              >
                Voltar ao início
              </Link>
            </div>
          </section>
        )}

      </div>
    </div>
  )
}
