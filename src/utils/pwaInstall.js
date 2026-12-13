import { useSyncExternalStore } from 'react'

let deferredPrompt = null
let initialized = false
const listeners = new Set()

export function detectStandalone() {
  if (typeof window === 'undefined') return false
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches
      || window.navigator?.standalone === true
      || document.referrer.startsWith('android-app://')
    )
  } catch {
    return false
  }
}

export function detectDevicePlatform() {
  if (typeof navigator === 'undefined') return 'desktop'
  const ua = navigator.userAgent || ''
  const isIpadOs = navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1
  if (/iPhone|iPad|iPod/i.test(ua) || isIpadOs) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return 'desktop'
}

let isInstalled = detectStandalone()
const platform = detectDevicePlatform()

let cachedSnapshot = {
  canPromptNative: Boolean(deferredPrompt),
  isStandalone: isInstalled,
  platform,
}

function updateSnapshotAndNotify() {
  cachedSnapshot = {
    canPromptNative: Boolean(deferredPrompt),
    isStandalone: isInstalled,
    platform,
  }
  listeners.forEach((listener) => {
    try {
      listener()
    } catch {
      // ignore subscriber errors
    }
  })
}

export function initPwaInstallCapture() {
  if (typeof window === 'undefined' || initialized) return
  initialized = true

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredPrompt = event
    updateSnapshotAndNotify()
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    isInstalled = true
    updateSnapshotAndNotify()
  })

  try {
    const media = window.matchMedia('(display-mode: standalone)')
    const onDisplayModeChange = (event) => {
      isInstalled = Boolean(event.matches) || detectStandalone()
      if (isInstalled) deferredPrompt = null
      updateSnapshotAndNotify()
    }
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onDisplayModeChange)
    }
  } catch {
    // ignore matchMedia limitations
  }
}

export function subscribePwaInstall(listener) {
  initPwaInstallCapture()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getPwaInstallSnapshot() {
  return cachedSnapshot
}

export async function triggerNativePwaInstall() {
  if (!deferredPrompt) {
    return { triggered: false, outcome: null }
  }

  const promptEvent = deferredPrompt
  deferredPrompt = null
  updateSnapshotAndNotify()

  try {
    promptEvent.prompt()
    const choice = await promptEvent.userChoice
    const outcome = choice?.outcome || null
    if (outcome === 'accepted') {
      isInstalled = true
      updateSnapshotAndNotify()
    }
    return { triggered: true, outcome }
  } catch {
    return { triggered: false, outcome: null }
  }
}

export const HOME_TERMS_STORAGE_KEY = 'volte_home_termos_aceitos_v1'

export function hasAcceptedHomeTerms() {
  if (typeof window === 'undefined') return false
  try {
    return Boolean(window.localStorage.getItem(HOME_TERMS_STORAGE_KEY))
  } catch {
    return false
  }
}

export function saveHomeTermsAcceptance(version) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      HOME_TERMS_STORAGE_KEY,
      JSON.stringify({ versao: version, aceitoEm: new Date().toISOString() }),
    )
  } catch {
    // ignore storage failure
  }
}

export function usePwaInstall() {
  const snapshot = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallSnapshot,
    getPwaInstallSnapshot,
  )
  return {
    ...snapshot,
    triggerNativeInstall: triggerNativePwaInstall,
  }
}
