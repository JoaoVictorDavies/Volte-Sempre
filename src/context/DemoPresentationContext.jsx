import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './useAuth'
import { DemoPresentationContext } from './useDemoPresentation'
import { authorizedFetch } from '../services/apiAuth'
import { DEMO_SEGMENTS, DEMO_STAGES, getDemoSegmentById } from '../constants/demoMode'

const PRESENTATION_STORAGE_KEY = 'volte_demo_apresentacao_v1'
const SESSION_RESET_STORAGE_KEY = 'volte_demo_login_reset_key_v1'

function loadSavedState() {
  if (typeof window === 'undefined') {
    return {
      presentationActive: false,
      currentStage: 1,
      stage1SubStep: 1,
      freeExplore: false,
      selectedSegmentId: DEMO_SEGMENTS[0].id,
      minimized: false,
    }
  }
  try {
    const raw = window.sessionStorage.getItem(PRESENTATION_STORAGE_KEY)
    if (!raw) throw new Error('empty')
    const parsed = JSON.parse(raw)
    return {
      presentationActive: Boolean(parsed.presentationActive),
      currentStage: Math.min(4, Math.max(1, Number(parsed.currentStage || 1))),
      stage1SubStep: Number(parsed.stage1SubStep) === 2 ? 2 : 1,
      freeExplore: Boolean(parsed.freeExplore),
      selectedSegmentId: getDemoSegmentById(parsed.selectedSegmentId).id,
      minimized: Boolean(parsed.minimized),
    }
  } catch {
    return {
      presentationActive: false,
      currentStage: 1,
      stage1SubStep: 1,
      freeExplore: false,
      selectedSegmentId: DEMO_SEGMENTS[0].id,
      minimized: false,
    }
  }
}

function saveState(state) {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(PRESENTATION_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // ignore storage errors
  }
}

