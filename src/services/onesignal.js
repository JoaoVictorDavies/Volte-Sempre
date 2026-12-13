import OneSignal from 'react-onesignal'
import { supabase } from './supabase'
import { authorizedFetch } from './apiAuth'
import { triggerSensoryFeedback } from '../utils/notificationFeedback'

export const VOLTE_NOTIF_TOAST_EVENT = 'volte:notif-toast'

let initPromise = null
let activeSubscriptionListener = null
let activeForegroundListener = null
let recentFeedbackFingerprints = new Map()

function emitSensoryAndToast({ titulo, mensagem, categoria, tone, subtitulo, path, icon }) {
  const key = `${titulo || ''}|${mensagem || ''}|${categoria || ''}`
  const now = Date.now()
  const prev = recentFeedbackFingerprints.get(key)
  if (prev && now - prev < 3500) return
  recentFeedbackFingerprints.set(key, now)
  if (recentFeedbackFingerprints.size > 30) {
    const oldest = recentFeedbackFingerprints.keys().next().value
    if (oldest) recentFeedbackFingerprints.delete(oldest)
  }

  void triggerSensoryFeedback(tone || 'info')
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(VOLTE_NOTIF_TOAST_EVENT, {
        detail: { titulo, mensagem, categoria, tone, subtitulo, path, icon },
      }),
    )
  }
}

export function registrarOuvinteDePushEmSegundoPlano() {
  if (typeof window === 'undefined' || typeof BroadcastChannel !== 'function') {
    return () => {}
  }
  const channel = new BroadcastChannel('volte_push_events')
  const onMessage = (event) => {
    const data = event?.data
    if (!data || data.type !== 'PUSH_RECEIVED') return
    emitSensoryAndToast({
      titulo: data.titulo,
      mensagem: data.mensagem,
      categoria: data.categoria,
      tone: data.tone || 'info',
      subtitulo: data.subtitulo,
      path: data.path,
      icon: data.icon,
    })
  }
  channel.addEventListener('message', onMessage)
  return () => {
    channel.removeEventListener('message', onMessage)
    channel.close()
  }
}

function getDeviceLabel() {
  if (typeof navigator === 'undefined') return 'Navegador'
  const ua = navigator.userAgent || ''
  if (/Android/i.test(ua)) return 'Android (Navegador/PWA)'
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone / iPad'
  if (/Windows/i.test(ua)) return 'Windows'
  if (/Mac/i.test(ua)) return 'Mac'
  return 'Navegador Web'
}

function getActiveModulesCsv(profile) {
  if (!profile) return ''
  if (profile.role === 'dono') {
    return 'pdv,estoque,validades,financeiro,fiado,equipe,agente_ia,cadastro_produto,organizacao_catalogo,planos'
  }
  const permissoes = profile.permissoes || {}
  return Object.keys(permissoes)
    .filter((key) => key !== 'planos' && Boolean(permissoes[key]))
    .join(',')
}

async function registrarDispositivoNoBackend(subscriptionId) {
  if (!subscriptionId) return false
  try {
    const response = await authorizedFetch('/api/notificar', {
      method: 'POST',
      clearSessionOnFatal401: false,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        action: 'registrar_dispositivo',
        subscription_id: subscriptionId,
        dispositivo_nome: getDeviceLabel(),
      }),
    })
    return response.ok
  } catch {
    return false
  }
}

export async function ensureOneSignalInitialized() {
  const appId = String(import.meta.env.VITE_ONESIGNAL_APP_ID || '').trim()
  if (!appId) {
    return false
  }

  if (!initPromise) {
    initPromise = OneSignal.init({
      appId,
      allowLocalhostAsSecureOrigin: true,
      serviceWorkerPath: 'OneSignalSDKWorker.js',
      serviceWorkerParam: { scope: '/' },
      notifyButton: { enable: false },
    }).catch((err) => {
      initPromise = null
      throw err
    })
  }

  await initPromise

  if (!activeForegroundListener && OneSignal.Notifications?.addEventListener) {
    activeForegroundListener = (event) => {
      const notif = event?.notification || {}
      const extra = notif.additionalData || {}
      emitSensoryAndToast({
        titulo: notif.title || 'Volte!Sempre',
        mensagem: notif.body || '',
        categoria: extra.categoria || 'cadastro',
        tone: extra.tone || 'info',
        subtitulo: extra.subtitulo || '',
        path: extra.path || '',
        icon: extra.icon || notif.icon || '',
      })
    }
    try {
      OneSignal.Notifications.addEventListener('foregroundWillDisplay', activeForegroundListener)
    } catch {
      activeForegroundListener = null
    }
  }

  return true
}

export async function syncOneSignalForUser({ user, profile }) {
  if (!user?.id || !profile?.ativo) return null

  const ready = await ensureOneSignalInitialized()
  if (!ready) return null

  await OneSignal.login(user.id)

  try {
    OneSignal.User.addTags({
      loja_id: String(profile.loja_id || ''),
      usuario_id: String(user.id),
      role: String(profile.role || 'funcionario'),
      modulos: getActiveModulesCsv(profile),
    })
  } catch (tagErr) {
    console.warn('Falha ao atualizar tags no OneSignal:', tagErr)
  }

  if (activeSubscriptionListener) {
    try {
      OneSignal.User.PushSubscription.removeEventListener('change', activeSubscriptionListener)
    } catch {
      // Ignora remoção se instância anterior não existir
    }
  }

  activeSubscriptionListener = (event) => {
    const subId = event?.current?.id
    const optedIn = event?.current?.optedIn
    if (subId && optedIn !== false) {
      void registrarDispositivoNoBackend(subId).catch((err) => {
        console.warn('Falha ao sincronizar assinatura push:', err)
      })
    }
  }
  OneSignal.User.PushSubscription.addEventListener('change', activeSubscriptionListener)

  // Se já existe permissão concedida mas o usuário ainda não optou ou falta registrar
  const currentId = OneSignal.User.PushSubscription.id
  const optedIn = OneSignal.User.PushSubscription.optedIn
  if (currentId && optedIn !== false) {
    await registrarDispositivoNoBackend(currentId).catch((err) => {
      console.warn('Falha ao registrar subscription atual:', err)
    })
    return currentId
  }

  // Prompt sutil caso a permissão ainda não tenha sido perguntada ('default')
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    try {
      await OneSignal.Slidedown.promptPush()
    } catch {
      // Ignora caso o navegador bloqueie prompt automático fora de gesto
    }
  }

  return OneSignal.User.PushSubscription.id || null
}

