const SOUND_STORAGE_KEY = 'volte_notif_sound_enabled'

let audioCtx = null
let unlockRegistered = false

function getAudioContext() {
  if (typeof window === 'undefined') return null
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) return null
  if (!audioCtx) {
    try {
      audioCtx = new Ctx()
    } catch {
      return null
    }
  }
  return audioCtx
}

export function isSoundEnabled() {
  if (typeof window === 'undefined') return true
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY)
    return raw === null ? true : raw === '1'
  } catch {
    return true
  }
}

export function setSoundEnabled(enabled) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // ignore storage restriction
  }
}

export function unlockNotificationAudio() {
  if (typeof window === 'undefined' || unlockRegistered) return
  unlockRegistered = true

  const resume = () => {
    const ctx = getAudioContext()
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {})
    }
  }

  window.addEventListener('pointerdown', resume, { passive: true })
  window.addEventListener('keydown', resume, { passive: true })
  window.addEventListener('touchstart', resume, { passive: true })
}

const TONE_NOTES = {
  venda: [
    { freq: 880, delay: 0, dur: 0.09, gain: 0.14, type: 'triangle' },
    { freq: 1174.66, delay: 0.08, dur: 0.14, gain: 0.16, type: 'triangle' },
  ],
  alerta: [
    { freq: 660, delay: 0, dur: 0.11, gain: 0.16, type: 'sawtooth' },
    { freq: 523.25, delay: 0.12, dur: 0.11, gain: 0.16, type: 'sawtooth' },
    { freq: 660, delay: 0.25, dur: 0.15, gain: 0.16, type: 'sawtooth' },
  ],
  bento: [
    { freq: 783.99, delay: 0, dur: 0.09, gain: 0.14, type: 'sine' },
    { freq: 987.77, delay: 0.075, dur: 0.15, gain: 0.15, type: 'sine' },
  ],
  info: [
    { freq: 659.25, delay: 0, dur: 0.09, gain: 0.13, type: 'sine' },
    { freq: 880, delay: 0.085, dur: 0.13, gain: 0.13, type: 'sine' },
  ],
}

export async function playNotificationChime(tone = 'info') {
  if (!isSoundEnabled()) return false
  const ctx = getAudioContext()
  if (!ctx) return false

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {})
    }
    if (ctx.state !== 'running') return false

    const notes = TONE_NOTES[tone] || TONE_NOTES.info
    const now = ctx.currentTime

    for (const note of notes) {
      const osc = ctx.createOscillator()
      const gainNode = ctx.createGain()
      osc.type = note.type || 'sine'
      osc.frequency.setValueAtTime(note.freq, now + note.delay)

      gainNode.gain.setValueAtTime(0.0001, now + note.delay)
      gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.delay + 0.015)
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.delay + note.dur)

      osc.connect(gainNode)
      gainNode.connect(ctx.destination)
      osc.start(now + note.delay)
      osc.stop(now + note.delay + note.dur + 0.02)
    }
    return true
  } catch {
    return false
  }
}

export function triggerNotificationVibration(tone = 'info') {
  if (!isSoundEnabled()) return false
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false
  try {
    const pattern =
      tone === 'alerta'
        ? [180, 90, 180, 90, 220]
        : tone === 'venda'
          ? [90, 50, 140]
          : [100, 60, 110]
    return navigator.vibrate(pattern)
  } catch {
    return false
  }
}

export async function triggerSensoryFeedback(tone = 'info') {
  triggerNotificationVibration(tone)
  await playNotificationChime(tone)
}
