import { createClient } from '@supabase/supabase-js'

export function extractBearerToken(req) {
  const authorization = req?.headers?.authorization || req?.headers?.Authorization
  if (typeof authorization !== 'string') return null
  const match = authorization.match(/^Bearer\s+(.+)$/i)
  if (!match) return null
  const token = match[1].trim()
  return token || null
}

export function getSupabaseServerConfig(env) {
  const safeEnv = env || globalThis.process?.env || {}
  return {
    supabaseUrl: String(safeEnv.VITE_SUPABASE_URL || safeEnv.SUPABASE_URL || '').trim(),
    supabaseAnonKey: String(safeEnv.VITE_SUPABASE_ANON_KEY || safeEnv.SUPABASE_ANON_KEY || '').trim(),
    supabaseServiceKey: String(safeEnv.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  }
}

export async function authenticateSupabaseRequest(req, { env, routeName = 'api' } = {}) {
  const token = extractBearerToken(req)
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Autenticação obrigatória.',
      code: 'MISSING_TOKEN',
    }
  }

  if (token.split('.').length !== 3) {
    return {
      ok: false,
      status: 401,
      error: 'Sessão inválida ou expirada.',
      code: 'MALFORMED_TOKEN',
    }
  }

  const { supabaseUrl, supabaseAnonKey, supabaseServiceKey } = getSupabaseServerConfig(env)
  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      status: 500,
      error: 'Configuração do Supabase incompleta no servidor.',
      code: 'SERVER_CONFIG_ERROR',
    }
  }

  const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const supabaseAdmin = supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    : null

  const { data: authData, error: authError } = await supabaseUser.auth.getUser(token)

  if (!authError && authData?.user) {
    return {
      ok: true,
      token,
      user: authData.user,
      supabaseUser,
      supabaseAdmin,
      supabaseUrl,
      supabaseAnonKey,
      supabaseServiceKey,
    }
  }

  console.warn('[auth] Falha ao validar sessão Supabase:', {
    route: routeName,
    status: authError?.status || null,
    code: authError?.code || null,
    message: authError?.message || null,
  })

  if (supabaseAdmin && /invalid api key|apikey/i.test(String(authError?.message || ''))) {
    const adminCheck = await supabaseAdmin.auth.getUser(token)
    if (!adminCheck.error && adminCheck.data?.user) {
      console.warn('[auth] VITE_SUPABASE_ANON_KEY divergiu no servidor; sessão validada via service role.', {
        route: routeName,
      })
      return {
        ok: true,
        token,
        user: adminCheck.data.user,
        supabaseUser,
        supabaseAdmin,
        supabaseUrl,
        supabaseAnonKey,
        supabaseServiceKey,
      }
    }
  }

  return {
    ok: false,
    status: 401,
    error: 'Sessão inválida ou expirada.',
    code: authError?.code || 'INVALID_SESSION',
  }
}
