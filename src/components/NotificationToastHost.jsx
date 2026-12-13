import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, X } from 'lucide-react'
import { VOLTE_NOTIF_TOAST_EVENT } from '../services/onesignal'

const CATEGORY_ACCENT = {
  venda: 'border-emerald-400/50 bg-emerald-50 text-emerald-900',
  caixa: 'border-amber-400/50 bg-amber-50 text-amber-950',
  estoque_esgotado: 'border-rose-400/60 bg-rose-50 text-rose-950',
  validade: 'border-amber-400/50 bg-amber-50 text-amber-950',
  bento: 'border-amber-400/60 bg-amber-50 text-amber-950',
  relatorio: 'border-stone-400/50 bg-stone-100 text-stone-900',
  assinatura_alerta: 'border-rose-500/60 bg-rose-50 text-rose-950',
  equipe: 'border-sky-400/50 bg-sky-50 text-sky-950',
  fiado: 'border-amber-400/50 bg-amber-50 text-amber-950',
  cadastro: 'border-stone-300 bg-stone-50 text-stone-900',
}

const CATEGORY_ICON = {
  venda: '/icons/notif-venda.png',
  caixa: '/icons/notif-caixa.png',
  estoque_esgotado: '/icons/notif-alerta.png',
  validade: '/icons/notif-estoque.png',
  bento: '/icons/notif-bento.png',
  relatorio: '/icons/notif-bento.png',
  assinatura_alerta: '/icons/notif-alerta.png',
  equipe: '/icons/notif-equipe.png',
  fiado: '/icons/notif-alerta.png',
  cadastro: '/icons/notif-estoque.png',
}

export default function NotificationToastHost() {
  const navigate = useNavigate()
  const [toasts, setToasts] = useState([])

  useEffect(() => {
    const onNotif = (event) => {
      const detail = event?.detail || {}
      if (!detail.titulo && !detail.mensagem) return
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const item = {
        id,
        titulo: detail.titulo || 'Volte!Sempre',
        mensagem: detail.mensagem || '',
        subtitulo: detail.subtitulo || '',
        categoria: detail.categoria || 'cadastro',
        path: detail.path || '',
        icon: detail.icon || CATEGORY_ICON[detail.categoria] || '/icons/volte-icon-192.png',
      }
      setToasts((prev) => [item, ...prev].slice(0, 3))
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id))
      }, 6500)
    }

    window.addEventListener(VOLTE_NOTIF_TOAST_EVENT, onNotif)
    return () => window.removeEventListener(VOLTE_NOTIF_TOAST_EVENT, onNotif)
  }, [])

  if (toasts.length === 0) return null

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-3 top-3 z-[80] flex w-[calc(100%-1.5rem)] max-w-sm flex-col gap-2 sm:right-5 sm:top-5"
    >
      {toasts.map((toast) => {
        const badgeStyle = CATEGORY_ACCENT[toast.categoria] || CATEGORY_ACCENT.cadastro
        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-stone-200/90 bg-white/95 p-3.5 shadow-[0_16px_40px_-12px_rgba(17,16,14,0.22)] backdrop-blur-md transition-all"
          >
            <img
              src={toast.icon}
              alt=""
              className="h-10 w-10 shrink-0 rounded-xl border border-stone-200 object-cover"
            />
            <div
              className={`min-w-0 flex-1 ${toast.path ? 'cursor-pointer' : ''}`}
              onClick={() => {
                if (toast.path) {
                  setToasts((prev) => prev.filter((t) => t.id !== toast.id))
                  navigate(toast.path)
                }
              }}
            >
              <div className="flex items-center gap-1.5">
                <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${badgeStyle}`}>
                  <Bell className="h-2.5 w-2.5" />
                  {toast.subtitulo || 'Volte!Sempre'}
                </span>
              </div>
              <p className="mt-1 text-sm font-bold leading-snug text-stone-900">
                {toast.titulo}
              </p>
              {toast.mensagem && (
                <p className="mt-0.5 text-xs leading-relaxed text-stone-600">
                  {toast.mensagem}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              aria-label="Fechar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
