import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { supabase } from '../services/supabase'
import { LEGAL_VERSION } from '../constants/legal'

function getLegalCacheKey(userId) {
  return `volte_legal_ok_${userId}_${LEGAL_VERSION}`
}

function readLegalAcceptedCache(userId) {
  if (!userId) return false
  try {
    return window.sessionStorage.getItem(getLegalCacheKey(userId)) === '1'
  } catch {
    return false
  }
}

function writeLegalAcceptedCache(userId, value) {
  if (!userId) return
  try {
    if (value) {
      window.sessionStorage.setItem(getLegalCacheKey(userId), '1')
    } else {
      window.sessionStorage.removeItem(getLegalCacheKey(userId))
    }
  } catch {
    // ignore storage restriction
  }
}

function withTimeout(promise, ms, message) {
  let timerId = null
  const timeoutPromise = new Promise((_, reject) => {
    timerId = window.setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId !== null) window.clearTimeout(timerId)
  })
}

export default function RequireLegalAcceptance() {
  const { user } = useAuth()
  const userId = user?.id || null

  const [accepted, setAccepted] = useState(() => (userId ? (readLegalAcceptedCache(userId) ? true : null) : null))
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const verifiedUserRef = useRef(readLegalAcceptedCache(userId) ? userId : null)

  const checkAcceptance = useCallback(async () => {
    if (!userId) return

    const alreadyVerified = verifiedUserRef.current === userId || readLegalAcceptedCache(userId)
    if (!alreadyVerified) {
      setAccepted(null)
    }
    setError(null)

    try {
      const { data, error: queryError } = await withTimeout(
        supabase
          .from('aceites_legais')
          .select('termos_versao, privacidade_versao')
          .eq('usuario_id', userId)
          .order('aceito_em', { ascending: false })
          .limit(1)
          .maybeSingle(),
        6000,
        'Tempo limite excedido ao verificar informações legais.',
      )

      if (queryError) {
        if (alreadyVerified) {
          verifiedUserRef.current = userId
          setAccepted(true)
          return
        }
        setError(queryError)
        return
      }

      const isOk = Boolean(
        data?.termos_versao === LEGAL_VERSION
        && data?.privacidade_versao === LEGAL_VERSION,
      )
      writeLegalAcceptedCache(userId, isOk)
      verifiedUserRef.current = isOk ? userId : null
      setAccepted(isOk)
    } catch (err) {
      if (alreadyVerified) {
        verifiedUserRef.current = userId
        setAccepted(true)
        return
      }
      setError(err instanceof Error ? err : new Error('Não foi possível verificar as informações legais.'))
    }
  }, [userId])

  useEffect(() => {
    void Promise.resolve().then(checkAcceptance)
  }, [attempt, checkAcceptance])

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#11100e] px-5 text-[#f8f6ef]">
        <section className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[.04] p-8 text-center">
          <h1 className="text-xl font-semibold">Não foi possível verificar seu aceite</h1>
          <p className="mt-3 text-sm leading-6 text-white/60">{error.message}</p>
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="mt-6 rounded-full bg-[#ffd60a] px-5 py-3 text-sm font-semibold text-[#17140a]"
          >
            Tentar novamente
          </button>
        </section>
      </main>
    )
  }

  if (accepted === null) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#11100e] text-[#f8f6ef]">
        <p role="status" className="text-sm text-white/60">Verificando informações legais...</p>
      </main>
    )
  }

  if (!accepted) return <Navigate to="/boas-vindas" replace />
  return <Outlet />
}
