import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Dumbbell,
  Gift,
  HeartPulse,
  Layers,
  Loader2,
  LogOut,
  PawPrint,
  PencilRuler,
  QrCode,
  ScanBarcode,
  ShieldCheck,
  Shirt,
  ShoppingBasket,
  Sparkles,
  Store,
  Tag,
  Users,
  Wrench,
} from 'lucide-react'
import BrandLogo from '../components/BrandLogo'
import BrandWordmark from '../components/BrandWordmark'
import { BentoAvatar, BentoBadge } from '../components/BentoIdentity'
import LegalAcceptance from '../components/LegalAcceptance'
import { useAuth } from '../context/useAuth'
import { supabase } from '../services/supabase'
import { LEGAL_VERSION } from '../constants/legal'
import { getDefaultHomeRoute } from '../constants/permissions'
import { ONBOARDING_NICHES, getNicheById } from '../constants/onboardingNiches'

const TOTAL_STEPS = 7

const NICHE_ICON_MAP = {
  sparkles: Sparkles,
  heart_pulse: HeartPulse,
  shopping_basket: ShoppingBasket,
  paw_print: PawPrint,
  gift: Gift,
  pencil_ruler: PencilRuler,
  shirt: Shirt,
  dumbbell: Dumbbell,
  wrench: Wrench,
  store: Store,
}

