import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'

function extractEntryScript(html) {
  const match = html.match(/\/assets\/index-[^"']+\.js/)
  return match ? match[0] : null
}

function getCurrentEntryScript() {
  const scripts = Array.from(document.querySelectorAll('script[type="module"][src]'))
  const entry = scripts.find((script) => /\/assets\/index-[^"']+\.js/.test(script.getAttribute('src') || ''))
  if (!entry) return null
  return extractEntryScript(entry.getAttribute('src') || '')
}

export default function AppUpdateBanner() {
  const [updateAvailable, setUpdateAvailable] = useState(false)

  useEffect(() => {
    if (!import.meta.env.PROD) return

    const currentScript = getCurrentEntryScript()
    if (!currentScript) return

    let checking = false
    const checkForUpdate = async () => {
      if (checking || document.visibilityState === 'hidden') return
      checking = true
      try {
        const response = await fetch(`/index.html?t=${Date.now()}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' },
        })
        if (!response.ok) return
        const html = await response.text()
        const latestScript = extractEntryScript(html)
        if (latestScript && latestScript !== currentScript) {
          setUpdateAvailable(true)
        }
      } catch {
        // Ignora falhas de rede momentâneas ao checar atualização
      } finally {
        checking = false
      }
    }

    void checkForUpdate()
    const onFocusOrVisible = () => { void checkForUpdate() }
    window.addEventListener('focus', onFocusOrVisible)
    document.addEventListener('visibilitychange', onFocusOrVisible)

    return () => {
      window.removeEventListener('focus', onFocusOrVisible)
      document.removeEventListener('visibilitychange', onFocusOrVisible)
    }
  }, [])

  if (!updateAvailable) return null

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[1000] w-[calc(100%-1.5rem)] max-w-md bg-[#1D1D1F] text-white px-4 py-3 rounded-2xl shadow-2xl border border-white/15 flex items-center justify-between gap-3">
      <div className="text-xs sm:text-sm font-semibold leading-snug">
        Nova versão do sistema disponível.
      </div>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <RefreshCw size={14} />
        Atualizar
      </button>
    </div>
  )
}
