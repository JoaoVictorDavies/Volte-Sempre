import { useState, useRef, useEffect, useCallback } from 'react'
import { AlertCircle } from 'lucide-react'
import LeitorCamera from './LeitorCamera'

export default function LeitorInterativo({ catalogo, aoConfirmar, aoFechar }) {
  const [codigoNaoEncontrado, setCodigoNaoEncontrado] = useState('')
  const travaRef = useRef(false)
  const resetTimerRef = useRef(null)

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current)
    }
  }, [])

  const handleCodigoEscaneado = useCallback((codigo) => {
    if (travaRef.current) return
    travaRef.current = true

    const codigoNormalizado = String(codigo || '').trim()
    const produtoAchado = (catalogo || []).find(
      (p) => String(p.codigo_barras || '').trim() === codigoNormalizado
    )

    if (produtoAchado) {
      aoConfirmar?.(produtoAchado)
      aoFechar?.()
      return
    }

    setCodigoNaoEncontrado(codigoNormalizado)
    if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current)
    resetTimerRef.current = window.setTimeout(() => {
      setCodigoNaoEncontrado('')
      travaRef.current = false
    }, 2000)
  }, [catalogo, aoConfirmar, aoFechar])

  return (
    <div className="fixed inset-0 z-[500] bg-black">
      <LeitorCamera
        onSucesso={handleCodigoEscaneado}
        onFechar={aoFechar}
        feedbackDurationMs={450}
      />

      {codigoNaoEncontrado && (
        <div className="absolute top-20 inset-x-4 z-[600] flex justify-center pointer-events-none">
          <div className="bg-[#1D1D1F]/95 border border-white/15 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5 text-sm font-medium max-w-sm">
            <AlertCircle size={18} className="text-[#FACC15] shrink-0" />
            <span>
              Código <strong className="font-mono">{codigoNaoEncontrado}</strong> não localizado no catálogo.
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
