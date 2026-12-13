import { supabase } from './supabase'

export async function dispararNotificacao({
  modulo,
  titulo,
  mensagem,
  url,
  onlyOwner = false,
  onlyUserId = null,
  excludeUserId = null,
  broadcastAll = false,
  categoria = null,
  tone = null,
  subtitulo = null,
}) {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    const token = session?.access_token
    if (!token) return null

    const resp = await fetch('/api/notificar', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        action: 'enviar',
        modulo,
        titulo,
        mensagem,
        url,
        only_owner: onlyOwner,
        only_user_id: onlyUserId,
        exclude_user_id: excludeUserId,
        broadcast_all: broadcastAll,
        categoria,
        tone,
        subtitulo,
      }),
    })

    if (!resp.ok) return null
    return await resp.json()
  } catch {
    return null
  }
}

export async function testarNotificacaoAparelho() {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) {
    throw new Error('Sessão expirada. Faça login novamente.')
  }

  const resp = await fetch('/api/notificar', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: 'testar' }),
  })

  const payload = await resp.json().catch(() => ({}))
  if (!resp.ok) {
    throw new Error(payload?.error || 'Não foi possível enviar a notificação de teste.')
  }
  return payload
}

export function dispararAlertaDiarioUnico(chave, configuracao) {
  if (typeof window === 'undefined' || !chave) return Promise.resolve(null)
  const hoje = new Date().toISOString().slice(0, 10)
  const storageKey = `volte_notif_diaria:${chave}:${hoje}`
  try {
    if (window.localStorage.getItem(storageKey)) {
      return Promise.resolve(null)
    }
    window.localStorage.setItem(storageKey, '1')
  } catch {
    // ignore storage limits
  }
  return dispararNotificacao(configuracao)
}
