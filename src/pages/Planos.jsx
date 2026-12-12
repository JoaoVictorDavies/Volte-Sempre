import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, Check, CheckCircle2, CreditCard, ExternalLink,
  FileText, Loader2, Lock, QrCode, RefreshCw, ShieldCheck, Sparkles,
} from 'lucide-react'
import { supabase } from '../services/supabase'
import { useAuth } from '../context/useAuth'
import { PLANS, RECURRING_METHODS, SERVICE_POLICIES } from '../constants/plans'

const STATUS_BADGE = {
  janela_inicial: { label: 'Janela Inicial (5h)', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  ativa: { label: 'Assinatura Ativa', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  inadimplente: { label: 'Carência (3 dias)', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  cancelada: { label: 'Cancelada', cls: 'bg-gray-100 text-gray-600 border-gray-200' },
  suspensa: { label: 'Suspensa', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
}

function limparDigitos(valor) {
  return String(valor || '').replace(/\D/g, '')
}

function validarCpf(digits) {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false
  let soma = 0
  for (let i = 0; i < 9; i += 1) soma += Number(digits[i]) * (10 - i)
  let dv1 = (soma * 10) % 11
  if (dv1 === 10) dv1 = 0
  if (dv1 !== Number(digits[9])) return false

  soma = 0
  for (let i = 0; i < 10; i += 1) soma += Number(digits[i]) * (11 - i)
  let dv2 = (soma * 10) % 11
  if (dv2 === 10) dv2 = 0
  return dv2 === Number(digits[10])
}

function validarCnpj(digits) {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false
  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]

  let soma = 0
  for (let i = 0; i < 12; i += 1) soma += Number(digits[i]) * pesos1[i]
  let resto = soma % 11
  const dv1 = resto < 2 ? 0 : 11 - resto
  if (dv1 !== Number(digits[12])) return false

  soma = 0
  for (let i = 0; i < 13; i += 1) soma += Number(digits[i]) * pesos2[i]
  resto = soma % 11
  const dv2 = resto < 2 ? 0 : 11 - resto
  return dv2 === Number(digits[13])
}

function validarCpfCnpj(valor) {
  const digits = limparDigitos(valor)
  if (digits.length === 11) return validarCpf(digits)
  if (digits.length === 14) return validarCnpj(digits)
  return false
}

function validarEmail(valor) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(valor || '').trim())
}

async function fetchAssinaturaPayload() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Sessão expirada.')

  const response = await fetch('/api/asaas-assinatura', {
    method: 'GET',
    headers: { Authorization: `Bearer ${session.access_token}` },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data?.error || 'Erro ao carregar assinatura.')
  return data
}

export default function Planos() {
  const navigate = useNavigate()
  const { profile, refreshSubscriptionStatus } = useAuth()
  const pagamentoSectionRef = useRef(null)

  const [carregando, setCarregando] = useState(true)
  const [statusLoja, setStatusLoja] = useState(null)
  const [faturas, setFaturas] = useState([])
  const [asaasConfigurado, setAsaasConfigurado] = useState(false)
  const [ambienteAsaas, setAmbienteAsaas] = useState('production')
  const [erro, setErro] = useState('')
  const [sucessoMsg, setSucessoMsg] = useState('')
  const [checkoutUrl, setCheckoutUrl] = useState('')

  const [planoSelecionado, setPlanoSelecionado] = useState('essencial')
  const [metodoSelecionado, setMetodoSelecionado] = useState('PIX_AUTOMATICO')
  const [processando, setProcessando] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)

  const [pagador, setPagador] = useState({
    nome: profile?.nome || '',
    cpfCnpj: '',
    email: profile?.email || '',
    telefone: '',
  })
  const [cartao, setCartao] = useState({
    holderName: profile?.nome || '',
    number: '',
    expiryMonth: '',
    expiryYear: '',
    ccv: '',
    postalCode: '',
    addressNumber: '',
  })

  useEffect(() => {
    let cancelado = false
    void Promise.resolve().then(async () => {
      setCarregando(true)
      setErro('')
      try {
        const data = await fetchAssinaturaPayload()
        if (cancelado) return

        setStatusLoja(data.status)
        setFaturas(data.faturas || [])
        setAsaasConfigurado(Boolean(data.asaas_configurado))
        setAmbienteAsaas(data.ambiente || 'production')
        if (data.status?.asaas_checkout_url) {
          setCheckoutUrl(data.status.asaas_checkout_url)
        }
        if (data.status?.plano_codigo) {
          setPlanoSelecionado(data.status.plano_codigo)
        }
        if (data.status?.metodo_pagamento) {
          setMetodoSelecionado(data.status.metodo_pagamento)
        }
      } catch (error) {
        if (!cancelado) setErro(error.message)
      } finally {
        if (!cancelado) setCarregando(false)
      }
    })
    return () => {
      cancelado = true
    }
  }, [reloadNonce])

  const carregarDados = () => {
    setReloadNonce((prev) => prev + 1)
  }

  const selecionarPlano = (codigo) => {
    setPlanoSelecionado(codigo)
    setErro('')
    pagamentoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const ativarAssinatura = async (event) => {
    event.preventDefault()
    setErro('')
    setSucessoMsg('')

    const nomePagador = String(pagador.nome || '').trim()
    const emailPagador = String(pagador.email || '').trim()
    if (!nomePagador) {
      setErro('Informe o nome completo ou razão social do responsável financeiro.')
      return
    }
    if (!validarCpfCnpj(pagador.cpfCnpj)) {
      setErro('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para cadastrar no Asaas.')
      return
    }
    if (!validarEmail(emailPagador)) {
      setErro('Informe um e-mail de faturamento válido.')
      return
    }

    if (metodoSelecionado === 'CREDIT_CARD') {
      const holderName = String(cartao.holderName || nomePagador).trim()
      const cardNumber = limparDigitos(cartao.number)
      const expiryMonth = limparDigitos(cartao.expiryMonth).padStart(2, '0')
      const expiryMonthNum = Number(expiryMonth)
      const expiryYear = limparDigitos(cartao.expiryYear)
      const ccv = limparDigitos(cartao.ccv)
      const postalCode = limparDigitos(cartao.postalCode)
      const addressNumber = String(cartao.addressNumber || '').trim()

      if (!holderName || cardNumber.length < 13) {
        setErro('Informe o nome impresso e um número de cartão de crédito válido.')
        return
      }
      if (expiryMonth.length !== 2 || expiryMonthNum < 1 || expiryMonthNum > 12 || (expiryYear.length !== 2 && expiryYear.length !== 4)) {
        setErro('Informe um mês (01 a 12) e ano válidos para a validade do cartão.')
        return
      }
      if (ccv.length < 3 || ccv.length > 4) {
        setErro('Informe o código de segurança (CVV) com 3 ou 4 dígitos.')
        return
      }
      if (postalCode.length !== 8 || !addressNumber) {
        setErro('Informe o CEP (8 dígitos) e o número do endereço do titular do cartão.')
        return
      }
    }

    setProcessando(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Sessão expirada.')

      const response = await fetch('/api/asaas-assinatura', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          plano_codigo: planoSelecionado,
          metodo_pagamento: metodoSelecionado,
          pagador,
          ...(metodoSelecionado === 'CREDIT_CARD' ? { cartao } : {}),
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível criar a assinatura.')

      if (data.checkout_url) setCheckoutUrl(data.checkout_url)
      if (data.status) setStatusLoja(data.status)
      await refreshSubscriptionStatus()
      carregarDados()
      setSucessoMsg(
        metodoSelecionado === 'PIX_AUTOMATICO'
          ? 'Assinatura recorrente criada! Autorize o Pix Automático no link gerado abaixo para ativar imediatamente.'
          : 'Assinatura recorrente configurada no cartão de crédito!',
      )
    } catch (error) {
      setErro(error.message)
    } finally {
      setProcessando(false)
    }
  }

  const badgeAtual = STATUS_BADGE[statusLoja?.status] || STATUS_BADGE.janela_inicial
  const valorEstoque = Number(statusLoja?.valor_estoque_ativo || 0)
  const tokensConsumidos = Number(statusLoja?.tokens_consumidos || 0)
  const tokensLimite = statusLoja?.tokens_limite ? Number(statusLoja.tokens_limite) : null
  const percentualTokens = tokensLimite ? Math.min(100, Math.round((tokensConsumidos / tokensLimite) * 100)) : 0
  const percentualEstoque = Math.min(100, Math.round((valorEstoque / 200000) * 100))

  return (
    <div className="min-h-screen bg-[#F5F5F7] px-4 py-8 sm:py-12">
      <div className="max-w-4xl mx-auto space-y-6">

        {/* CABEÇALHO */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            {statusLoja?.acesso_liberado !== false && (
              <button
                type="button"
                onClick={() => navigate('/admin-home')}
                className="text-sm font-semibold text-[#6E6E73] hover:text-[#1D1D1F] flex items-center gap-1.5 mb-2"
              >
                <ArrowLeft size={15} /> Voltar ao Painel
              </button>
            )}
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-3xl font-bold text-[#1D1D1F] tracking-tight">
                Planos e Assinaturas
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-white border border-black/[0.08] px-3 py-1 text-xs font-semibold text-[#1D1D1F]">
                <Lock size={12} /> Exclusivo do Proprietário
              </span>
            </div>
            <p className="text-sm text-[#6E6E73] mt-1">
              Gestão de assinatura recorrente, consumo mensal do Agente Volte AI e políticas do serviço.
            </p>
          </div>

          <button
            type="button"
            onClick={carregarDados}
            disabled={carregando}
            className="self-start sm:self-auto inline-flex items-center gap-2 rounded-xl bg-white border border-black/[0.08] px-4 py-2.5 text-xs font-semibold text-[#1D1D1F] hover:bg-gray-50 transition-colors"
          >
            <RefreshCw size={14} className={carregando ? 'animate-spin' : ''} /> Atualizar Status
          </button>
        </header>

        {erro && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 flex items-start gap-2.5">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <span>{erro}</span>
          </div>
        )}

        {sucessoMsg && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
              <span>{sucessoMsg}</span>
            </div>
            {checkoutUrl && (
              <a
                href={checkoutUrl}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 text-xs font-semibold transition-colors"
              >
                Abrir fatura / autorização <ExternalLink size={13} />
              </a>
            )}
          </div>
        )}

        {/* AVISOS DE BLOQUEIO, JANELA INICIAL (5H), CARÊNCIA (3 DIAS) E UPGRADE (7 DIAS) */}
        {statusLoja?.acesso_liberado === false && (
          <div className="rounded-3xl border border-rose-300 bg-rose-50 p-6 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-rose-700">
              Acesso Operacional Pausado
            </p>
            <h2 className="text-lg font-bold text-rose-950 mt-1">
              {statusLoja.motivo_bloqueio === 'janela_inicial_expirada'
                ? 'O período inicial de ativação (5h) foi encerrado.'
                : statusLoja.motivo_bloqueio === 'limite_estoque_excedido'
                  ? 'Prazo de 7 dias encerrado: seu estoque ativo ultrapassou R$ 200.000,00 no Plano Essencial.'
                  : statusLoja.motivo_bloqueio === 'inadimplencia_bloqueada'
                    ? 'A carência de 3 dias por pendência de pagamento foi encerrada.'
                    : 'Assinatura sem ciclo ativo no momento.'}
            </h2>
            <p className="text-sm text-rose-900 mt-1">
              Escolha um plano e ative a recorrência via Pix Automático ou Cartão de Crédito abaixo para liberar imediatamente toda a operação da loja.
            </p>
          </div>
        )}

        {statusLoja?.aviso_tipo === 'upgrade_estoque' && (
          <div className="rounded-3xl border border-amber-300 bg-amber-50 p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
              Aviso de Limite de Estoque — Prazo de 1 Semana
            </p>
            <p className="text-sm text-amber-950 mt-1">
              O valor do seu estoque ativo atingiu <strong>R$ {valorEstoque.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong> (acima de R$ 200.000,00). Você possui{' '}
              <strong>{statusLoja.dias_restantes_upgrade} dia(s)</strong> para migrar para o <strong>Plano Escala (R$ 497,90/mês)</strong>.
            </p>
          </div>
        )}

        {/* 1. STATUS ATUAL & CONSUMO DO PERÍODO */}
        <section className="rounded-3xl border border-black/[0.06] bg-white p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-black/[0.06]">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#86868B]">Status da Loja</p>
              <h2 className="text-xl font-bold text-[#1D1D1F] mt-0.5">
                {statusLoja?.plano_codigo ? PLANS[statusLoja.plano_codigo]?.nome : 'Aguardando seleção de plano'}
              </h2>
            </div>
            <span className={`inline-flex items-center px-3.5 py-1.5 rounded-full text-xs font-bold border ${badgeAtual.cls}`}>
              {badgeAtual.label}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[#F5F5F7] p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#6E6E73] mb-2">
                <span>Valor em Estoque Ativo</span>
                <span>
                  {statusLoja?.plano_codigo === 'escala' ? 'Sem teto (Escala)' : 'Teto Essencial: R$ 200.000,00'}
                </span>
              </div>
              <p className="text-2xl font-bold text-[#1D1D1F]">
                R$ {valorEstoque.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
              </p>
              {statusLoja?.plano_codigo !== 'escala' && (
                <div className="mt-3 h-2 w-full rounded-full bg-black/[0.08] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${valorEstoque > 200000 ? 'bg-amber-500' : 'bg-[#1D1D1F]'}`}
                    style={{ width: `${percentualEstoque}%` }}
                  />
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-[#F5F5F7] p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#6E6E73] mb-2">
                <span className="flex items-center gap-1.5"><Sparkles size={13} /> Consumo Agente Volte AI ({statusLoja?.competencia || 'Mês atual'})</span>
                <span>{tokensLimite ? 'Não acumulativo' : 'Ilimitado'}</span>
              </div>
              <p className="text-2xl font-bold text-[#1D1D1F]">
                {tokensConsumidos.toLocaleString('pt-BR')} tokens
                {tokensLimite && (
                  <span className="text-sm font-medium text-[#6E6E73]">
                    {' '}/ {tokensLimite.toLocaleString('pt-BR')}
                  </span>
                )}
              </p>
              {tokensLimite ? (
                <div className="mt-3 h-2 w-full rounded-full bg-black/[0.08] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${percentualTokens >= 90 ? 'bg-rose-500' : 'bg-blue-600'}`}
                    style={{ width: `${percentualTokens}%` }}
                  />
                </div>
              ) : (
                <p className="text-xs text-[#6E6E73] mt-2">
                  Protegido apenas por trava técnica anti-abuso (rate-limit).
                </p>
              )}
            </div>
          </div>
        </section>

        {/* 2. OS DOIS PLANOS */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {Object.values(PLANS).map((plano) => {
            const selecionado = planoSelecionado === plano.codigo
            const atual = statusLoja?.plano_codigo === plano.codigo && statusLoja?.status === 'ativa'
            return (
              <div
                key={plano.codigo}
                onClick={() => selecionarPlano(plano.codigo)}
                className={`cursor-pointer rounded-3xl border p-6 transition-all flex flex-col justify-between bg-white ${
                  selecionado
                    ? 'border-[#1D1D1F] ring-2 ring-[#1D1D1F]/10 shadow-md'
                    : 'border-black/[0.07] shadow-sm hover:border-black/20'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-lg font-bold text-[#1D1D1F]">{plano.nome}</h3>
                    {atual && (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Plano Atual
                      </span>
                    )}
                  </div>
                  <p className="text-3xl font-black text-[#1D1D1F] tracking-tight">{plano.precoLabel}</p>
                  <p className="text-xs text-[#6E6E73] mt-1.5">{plano.subtitulo}</p>

                  <ul className="mt-5 space-y-2.5">
                    {plano.destaques.map((item) => (
                      <li key={item} className="flex items-start gap-2 text-xs text-[#1D1D1F] leading-relaxed">
                        <Check size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    selecionarPlano(plano.codigo)
                  }}
                  className={`mt-6 w-full rounded-2xl py-3 text-xs font-semibold transition-colors ${
                    selecionado
                      ? 'bg-[#1D1D1F] text-white'
                      : 'bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#EBEBED]'
                  }`}
                >
                  {selecionado ? 'Selecionado para assinatura' : `Selecionar ${plano.nome}`}
                </button>
              </div>
            )
          })}
        </section>

        {/* 3. ASSINATURA RECORRENTE ASAAS (EXCLUSIVAMENTE PIX AUTOMÁTICO OU CARTÃO MENSAL) */}
        <section
          ref={pagamentoSectionRef}
          className="scroll-mt-6 rounded-3xl border border-black/[0.06] bg-white p-6 shadow-sm"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="text-lg font-bold text-[#1D1D1F]">
                Cobrança Recorrente ({PLANS[planoSelecionado]?.nome} — {PLANS[planoSelecionado]?.precoLabel})
              </h2>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                Pagamento exclusivamente recorrente via Asaas ({ambienteAsaas === 'sandbox' ? 'Sandbox' : 'Produção'}). Sem Pix avulso.
              </p>
            </div>
            {!asaasConfigurado && (
              <span className="rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-[11px] font-semibold text-amber-800">
                Aguardando credenciais Asaas na Vercel
              </span>
            )}
          </div>

          <form onSubmit={ativarAssinatura} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {RECURRING_METHODS.map((metodo) => {
                const ativo = metodoSelecionado === metodo.codigo
                return (
                  <button
                    key={metodo.codigo}
                    type="button"
                    onClick={() => setMetodoSelecionado(metodo.codigo)}
                    className={`rounded-2xl border p-4 text-left transition-all flex items-start gap-3 ${
                      ativo
                        ? 'border-[#1D1D1F] bg-[#FBFBFD] shadow-sm'
                        : 'border-black/[0.08] bg-white hover:bg-gray-50'
                    }`}
                  >
                    <span className={`p-2 rounded-xl ${ativo ? 'bg-[#1D1D1F] text-white' : 'bg-[#F5F5F7] text-[#6E6E73]'}`}>
                      {metodo.codigo === 'PIX_AUTOMATICO' ? <QrCode size={18} /> : <CreditCard size={18} />}
                    </span>
                    <div>
                      <p className="text-sm font-bold text-[#1D1D1F]">{metodo.titulo}</p>
                      <p className="text-xs text-[#6E6E73] mt-0.5">{metodo.descricao}</p>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Nome / Razão Social</label>
                <input
                  type="text"
                  required
                  value={pagador.nome}
                  onChange={(e) => setPagador({ ...pagador, nome: e.target.value })}
                  className="w-full h-11 rounded-xl border border-black/10 px-3.5 text-sm outline-none focus:border-[#1D1D1F]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">CPF ou CNPJ</label>
                <input
                  type="text"
                  required
                  placeholder="Somente números"
                  value={pagador.cpfCnpj}
                  onChange={(e) => setPagador({ ...pagador, cpfCnpj: e.target.value })}
                  className="w-full h-11 rounded-xl border border-black/10 px-3.5 text-sm outline-none focus:border-[#1D1D1F]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">E-mail de Faturamento</label>
                <input
                  type="email"
                  required
                  value={pagador.email}
                  onChange={(e) => setPagador({ ...pagador, email: e.target.value })}
                  className="w-full h-11 rounded-xl border border-black/10 px-3.5 text-sm outline-none focus:border-[#1D1D1F]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">WhatsApp / Telefone</label>
                <input
                  type="text"
                  placeholder="DDD + Número"
                  value={pagador.telefone}
                  onChange={(e) => setPagador({ ...pagador, telefone: e.target.value })}
                  className="w-full h-11 rounded-xl border border-black/10 px-3.5 text-sm outline-none focus:border-[#1D1D1F]"
                />
              </div>
            </div>

            {metodoSelecionado === 'CREDIT_CARD' && (
              <div className="rounded-2xl border border-black/[0.06] bg-[#FBFBFD] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Nome impresso no cartão</label>
                  <input
                    type="text"
                    required
                    value={cartao.holderName}
                    onChange={(e) => setCartao({ ...cartao, holderName: e.target.value })}
                    className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 text-sm outline-none focus:border-[#1D1D1F]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Número do cartão</label>
                  <input
                    type="text"
                    required
                    value={cartao.number}
                    onChange={(e) => setCartao({ ...cartao, number: e.target.value })}
                    className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 text-sm outline-none focus:border-[#1D1D1F]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Mês (MM)</label>
                  <input
                    type="text"
                    required
                    maxLength={2}
                    placeholder="08"
                    value={cartao.expiryMonth}
                    onChange={(e) => setCartao({ ...cartao, expiryMonth: e.target.value })}
                    className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 text-sm outline-none focus:border-[#1D1D1F]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Ano (AAAA)</label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    placeholder="2030"
                    value={cartao.expiryYear}
                    onChange={(e) => setCartao({ ...cartao, expiryYear: e.target.value })}
                    className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 text-sm outline-none focus:border-[#1D1D1F]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">CVV</label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={cartao.ccv}
                    onChange={(e) => setCartao({ ...cartao, ccv: e.target.value })}
                    className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 text-sm outline-none focus:border-[#1D1D1F]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">CEP do titular</label>
                  <input
                    type="text"
                    required
                    placeholder="00000000"
                    value={cartao.postalCode}
                    onChange={(e) => setCartao({ ...cartao, postalCode: e.target.value })}
                    className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 text-sm outline-none focus:border-[#1D1D1F]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Número endereço</label>
                  <input
                    type="text"
                    required
                    value={cartao.addressNumber}
                    onChange={(e) => setCartao({ ...cartao, addressNumber: e.target.value })}
                    className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 text-sm outline-none focus:border-[#1D1D1F]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={processando}
              className="w-full rounded-2xl bg-[#1D1D1F] hover:bg-black text-white font-semibold py-4 text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {processando ? (
                <>
                  <Loader2 size={16} className="animate-spin" /> Configurando assinatura recorrente...
                </>
              ) : (
                `Ativar ${PLANS[planoSelecionado]?.nome} (${PLANS[planoSelecionado]?.precoLabel})`
              )}
            </button>

            {checkoutUrl && (
              <a
                href={checkoutUrl}
                target="_blank"
                rel="noreferrer"
                className="w-full rounded-2xl border border-blue-200 bg-blue-50 text-blue-700 font-semibold py-3 px-4 text-sm flex items-center justify-center gap-2 hover:bg-blue-100 transition-colors"
              >
                <ExternalLink size={16} /> Abrir autorização recorrente no Asaas
              </a>
            )}
          </form>
        </section>

        {/* 4. HISTÓRICO DE FATURAS */}
        <section className="rounded-3xl border border-black/[0.06] bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <FileText size={18} className="text-[#6E6E73]" />
            <h2 className="text-lg font-bold text-[#1D1D1F]">Histórico de Faturas Recorrentes</h2>
          </div>

          {faturas.length === 0 ? (
            <p className="text-sm text-[#6E6E73] py-4">Nenhuma fatura recorrente registrada até o momento.</p>
          ) : (
            <div className="divide-y divide-black/[0.06]">
              {faturas.map((fatura) => (
                <div key={fatura.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="font-semibold text-[#1D1D1F]">
                      {PLANS[fatura.plano_codigo]?.nome || fatura.plano_codigo} • R$ {Number(fatura.valor).toFixed(2)}
                    </p>
                    <p className="text-xs text-[#6E6E73]">
                      {fatura.metodo_pagamento === 'CREDIT_CARD' ? 'Cartão de Crédito Mensal' : 'Pix Automático'}
                      {fatura.vencimento ? ` • Vencimento: ${fatura.vencimento.split('-').reverse().join('/')}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-[#F5F5F7] px-3 py-1 text-xs font-semibold text-[#1D1D1F]">
                      {fatura.status}
                    </span>
                    {fatura.invoice_url && (
                      <a
                        href={fatura.invoice_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1"
                      >
                        Fatura <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 5. POLÍTICAS E REGRAS TRANSPARENTES DO SERVIÇO */}
        <section className="rounded-3xl border border-black/[0.06] bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <ShieldCheck size={18} className="text-[#1D1D1F]" />
            <h2 className="text-lg font-bold text-[#1D1D1F]">Políticas e Regras do Serviço</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {SERVICE_POLICIES.map((policy) => (
              <div key={policy.titulo} className="rounded-2xl bg-[#F5F5F7] p-4">
                <h3 className="text-xs font-bold text-[#1D1D1F]">{policy.titulo}</h3>
                <p className="text-xs text-[#6E6E73] mt-1.5 leading-relaxed">{policy.texto}</p>
              </div>
            ))}
          </div>
        </section>

      </div>
    </div>
  )
}
