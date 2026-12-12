import { supabase } from './supabase'

export const dispararNotificacao = async (titulo, mensagem, lojaId, options = {}) => {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  if (!data.session?.access_token) {
    throw new Error('É necessário estar autenticado para enviar notificações.')
  }

  const resposta = await fetch('/api/notificar', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify({
      action: 'enviar',
      titulo,
      mensagem,
      loja_id: lojaId,
      modulo: options.modulo || 'pdv',
      url: options.url || null,
      only_owner: Boolean(options.onlyOwner),
    }),
  })

  const resultado = await resposta.json().catch(() => ({}))
  if (!resposta.ok) {
    throw new Error(resultado.error || 'Não foi possível enviar a notificação.')
  }

  return resultado
}

export const testarNotificacaoAparelho = async () => {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  if (!data.session?.access_token) {
    throw new Error('É necessário estar autenticado para testar notificações.')
  }

  const resposta = await fetch('/api/notificar', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify({ action: 'testar' }),
  })

  const resultado = await resposta.json().catch(() => ({}))
  if (!resposta.ok) {
    throw new Error(resultado.error || 'Não foi possível enviar a notificação de teste.')
  }

  return resultado
}

export const dispararAlertaDiarioUnico = async (chave, titulo, mensagem, lojaId, options = {}) => {
  if (!lojaId || !chave) return { skipped: true }
  const hojeIso = new Date().toISOString().slice(0, 10)
  const storageKey = `volte_notif_${chave}_${lojaId}_${hojeIso}`

  try {
    if (localStorage.getItem(storageKey)) {
      return { skipped: true }
    }
    const result = await dispararNotificacao(titulo, mensagem, lojaId, options)
    if (result?.success || result?.skippedReason === 'NO_ACTIVE_SUBSCRIPTIONS') {
      localStorage.setItem(storageKey, '1')
    }
    return result
  } catch (err) {
    console.warn(`Falha ao enviar alerta diário (${chave}):`, err)
    return { error: err?.message }
  }
}
