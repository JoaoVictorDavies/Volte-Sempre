import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Banknote, ChevronRight, Lock, SlidersHorizontal, Store } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { supabase } from '../services/supabase'
import { hasAnyAdminPermission, hasPermission } from '../constants/permissions'
import { getDailyVerse, millisecondsUntilLocalMidnight } from '../utils/dailyVerse'
import { dispararAlertaDiarioUnico } from '../services/notificacoes'

function formatMinutesRemaining(totalMinutes) {
  const mins = Math.max(0, Number(totalMinutes || 0))
  const hours = Math.floor(mins / 60)
  const rest = mins % 60
  if (hours > 0) return `${hours}h ${rest}min`
  return `${rest}min`
}

export default function Inicio() {
  const navigate = useNavigate()
  const { user, profile, subscriptionStatus } = useAuth()
  const [nomeLoja, setNomeLoja] = useState('')
  const [sessaoAberta, setSessaoAberta] = useState(null)
  const [carregandoStatus, setCarregandoStatus] = useState(true)
  const [versiculoTick, setVersiculoTick] = useState(0)

  const isOwner = profile?.role === 'dono'
  const podePdv = hasPermission(profile, 'pdv')
  const podeFiado = hasPermission(profile, 'fiado')
  const temModulosAdmin = hasAnyAdminPermission(profile)
  const versiculo = getDailyVerse(user?.id)

  useEffect(() => {
    if (!isOwner || !profile?.loja_id || !subscriptionStatus) return
    if (
      subscriptionStatus.aviso_tipo === 'carencia_inadimplencia'
      || subscriptionStatus.status === 'inadimplente'
      || subscriptionStatus.status === 'suspensa'
      || subscriptionStatus.bloqueada
    ) {
      const foiCartao = subscriptionStatus.metodo_pagamento === 'CREDIT_CARD'
      void dispararAlertaDiarioUnico('inicio_planos_inadimplencia', {
        modulo: 'planos',
        onlyOwner: true,
        categoria: 'assinatura_alerta',
        tone: 'alerta',
        subtitulo: 'Assinatura pendente',
        titulo: 'Regularize sua assinatura Volte!Sempre',
        mensagem: foiCartao
          ? 'Falha na cobrança do cartão de crédito. Acesse Planos para trocar o cartão ou mudar para Pix Automático.'
          : 'Há uma pendência na assinatura da loja. Acesse Planos para regularizar ou escolher outra forma de pagamento.',
        url: '/planos',
      })
    }
  }, [isOwner, profile?.loja_id, subscriptionStatus])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setVersiculoTick((prev) => prev + 1)
    }, millisecondsUntilLocalMidnight() + 1000)
    return () => window.clearTimeout(timer)
  }, [versiculoTick])

  useEffect(() => {
    if (!user?.id || !profile?.loja_id) return undefined
    let cancelado = false

    void Promise.resolve().then(async () => {
      setCarregandoStatus(true)
      try {
        const lojaPromise = supabase
          .from('lojas')
          .select('nome')
          .eq('id', profile.loja_id)
          .maybeSingle()

        const sessaoPromise = podePdv
          ? supabase
            .from('caixa_sessoes')
            .select('*')
            .eq('loja_id', profile.loja_id)
            .eq('usuario_id', user.id)
            .eq('status', 'aberto')
            .order('aberto_em', { ascending: false })
            .limit(1)
            .maybeSingle()
          : Promise.resolve({ data: null, error: null })

        const [lojaRes, sessaoRes] = await Promise.all([lojaPromise, sessaoPromise])
        if (cancelado) return

        if (!lojaRes.error && lojaRes.data?.nome) {
          setNomeLoja(lojaRes.data.nome)
        }

        if (!sessaoRes.error) {
          const aberta = sessaoRes.data || null
          setSessaoAberta(aberta)
          if (aberta) {
            localStorage.setItem('volte_sessao_caixa', JSON.stringify(aberta))
          } else {
            localStorage.removeItem('volte_sessao_caixa')
          }
        }
      } catch (error) {
        console.warn('Não foi possível carregar resumo inicial:', error)
      } finally {
        if (!cancelado) setCarregandoStatus(false)
      }
    })

    return () => {
      cancelado = true
    }
  }, [podePdv, profile?.loja_id, user?.id])

  const abrirGavetaDoCaixa = () => {
    if (!podePdv) return
    if (sessaoAberta) {
      navigate('/pdv')
      return
    }
    navigate('/caixa')
  }

  const subtituloGerenciar = isOwner
    ? 'Painel completo da loja, estoque, financeiro, IA e equipe'
    : temModulosAdmin
      ? 'Módulos administrativos liberados para sua conta'
      : podeFiado
        ? 'Consultar fichas de vendas a prazo e módulos liberados'
        : 'Visualizar recursos e permissões da sua conta'

  return (
    <div className="flex flex-1 flex-col items-center justify-center bg-[#F5F5F7] px-4 py-10 sm:py-14">
      <div className="w-full max-w-lg space-y-6">
        {/* Cabeçalho de boas-vindas */}
        <header className="px-1 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2 mb-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-black/[0.08] px-3 py-1 text-xs font-semibold text-[#1D1D1F] shadow-2xs">
              <Store size={13} className="text-[#6E6E73]" />
              {nomeLoja || 'Sua loja'}
            </span>
            <span className="rounded-full bg-black/[0.05] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
              {isOwner ? 'Proprietário' : 'Equipe'}
            </span>
          </div>

          <h1
            className="text-3xl sm:text-4xl font-bold text-[#1D1D1F] tracking-tight"
            style={{ letterSpacing: '-0.025em' }}
          >
            Olá, {profile?.nome?.split(' ')[0] || 'boas-vindas'}
          </h1>
          <p className="mt-1.5 text-sm sm:text-base text-[#6E6E73]">
            Escolha como deseja iniciar agora.
          </p>
        </header>

        {/* Avisos compactos exclusivos do proprietário */}
        {isOwner && subscriptionStatus?.aviso_tipo === 'janela_inicial' && (
          <div className="rounded-2xl border border-amber-200 bg-white px-4 py-3.5 shadow-2xs flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
                Janela inicial de ativação ({formatMinutesRemaining(subscriptionStatus.minutos_restantes_janela)})
              </p>
              <p className="text-xs text-[#6E6E73] mt-0.5 truncate">
                Escolha e ative um plano recorrente para manter a loja liberada.
              </p>
            </div>
            <Link
              to="/planos"
              className="shrink-0 rounded-xl bg-[#1D1D1F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-black transition-colors"
            >
              Ver planos
            </Link>
          </div>
        )}

        {isOwner && subscriptionStatus?.aviso_tipo === 'carencia_inadimplencia' && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 shadow-2xs flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                Pendência de assinatura ({subscriptionStatus.dias_restantes_carencia} dia(s) de carência)
              </p>
              <p className="text-xs text-rose-900 mt-0.5 truncate">
                Regularize a cobrança para evitar pausa do acesso operacional.
              </p>
            </div>
            <Link
              to="/planos"
              className="shrink-0 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors"
            >
              Regularizar
            </Link>
          </div>
        )}

        {isOwner && subscriptionStatus?.aviso_tipo === 'upgrade_estoque' && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3.5 shadow-2xs flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Teto de R$ 200 mil excedido ({subscriptionStatus.dias_restantes_upgrade} dia(s) para upgrade)
              </p>
              <p className="text-xs text-amber-950 mt-0.5 truncate">
                Migre para o Plano Escala (R$ 497,90/mês) para continuar sem bloqueio.
              </p>
            </div>
            <Link
              to="/planos"
              className="shrink-0 rounded-xl bg-[#1D1D1F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-black transition-colors"
            >
              Migrar
            </Link>
          </div>
        )}

        {/* Duas opções principais empilhadas verticalmente */}
        <div className="flex flex-col gap-4">
          {/* 1º Botão (em cima — destaque principal): Gaveta do Caixa */}
          <button
            type="button"
            onClick={abrirGavetaDoCaixa}
            disabled={!podePdv}
            className={`group w-full rounded-3xl p-7 text-left transition-all duration-200 ${
              podePdv
                ? 'bg-[#1D1D1F] text-white shadow-xl hover:bg-black hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1D1F]'
                : 'bg-white/70 border border-black/[0.08] text-[#86868B] cursor-not-allowed'
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                  podePdv ? 'bg-white/12 text-white' : 'bg-black/[0.05] text-[#86868B]'
                }`}
              >
                {podePdv ? <Banknote size={24} /> : <Lock size={22} />}
              </div>

              {podePdv && sessaoAberta && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-[11px] font-semibold text-emerald-200">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  Caixa aberto
                </span>
              )}
            </div>

            <div className="mt-5 flex items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">Gaveta do Caixa</h2>
                <p className={`mt-1.5 text-sm leading-relaxed ${podePdv ? 'text-white/70' : 'text-[#86868B]'}`}>
                  {!podePdv
                    ? 'Acesso ao caixa não liberado pelo proprietário.'
                    : carregandoStatus
                      ? 'Verificando sessão de caixa...'
                      : sessaoAberta
                        ? 'Caixa aberto • Ir direto para o PDV e registrar vendas'
                        : 'Abrir caixa do dia e iniciar vendas no PDV'}
                </p>
              </div>
              {podePdv && (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/12 text-white transition-transform duration-200 group-hover:translate-x-1">
                  <ArrowRight size={18} />
                </span>
              )}
            </div>
          </button>

          {/* 2º Botão (em baixo): Gerenciar */}
          <button
            type="button"
            onClick={() => navigate('/admin-home')}
            className="group w-full rounded-3xl border border-black/[0.08] bg-white p-7 text-left text-[#1D1D1F] shadow-sm transition-all duration-200 hover:border-black/20 hover:shadow-md hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1D1F]"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F5F7] text-[#1D1D1F]">
                <SlidersHorizontal size={22} />
              </div>
            </div>

            <div className="mt-5 flex items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">Gerenciar</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#6E6E73]">
                  {subtituloGerenciar}
                </p>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F5F5F7] text-[#1D1D1F] transition-transform duration-200 group-hover:translate-x-1">
                <ChevronRight size={18} />
              </span>
            </div>
          </button>
        </div>

        {/* Versículo diário editorial sutil */}
        <figure
          key={versiculoTick}
          className="mx-auto max-w-md pt-6 border-t border-black/[0.06] text-center"
        >
          <blockquote className="text-[13px] italic leading-relaxed text-[#6E6E73]">
            “{versiculo.text}”
          </blockquote>
          <figcaption className="mt-1.5 text-[11px] font-medium tracking-wide text-[#86868B]">
            {versiculo.reference}
          </figcaption>
        </figure>
      </div>
    </div>
  )
}
