import { useEffect, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { LEGAL_VERSION } from '../constants/legal'
import {
  hasAcceptedHomeTerms,
  saveHomeTermsAcceptance,
  usePwaInstall,
} from '../utils/pwaInstall'
import HomeTermsInstallFlow from '../components/HomeTermsInstallFlow'
import HomeMobile from '../components/home/HomeMobile'
import HomeDesktop from '../components/home/HomeDesktop'

const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)'

function subscribeDesktopViewport(callback) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const media = window.matchMedia(DESKTOP_MEDIA_QUERY)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

function getDesktopViewportSnapshot() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches
}

function getOAuthErrorMessage(errorCode) {
  return errorCode === 'bad_oauth_state'
    ? 'Não foi possível validar esta tentativa de login. Tente novamente; se persistir, confira as URLs de autenticação no Supabase e use o mesmo endereço da aplicação durante todo o login.'
    : 'Não foi possível concluir o login com Google. Tente novamente.'
}

export default function Home() {
  const navigate = useNavigate()
  const { user, profile, isLoading, profileError, isRepDemoAccount, signInWithGoogle } = useAuth()
  const pwa = usePwaInstall()
  const isDesktop = useSyncExternalStore(
    subscribeDesktopViewport,
    getDesktopViewportSnapshot,
    getDesktopViewportSnapshot,
  )

  const [erro, setErro] = useState(() => {
    const url = new URL(window.location.href)
    return url.searchParams.has('error')
      ? getOAuthErrorMessage(url.searchParams.get('error_code'))
      : ''
  })
  const [aceitouTermos, setAceitouTermos] = useState(() => hasAcceptedHomeTerms())
  const [showTermsModal, setShowTermsModal] = useState(() => !hasAcceptedHomeTerms())
  const [showInstallGuide, setShowInstallGuide] = useState(false)
  const [entrando, setEntrando] = useState(false)

  useEffect(() => {
    if (isLoading || !user || profileError) return
    if (isRepDemoAccount) {
      navigate('/apresentacao', { replace: true })
      return
    }
    if (!profile || !profile.ativo) {
      navigate('/onboarding', { replace: true })
      return
    }
    navigate('/boas-vindas', { replace: true })
  }, [isLoading, isRepDemoAccount, navigate, profile, profileError, user])

  useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('error')) return
    url.searchParams.delete('error')
    url.searchParams.delete('error_code')
    url.searchParams.delete('error_description')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  const scrollToAcesso = () => {
    document.getElementById('acesso')?.scrollIntoView({ behavior: 'smooth' })
  }

  const handleAcceptTerms = () => {
    saveHomeTermsAcceptance(LEGAL_VERSION)
    setAceitouTermos(true)
    setShowTermsModal(false)
    setErro('')

    if (!pwa.isStandalone) {
      void pwa.triggerNativeInstall().then((result) => {
        if (!result.triggered) {
          setShowInstallGuide(true)
        }
      })
    }
  }

  const handleInstalarClick = () => {
    if (pwa.isStandalone) return
    void pwa.triggerNativeInstall().then((result) => {
      if (!result.triggered) {
        setShowInstallGuide(true)
      }
    })
  }

  const entrarComGoogle = async () => {
    setErro('')
    if (!aceitouTermos) {
      setErro('Para continuar, leia e aceite os Termos de Uso e a Política de Privacidade.')
      return
    }

    setEntrando(true)
    window.sessionStorage.setItem('volte_aceite_legal_pendente', JSON.stringify({
      versao: LEGAL_VERSION,
      aceitoEm: new Date().toISOString(),
    }))
    try {
      await signInWithGoogle()
    } catch (error) {
      window.sessionStorage.removeItem('volte_aceite_legal_pendente')
      console.error('Erro ao iniciar login com Google:', error)
      setErro('Não foi possível iniciar o login. Tente novamente em instantes.')
      setEntrando(false)
    }
  }

  const ActiveView = isDesktop ? HomeDesktop : HomeMobile

  return (
    <>
      <HomeTermsInstallFlow
        showTermsModal={!user && showTermsModal}
        showInstallGuide={!user && !showTermsModal && showInstallGuide && !pwa.isStandalone}
        platform={pwa.platform}
        onAcceptTerms={handleAcceptTerms}
        onCloseInstallGuide={() => setShowInstallGuide(false)}
      />

      <ActiveView
        isStandalone={pwa.isStandalone}
        aceitouTermos={aceitouTermos}
        setAceitouTermos={setAceitouTermos}
        erro={erro}
        entrando={entrando}
        onEntrarComGoogle={entrarComGoogle}
        onInstalarClick={handleInstalarClick}
        onScrollToAcesso={scrollToAcesso}
      />
    </>
  )
}
