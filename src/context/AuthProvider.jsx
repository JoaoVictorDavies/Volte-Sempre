import { useCallback, useEffect, useRef, useState } from 'react'
import { AuthContext } from './AuthContext'
import { supabase } from '../services/supabase'

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [subscriptionStatus, setSubscriptionStatus] = useState(null)
  const [isSubscriptionLoading, setIsSubscriptionLoading] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [profileError, setProfileError] = useState(null)
  const profileRequestId = useRef(0)
  const authRequestId = useRef(0)

  const refreshSubscriptionStatus = useCallback(async (activeProfile) => {
    const target = activeProfile || profile
    if (!target?.ativo) {
      setSubscriptionStatus(null)
      return null
    }
    setIsSubscriptionLoading(true)
    try {
      const { data, error } = await supabase.rpc('obter_status_assinatura_loja')
      if (error) {
        if (error.code === '42883') {
          setSubscriptionStatus(null)
          return null
        }
        throw error
      }
      setSubscriptionStatus(data || null)
      return data || null
    } catch (error) {
      console.warn('Não foi possível consultar o status do plano:', error)
      return null
    } finally {
      setIsSubscriptionLoading(false)
    }
  }, [profile])

  const loadProfile = useCallback(async (user) => {
    const requestId = ++profileRequestId.current

    if (!user) {
      setProfile(null)
      setSubscriptionStatus(null)
      setProfileError(null)
      return null
    }

    setProfileError(null)
    let result = await supabase
      .from('usuarios')
      .select('id, loja_id, nome, email, role, ativo, permissoes')
      .eq('id', user.id)
      .maybeSingle()

    // Fallback seguro caso a migration de permissões ainda não tenha sido aplicada
    if (result.error && result.error.code === '42703') {
      result = await supabase
        .from('usuarios')
        .select('id, loja_id, nome, email, role, ativo')
        .eq('id', user.id)
        .maybeSingle()
    }

    if (requestId !== profileRequestId.current) return null

    if (result.error) {
      setProfile(null)
      setSubscriptionStatus(null)
      setProfileError(result.error)
      throw result.error
    }

    const loadedProfile = result.data || null
    setProfile(loadedProfile)
    if (loadedProfile?.ativo) {
      void refreshSubscriptionStatus(loadedProfile)
    } else {
      setSubscriptionStatus(null)
    }
    return loadedProfile
  }, [refreshSubscriptionStatus])

  useEffect(() => {
    let active = true

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active || event === 'INITIAL_SESSION') return
      const requestId = ++authRequestId.current
      setSession(nextSession)
      if (!nextSession) {
        profileRequestId.current += 1
        setProfile(null)
        setSubscriptionStatus(null)
        setProfileError(null)
        setIsLoading(false)
      } else {
        setIsLoading(true)
        setProfile(null)
        Promise.resolve()
          .then(() => loadProfile(nextSession.user))
          .catch((error) => {
            if (active) setProfileError(error)
          })
          .finally(() => {
            if (active && authRequestId.current === requestId) setIsLoading(false)
          })
      }
    })

    supabase.auth.getSession().then(async ({ data, error }) => {
      if (!active) return
      if (error) {
        setProfileError(error)
        setIsLoading(false)
        return
      }

      const requestId = ++authRequestId.current
      setSession(data.session)
      setIsLoading(true)
      await loadProfile(data.session?.user ?? null)
      if (active && authRequestId.current === requestId) setIsLoading(false)
    }).catch((error) => {
      if (!active) return
      setProfileError(error)
      setIsLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [loadProfile])

  const signInWithGoogle = useCallback(async () => {
    const currentUrl = new URL(window.location.href)
    const invitation = currentUrl.searchParams.get('convite')
      || window.sessionStorage.getItem('volte_convite_pendente')
    if (invitation) {
      window.sessionStorage.setItem('volte_convite_pendente', invitation)
    }

    const callbackUrl = new URL('/auth/callback', window.location.origin)
    if (invitation) callbackUrl.searchParams.set('convite', invitation)

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callbackUrl.toString() },
    })
    if (error) throw error
  }, [])

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
  }, [])

  const retryProfile = useCallback(() => {
    setIsLoading(true)
    return loadProfile(session?.user ?? null)
      .catch((error) => {
        setProfileError(error)
        return null
      })
      .finally(() => setIsLoading(false))
  }, [loadProfile, session])

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        subscriptionStatus,
        isSubscriptionLoading,
        refreshSubscriptionStatus,
        isLoading,
        profileError,
        retryProfile,
        signInWithGoogle,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
