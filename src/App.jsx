import { useEffect, useRef } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import OneSignal from 'react-onesignal'

import { AuthProvider } from './context/AuthProvider'
import { useAuth } from './context/useAuth'
import { supabase } from './services/supabase'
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
import InstalacaoBanner from './components/InstalacaoBanner'
import AppUpdateBanner from './components/AppUpdateBanner'

function AppRoutes() {
  const { user, profile, isLoading } = useAuth()
  const oneSignalInit = useRef(null)

  useEffect(() => {
    if (isLoading) return
    if (!user || !profile?.ativo) {
      if (!user && oneSignalInit.current) {
        void Promise.resolve(oneSignalInit.current)
          .then(() => OneSignal.logout())
          .catch((error) => console.error('Erro ao sair do OneSignal:', error))
      }
      return
    }

    const appId = import.meta.env.VITE_ONESIGNAL_APP_ID
    if (!appId) {
      console.warn('OneSignal App ID não encontrado no .env.')
      return
    }

    let active = true
    const iniciarOneSignal = async () => {
      try {
        if (!oneSignalInit.current) {
          oneSignalInit.current = OneSignal.init({
            appId: String(appId).trim(),
            allowLocalhostAsSecureOrigin: true,
            notifyButton: { enable: true },
          })
        }
        await oneSignalInit.current
        await OneSignal.login(user.id)
        await OneSignal.Slidedown.promptPush()

        const subscriptionId = OneSignal.User.PushSubscription.id
        if (!active || !subscriptionId) return

        const { error } = await supabase.from('onesignal_dispositivos').upsert({
          loja_id: profile.loja_id,
          usuario_id: user.id,
          external_id: user.id,
          subscription_id: subscriptionId,
          ativo: true,
        }, { onConflict: 'subscription_id' })
        if (error) throw error
      } catch (error) {
        oneSignalInit.current = null
        console.error('Erro ao iniciar OneSignal:', error)
      }
    }

    iniciarOneSignal()

    return () => { active = false }
  }, [isLoading, profile, user])

  return (
    <>
      <AppUpdateBanner />
      {profile && <InstalacaoBanner />}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/acesso" element={<AcessoFuncionario />} />
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/politicas" element={<Politicas />} />

        <Route element={<RequireAuth />}>
          <Route path="/boas-vindas" element={<BoasVindas />} />
          <Route element={<RequireLegalAcceptance />}>
            <Route element={<RequireRole role="dono" />}>
              <Route element={<Layout />}>
                <Route path="/planos" element={<Planos />} />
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
              </Route>
              <Route element={<RequirePermission module="pdv" />}>
                <Route path="/pdv" element={<Pdv />} />
              </Route>
              <Route element={<RequirePermission module="fiado" />}>
                <Route path="/fiado" element={<Fiado />} />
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
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}