export async function ativarNotificacoesNoAparelho({ user, profile }) {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, status: 'unsupported', message: 'Este navegador não suporta notificações push.' }
  }

  if (Notification.permission === 'denied') {
    return {
      ok: false,
      status: 'denied',
      message: 'As notificações estão bloqueadas nas configurações do navegador para este site.',
    }
  }

  const ready = await ensureOneSignalInitialized()
  if (!ready) {
    return {
      ok: false,
      status: 'unconfigured',
      message: 'VITE_ONESIGNAL_APP_ID não configurado no ambiente.',
    }
  }

  if (user?.id && profile?.ativo) {
    await OneSignal.login(user.id)
    try {
      OneSignal.User.addTags({
        loja_id: String(profile.loja_id || ''),
        usuario_id: String(user.id),
        role: String(profile.role || 'funcionario'),
        modulos: getActiveModulesCsv(profile),
      })
    } catch {
      // ignora erro de tag
    }
  }

  const granted = await OneSignal.Notifications.requestPermission()
  if (!granted && Notification.permission !== 'granted') {
    return {
      ok: false,
      status: 'denied',
      message: 'Permissão de notificação não concedida no navegador.',
    }
  }

  try {
    await OneSignal.User.PushSubscription.optIn()
  } catch {
    // Alguns navegadores já registram automaticamente após requestPermission
  }

  // Aguarda brevemente o ID da assinatura ser emitido pelo service worker
  let subscriptionId = OneSignal.User.PushSubscription.id
  for (let i = 0; i < 10 && !subscriptionId; i += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, 350))
    subscriptionId = OneSignal.User.PushSubscription.id
  }

  if (!subscriptionId) {
    return {
      ok: false,
      status: 'pending',
      message: 'Permissão aceita, mas o aparelho ainda está concluindo o registro do Service Worker. Tente testar em alguns segundos.',
    }
  }

  const registrado = await registrarDispositivoNoBackend(subscriptionId)
  if (!registrado) {
    return {
      ok: false,
      status: 'error',
      message: 'Permissão concedida no aparelho, mas não foi possível vincular ao servidor.',
    }
  }

  return {
    ok: true,
    status: 'active',
    subscriptionId,
    message: 'Notificações ativadas e vinculadas à sua conta neste aparelho.',
  }
}

export function obterEstadoNotificacoes() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { supported: false, permission: 'unsupported', subscriptionId: null, optedIn: false }
  }
  const appId = String(import.meta.env.VITE_ONESIGNAL_APP_ID || '').trim()
  if (!appId) {
    return { supported: false, permission: 'unconfigured', subscriptionId: null, optedIn: false }
  }
  let subscriptionId = null
  let optedIn = false
  if (initPromise) {
    try {
      subscriptionId = OneSignal.User?.PushSubscription?.id || null
      optedIn = Boolean(OneSignal.User?.PushSubscription?.optedIn)
    } catch {
      return {
        supported: true,
        permission: Notification.permission,
        subscriptionId: null,
        optedIn: Notification.permission === 'granted',
      }
    }
  }
  return {
    supported: true,
    permission: Notification.permission,
    subscriptionId,
    optedIn: Notification.permission === 'granted' && (optedIn || Boolean(subscriptionId)),
  }
}

export function getCurrentOneSignalSubscriptionId() {
  if (typeof window === 'undefined' || !initPromise) return null
  try {
    return OneSignal.User?.PushSubscription?.id || null
  } catch {
    return null
  }
}

export function emitInAppBentoToast({
  titulo,
  mensagem,
  subtitulo = 'Bento IA',
  path = '',
  tone = 'bento',
  categoria = 'bento',
}) {
  emitSensoryAndToast({
    titulo,
    mensagem,
    categoria,
    tone,
    subtitulo,
    path,
    icon: '/icons/notif-bento.png',
  })
}

export async function desconectarOneSignal() {
  if (!initPromise) return
  try {
    await initPromise
    const subId = OneSignal.User?.PushSubscription?.id
    if (subId) {
      const { data: { session } } = await supabase.auth.getSession()
      if (session?.access_token) {
        await fetch('/api/notificar', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ action: 'desativar_dispositivo', subscription_id: subId }),
        }).catch(() => {})
      }
    }
    if (activeSubscriptionListener) {
      OneSignal.User.PushSubscription.removeEventListener('change', activeSubscriptionListener)
      activeSubscriptionListener = null
    }
    if (activeForegroundListener && OneSignal.Notifications?.removeEventListener) {
      OneSignal.Notifications.removeEventListener('foregroundWillDisplay', activeForegroundListener)
      activeForegroundListener = null
    }
    await OneSignal.logout()
  } catch (err) {
    console.warn('Erro ao desconectar OneSignal:', err)
  }
}
