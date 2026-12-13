const CLIENT_DEVICE_ID_KEY = 'volte_client_device_id_v1'

export function getOrCreateClientDeviceId() {
  if (typeof window === 'undefined') return 'server-device'
  try {
    const existing = window.localStorage.getItem(CLIENT_DEVICE_ID_KEY)
    if (existing && existing.trim()) return existing.trim()
    const created = typeof crypto?.randomUUID === 'function'
      ? crypto.randomUUID()
      : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    window.localStorage.setItem(CLIENT_DEVICE_ID_KEY, created)
    return created
  } catch {
    return `dev-ephemeral-${Math.random().toString(36).slice(2, 10)}`
  }
}
