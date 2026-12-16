import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, ChevronRight, Database, FileSpreadsheet, Loader2, X } from 'lucide-react'
import { useBentoJobs } from '../context/useBentoJobs'

export default function ImportQueueIndicator() {
  const navigate = useNavigate()
  const location = useLocation()
  const { importJobs } = useBentoJobs()
  const [dismissedIds, setDismissedIds] = useState([])
  const [nowTs, setNowTs] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNowTs(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  const jobVisivel = importJobs.find((job) => {
    if (!job || dismissedIds.includes(job.id)) return false
    if (job.fase === 'cancelada') return false
    if (job.fase === 'extracao' || job.fase === 'persistencia') return true
    if (job.fase === 'revisao' && job.tipo === 'nota') return true
    if (job.fase === 'concluida' || job.fase === 'erro') {
      const updatedMs = new Date(job.atualizado_em || job.criado_em || 0).getTime()
      return nowTs - updatedMs < 5 * 60 * 1000
    }
    return false
  })

  if (!jobVisivel) return null

  const destino = jobVisivel.tipo === 'sistema' ? '/registro-ia?aba=sistema' : '/registro-ia?aba=lote'
  const jaNaTela = location.pathname === '/registro-ia'
    && ((jobVisivel.tipo === 'sistema' && location.search.includes('sistema'))
      || (jobVisivel.tipo === 'nota' && location.search.includes('lote')))

  if (jaNaTela && (jobVisivel.fase === 'revisao' || jobVisivel.fase === 'persistencia')) {
    return null
  }

  const pct = jobVisivel.fase === 'extracao'
    ? Math.min(95, Math.round(((jobVisivel.etapas_concluidas || 0) / Math.max(1, jobVisivel.total_etapas || 1)) * 100))
    : jobVisivel.fase === 'persistencia'
      ? Math.min(99, Math.round(((jobVisivel.itens_processados || 0) / Math.max(1, jobVisivel.total_itens || 1)) * 100))
      : 100

  const faseLabel = jobVisivel.fase === 'extracao'
    ? `Extraindo lote (${jobVisivel.etapas_concluidas || 0}/${jobVisivel.total_etapas || 1})`
    : jobVisivel.fase === 'revisao'
      ? 'Pronto para revisar na nota'
      : jobVisivel.fase === 'persistencia'
        ? `Gravando estoque (${jobVisivel.itens_processados || 0}/${jobVisivel.total_itens || 0})`
        : jobVisivel.fase === 'erro'
          ? 'Falha na importação'
          : `Concluído (${jobVisivel.itens_sucesso || 0} salvos)`

  return (
    <div className="fixed bottom-4 right-4 z-[85] max-w-xs w-full sm:w-80 pointer-events-auto">
      <div className="rounded-2xl bg-[#1D1D1F] text-white border border-white/10 shadow-2xl p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#FFD60A] text-[#17140A] flex items-center justify-center shrink-0">
              {jobVisivel.fase === 'extracao' || jobVisivel.fase === 'persistencia' ? (
                <Loader2 size={16} className="animate-spin" />
              ) : jobVisivel.fase === 'erro' ? (
                <AlertTriangle size={16} />
              ) : jobVisivel.tipo === 'sistema' ? (
                <Database size={16} />
              ) : jobVisivel.fase === 'concluida' ? (
                <CheckCircle2 size={16} />
              ) : (
                <FileSpreadsheet size={16} />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-[#FFD60A] uppercase tracking-wider truncate">
                {faseLabel}
              </p>
              <p className="text-xs font-medium text-white/90 truncate">{jobVisivel.titulo}</p>
            </div>
          </div>

          {(jobVisivel.fase === 'concluida' || jobVisivel.fase === 'erro') && (
            <button
              type="button"
              onClick={() => setDismissedIds((prev) => [...prev, jobVisivel.id])}
              className="p-1 text-white/50 hover:text-white rounded-lg shrink-0"
              aria-label="Dispensar progresso"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {(jobVisivel.fase === 'extracao' || jobVisivel.fase === 'persistencia') && (
          <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-[#FFD60A] transition-all duration-300"
              style={{ width: `${Math.max(6, pct)}%` }}
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 text-[11px] text-white/70">
          <span>
            {jobVisivel.itens_erro > 0
              ? `${jobVisivel.itens_erro} com falha`
              : jobVisivel.itens_pendentes_revisao > 0
                ? `${jobVisivel.itens_pendentes_revisao} p/ revisar`
                : 'Em segundo plano'}
          </span>
          <button
            type="button"
            onClick={() => navigate(destino)}
            className="inline-flex items-center gap-1 font-bold text-[#FFD60A] hover:underline"
          >
            <span>Abrir painel</span>
            <ChevronRight size={13} />
          </button>
        </div>
      </div>
    </div>
  )
}
