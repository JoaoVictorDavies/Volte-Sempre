import { supabase } from './supabase'

const EXPIRY_BUFFER_SECONDS = 180

let refreshInFlightPromise = null

export function decodeJwtExp(token) {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
    const payload = JSON.parse(atob(padded))
    return typeof payload?.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : null
  } catch {
    return null
  }
}

async function runSerializedRefresh() {
  if (!refreshInFlightPromise) {
    refreshInFlightPromise = supabase.auth
      .refreshSession()
      .then(({ data, error }) => {
        if (error || !data?.session?.access_token) return null
        return data.session.access_token
      })
      .catch(() => null)
      .finally(() => {
        refreshInFlightPromise = null
      })
  }
  return refreshInFlightPromise
}

export async function getValidAccessToken({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (token) {
      const exp = decodeJwtExp(token)
      const nowSeconds = Math.floor(Date.now() / 1000)
      if (exp === null || exp - nowSeconds > EXPIRY_BUFFER_SECONDS) {
        return token
      }
    }
  }

  return runSerializedRefresh()
}

export async function authorizedFetch(url, options = {}) {
  const { clearSessionOnFatal401 = true, headers: customHeaders, ...fetchOptions } = options

  const token = await getValidAccessToken()
  if (!token) {
    const err = new Error('Sessão expirada. Faça login novamente.')
    err.code = 'SESSION_EXPIRED'
    throw err
  }

  const sendWithToken = (bearerToken) =>
    fetch(url, {
      ...fetchOptions,
      headers: {
        ...(customHeaders || {}),
        Authorization: `Bearer ${bearerToken}`,
      },
    })

  const response = await sendWithToken(token)
  if (response.status !== 401) {
    return response
  }

  const refreshedToken = await getValidAccessToken({ forceRefresh: true })
  if (refreshedToken) {
    const retryResponse = await sendWithToken(refreshedToken)
    if (retryResponse.status !== 401) {
      return retryResponse
    }
    if (clearSessionOnFatal401) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
    }
    return retryResponse
  }

  if (clearSessionOnFatal401) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  }
  return response
}
