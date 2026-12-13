import { useCallback, useEffect, useRef, useState } from 'react'
import { AuthContext } from './AuthContext'
import { supabase } from '../services/supabase'
import { isVolteRepEmail } from '../constants/demoMode'

function isMissingColumnError(error, columnName) {
  if (!error) return false
  const msg = String(error.message || '').toLowerCase()
  return error.code === '42703'
    || error.code === 'PGRST204'
    || msg.includes(columnName.toLowerCase())
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [subscriptionStatus, setSubscriptionStatus] = useState(null)
  const [isSubscriptionLoading, setIsSubscriptionLoading] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [profileError, setProfileError] = useState(null)
  const profileRequestId = useRef(0)
  const authRequestId = useRef(0)
  const subscriptionRequestId = useRef(0)
  const profileRef = useRef(null)

  const refreshSubscriptionStatus = useCallback(async (activeProfile) => {
    const requestId = ++subscriptionRequestId.current
    const target = activeProfile !== undefined ? activeProfile : profileRef.current
    if (!target?.ativo) {
      setSubscriptionStatus(null)
      setIsSubscriptionLoading(false)
      return null
    }
    setIsSubscriptionLoading(true)
    try {
      const { data, error } = await supabase.rpc('obter_status_assinatura_loja')
      if (requestId !== subscriptionRequestId.current) return null
      if (error) {
        console.warn('Status de assinatura indisponível (fallback liberado):', error.message || error.code)
        setSubscriptionStatus(null)
        return null
      }
      setSubscriptionStatus(data && typeof data === 'object' ? data : null)
      return data || null
    } catch (error) {
      console.warn('Não foi possível consultar o status do plano:', error)
      if (requestId === subscriptionRequestId.current) {
        setSubscriptionStatus(null)
      }
      return null
    } finally {
      if (requestId === subscriptionRequestId.current) {
        setIsSubscriptionLoading(false)
      }
    }
  }, [])

  const loadProfile = useCallback(async (user) => {
    const requestId = ++profileRequestId.current

    if (!user) {
      profileRef.current = null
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
    if (result.error && isMissingColumnError(result.error, 'permissoes')) {
      result = await supabase
        .from('usuarios')
        .select('id, loja_id, nome, email, role, ativo')
        .eq('id', user.id)
        .maybeSingle()
    }

    if (requestId !== profileRequestId.current) return null

    if (result.error) {
      profileRef.current = null
      setProfile(null)
      setSubscriptionStatus(null)
      setProfileError(result.error)
      throw result.error
    }

    const loadedProfile = result.data || null
    profileRef.current = loadedProfile
    setProfile(loadedProfile)
    if (loadedProfile?.ativo) {
      void refreshSubscriptionStatus(loadedProfile)
    } else {
      subscriptionRequestId.current += 1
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
      setSession(nextSession)

      if (!nextSession) {
        authRequestId.current += 1
        profileRequestId.current += 1
        subscriptionRequestId.current += 1
        profileRef.current = null
        setProfile(null)
        setSubscriptionStatus(null)
        setProfileError(null)
        setIsLoading(false)
        return
      }

      if (event === 'TOKEN_REFRESHED' && profileRef.current?.id === nextSession.user.id) {
        return
      }

      const requestId = ++authRequestId.current
      setIsLoading(true)
      Promise.resolve()
        .then(() => loadProfile(nextSession.user))
        .catch((error) => {
          if (active && authRequestId.current === requestId) setProfileError(error)
        })
        .finally(() => {
          if (active && authRequestId.current === requestId) setIsLoading(false)
        })
    })

    const initialRequestId = ++authRequestId.current
    supabase.auth.getSession()
      .then(async ({ data, error }) => {
        if (!active || authRequestId.current !== initialRequestId) return
        if (error) {
          setProfileError(error)
          return
        }

        let activeSession = data.session || null
        if (activeSession?.access_token) {
          const { error: userCheckError } = await supabase.auth.getUser()
          if (!active || authRequestId.current !== initialRequestId) return

          if (userCheckError) {
            const msg = String(userCheckError.message || '').toLowerCase()
            const isDeadSession =
              userCheckError.status === 401
              || userCheckError.status === 403
              || userCheckError.name === 'AuthSessionMissingError'
              || /session_not_found|jwt|expired|invalid/i.test(msg)

            if (isDeadSession) {
              const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession()
              if (!active || authRequestId.current !== initialRequestId) return
              if (!refreshError && refreshed?.session?.access_token) {
                activeSession = refreshed.session
              } else {
                await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
                activeSession = null
              }
            }
          }
        }

        setSession(activeSession)
        await loadProfile(activeSession?.user ?? null)
      })
      .catch((error) => {
        if (active && authRequestId.current === initialRequestId) {
          setProfileError(error)
        }
      })
      .finally(() => {
        if (active && authRequestId.current === initialRequestId) {
          setIsLoading(false)
        }
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [loadProfile])

  const signInWithGoogle = useCallback(async ({ forceAccountSelect = false } = {}) => {
    const currentUrl = new URL(window.location.href)
    const invitation = currentUrl.searchParams.get('convite')
      || window.sessionStorage.getItem('volte_convite_pendente')
    if (invitation && !forceAccountSelect) {
      window.sessionStorage.setItem('volte_convite_pendente', invitation)
    }

    const callbackUrl = new URL('/auth/callback', window.location.origin)
    if (invitation && !forceAccountSelect) callbackUrl.searchParams.set('convite', invitation)

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: callbackUrl.toString(),
        ...(forceAccountSelect ? { queryParams: { prompt: 'select_account' } } : {}),
      },
    })
    if (error) throw error
  }, [])

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
  }, [])

  const linkGoogleAccount = useCallback(async () => {
    const callbackUrl = new URL('/auth/callback', window.location.origin)
    callbackUrl.searchParams.set('vincular_google', '1')

    const { error } = await supabase.auth.linkIdentity({
      provider: 'google',
      options: { redirectTo: callbackUrl.toString() },
    })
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

  const currentUser = session?.user ?? null
  const isRepDemoAccount = isVolteRepEmail(currentUser?.email || profile?.email)
  const hasGoogleLinked = Boolean(
    currentUser?.identities?.some((item) => item?.provider === 'google')
    || currentUser?.app_metadata?.provider === 'google'
    || (Array.isArray(currentUser?.app_metadata?.providers)
      && currentUser.app_metadata.providers.includes('google')),
  )

  return (
    <AuthContext.Provider
      value={{
        session,
        user: currentUser,
        profile,
        isRepDemoAccount,
        hasGoogleLinked,
        subscriptionStatus,
        isSubscriptionLoading,
        refreshSubscriptionStatus,
        isLoading,
        profileError,
        retryProfile,
        signInWithGoogle,
        linkGoogleAccount,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