const SETUP_MILESTONES = [
  'Criando espaço isolado da sua loja',
  'Estruturando setores do seu nicho',
  'Cadastrando marcas relevantes do segmento',
  'Preparando PDV, Validades e Agente Volte AI',
]

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export default function Onboarding() {
  const navigate = useNavigate()
  const { user, profile, isLoading, profileError, isRepDemoAccount, retryProfile, signOut } = useAuth()

  // 'stories' | 'preparando' | 'pronta'
  const [fase, setFase] = useState('stories')
  const [step, setStep] = useState(0) // 0..3 apresentação, 4 nome, 5 nicho, 6 pronta
  const [direction, setDirection] = useState(1)
  const [lojaRecemCriada, setLojaRecemCriada] = useState(false)
  const [profileCriado, setProfileCriado] = useState(null)

  // Formulário sob medida
  const [nomeLoja, setNomeLoja] = useState('')
  const [nichoId, setNichoId] = useState('perfumaria')
  const [nichoPersonalizado, setNichoPersonalizado] = useState('')
  const [jaAceitouTermos, setJaAceitouTermos] = useState(true)
  const [aceitouTermos, setAceitouTermos] = useState(true)
  const [erro, setErro] = useState('')
  const [milestoneIndex, setMilestoneIndex] = useState(0)
  const [resumoCriado, setResumoCriado] = useState(null)

  const touchStartX = useRef(null)

  // Redireciona representantes (@usevolte.com.br) para o Modo Apresentação e lojistas já ativos para o painel
  useEffect(() => {
    if (isRepDemoAccount) {
      navigate('/apresentacao', { replace: true })
      return
    }
    if (profile?.ativo && !lojaRecemCriada) {
      navigate(getDefaultHomeRoute(profile), { replace: true })
    }
  }, [isRepDemoAccount, lojaRecemCriada, navigate, profile])

  // Verifica se o aceite legal já foi registrado no login anterior
  useEffect(() => {
    if (!user || profile) return undefined
    let cancelled = false

    void Promise.resolve().then(async () => {
      try {
        const { data } = await supabase
          .from('aceites_legais')
          .select('termos_versao, privacidade_versao')
          .eq('usuario_id', user.id)
          .order('aceito_em', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (cancelled) return
        const accepted = data?.termos_versao === LEGAL_VERSION
          && data?.privacidade_versao === LEGAL_VERSION
        setJaAceitouTermos(accepted)
        setAceitouTermos(accepted)
      } catch {
        if (!cancelled) {
          setJaAceitouTermos(false)
          setAceitouTermos(false)
        }
      }
    })

    return () => {
      cancelled = true
    }
  }, [profile, user])

  // Ciclo visual dos marcos enquanto a loja está sendo montada
  useEffect(() => {
    if (fase !== 'preparando') return undefined
    const timer = window.setInterval(() => {
      setMilestoneIndex((prev) => (prev + 1) % SETUP_MILESTONES.length)
    }, 520)
    return () => window.clearInterval(timer)
  }, [fase])

  const irParaPasso = (destino) => {
    const limitado = Math.max(0, Math.min(5, destino))
    if (limitado === step) return
    setErro('')
    setDirection(limitado > step ? 1 : -1)
    setStep(limitado)
  }

  const avancarPasso = () => {
    if (step === 4 && !nomeLoja.trim()) {
      setErro('Informe o nome da sua loja para continuar.')
      return
    }
    if (step < 5) {
      irParaPasso(step + 1)
    }
  }

  const voltarPasso = () => {
    if (step > 0 && fase === 'stories') {
      irParaPasso(step - 1)
    }
  }

  // Navegação por setas do teclado fora de inputs
  useEffect(() => {
    if (fase !== 'stories') return undefined
    const onKeyDown = (event) => {
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (event.key === 'ArrowRight') {
        if (step < 4) irParaPasso(step + 1)
      } else if (event.key === 'ArrowLeft') {
        if (step > 0) irParaPasso(step - 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F5F5F7] text-[#1D1D1F]">
        <div className="flex items-center gap-2.5 text-sm font-medium text-[#6E6E73]">
          <Loader2 size={18} className="animate-spin text-[#1D1D1F]" />
          <p role="status">Preparando sua experiência...</p>
        </div>
      </main>
    )
  }

  if (!user) return <Navigate to="/login" replace />

  const nicheSelecionado = getNicheById(nichoId)

  const popularCatalogoFallback = async (lojaIdTarget, setoresLista, marcasLista) => {
    const setoresMap = new Map()
    let primeiroSetorId = null
    let setoresCriados = 0
    let marcasCriadas = 0

    for (const nomeSetor of setoresLista) {
      const limpo = String(nomeSetor || '').trim()
      if (!limpo) continue
      const { data: inserted, error } = await supabase
        .from('setores')
        .insert([{ loja_id: lojaIdTarget, nome: limpo }])
        .select('id, nome')
        .maybeSingle()

      if (!error && inserted?.id) {
        setoresMap.set(normalizeText(limpo), inserted.id)
        if (!primeiroSetorId) primeiroSetorId = inserted.id
        setoresCriados += 1
      }
    }

    for (const itemMarca of marcasLista) {
      const nomeMarca = String(itemMarca?.nome || '').trim()
      const setorRef = normalizeText(itemMarca?.setor)
      if (!nomeMarca) continue
      const setorId = setoresMap.get(setorRef) || primeiroSetorId
      if (!setorId) continue

      const { error } = await supabase
        .from('marcas')
        .insert([{ loja_id: lojaIdTarget, setor_id: setorId, nome: nomeMarca }])
      if (!error) marcasCriadas += 1
    }

    return { setoresCriados, marcasCriadas }
  }

  const montarLojaSobMedida = async () => {
    const nomeLimpo = nomeLoja.trim()
    if (!nomeLimpo) {
      setErro('Informe o nome da sua loja.')
      irParaPasso(4)
      return
    }
    if (!jaAceitouTermos && !aceitouTermos) {
      setErro('Leia e aceite os Termos de Uso e a Política de Privacidade para criar sua loja.')
      return
    }

    const nichoLabel = nichoId === 'outro' && nichoPersonalizado.trim()
      ? nichoPersonalizado.trim()
      : nicheSelecionado.nome

    setErro('')
    setLojaRecemCriada(true)
    setMilestoneIndex(0)
    setFase('preparando')

    const inicioAnimacao = Date.now()

    try {
      if (!jaAceitouTermos) {
        const { error: erroAceite } = await supabase.rpc('registrar_aceite_legal', {
          p_termos_versao: LEGAL_VERSION,
          p_privacidade_versao: LEGAL_VERSION,
        })
        if (erroAceite) throw erroAceite
        setJaAceitouTermos(true)
      }

      let setoresCriados = nicheSelecionado.setores.length
      let marcasCriadas = nicheSelecionado.marcas.length

      let rpcRes = await supabase.rpc('criar_loja_sob_medida', {
        p_nome: nomeLimpo,
        p_nicho: nichoLabel,
        p_setores: nicheSelecionado.setores,
        p_marcas: nicheSelecionado.marcas,
        p_usa_grade: Boolean(nicheSelecionado.usaGrade),
      })

      if (rpcRes.error && (rpcRes.error.code === 'PGRST202' || rpcRes.error.code === '42883')) {
        rpcRes = await supabase.rpc('criar_loja_sob_medida', {
          p_nome: nomeLimpo,
          p_nicho: nichoLabel,
          p_setores: nicheSelecionado.setores,
          p_marcas: nicheSelecionado.marcas,
        })
      }

      const rpcData = rpcRes.data
      const rpcError = rpcRes.error

      let lojaIdCriada = rpcData?.loja_id || null

      if (rpcError) {
        if (rpcError.code === '42883') {
          const { data: fallbackLojaId, error: erroFallback } = await supabase.rpc('criar_loja', {
            p_nome: nomeLimpo,
          })
          if (erroFallback) throw erroFallback
          lojaIdCriada = fallbackLojaId
          const contagem = await popularCatalogoFallback(
            lojaIdCriada,
            nicheSelecionado.setores,
            nicheSelecionado.marcas,
          )
          setoresCriados = contagem.setoresCriados
          marcasCriadas = contagem.marcasCriadas
        } else {
          throw rpcError
        }
      } else if (rpcData) {
        setoresCriados = Number(rpcData.setores_criados ?? nicheSelecionado.setores.length)
        marcasCriadas = Number(rpcData.marcas_criadas ?? nicheSelecionado.marcas.length)
      }

      const refreshedProfile = await retryProfile()
      if (!refreshedProfile?.ativo) {
        throw new Error('A loja foi criada, mas não foi possível carregar seu perfil. Atualize a página para continuar.')
      }

      const decorrido = Date.now() - inicioAnimacao
      if (decorrido < 1400) {
        await new Promise((resolve) => window.setTimeout(resolve, 1400 - decorrido))
      }

      setProfileCriado(refreshedProfile)
      setResumoCriado({
        lojaId: lojaIdCriada || refreshedProfile.loja_id,
        lojaNome: nomeLimpo,
        nichoLabel,
        setores: nicheSelecionado.setores,
        marcas: nicheSelecionado.marcas,
        setoresCriados,
        marcasCriadas,
      })
      setDirection(1)
      setStep(6)
      setFase('pronta')
    } catch (error) {
      console.error('Erro ao montar loja sob medida:', error)
      setLojaRecemCriada(false)
      setFase('stories')
      setStep(5)
      setErro(error?.message || 'Não foi possível preparar sua loja agora. Tente novamente.')
    }
  }

  const sair = async () => {
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (error) {
      console.error('Erro ao sair da conta:', error)
      setErro('Não foi possível encerrar a sessão agora.')
    }
  }

  const handleTouchStart = (event) => {
    if (fase !== 'stories' || step > 3) return
    touchStartX.current = event.touches?.[0]?.clientX ?? null
  }

  const handleTouchEnd = (event) => {
    if (fase !== 'stories' || step > 3 || touchStartX.current === null) return
    const endX = event.changedTouches?.[0]?.clientX
    if (typeof endX !== 'number') return
    const delta = endX - touchStartX.current
    touchStartX.current = null
    if (delta < -50 && step < 4) irParaPasso(step + 1)
    else if (delta > 50 && step > 0) irParaPasso(step - 1)
  }

  // Estados de erro de perfil ou perfil desativado (mesma proteção anterior)
  if (profileError || (profile && !profile.ativo)) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F5F5F7] px-4 py-10 text-[#1D1D1F]">
        <section className="w-full max-w-md rounded-3xl border border-black/[0.08] bg-white p-8 shadow-sm text-center">
          <BrandLogo className="mx-auto h-12 w-12" />
          {profileError ? (
            <div role="alert" className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <p className="font-semibold">Não foi possível verificar seu perfil</p>
              <p className="mt-1 text-xs">{profileError.message}</p>
              <button
                type="button"
                onClick={retryProfile}
                className="mt-4 rounded-xl bg-[#1D1D1F] px-4 py-2 text-xs font-semibold text-white"
              >
                Tentar novamente
              </button>
            </div>
          ) : (
            <div role="alert" className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              Seu perfil está desativado. Peça ao proprietário da loja para reativar seu acesso.
            </div>
          )}
          <button
            type="button"
            onClick={sair}
            className="mx-auto mt-6 inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6E73] hover:text-[#1D1D1F]"
          >
            <LogOut size={14} /> Sair da conta
          </button>
        </section>
      </main>
    )
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F5F5F7] px-3 py-5 sm:px-6 sm:py-10 text-[#1D1D1F]">
      <section
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="relative flex w-full max-w-[520px] flex-col overflow-hidden rounded-3xl border border-black/[0.08] bg-white shadow-xl"
      >
        {/* Barras de progresso estilo Stories */}
        <div className="px-5 pt-4 pb-2 bg-white">
          <div className="grid grid-cols-7 gap-1.5" role="progressbar" aria-valuenow={step + 1} aria-valuemin={1} aria-valuemax={TOTAL_STEPS}>
            {Array.from({ length: TOTAL_STEPS }).map((_, idx) => {
              const concluido = idx < step || fase === 'pronta'
              const ativo = idx === step && fase === 'stories'
              const podeClicar = fase === 'stories' && idx < step
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={!podeClicar}
                  onClick={() => podeClicar && irParaPasso(idx)}
                  aria-label={`Etapa ${idx + 1} de ${TOTAL_STEPS}`}
                  className="h-1.5 rounded-full bg-black/[0.08] overflow-hidden text-left disabled:cursor-default"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      concluido
                        ? 'w-full bg-[#1D1D1F]'
                        : ativo
                          ? 'w-full bg-[#B88A00]'
                          : 'w-0 bg-transparent'
                    }`}
                  />
                </button>
              )
            })}
          </div>

          {/* Cabeçalho discreto do Story */}
          <div className="mt-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <BrandLogo className="h-7 w-7" />
              <BrandWordmark variant="light" className="text-xs" />
            </div>

            <div className="flex items-center gap-2">
              {fase === 'stories' && step < 4 && (
                <button
                  type="button"
                  onClick={() => irParaPasso(4)}
                  className="rounded-lg px-2.5 py-1 text-xs font-semibold text-[#6E6E73] hover:bg-[#F5F5F7] hover:text-[#1D1D1F] transition-colors"
                >
                  Pular apresentação
                </button>
              )}
              {fase !== 'pronta' && fase !== 'preparando' && (
                <button
                  type="button"
                  onClick={sair}
                  title="Sair da conta"
                  className="rounded-lg p-1.5 text-[#86868B] hover:bg-[#F5F5F7] hover:text-[#1D1D1F] transition-colors"
                >
                  <LogOut size={15} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Conteúdo animado por etapa */}
        <div className="relative flex-1 px-5 sm:px-7 py-5 min-h-[470px] flex flex-col justify-between">
          {/* Zonas sutis de toque lateral apenas nos slides de apresentação (0..3) */}
          {fase === 'stories' && step <= 3 && (
            <>
              <button
                type="button"
                aria-label="Slide anterior"
                onClick={voltarPasso}
                disabled={step === 0}
                className="absolute left-0 top-0 bottom-20 w-10 sm:w-14 z-10 cursor-pointer bg-transparent focus:outline-none disabled:cursor-default"
              />
              <button
                type="button"
                aria-label="Próximo slide"
                onClick={avancarPasso}
                className="absolute right-0 top-0 bottom-20 w-10 sm:w-14 z-10 cursor-pointer bg-transparent focus:outline-none"
              />
            </>
          )}

          {fase === 'preparando' ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-10 space-y-6">
              <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[#1D1D1F] text-white shadow-md">
                <Loader2 size={28} className="animate-spin" />
              </div>

              <div className="space-y-2 max-w-sm">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#9B7413]">
                  Montando ambiente
                </p>
                <h2 className="text-2xl font-bold tracking-tight text-[#1D1D1F]">
                  Preparando sua loja sob medida...
                </h2>
                <p className="text-sm text-[#6E6E73]">
                  Estruturando setores e marcas para <strong>{nomeLoja.trim()}</strong> ({nicheSelecionado.nome}).
                </p>
              </div>

              <div className="w-full max-w-xs space-y-2 text-left pt-2">
                {SETUP_MILESTONES.map((item, idx) => {
                  const ativo = idx === milestoneIndex
                  const passado = idx < milestoneIndex
                  return (
                    <div
                      key={item}
                      className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs border transition-colors ${
                        ativo
                          ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#1D1D1F] font-semibold'
                          : passado
                            ? 'bg-[#F5F5F7] border-transparent text-[#1D1D1F]'
                            : 'bg-white border-black/[0.05] text-[#86868B]'
                      }`}
                    >
                      {passado ? (
                        <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                      ) : ativo ? (
                        <Loader2 size={14} className="animate-spin text-[#B88A00] shrink-0" />
                      ) : (
                        <span className="h-3.5 w-3.5 rounded-full border border-black/15 shrink-0" />
                      )}
                      <span>{item}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${fase}-${step}`}
                initial={{ opacity: 0, x: direction * 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: direction * -24 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className="flex-1 flex flex-col justify-between"
              >
                {/* STORY 1: BOAS-VINDAS */}
                {fase === 'stories' && step === 0 && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFFBEB] border border-[#FDE68A] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#9B7413]">
                        Sob medida para sua loja
                      </span>
                      <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight leading-tight text-[#1D1D1F]">
                        A tecnologia se adapta à sua loja, e não o contrário.
                      </h1>
                      <p className="text-sm leading-relaxed text-[#6E6E73]">
                        Seja perfumaria, farmácia, mercadinho, pet shop ou papelaria: em instantes preparamos o sistema com a estrutura exata do seu balcão.
                      </p>
                    </div>

                    <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1D1D1F] text-white">
                            <Store size={17} />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-[#1D1D1F]">Ambiente Multissetores</p>
                            <p className="text-[11px] text-[#6E6E73]">Pronto para o seu segmento desde o primeiro minuto</p>
                          </div>
                        </div>
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Exclusivo
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {[
                          'Perfumaria',
                          'Farmácia',
                          'Mercadinho',
                          'Pet Shop',
                          'Variedades',
                          'Moda',
                          'Suplementos',
                          'Papelaria',
                        ].map((tag) => (
                          <span
                            key={tag}
                            className="rounded-lg bg-white border border-black/[0.06] px-2.5 py-1 text-[11px] font-medium text-[#1D1D1F]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* STORY 2: CATÁLOGO INTELIGENTE */}
                {fase === 'stories' && step === 1 && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] border border-black/[0.08] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                        <ScanBarcode size={12} /> Catálogo Inteligente
                      </span>
                      <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight leading-tight text-[#1D1D1F]">
                        Setores, marcas e busca instantânea no balcão.
                      </h1>
                      <p className="text-sm leading-relaxed text-[#6E6E73]">
                        Encontre qualquer item em segundos pelo nome ou código de barras usando o leitor USB ou a câmera do celular, com lotes e validades sob controle.
                      </p>
                    </div>

                    <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-4 space-y-2.5">
                      <div className="flex items-center gap-2 rounded-xl bg-white border border-black/[0.08] px-3 py-2.5 text-xs text-[#6E6E73]">
                        <ScanBarcode size={16} className="text-[#1D1D1F]" />
                        <span>7891000244201 — Leitura instantânea</span>
                      </div>

                      <div className="rounded-xl bg-white border border-black/[0.06] p-3.5 flex items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9B7413]">
                            <Layers size={11} /> Setor → <Tag size={11} /> Marca
                          </div>
                          <p className="text-sm font-bold text-[#1D1D1F] truncate">Produto organizado por lote</p>
                          <div className="flex items-center gap-2 text-[11px] text-[#6E6E73]">
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <Calendar size={11} /> Validade monitorada
                            </span>
                            <span>•</span>
                            <span>PDV direto</span>
                          </div>
                        </div>
                        <div className="rounded-xl bg-[#F5F5F7] px-3 py-2 text-right shrink-0">
                          <p className="text-[10px] text-[#6E6E73]">Estoque</p>
                          <p className="text-sm font-extrabold text-[#1D1D1F]">FIFO</p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* STORY 3: BENTO (ASSISTENTE VOLTE AI) */}
                {fase === 'stories' && step === 2 && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <BentoBadge>Pede para o Bento</BentoBadge>
                      <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight leading-tight text-[#1D1D1F]">
                        Fale com o Bento ou fotografe a embalagem.
                      </h1>
                      <p className="text-sm leading-relaxed text-[#6E6E73]">
                        Converse com o Bento para criar setores, cadastrar marcas, analisar números do financeiro ou simplesmente fotografar um produto para preencher tudo em segundos.
                      </p>
                    </div>

                    <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-4 space-y-3">
                      <div className="flex justify-end">
                        <div className="rounded-2xl rounded-br-sm bg-[#1D1D1F] px-3.5 py-2 text-xs text-white max-w-[85%]">
                          Pede para o Bento cadastrar a marca Volte Essências
                        </div>
                      </div>

                      <div className="rounded-xl bg-white border border-[#F4D03F] p-3.5 flex items-center gap-3">
                        <BentoAvatar size="md" />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-[#1D1D1F]">Leitura automática com o Bento</p>
                          <p className="text-[11px] text-[#6E6E73] mt-0.5">
                            Nome, marca, setor e validade preenchidos para você só confirmar.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* STORY 4: EQUIPE CONECTADA VIA QR CODE */}
                {fase === 'stories' && step === 3 && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] border border-black/[0.08] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                        <Users size={12} /> Equipe Conectada
                      </span>
                      <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight leading-tight text-[#1D1D1F]">
                        Funcionários conectados por QR Code, sem burocracia.
                      </h1>
                      <p className="text-sm leading-relaxed text-[#6E6E73]">
                        Crie acessos individuais pelo nome, defina exatamente quais telas cada pessoa pode abrir e gere um QR Code de entrada instantânea — sem precisar de Gmail.
                      </p>
                    </div>

                    <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-4 flex items-center justify-between gap-4">
                      <div className="space-y-2 min-w-0">
                        <div className="flex items-center gap-2">
                          <ShieldCheck size={15} className="text-[#1D1D1F] shrink-0" />
                          <p className="text-xs font-bold text-[#1D1D1F] truncate">Permissões sob medida</p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            PDV Liberado
                          </span>
                          <span className="rounded-md bg-white border border-black/[0.08] px-2 py-0.5 text-[10px] font-semibold text-[#6E6E73]">
                            Financeiro Restrito
                          </span>
                        </div>
                      </div>
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white border border-black/[0.08] text-[#1D1D1F] shadow-2xs">
                        <QrCode size={28} />
                      </div>
                    </div>
                  </div>
                )}

                {/* PERGUNTA 1 (STEP 4): NOME DA LOJA */}
                {fase === 'stories' && step === 4 && (
                  <div className="space-y-5">
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#9B7413]">
                        Passo 1 de 2
                      </p>
                      <h1 className="text-2xl font-bold tracking-tight text-[#1D1D1F]">
                        Qual é o nome da sua loja?
                      </h1>
                      <p className="text-sm text-[#6E6E73]">
                        Esse nome aparece no painel da loja, nos extratos e para sua equipe.
                      </p>
                    </div>

                    <div className="space-y-3 pt-2">
                      <label htmlFor="nome-loja-onboarding" className="block text-xs font-semibold text-[#1D1D1F]">
                        Nome do estabelecimento
                      </label>
                      <input
                        id="nome-loja-onboarding"
                        type="text"
                        autoFocus
                        value={nomeLoja}
                        onChange={(event) => {
                          setNomeLoja(event.target.value)
                          if (erro) setErro('')
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            avancarPasso()
                          }
                        }}
                        maxLength={120}
                        autoComplete="organization"
                        placeholder="Ex.: Volte Perfumaria, Drogarias Volte, Volte Construções..."
                        className="w-full rounded-2xl border border-black/[0.12] bg-[#F5F5F7] px-4 py-3.5 text-base font-medium text-[#1D1D1F] outline-none transition focus:border-[#1D1D1F] focus:bg-white"
                      />
                      <p className="text-xs text-[#86868B]">
                        Você poderá ajustar esse nome depois nas configurações da loja.
                      </p>
                      {erro && (
                        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                          {erro}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* PERGUNTA 2 (STEP 5): NICHO DE ATUAÇÃO */}
                {fase === 'stories' && step === 5 && (
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#9B7413]">
                        Passo 2 de 2
                      </p>
                      <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1D1D1F]">
                        Qual é o segmento da sua loja?
                      </h1>
                      <p className="text-xs sm:text-sm text-[#6E6E73]">
                        Já vamos criar os principais setores e marcas para você começar vendendo rápido.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[270px] overflow-y-auto pr-1">
                      {ONBOARDING_NICHES.map((item) => {
                        const selecionado = nichoId === item.id
                        const Icone = NICHE_ICON_MAP[item.iconKey] || Store
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setNichoId(item.id)
                              if (erro) setErro('')
                            }}
                            className={`rounded-2xl border p-3 text-left transition-all flex items-start gap-2.5 ${
                              selecionado
                                ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white shadow-sm'
                                : 'border-black/[0.08] bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#EBEBED]'
                            }`}
                          >
                            <div
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                                selecionado ? 'bg-white/15 text-white' : 'bg-white text-[#1D1D1F] border border-black/[0.06]'
                              }`}
                            >
                              <Icone size={16} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-xs font-bold leading-snug">{item.nome}</p>
                                {selecionado && <Check size={14} className="shrink-0 text-[#ffd60a]" />}
                              </div>
                              <p className={`text-[11px] leading-snug mt-0.5 line-clamp-2 ${selecionado ? 'text-white/75' : 'text-[#6E6E73]'}`}>
                                {item.descricao}
                              </p>
                            </div>
                          </button>
                        )
                      })}
                    </div>

                    {nichoId === 'outro' && (
                      <div>
                        <label htmlFor="nicho-personalizado" className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">
                          Qual o ramo da sua loja? (opcional)
                        </label>
                        <input
                          id="nicho-personalizado"
                          type="text"
                          value={nichoPersonalizado}
                          onChange={(event) => setNichoPersonalizado(event.target.value)}
                          maxLength={80}
                          placeholder="Ex.: Ótica, Floricultura, Artigos Esportivos..."
                          className="w-full rounded-xl border border-black/[0.12] bg-[#F5F5F7] px-3.5 py-2.5 text-xs font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] focus:bg-white"
                        />
                      </div>
                    )}

                    {!jaAceitouTermos && (
                      <LegalAcceptance
                        checked={aceitouTermos}
                        onChange={setAceitouTermos}
                        light
                        className="pt-1"
                      />
                    )}

                    {erro && (
                      <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                        {erro}
                      </p>
                    )}
                  </div>
                )}

                {/* TELA FINAL (STEP 6): SUA LOJA ESTÁ PRONTA + CONVITE AO CADASTRAR POR FOTO */}
                {fase === 'pronta' && resumoCriado && (
                  <div className="space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700">
                        <CheckCircle2 size={22} />
                      </div>
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                          Configuração concluída
                        </p>
                        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1D1D1F]">
                          Sua loja está pronta!
                        </h1>
                        <p className="text-xs text-[#6E6E73] mt-0.5">
                          <strong>{resumoCriado.lojaNome}</strong> • {resumoCriado.nichoLabel}
                        </p>
                      </div>
                    </div>

                    {/* Resumo compacto de setores e marcas */}
                    <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-3.5 space-y-3">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73] mb-1.5">
                          {resumoCriado.setoresCriados} setores preparados
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {resumoCriado.setores.slice(0, 5).map((setorNome) => (
                            <span
                              key={setorNome}
                              className="rounded-lg bg-white border border-black/[0.06] px-2 py-0.5 text-[11px] font-medium text-[#1D1D1F]"
                            >
                              {setorNome}
                            </span>
                          ))}
                          {resumoCriado.setores.length > 5 && (
                            <span className="rounded-lg bg-black/[0.05] px-2 py-0.5 text-[11px] font-semibold text-[#6E6E73]">
                              +{resumoCriado.setores.length - 5} setores
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="border-t border-black/[0.06] pt-2.5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73] mb-1.5">
                          {resumoCriado.marcasCriadas} marcas vinculadas
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {resumoCriado.marcas.slice(0, 5).map((marcaItem) => (
                            <span
                              key={marcaItem.nome}
                              className="rounded-lg bg-white border border-black/[0.06] px-2 py-0.5 text-[11px] font-medium text-[#1D1D1F]"
                            >
                              {marcaItem.nome}
                            </span>
                          ))}
                          {resumoCriado.marcas.length > 5 && (
                            <span className="rounded-lg bg-black/[0.05] px-2 py-0.5 text-[11px] font-semibold text-[#6E6E73]">
                              +{resumoCriado.marcas.length - 5} marcas
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Convite prático para testar o Cadastrar por Foto com o Bento */}
                    <div className="rounded-2xl border border-[#F4D03F] bg-[#FFF8D6] p-4 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <BentoAvatar size="md" />
                        <div>
                          <p className="text-xs font-bold text-[#17140A]">
                            Cadastre seu primeiro produto em segundos
                          </p>
                          <p className="text-xs text-[#6E6E73] mt-0.5 leading-relaxed">
                            Pegue qualquer item com embalagem que esteja por perto e tire uma foto. O Bento lê o rótulo e preenche os dados para você conferir.
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => navigate('/registro-ia?aba=foto&origem=onboarding', { replace: true })}
                        className="w-full rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] text-[#17140A] border border-[#E6B800] py-3.5 px-4 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-2xs"
                      >
                        <Camera size={16} />
                        Pede para o Bento cadastrar o 1º produto
                        <ArrowRight size={15} />
                      </button>

                      <button
                        type="button"
                        onClick={() => navigate(getDefaultHomeRoute(profileCriado || profile), { replace: true })}
                        className="w-full rounded-xl py-2 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] transition-colors"
                      >
                        Ir direto para a loja
                      </button>
                    </div>
                  </div>
                )}

                {/* Rodapé de navegação entre slides e perguntas (steps 0..5) */}
                {fase === 'stories' && (
                  <div className="mt-6 pt-4 border-t border-black/[0.06] flex items-center justify-between gap-3">
                    {step > 0 ? (
                      <button
                        type="button"
                        onClick={voltarPasso}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-4 py-2.5 text-xs font-semibold text-[#1D1D1F] hover:bg-[#F5F5F7] transition-colors"
                      >
                        <ArrowLeft size={14} /> Voltar
                      </button>
                    ) : (
                      <span className="text-[11px] font-medium text-[#86868B]">
                        Toque nas bordas ou deslize
                      </span>
                    )}

                    {step < 5 ? (
                      <button
                        type="button"
                        onClick={avancarPasso}
                        className="ml-auto inline-flex items-center gap-2 rounded-xl bg-[#1D1D1F] hover:bg-black px-5 py-2.5 text-xs font-bold text-white transition-colors"
                      >
                        <span>{step === 3 ? 'Configurar minha loja' : 'Continuar'}</span>
                        <ArrowRight size={14} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={montarLojaSobMedida}
                        className="ml-auto inline-flex items-center gap-2 rounded-xl bg-[#1D1D1F] hover:bg-black px-5 py-2.5 text-xs font-bold text-white transition-colors shadow-sm"
                      >
                        <Sparkles size={14} className="text-[#ffd60a]" />
                        <span>Montar minha loja sob medida</span>
                      </button>
                    )}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </section>
    </main>
  )
}
