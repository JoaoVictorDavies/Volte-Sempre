import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, Check, CheckCircle2, Copy, CreditCard, ExternalLink,
  FileText, Loader2, Lock, QrCode, RefreshCw, ShieldCheck, Sparkles, TrendingUp, UserPlus,
} from 'lucide-react'
import { authorizedFetch } from '../services/apiAuth'
import { useAuth } from '../context/useAuth'
import { useDemoPresentation } from '../context/useDemoPresentation'
import { PLANS, RECURRING_METHODS, SERVICE_POLICIES } from '../constants/plans'
import { dispararAlertaDiarioUnico } from '../services/notificacoes'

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

function formatarDataBr(isoString) {
  if (!isoString) return ''
  const parsed = new Date(isoString)
  if (Number.isNaN(parsed.getTime())) return ''
  return parsed.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

async function fetchAssinaturaPayload() {
  const response = await authorizedFetch('/api/asaas-assinatura?sync=1', {
    method: 'GET',
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data?.error || 'Erro ao carregar assinatura.')
  return data
}

async function postSyncAssinatura() {
  const response = await authorizedFetch('/api/asaas-assinatura', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'sync' }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data?.error || 'Não foi possível verificar o pagamento no Asaas.')
  return data
}

export default function Planos() {
  const navigate = useNavigate()
  const { profile, isRepDemoAccount, refreshSubscriptionStatus } = useAuth()
  const { exitToCreateMerchantAccount } = useDemoPresentation()
  const pagamentoSectionRef = useRef(null)
  const pixSectionRef = useRef(null)
  const submittingRef = useRef(false)
  const syncingRef = useRef(false)
  const lastSyncAtRef = useRef(0)

  const [carregando, setCarregando] = useState(true)
  const [sincronizando, setSincronizando] = useState(false)
  const [statusLoja, setStatusLoja] = useState(null)
  const [faturas, setFaturas] = useState([])
  const [asaasConfigurado, setAsaasConfigurado] = useState(false)
  const [ambienteAsaas, setAmbienteAsaas] = useState('production')
  const [erro, setErro] = useState('')
  const [sucessoMsg, setSucessoMsg] = useState('')
  const [avisoSync, setAvisoSync] = useState('')
  const [checkoutUrl, setCheckoutUrl] = useState('')
  const [pixCheckout, setPixCheckout] = useState(null)
  const [copiadoPix, setCopiadoPix] = useState(false)

  const [planoSelecionado, setPlanoSelecionado] = useState('essencial')
  const [metodoSelecionado, setMetodoSelecionado] = useState('PIX_AUTOMATICO')
  const [processando, setProcessando] = useState(false)
  const [aguardandoConfirmacao, setAguardandoConfirmacao] = useState(false)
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

  // 1. Carregamento inicial com sincronização ativa no Asaas
  useEffect(() => {
    let cancelado = false
    void Promise.resolve().then(async () => {
      setCarregando(true)
      setErro('')
      try {
        const data = await fetchAssinaturaPayload()
        if (cancelado) return

        const st = data.status || null
        setStatusLoja(st)
        setFaturas(data.faturas || [])
        setAsaasConfigurado(Boolean(data.asaas_configurado))
        setAmbienteAsaas(data.ambiente || 'production')

        const lojaIdAlvo = st?.loja_id || profile?.loja_id
        if (lojaIdAlvo && st) {
          if (
            st.aviso_tipo === 'carencia_inadimplencia'
            || st.status === 'inadimplente'
            || st.status === 'suspensa'
            || st.bloqueada
          ) {
            const foiCartao = st.metodo_pagamento === 'CREDIT_CARD'
            void dispararAlertaDiarioUnico('planos_carencia', {
              modulo: 'planos',
              onlyOwner: true,
              categoria: 'assinatura_alerta',
              tone: 'alerta',
              subtitulo: 'Regularize sua assinatura',
              titulo: st.bloqueada
                ? 'Assinatura pendente — operação pausada'
                : 'Falha ou atraso na assinatura',
              mensagem: foiCartao
                ? 'Houve pendência no cartão de crédito. Troque o cartão ou escolha Pix Automático em Planos para manter a loja ativa.'
                : `Sua assinatura está pendente (${st.dias_restantes_carencia ?? 0} dia(s) de carência). Regularize o pagamento para liberar a operação.`,
              url: '/planos',
            })
          } else if (st.aviso_tipo === 'upgrade_estoque') {
            void dispararAlertaDiarioUnico('planos_upgrade_estoque', {
              modulo: 'planos',
              onlyOwner: true,
              categoria: 'assinatura_alerta',
              tone: 'alerta',
              subtitulo: 'Limite de estoque atingido',
              titulo: 'Limite do Plano Essencial atingido',
              mensagem: `Seu estoque ativo ultrapassou R$ 200.000,00. Restam ${st.dias_restantes_upgrade} dia(s) para migrar ao Plano Escala.`,
              url: '/planos',
            })
          } else if (
            st.plano_codigo === 'essencial'
            && Number(st.tokens_ia_limite || 0) > 0
            && (Number(st.tokens_ia_consumidos || 0) / Number(st.tokens_ia_limite)) >= 0.8
          ) {
            void dispararAlertaDiarioUnico('planos_tokens_ia', {
              modulo: 'planos',
              onlyOwner: true,
              categoria: 'bento',
              tone: 'alerta',
              subtitulo: 'Cota do Bento IA',
              titulo: 'Cota mensal do Bento próxima do limite',
              mensagem: 'Você já utilizou mais de 80% dos tokens mensais de IA do Plano Essencial.',
              url: '/planos',
            })
          }
        }

        if (data.pix_pendente) {
          setPixCheckout(data.pix_pendente)
          if (data.pix_pendente.checkout_url) {
            setCheckoutUrl(data.pix_pendente.checkout_url)
          }
        } else {
          setPixCheckout(null)
          setCheckoutUrl(st?.asaas_checkout_url || '')
        }

        if (st?.status === 'ativa' && st?.plano_codigo === 'essencial') {
          setPlanoSelecionado('escala')
        } else if (st?.plano_codigo) {
          setPlanoSelecionado(st.plano_codigo)
        }

        if (st?.asaas_pending_metodo_pagamento) {
          setMetodoSelecionado(st.asaas_pending_metodo_pagamento)
        } else if (st?.metodo_pagamento) {
          setMetodoSelecionado(st.metodo_pagamento)
        }

        if (data.ativado) {
          setAguardandoConfirmacao(false)
          setSucessoMsg('Pagamento confirmado no Asaas! Seu plano foi ativado com sucesso.')
          setAvisoSync('')
          setPixCheckout(null)
          setCheckoutUrl('')
          await refreshSubscriptionStatus()
        } else if (st?.acesso_liberado) {
          if (!st?.asaas_pending_subscription_id) setAguardandoConfirmacao(false)
          void refreshSubscriptionStatus()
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
  }, [profile?.loja_id, reloadNonce, refreshSubscriptionStatus])

  const deveMonitorarPagamento = Boolean(
    aguardandoConfirmacao
    || pixCheckout
    || checkoutUrl
    || statusLoja?.asaas_pending_subscription_id,
  )

  // 2. Polling automático (4.5s) e checagem ao retornar foco para a aba enquanto aguarda pagamento
  useEffect(() => {
    if (!deveMonitorarPagamento) return undefined

    let cancelado = false
    const executarVerificacaoSilenciosa = async () => {
      const agora = Date.now()
      if (
        cancelado
        || document.hidden
        || syncingRef.current
        || submittingRef.current
        || agora - lastSyncAtRef.current < 3500
      ) {
        return
      }
      syncingRef.current = true
      lastSyncAtRef.current = agora
      try {
        const data = await postSyncAssinatura()
        if (cancelado) return
        if (data.status) setStatusLoja(data.status)
        if (Array.isArray(data.faturas)) setFaturas(data.faturas)

        const ativouAgora = Boolean(
          data.ativado
          || (data.status?.status === 'ativa' && !data.status?.asaas_pending_subscription_id),
        )

        if (ativouAgora) {
          setAguardandoConfirmacao(false)
          setPixCheckout(null)
          setCheckoutUrl('')
          setAvisoSync('')
          setSucessoMsg('Pagamento confirmado! Seu plano foi ativado e todo o acesso da loja já está liberado.')
          if (data.status?.plano_codigo === 'essencial') {
            setPlanoSelecionado('escala')
          }
          await refreshSubscriptionStatus()
        } else if (data.pix_pendente) {
          setPixCheckout(data.pix_pendente)
          if (data.pix_pendente.checkout_url) {
            setCheckoutUrl(data.pix_pendente.checkout_url)
          }
        }
      } catch {
        // Falhas silenciosas de rede no polling não devem interromper a tela
      } finally {
        syncingRef.current = false
      }
    }

    const intervalId = window.setInterval(() => {
      void executarVerificacaoSilenciosa()
    }, 4500)

    const onWindowFocus = () => {
      void executarVerificacaoSilenciosa()
    }
    const onVisibilityChange = () => {
      if (!document.hidden) void executarVerificacaoSilenciosa()
    }

    window.addEventListener('focus', onWindowFocus)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      cancelado = true
      window.clearInterval(intervalId)
      window.removeEventListener('focus', onWindowFocus)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [deveMonitorarPagamento, refreshSubscriptionStatus])

  const carregarDados = () => {
    setReloadNonce((prev) => prev + 1)
  }

  const verificarPagamentoManual = async () => {
    if (syncingRef.current) return
    syncingRef.current = true
    lastSyncAtRef.current = Date.now()
    setSincronizando(true)
    setErro('')
    setAvisoSync('')
    try {
      const data = await postSyncAssinatura()
      const st = data.status || null
      if (st) setStatusLoja(st)
      if (Array.isArray(data.faturas)) setFaturas(data.faturas)

      const ativouAgora = Boolean(
        data.ativado
        || (st?.status === 'ativa' && !st?.asaas_pending_subscription_id),
      )

      if (ativouAgora) {
        setAguardandoConfirmacao(false)
        setPixCheckout(null)
        setCheckoutUrl('')
        setSucessoMsg('Pagamento confirmado no Asaas! Seu plano foi ativado e o acesso está liberado.')
        if (st?.plano_codigo === 'essencial') {
          setPlanoSelecionado('escala')
        }
        await refreshSubscriptionStatus()
      } else {
        if (data.pix_pendente) {
          setPixCheckout(data.pix_pendente)
          if (data.pix_pendente.checkout_url) setCheckoutUrl(data.pix_pendente.checkout_url)
        }
        setAvisoSync(
          'O pagamento ainda consta como aguardando compensação no Asaas. Assim que for confirmado, o plano será ativado automaticamente.',
        )
      }
    } catch (error) {
      setErro(error.message)
    } finally {
      syncingRef.current = false
      setSincronizando(false)
    }
  }

  const assinaturaAtiva = statusLoja?.status === 'ativa'
  const planoAtivo = assinaturaAtiva ? statusLoja?.plano_codigo : null
  const upsellPendente = Boolean(statusLoja?.asaas_pending_subscription_id)
  const temPendenciaPagamento = Boolean(
    pixCheckout
    || checkoutUrl
    || upsellPendente
    || statusLoja?.acesso_liberado === false
    || statusLoja?.status === 'janela_inicial',
  )

  const ehPlanoAtual = (codigo) => Boolean(assinaturaAtiva && planoAtivo === codigo)
  const podeContratarPlano = (codigo) => !assinaturaAtiva || (planoAtivo === 'essencial' && codigo === 'escala')

  const selecionarPlano = (codigo) => {
    if (!podeContratarPlano(codigo)) return
    setPlanoSelecionado(codigo)
    setErro('')
    pagamentoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const selecionarMetodoPagamento = (codigoMetodo) => {
    setMetodoSelecionado(codigoMetodo)
    setErro('')
    if (codigoMetodo === 'CREDIT_CARD' && pixCheckout) {
      setAvisoSync(
        'Você alterou para Cartão de Crédito. Ao confirmar abaixo, o Pix pendente anterior será cancelado automaticamente.',
      )
    } else {
      setAvisoSync('')
    }
  }

  const copiarPixCopiaECola = async () => {
    if (!pixCheckout?.pix_copia_cola) return
    try {
      await navigator.clipboard.writeText(pixCheckout.pix_copia_cola)
      setCopiadoPix(true)
      window.setTimeout(() => setCopiadoPix(false), 2500)
    } catch {
      setErro('Não foi possível copiar automaticamente. Selecione e copie o código Pix manualmente.')
    }
  }

  const ativarAssinatura = async (event) => {
    event.preventDefault()
    if (submittingRef.current) return

    if (!podeContratarPlano(planoSelecionado)) {
      setErro('Este plano já está ativo na sua loja. Apenas upgrade de plano está disponível.')
      return
    }

    setErro('')
    setSucessoMsg('')
    setAvisoSync('')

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
      const telefoneDigits = limparDigitos(pagador.telefone)
      if (telefoneDigits.length < 10 || telefoneDigits.length > 11) {
        setErro('Informe um WhatsApp/telefone com DDD (10 ou 11 dígitos) para pagamentos no cartão de crédito.')
        return
      }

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

    submittingRef.current = true
    setProcessando(true)
    try {
      const response = await authorizedFetch('/api/asaas-assinatura', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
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

      if (data.status) setStatusLoja(data.status)
      if (Array.isArray(data.faturas)) setFaturas(data.faturas)

      if (data.ativado) {
        setAguardandoConfirmacao(false)
        setPixCheckout(null)
        setCheckoutUrl('')
        setSucessoMsg('Pagamento aprovado e assinatura ativada imediatamente!')
        if (data.status?.plano_codigo === 'essencial') {
          setPlanoSelecionado('escala')
        }
        await refreshSubscriptionStatus()
      } else if (metodoSelecionado === 'PIX_AUTOMATICO') {
        setAguardandoConfirmacao(true)
        const nextCheckoutUrl = data.checkout_url || ''
        setCheckoutUrl(nextCheckoutUrl)
        if (data.pix_qr_code_base64 || data.pix_copia_cola) {
          setPixCheckout({
            payment_id: data.payment_id || null,
            subscription_id: data.subscription_id || null,
            plano_codigo: planoSelecionado,
            checkout_url: nextCheckoutUrl || null,
            pix_qr_code_base64: data.pix_qr_code_base64 || null,
            pix_copia_cola: data.pix_copia_cola || null,
            pix_expiracao: data.pix_expiracao || null,
          })
          setSucessoMsg('QR Code Pix gerado! Escaneie abaixo ou copie o código Pix Copia e Cola para ativar na hora.')
          window.setTimeout(() => {
            pixSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }, 120)
        } else {
          setPixCheckout(null)
          setSucessoMsg(
            'Assinatura recorrente criada! Autorize o Pix no link gerado abaixo — a ativação será detectada automaticamente.',
          )
        }
      } else {
        setAguardandoConfirmacao(true)
        setPixCheckout(null)
        setCheckoutUrl(data.checkout_url || '')
        setSucessoMsg(
          'Cobrança enviada no cartão! Estamos aguardando a confirmação automática do Asaas — você também pode clicar em "Já paguei / Verificar pagamento".',
        )
      }
    } catch (error) {
      setErro(error.message)
    } finally {
      submittingRef.current = false
      setProcessando(false)
    }
  }

  const badgeAtual = STATUS_BADGE[statusLoja?.status] || STATUS_BADGE.janela_inicial
  const valorEstoque = Number(statusLoja?.valor_estoque_ativo || 0)
  const tokensConsumidos = Number(statusLoja?.tokens_consumidos || 0)
  const tokensLimite = statusLoja?.tokens_limite ? Number(statusLoja.tokens_limite) : null
  const percentualTokens = tokensLimite ? Math.min(100, Math.round((tokensConsumidos / tokensLimite) * 100)) : 0
  const percentualEstoque = Math.min(100, Math.round((valorEstoque / 200000) * 100))
  const planoForm = PLANS[planoSelecionado] || PLANS.essencial

  const qrImageSrc = pixCheckout?.pix_qr_code_base64
    ? (pixCheckout.pix_qr_code_base64.startsWith('data:')
      ? pixCheckout.pix_qr_code_base64
      : `data:image/png;base64,${pixCheckout.pix_qr_code_base64}`)
    : ''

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

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {isRepDemoAccount && (
              <button
                type="button"
                onClick={() => void exitToCreateMerchantAccount()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#FFD60A] hover:bg-[#f5ca00] border border-[#E6B800] text-[#17140A] px-4 py-2.5 text-xs font-extrabold transition-colors shadow-2xs cursor-pointer"
              >
                <UserPlus size={14} /> Criar conta da loja na hora
              </button>
            )}
            {temPendenciaPagamento && asaasConfigurado && (
              <button
                type="button"
                onClick={() => void verificarPagamentoManual()}
                disabled={sincronizando}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1D1D1F] hover:bg-black text-white px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-60"
              >
                {sincronizando ? (
                  <>
                    <Loader2 size={14} className="animate-spin" /> Verificando pagamento...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={14} /> Já paguei / Verificar pagamento
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={carregarDados}
              disabled={carregando}
              className="inline-flex items-center gap-2 rounded-xl bg-white border border-black/[0.08] px-4 py-2.5 text-xs font-semibold text-[#1D1D1F] hover:bg-gray-50 transition-colors"
            >
              <RefreshCw size={14} className={carregando ? 'animate-spin' : ''} /> Atualizar Status
            </button>
          </div>
        </header>

        {isRepDemoAccount && (
          <div className="rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#1D1D1F] leading-relaxed">
              <strong className="uppercase tracking-wider text-[#9B7413] block mb-0.5">Modo Apresentação Comercial</strong>
              Deixe transparente ao lojista que <strong>não trabalhamos com teste grátis</strong> e que o prazo para criação e liberação completa da loja é de até <strong>5 horas</strong>.
            </div>
            <button
              type="button"
              onClick={() => void exitToCreateMerchantAccount()}
              className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D1D1F] hover:bg-black text-[#FFD60A] px-4 py-2.5 text-xs font-bold transition-colors cursor-pointer"
            >
              <UserPlus size={14} /> Criar conta da loja na hora
            </button>
          </div>
        )}

        {erro && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 flex items-start gap-2.5">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <span>{erro}</span>
          </div>
        )}

        {avisoSync && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex items-start gap-2.5">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <span>{avisoSync}</span>
          </div>
        )}

        {sucessoMsg && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
              <span>{sucessoMsg}</span>
            </div>
            {checkoutUrl && !pixCheckout && (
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
          <div className="rounded-3xl border border-rose-300 bg-rose-50 p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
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
                Escolha um plano e ative a recorrência via Pix Automático ou Cartão de Crédito abaixo. Se já realizou o pagamento, clique para verificar agora.
              </p>
            </div>
            {asaasConfigurado && (
              <button
                type="button"
                onClick={() => void verificarPagamentoManual()}
                disabled={sincronizando}
                className="shrink-0 inline-flex items-center justify-center gap-2 rounded-2xl bg-rose-900 hover:bg-rose-950 text-white px-4 py-3 text-xs font-semibold transition-colors disabled:opacity-60"
              >
                {sincronizando ? (
                  <>
                    <Loader2 size={14} className="animate-spin" /> Sincronizando...
                  </>
                ) : (
                  <>
                    <RefreshCw size={14} /> Verificar pagamento
                  </>
                )}
              </button>
            )}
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
              {assinaturaAtiva && statusLoja?.ciclo_atual_fim && (
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  Ciclo vigente até {formatarDataBr(statusLoja.ciclo_atual_fim)}
                </p>
              )}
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
            const atual = ehPlanoAtual(plano.codigo)
            const contratavel = podeContratarPlano(plano.codigo)
            const isUpsellCard = Boolean(assinaturaAtiva && planoAtivo === 'essencial' && plano.codigo === 'escala')
            const selecionado = contratavel && planoSelecionado === plano.codigo

            let ctaLabel = `Selecionar ${plano.nome}`
            if (atual) {
              ctaLabel = 'Plano Atual Ativo'
            } else if (assinaturaAtiva && planoAtivo === 'escala' && plano.codigo === 'essencial') {
              ctaLabel = 'Incluso no Plano Escala'
            } else if (isUpsellCard) {
              ctaLabel = selecionado ? 'Selecionado para Upgrade' : 'Fazer Upgrade para Plano Escala'
            } else if (selecionado) {
              ctaLabel = 'Selecionado para assinatura'
            }

            return (
              <div
                key={plano.codigo}
                onClick={() => selecionarPlano(plano.codigo)}
                className={`rounded-3xl border p-6 transition-all flex flex-col justify-between bg-white ${
                  contratavel ? 'cursor-pointer' : 'cursor-default opacity-90'
                } ${
                  atual
                    ? 'border-emerald-300 ring-2 ring-emerald-500/10 shadow-sm'
                    : selecionado
                      ? 'border-[#1D1D1F] ring-2 ring-[#1D1D1F]/10 shadow-md'
                      : 'border-black/[0.07] shadow-sm hover:border-black/20'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-lg font-bold text-[#1D1D1F]">{plano.nome}</h3>
                    {atual ? (
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Plano Atual Ativo
                      </span>
                    ) : isUpsellCard ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                        <TrendingUp size={11} /> Upgrade Disponível
                      </span>
                    ) : null}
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
                  disabled={!contratavel}
                  onClick={(e) => {
                    e.stopPropagation()
                    selecionarPlano(plano.codigo)
                  }}
                  className={`mt-6 w-full rounded-2xl py-3 text-xs font-semibold transition-colors ${
                    atual
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-not-allowed'
                      : !contratavel
                        ? 'bg-gray-100 text-gray-500 cursor-not-allowed'
                        : selecionado
                          ? 'bg-[#1D1D1F] text-white'
                          : 'bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#EBEBED]'
                  }`}
                >
                  {ctaLabel}
                </button>
              </div>
            )
          })}
        </section>

        {/* 3. CHECKOUT PIX NATIVO NA TELA (QR CODE + COPIA E COLA + POLLING) */}
        {pixCheckout && (
          <section
            ref={pixSectionRef}
            className="scroll-mt-6 rounded-3xl border border-emerald-200 bg-white p-6 shadow-sm space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-black/[0.06]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Pix aguardando pagamento
                  </p>
                </div>
                <h2 className="text-lg font-bold text-[#1D1D1F] mt-1">
                  Escaneie o QR Code ou use o Pix Copia e Cola
                </h2>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  Assim que o pagamento for confirmado, a tela detecta automaticamente e libera seu plano na hora.
                </p>
              </div>
              <span className="self-start sm:self-auto rounded-full bg-[#F5F5F7] px-3 py-1 text-xs font-semibold text-[#1D1D1F]">
                {PLANS[pixCheckout.plano_codigo]?.nome || planoForm.nome}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[auto_1fr] gap-6 items-center">
              {qrImageSrc && (
                <div className="mx-auto md:mx-0 rounded-2xl border border-black/[0.08] bg-white p-4 shadow-xs flex flex-col items-center">
                  <img
                    src={qrImageSrc}
                    alt="QR Code Pix para pagamento da assinatura"
                    className="w-52 h-52 object-contain"
                  />
                  {pixCheckout.pix_expiracao && (
                    <p className="text-[11px] text-[#6E6E73] mt-2">
                      Expira em: {formatarDataBr(pixCheckout.pix_expiracao)}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-4">
                {pixCheckout.pix_copia_cola && (
                  <div>
                    <label className="block text-xs font-semibold text-[#1D1D1F] mb-1.5">
                      Código Pix Copia e Cola
                    </label>
                    <textarea
                      readOnly
                      rows={3}
                      value={pixCheckout.pix_copia_cola}
                      onFocus={(e) => e.target.select()}
                      className="w-full rounded-2xl border border-black/10 bg-[#F5F5F7] p-3 text-xs font-mono text-[#1D1D1F] outline-none resize-none"
                    />
                    <button
                      type="button"
                      onClick={() => void copiarPixCopiaECola()}
                      className="mt-2 inline-flex items-center gap-2 rounded-xl bg-[#1D1D1F] hover:bg-black text-white px-4 py-2.5 text-xs font-semibold transition-colors"
                    >
                      {copiadoPix ? (
                        <>
                          <Check size={14} /> Código Pix copiado!
                        </>
                      ) : (
                        <>
                          <Copy size={14} /> Copiar código Pix
                        </>
                      )}
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void verificarPagamentoManual()}
                    disabled={sincronizando}
                    className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-60"
                  >
                    {sincronizando ? (
                      <>
                        <Loader2 size={14} className="animate-spin" /> Consultando Asaas...
                      </>
                    ) : (
                      <>
                        <RefreshCw size={14} /> Já paguei / Verificar pagamento
                      </>
                    )}
                  </button>

                  {(pixCheckout.checkout_url || checkoutUrl) && (
                    <a
                      href={pixCheckout.checkout_url || checkoutUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] px-2 py-2"
                    >
                      Abrir fatura no Asaas <ExternalLink size={13} />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 4. ASSINATURA RECORRENTE ASAAS (OU CONFIRMAÇÃO DE PLANO ESCALA ATIVO) */}
        <section
          ref={pagamentoSectionRef}
          className="scroll-mt-6 rounded-3xl border border-black/[0.06] bg-white p-6 shadow-sm"
        >
          {assinaturaAtiva && planoAtivo === 'escala' && !upsellPendente ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="rounded-2xl bg-emerald-50 p-3 text-emerald-700">
                  <CheckCircle2 size={22} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#1D1D1F]">
                    Plano Escala ativo e operando sem limites
                  </h2>
                  <p className="text-xs text-[#6E6E73] mt-1">
                    Sua assinatura recorrente está ativa ({statusLoja?.metodo_pagamento === 'CREDIT_CARD' ? 'Cartão de Crédito Mensal' : 'Pix Automático'}).
                    {statusLoja?.ciclo_atual_fim ? ` Próxima renovação prevista em ${formatarDataBr(statusLoja.ciclo_atual_fim)}.` : ''}
                  </p>
                </div>
              </div>
              <span className="self-start sm:self-center rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1.5 text-xs font-bold text-emerald-700">
                Assinatura em dia
              </span>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
                <div>
                  <h2 className="text-lg font-bold text-[#1D1D1F]">
                    {assinaturaAtiva && planoAtivo === 'essencial'
                      ? `Upgrade para ${PLANS.escala.nome} (${PLANS.escala.precoLabel})`
                      : `Cobrança Recorrente (${planoForm.nome} — ${planoForm.precoLabel})`}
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

              {assinaturaAtiva && planoAtivo === 'essencial' && (
                <div className="mb-5 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-900">
                  <strong>Migração sem cobrança dupla:</strong> ao confirmar o pagamento do Plano Escala, sua assinatura atual do Plano Essencial será cancelada automaticamente no Asaas.
                </div>
              )}

              <form onSubmit={ativarAssinatura} className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {RECURRING_METHODS.map((metodo) => {
                    const ativo = metodoSelecionado === metodo.codigo
                    return (
                      <button
                        key={metodo.codigo}
                        type="button"
                        onClick={() => selecionarMetodoPagamento(metodo.codigo)}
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
                    <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">
                      WhatsApp / Telefone {metodoSelecionado === 'CREDIT_CARD' ? '(obrigatório no cartão)' : ''}
                    </label>
                    <input
                      type="text"
                      required={metodoSelecionado === 'CREDIT_CARD'}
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
                  disabled={processando || !podeContratarPlano(planoSelecionado)}
                  className="w-full rounded-2xl bg-[#1D1D1F] hover:bg-black text-white font-semibold py-4 text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {processando ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> Configurando assinatura recorrente...
                    </>
                  ) : assinaturaAtiva && planoAtivo === 'essencial' ? (
                    `Fazer Upgrade para ${PLANS.escala.nome} (${PLANS.escala.precoLabel})`
                  ) : (
                    `Ativar ${planoForm.nome} (${planoForm.precoLabel})`
                  )}
                </button>

                {checkoutUrl && !pixCheckout && (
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
            </>
          )}
        </section>

        {/* 5. HISTÓRICO DE FATURAS */}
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

        {/* 6. POLÍTICAS E REGRAS TRANSPARENTES DO SERVIÇO */}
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