export function DemoPresentationProvider({ children }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, session, isRepDemoAccount, retryProfile, signOut } = useAuth()

  const [state, setState] = useState(() => loadSavedState())
  const [bootstrappingDemo, setBootstrappingDemo] = useState(false)
  const [resettingDemo, setResettingDemo] = useState(false)
  const [demoError, setDemoError] = useState('')
  const [lastResetMessage, setLastResetMessage] = useState('')
  const bootstrapInFlight = useRef(false)

  const updateState = useCallback((updater) => {
    setState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater }
      saveState(next)
      return next
    })
  }, [])

  const callDemoSandbox = useCallback(async ({ segmentId, forceReset = true }) => {
    const response = await authorizedFetch('/api/demo-sandbox', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'bootstrap_or_reset',
        segment_id: segmentId,
        force_reset: forceReset,
      }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new Error(data?.error || 'Não foi possível preparar o ambiente demonstrativo.')
    }

    if (data.sessao_aberta) {
      localStorage.setItem('volte_sessao_caixa', JSON.stringify(data.sessao_aberta))
    } else {
      localStorage.removeItem('volte_sessao_caixa')
    }
    await retryProfile()
    return data
  }, [retryProfile])

  // Auto-reset limpo uma vez por novo login da conta @usevolte.com.br
  const ensureDemoResetForLogin = useCallback(async (segmentOverride) => {
    if (!isRepDemoAccount || !user?.id || bootstrapInFlight.current) return null
    const sessionKey = `${user.id}:${session?.refresh_token || session?.access_token?.slice(-18) || 'sess'}`
    const alreadyReset = window.sessionStorage.getItem(SESSION_RESET_STORAGE_KEY)
    if (alreadyReset === sessionKey) return null

    bootstrapInFlight.current = true
    setBootstrappingDemo(true)
    setDemoError('')
    try {
      const segmentId = getDemoSegmentById(segmentOverride || state.selectedSegmentId).id
      const result = await callDemoSandbox({ segmentId, forceReset: true })
      window.sessionStorage.setItem(SESSION_RESET_STORAGE_KEY, sessionKey)
      updateState({ selectedSegmentId: segmentId })
      return result
    } catch (error) {
      setDemoError(error?.message || 'Não foi possível inicializar a demonstração.')
      return null
    } finally {
      bootstrapInFlight.current = false
      setBootstrappingDemo(false)
    }
  }, [callDemoSandbox, isRepDemoAccount, session?.access_token, session?.refresh_token, state.selectedSegmentId, updateState, user?.id])

  useEffect(() => {
    if (!isRepDemoAccount || !user) {
      window.sessionStorage.removeItem(PRESENTATION_STORAGE_KEY)
      window.sessionStorage.removeItem(SESSION_RESET_STORAGE_KEY)
    }
  }, [isRepDemoAccount, user])

  const startPresentation = useCallback(async (segmentId) => {
    const seg = getDemoSegmentById(segmentId || state.selectedSegmentId)
    setResettingDemo(true)
    setDemoError('')
    setLastResetMessage('')
    try {
      await callDemoSandbox({ segmentId: seg.id, forceReset: true })
      const sessionKey = `${user?.id}:${session?.refresh_token || session?.access_token?.slice(-18) || 'sess'}`
      if (user?.id) {
        window.sessionStorage.setItem(SESSION_RESET_STORAGE_KEY, sessionKey)
      }
      updateState({
        presentationActive: true,
        currentStage: 1,
        stage1SubStep: 1,
        freeExplore: false,
        selectedSegmentId: seg.id,
        minimized: false,
      })
      navigate('/estoque')
    } catch (error) {
      setDemoError(error?.message || 'Erro ao iniciar apresentação.')
    } finally {
      setResettingDemo(false)
    }
  }, [callDemoSandbox, navigate, session?.access_token, session?.refresh_token, state.selectedSegmentId, updateState, user?.id])

  const resetDemo = useCallback(async (segmentOverride) => {
    const seg = getDemoSegmentById(segmentOverride || state.selectedSegmentId)
    setResettingDemo(true)
    setDemoError('')
    setLastResetMessage('')
    try {
      await callDemoSandbox({ segmentId: seg.id, forceReset: true })
      updateState({ selectedSegmentId: seg.id })
      setLastResetMessage(`Ambiente "${seg.lojaNome}" restaurado com dados limpos.`)
      return true
    } catch (error) {
      setDemoError(error?.message || 'Não foi possível reiniciar a demonstração.')
      return false
    } finally {
      setResettingDemo(false)
    }
  }, [callDemoSandbox, state.selectedSegmentId, updateState])

  const goToStage = useCallback((stageStep, explicitRoute = null, stage1SubStepOverride = null) => {
    const stage = DEMO_STAGES.find((s) => s.step === stageStep) || DEMO_STAGES[0]
    if (stage.step === 1) {
      const nextSubStep = stage1SubStepOverride === 2 ? 2 : 1
      const fixedRoute = nextSubStep === 2 ? '/validades' : '/estoque'
      updateState({
        presentationActive: true,
        currentStage: 1,
        stage1SubStep: nextSubStep,
        freeExplore: false,
      })
      navigate(fixedRoute)
      return
    }
    updateState({
      presentationActive: true,
      currentStage: stage.step,
      stage1SubStep: 1,
      freeExplore: false,
    })
    navigate(explicitRoute || stage.route)
  }, [navigate, updateState])

  const advancePresentationStep = useCallback(() => {
    if (state.currentStage === 1) {
      if (state.stage1SubStep === 1) {
        goToStage(1, null, 2)
        return
      }
      goToStage(2)
      return
    }
    if (state.currentStage < 4) {
      goToStage(state.currentStage + 1)
    }
  }, [goToStage, state.currentStage, state.stage1SubStep])

  const previousPresentationStep = useCallback(() => {
    if (state.currentStage === 1) {
      if (state.stage1SubStep === 2) {
        goToStage(1, null, 1)
      }
      return
    }
    if (state.currentStage === 2) {
      goToStage(1, null, 2)
      return
    }
    goToStage(Math.max(1, state.currentStage - 1))
  }, [goToStage, state.currentStage, state.stage1SubStep])

  // Ordem fixa no Passo 1: trava a navegação apenas em /estoque (1A) e /validades (1B)
  useEffect(() => {
    if (!isRepDemoAccount || !state.presentationActive || state.freeExplore) return
    if (state.currentStage !== 1) return
    if (location.pathname === '/apresentacao') return
    const allowedRoute = state.stage1SubStep === 2 ? '/validades' : '/estoque'
    if (location.pathname !== allowedRoute) {
      navigate(allowedRoute, { replace: true })
    }
  }, [
    isRepDemoAccount,
    location.pathname,
    navigate,
    state.currentStage,
    state.freeExplore,
    state.presentationActive,
    state.stage1SubStep,
  ])

  const enableFreeExplore = useCallback((targetRoute = '/admin-home') => {
    updateState({
      presentationActive: true,
      freeExplore: true,
    })
    navigate(targetRoute)
  }, [navigate, updateState])

  const setSelectedSegmentId = useCallback((segmentId) => {
    updateState({ selectedSegmentId: getDemoSegmentById(segmentId).id })
  }, [updateState])

  const setMinimized = useCallback((minimized) => {
    updateState({ minimized: Boolean(minimized) })
  }, [updateState])

  const exitToCreateMerchantAccount = useCallback(async () => {
    window.sessionStorage.removeItem(PRESENTATION_STORAGE_KEY)
    window.sessionStorage.removeItem(SESSION_RESET_STORAGE_KEY)
    localStorage.removeItem('volte_sessao_caixa')
    setState({
      presentationActive: false,
      currentStage: 1,
      stage1SubStep: 1,
      freeExplore: false,
      selectedSegmentId: DEMO_SEGMENTS[0].id,
      minimized: false,
    })
    try {
      await signOut()
    } catch (error) {
      console.warn('Erro ao encerrar sessão de demonstração:', error)
    }
    navigate('/login?modo=nova-loja', { replace: true })
  }, [navigate, signOut])

  return (
    <DemoPresentationContext.Provider
      value={{
        isRepDemoAccount,
        presentationActive: isRepDemoAccount && state.presentationActive,
        currentStage: state.currentStage,
        stage1SubStep: state.stage1SubStep,
        freeExplore: state.freeExplore,
        selectedSegmentId: state.selectedSegmentId,
        selectedSegment: getDemoSegmentById(state.selectedSegmentId),
        minimized: state.minimized,
        bootstrappingDemo,
        resettingDemo,
        demoError,
        lastResetMessage,
        clearDemoFeedback: () => {
          setDemoError('')
          setLastResetMessage('')
        },
        ensureDemoResetForLogin,
        startPresentation,
        resetDemo,
        goToStage,
        advancePresentationStep,
        previousPresentationStep,
        enableFreeExplore,
        setSelectedSegmentId,
        setMinimized,
        exitToCreateMerchantAccount,
      }}
    >
      {children}
    </DemoPresentationContext.Provider>
  )
}
