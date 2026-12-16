import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { AuthProvider } from './context/AuthProvider'
import { useAuth } from './context/useAuth'
import { BentoJobsProvider } from './context/BentoJobsContext'
import { DemoPresentationProvider } from './context/DemoPresentationContext'
import DemoPresenterBar from './components/DemoPresenterBar'
import DemoMerchantSignupModal from './components/DemoMerchantSignupModal'
import ApresentacaoPreparo from './pages/ApresentacaoPreparo'
import ApresentacaoPlanos from './pages/ApresentacaoPlanos'
import { desconectarOneSignal, registrarOuvinteDePushEmSegundoPlano, syncOneSignalForUser } from './services/onesignal'
import { unlockNotificationAudio } from './utils/notificationFeedback'
import NotificationToastHost from './components/NotificationToastHost'
import ImportQueueIndicator from './components/ImportQueueIndicator'
import Layout from './components/Layout'
import RequireAuth from './components/RequireAuth'
import RequireLegalAcceptance from './components/RequireLegalAcceptance'
import RequireRole from './components/RequireRole'
import RequirePermission from './components/RequirePermission'
import RequireSubscriptionAccess from './components/RequireSubscriptionAccess'
import AuthCallback from './pages/AuthCallback'
import AcessoFuncionario from './pages/AcessoFuncionario'
import BoasVindas from './pages/BoasVindas'
import Inicio from './pages/Inicio'
import Home from './pages/Home'
import Login from './pages/Login'
import Onboarding from './pages/Onboarding'
import Politicas from './pages/Politicas'
import AdminHome from './pages/AdminHome'
import CadastroProduto from './pages/CadastroProduto'
import RegistroIA from './pages/RegistroIA'
import OrganizacaoCatalogo from './pages/OrganizacaoCatalogo'
import Estoque from './pages/Estoque'
import Validades from './pages/Validades'
import Financeiro from './pages/Financeiro'
import TesteImpressora from './pages/TesteImpressora'
import Equipe from './pages/Equipe'
import CaixaHome from './pages/CaixaHome'
import Pdv from './pages/Pdv'
import Fiado from './pages/Fiado'
import Planos from './pages/Planos'
import GerenciarSite from './pages/GerenciarSite'
import LojaPublica from './pages/LojaPublica'
import CobrancaLink from './pages/CobrancaLink'
import PagarLink from './pages/PagarLink'
import InstalacaoBanner from './components/InstalacaoBanner'
import AppUpdateBanner from './components/AppUpdateBanner'

function AppRoutes() {
  const { user, profile, isLoading } = useAuth()

  useEffect(() => {
    unlockNotificationAudio()
    return registrarOuvinteDePushEmSegundoPlano()
  }, [])

  useEffect(() => {
    if (isLoading) return undefined
    if (!user || !profile?.ativo) {
      if (!user) {
        void desconectarOneSignal()
      }
      return undefined
    }

    let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      try {
        await syncOneSignalForUser({ user, profile })
      } catch (error) {
        console.error('Erro ao sincronizar notificações OneSignal:', error)
      }
    })

    return () => {
      active = false
    }
  }, [isLoading, profile, user])

  return (
    <>
      <NotificationToastHost />
      <ImportQueueIndicator />
      <AppUpdateBanner />
      <DemoPresenterBar />
      <DemoMerchantSignupModal />
      {profile && <InstalacaoBanner />}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/acesso" element={<AcessoFuncionario />} />
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/politicas" element={<Politicas />} />
        <Route path="/loja/:slug" element={<LojaPublica />} />
        <Route path="/pagar/:token" element={<PagarLink />} />

        <Route element={<RequireAuth allowRepDemoBootstrap />}>
          <Route path="/apresentacao" element={<ApresentacaoPreparo />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route path="/boas-vindas" element={<BoasVindas />} />
          <Route element={<RequireLegalAcceptance />}>
            <Route element={<RequireRole role="dono" />}>
              <Route element={<Layout />}>
                <Route path="/planos" element={<Planos />} />
                <Route path="/apresentacao/planos" element={<ApresentacaoPlanos />} />
              </Route>
            </Route>
            <Route element={<RequireSubscriptionAccess />}>
              <Route element={<Layout />}>
                <Route path="/inicio" element={<Inicio />} />
                <Route path="/admin-home" element={<AdminHome />} />
                <Route element={<RequirePermission module="cadastro_produto" />}>
                  <Route path="/cadastro-produto" element={<CadastroProduto />} />
                </Route>
                <Route element={<RequirePermission module="agente_ia" />}>
                  <Route path="/registro-ia" element={<RegistroIA />} />
                </Route>
                <Route element={<RequirePermission module="organizacao_catalogo" />}>
                  <Route path="/organizacao-catalogo" element={<OrganizacaoCatalogo />} />
                </Route>
                <Route element={<RequirePermission module="estoque" />}>
                  <Route path="/estoque" element={<Estoque />} />
                </Route>
                <Route element={<RequirePermission module="validades" />}>
                  <Route path="/validades" element={<Validades />} />
                </Route>
                <Route element={<RequirePermission module="financeiro" />}>
                  <Route path="/financeiro" element={<Financeiro />} />
                </Route>
                <Route element={<RequirePermission module="pdv" />}>
                  <Route path="/teste-impressora" element={<TesteImpressora />} />
                  <Route path="/caixa" element={<CaixaHome />} />
                </Route>
                <Route element={<RequirePermission module="equipe" />}>
                  <Route path="/equipe" element={<Equipe />} />
                </Route>
                <Route path="/cobrar-link" element={<CobrancaLink />} />
              </Route>
              <Route element={<RequirePermission module="pdv" />}>
                <Route path="/pdv" element={<Pdv />} />
              </Route>
              <Route element={<RequirePermission module="fiado" />}>
                <Route path="/fiado" element={<Fiado />} />
              </Route>
              <Route element={<RequirePermission module="site_proprio" />}>
                <Route path="/meu-site" element={<GerenciarSite />} />
              </Route>
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <BentoJobsProvider>
          <DemoPresentationProvider>
            <AppRoutes />
          </DemoPresentationProvider>
        </BentoJobsProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
