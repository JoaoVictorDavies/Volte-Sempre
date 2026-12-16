import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileCode2,
  FileText,
  History,
  ImagePlus,
  Layers,
  Loader2,
  Percent,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
} from 'lucide-react'
import { supabase } from '../services/supabase'
import { authorizedFetch } from '../services/apiAuth'
import { useAuth } from '../context/useAuth'
import { useBentoJobs } from '../context/useBentoJobs'
import { getCurrentOneSignalSubscriptionId } from '../services/onesignal'
import { BentoBadge } from './BentoIdentity'
import {
  computeFileSha256,
  formatFileSize,
  generateSafeId,
  uploadImportFileToBackupStorage,
} from '../utils/mediaUpload'

const ALLOWED_NOTE_EXT_RE = /\.(xml|pdf|jpe?g|png|webp|heic|heif|bmp)$/i

async function callImportApi(body) {
  const response = await authorizedFetch('/api/bento-tarefas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const err = new Error(data?.error || 'Falha na importação da nota.')
    err.status = response.status
    err.data = data
    throw err
  }
  return data
}

const formatBRL = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function RegistroIALote({ onVoltar }) {
  const navigate = useNavigate()
  const { profile, user } = useAuth()
  const {
    localDeviceId,
    importJobs,
    importArquivos,
    upsertImportJobLocal,
    recarregarImportacoes,
    cancelarImportacao,
    excluirItemImportacao,
    retentarErrosImportacao,
    setViewActive,
  } = useBentoJobs()

  const docFileInputRef = useRef(null)
  const photoFileInputRef = useRef(null)
  const loadedReviewJobRef = useRef(null)
  const arquivoRetomadoRef = useRef(null)

  const [setores, setSetores] = useState([])
  const [marcas, setMarcas] = useState([])
  const [arquivosFila, setArquivosFila] = useState([])
  const [verificandoArquivo, setVerificandoArquivo] = useState(false)
  const [statusLeitura, setStatusLeitura] = useState('')
  const [enviandoFila, setEnviandoFila] = useState(false)
  const [confirmandoRevisao, setConfirmandoRevisao] = useState(false)
  const [avisoErro, setAvisoErro] = useState('')
  const [duplicadoInfo, setDuplicadoInfo] = useState(null)
  const [arquivoDuplicadoConcluido, setArquivoDuplicadoConcluido] = useState(null)
  const [retomadoAviso, setRetomadoAviso] = useState(false)

  const [reviewJobId, setReviewJobId] = useState(null)
  const [reviewItens, setReviewItens] = useState([])
  const [carregandoRevisao, setCarregandoRevisao] = useState(false)
  const [descartandoLote, setDescartandoLote] = useState(false)
  const [excluindoItemId, setExcluindoItemId] = useState(null)
  const [markupLoteInput, setMarkupLoteInput] = useState('80')
  const [setorPadraoId, setSetorPadraoId] = useState('')
  const [marcaPadraoId, setMarcaPadraoId] = useState('')
  const [historicoAberto, setHistoricoAberto] = useState(false)

  useEffect(() => {
    setViewActive('nota', true)
    return () => setViewActive('nota', false)
  }, [setViewActive])

  useEffect(() => {
    if (!profile?.loja_id) return
    void Promise.resolve().then(async () => {
      const [resS, resM] = await Promise.all([
        supabase.from('setores').select('id, nome').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('marcas').select('id, nome, setor_id').eq('loja_id', profile.loja_id).order('nome'),
      ])
      if (resS.data) setSetores(resS.data)
      if (resM.data) setMarcas(resM.data)
    })
  }, [profile?.loja_id])

  const jobNotaAtual = useMemo(
    () => importJobs.find((j) => j.tipo === 'nota' && j.fase !== 'cancelada') || null,
    [importJobs],
  )

  const lotesPendentesNota = useMemo(
    () => (importJobs || []).filter((j) => j.tipo === 'nota' && (j.fase === 'revisao' || j.fase === 'erro')),
    [importJobs],
  )

  const carregarItensRevisao = useCallback(async (jobId, { retomado = false } = {}) => {
    if (!jobId) return
    setCarregandoRevisao(true)
    setRetomadoAviso(Boolean(retomado))
    try {
      const res = await callImportApi({ action: 'import_obter_revisao', job_id: jobId })
      loadedReviewJobRef.current = jobId
      setReviewJobId(jobId)
      setReviewItens(Array.isArray(res?.itens) ? res.itens : [])
    } catch (err) {
      setAvisoErro(err?.message || 'Não foi possível carregar os itens extraídos para revisão.')
    } finally {
      setCarregandoRevisao(false)
    }
  }, [])

  useEffect(() => {
    if (!jobNotaAtual) return undefined
    if (jobNotaAtual.fase === 'revisao' && loadedReviewJobRef.current !== jobNotaAtual.id) {
      loadedReviewJobRef.current = jobNotaAtual.id
      void Promise.resolve().then(() => carregarItensRevisao(jobNotaAtual.id, { retomado: true }))
    }
    return undefined
  }, [carregarItensRevisao, jobNotaAtual])

  const historicoNotas = useMemo(
    () => (importArquivos || []).filter((a) => String(a.tipo_origem || '').startsWith('nota_')),
    [importArquivos],
  )

  const handleSelecionarArquivos = async (event) => {
    const inputEl = event.target
    const files = Array.from(inputEl?.files || [])
    if (files.length === 0) return

    setAvisoErro('')
    setDuplicadoInfo(null)
    setArquivoDuplicadoConcluido(null)
    setVerificandoArquivo(true)
    setStatusLeitura('Lendo arquivo...')

    try {
      const adicionados = []
      for (const file of files) {
        setStatusLeitura(`Lendo "${file.name}"...`)
        const lowerName = String(file.name || '').toLowerCase()
        const mime = String(file.type || '').toLowerCase()
        const validFormat = ALLOWED_NOTE_EXT_RE.test(lowerName)
          || mime.startsWith('image/')
          || mime === 'application/pdf'
          || mime.includes('xml')
        if (!validFormat) {
          setAvisoErro(`Formato não suportado em "${file.name}". Envie apenas XML de NF-e, PDF ou fotos da nota (JPG/PNG/WEBP).`)
          continue
        }

        const sha256 = await computeFileSha256(file)
        setStatusLeitura(`Verificando assinatura de "${file.name}"...`)
        const check = await callImportApi({
          action: 'import_verificar_hash',
          sha256_hash: sha256,
        })

        if (check?.estado === 'retomar_revisao' && check?.job?.id) {
          arquivoRetomadoRef.current = file
          upsertImportJobLocal(check.job)
          if (check.job.fase === 'revisao') {
            setStatusLeitura('Retomando revisão pendente desta nota...')
            await carregarItensRevisao(check.job.id, { retomado: true })
          }
          return
        }

        if (check?.estado === 'em_persistencia' && check?.job) {
          upsertImportJobLocal(check.job)
          return
        }

        if (check?.duplicado) {
          setDuplicadoInfo(check.importacao_anterior)
          setArquivoDuplicadoConcluido({ file, sha256 })
          setAvisoErro(
            `O arquivo "${file.name}" já foi importado e gravado no estoque em ${check.importacao_anterior?.data_formatada || 'data anterior'}.`,
          )
          continue
        }
        if (arquivosFila.some((a) => a.sha256 === sha256) || adicionados.some((a) => a.sha256 === sha256)) {
          continue
        }
        adicionados.push({
          id: generateSafeId(),
          file,
          sha256,
          name: file.name,
          size: file.size,
          isXml: file.name.toLowerCase().endsWith('.xml'),
          isPdf: file.name.toLowerCase().endsWith('.pdf'),
        })
      }

      if (adicionados.length > 0) {
        setArquivosFila((prev) => [...prev, ...adicionados].slice(0, 20))
      }
    } catch (err) {
      setAvisoErro(err?.message || 'Não foi possível validar os arquivos selecionados.')
    } finally {
      setVerificandoArquivo(false)
      setStatusLeitura('')
      if (inputEl) inputEl.value = ''
    }
  }

  const enviarArquivosParaExtracao = async (listaItens, { forcarReimportacao = false } = {}) => {
    if (!Array.isArray(listaItens) || listaItens.length === 0 || enviandoFila || !profile?.loja_id || !user?.id) return
    setAvisoErro('')
    setDuplicadoInfo(null)
    setArquivoDuplicadoConcluido(null)
    setEnviandoFila(true)

    try {
      const uploadedList = []
      for (const item of listaItens) {
        const up = await uploadImportFileToBackupStorage({
          file: item.file,
          lojaId: profile.loja_id,
          userId: user.id,
          optimizeIfImage: true,
        })
        uploadedList.push(up)
      }

      const res = await callImportApi({
        action: 'import_criar_nota',
        arquivos: uploadedList,
        forcar_reimportacao: Boolean(
          forcarReimportacao || listaItens.some((a) => a.forcarReimportacao),
        ),
        dispositivo_id: localDeviceId,
        onesignal_subscription_id: getCurrentOneSignalSubscriptionId(),
      })

      if (res?.job) {
        upsertImportJobLocal(res.job)
        setArquivosFila([])
        if (res.job.fase === 'revisao') {
          loadedReviewJobRef.current = res.job.id
          await carregarItensRevisao(res.job.id, { retomado: Boolean(res?.retomado) })
        }
      }
      void recarregarImportacoes()
    } catch (err) {
      if (err?.data?.duplicado) {
        setDuplicadoInfo(err.data.importacao_anterior || null)
        if (listaItens.length === 1 && listaItens[0]?.file) {
          setArquivoDuplicadoConcluido({ file: listaItens[0].file, sha256: listaItens[0].sha256 || '' })
        }
      }
      setAvisoErro(err?.message || 'Erro ao enviar arquivos para a fila de extração.')
    } finally {
      setEnviandoFila(false)
    }
  }

  const handleIniciarExtracao = async () => {
    await enviarArquivosParaExtracao(arquivosFila)
  }

  const handleAdicionarArquivoForcado = () => {
    const alvo = arquivoDuplicadoConcluido
    if (!alvo?.file) return
    const f = alvo.file
    setArquivosFila((prev) => {
      if (prev.some((a) => a.sha256 && alvo.sha256 && a.sha256 === alvo.sha256)) {
        return prev.map((a) => (a.sha256 === alvo.sha256 ? { ...a, forcarReimportacao: true } : a))
      }
      return [
        ...prev,
        {
          id: generateSafeId(),
          file: f,
          sha256: alvo.sha256 || '',
          name: f.name,
          size: f.size,
          isXml: f.name.toLowerCase().endsWith('.xml'),
          isPdf: f.name.toLowerCase().endsWith('.pdf'),
          forcarReimportacao: true,
        },
      ].slice(0, 20)
    })
    setAvisoErro('')
    setDuplicadoInfo(null)
    setArquivoDuplicadoConcluido(null)
  }

  const atualizarItemRevisao = (itemId, updater) => {
    setReviewItens((prev) =>
      prev.map((row) => (row.id === itemId ? updater(row) : row)),
    )
  }

  const aplicarMarkupEmLote = (pctOverride = null) => {
    const pct = Number(pctOverride ?? String(markupLoteInput || '').replace(',', '.'))
    if (!Number.isFinite(pct) || pct < 0) return
    const fatorMarkup = 1 + (pct / 100)

    setReviewItens((prev) =>
      prev.map((row) => {
        const fatorConv = Math.max(0.0001, Number(row.fator_conversao || 1))
        const dn = row.dados_normalizados || {}
        const custoUnitBase = Number(dn.preco_custo || 0) / fatorConv
        const precoCalc = custoUnitBase > 0
          ? Math.round((custoUnitBase * fatorMarkup + Number.EPSILON) * 100) / 100
          : Number(dn.preco_venda || 0)

        const vars = Array.isArray(dn.variacoes)
          ? dn.variacoes.map((v) => {
            const fVar = Math.max(0.0001, Number(v.fator_conversao || fatorConv || 1))
            const cVar = Number(v.preco_custo || 0) / fVar
            return {
              ...v,
              preco_venda: cVar > 0
                ? Math.round((cVar * fatorMarkup + Number.EPSILON) * 100) / 100
                : Number(v.preco_venda || precoCalc || 0),
            }
          })
          : []

        return {
          ...row,
          dados_normalizados: {
            ...dn,
            preco_venda: precoCalc,
            variacoes: vars,
          },
        }
      }),
    )
  }

  const aplicarCategoriaPadrao = () => {
    const setorNome = setores.find((s) => s.id === setorPadraoId)?.nome || ''
    const marcaNome = marcas.find((m) => m.id === marcaPadraoId)?.nome || ''
    setReviewItens((prev) =>
      prev.map((row) => {
        const dn = row.dados_normalizados || {}
        return {
          ...row,
          dados_normalizados: {
            ...dn,
            setor_id: dn.setor_id || setorPadraoId || null,
            setor: dn.setor || setorNome,
            marca_id: dn.marca_id || marcaPadraoId || null,
            marca: dn.marca || marcaNome,
          },
        }
      }),
    )
  }

  const enviarParaFilaCadastro = async () => {
    if (!reviewJobId || reviewItens.length === 0 || confirmandoRevisao) return
    setAvisoErro('')
    setConfirmandoRevisao(true)
    try {
      const res = await callImportApi({
        action: 'import_confirmar_revisao',
        job_id: reviewJobId,
        itens: reviewItens.map((row) => ({
          id: row.id,
          modo_acao: row.modo_acao,
          fator_conversao: row.fator_conversao,
          produto_existente_id: row.produto_existente_id,
          dados_normalizados: row.dados_normalizados,
        })),
      })
      if (res?.job) {
        upsertImportJobLocal(res.job)
      }
      setReviewItens([])
      setReviewJobId(null)
    } catch (err) {
      setAvisoErro(err?.message || 'Erro ao enviar revisão para a fila de cadastro.')
    } finally {
      setConfirmandoRevisao(false)
    }
  }

  const handleDescartarLote = async (jobIdOverride = null, { recomecarArquivo = null } = {}) => {
    const targetId = jobIdOverride || reviewJobId || jobNotaAtual?.id
    if (!targetId || descartandoLote) return
    setAvisoErro('')
    setDescartandoLote(true)
    try {
      await cancelarImportacao(targetId)
      loadedReviewJobRef.current = null
      arquivoRetomadoRef.current = null
      setRetomadoAviso(false)
      setReviewItens([])
      setReviewJobId(null)
    } catch (err) {
      setAvisoErro(err?.message || 'Não foi possível descartar o lote de importação.')
      return
    } finally {
      setDescartandoLote(false)
    }

    if (recomecarArquivo) {
      await enviarArquivosParaExtracao(
        [
          {
            id: generateSafeId(),
            file: recomecarArquivo,
            sha256: '',
            name: recomecarArquivo.name,
            size: recomecarArquivo.size,
            isXml: recomecarArquivo.name.toLowerCase().endsWith('.xml'),
            isPdf: recomecarArquivo.name.toLowerCase().endsWith('.pdf'),
            forcarReimportacao: true,
          },
        ],
        { forcarReimportacao: true },
      )
    }
  }

  const handleExcluirItemRevisao = async (itemId) => {
    if (!reviewJobId || !itemId || excluindoItemId) return
    setAvisoErro('')
    setExcluindoItemId(itemId)
    try {
      const res = await excluirItemImportacao(reviewJobId, itemId)
      if (res?.job_canceled) {
        loadedReviewJobRef.current = null
        setReviewItens([])
        setReviewJobId(null)
      } else {
        setReviewItens((prev) => prev.filter((row) => row.id !== itemId))
      }
    } catch (err) {
      setAvisoErro(err?.message || 'Não foi possível excluir este item do banco de dados.')
    } finally {
      setExcluindoItemId(null)
    }
  }

  const marcasFiltradasPadrao = setorPadraoId
    ? marcas.filter((m) => m.setor_id === setorPadraoId)
    : marcas

  const emExtracao = jobNotaAtual?.fase === 'extracao'
  const emPersistencia = jobNotaAtual?.fase === 'persistencia'
  const emRevisao = Boolean(reviewJobId) && (jobNotaAtual?.id !== reviewJobId || jobNotaAtual?.fase === 'revisao')
  const concluidaNota = jobNotaAtual?.fase === 'concluida'

  if (emExtracao || emPersistencia) {
    const totalEtapas = Math.max(1, Number(jobNotaAtual.total_etapas || 1))
    const doneEtapas = Number(jobNotaAtual.etapas_concluidas || 0)
    const pct = emExtracao
      ? Math.min(95, Math.round((doneEtapas / totalEtapas) * 100))
      : Math.min(99, Math.round(((jobNotaAtual.itens_processados || 0) / Math.max(1, jobNotaAtual.total_itens || 1)) * 100))

    return (
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 sm:p-8 max-w-xl mx-auto shadow-sm space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#FFD60A] text-[#17140A] flex items-center justify-center shrink-0">
              <Loader2 size={20} className="animate-spin" />
            </div>
            <div>
              <BentoBadge>Fila em Segundo Plano</BentoBadge>
              <h2 className="text-lg font-bold text-[#1D1D1F] mt-1">
                {emExtracao ? 'Extraindo itens da nota...' : 'Gravando produtos e lotes no estoque...'}
              </h2>
              <p className="text-xs text-[#6E6E73]">{jobNotaAtual.titulo}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={descartandoLote}
            onClick={() => void handleDescartarLote(jobNotaAtual.id)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 px-3 py-2 text-xs font-semibold text-[#1D1D1F] hover:bg-gray-50 disabled:opacity-50"
          >
            <Square size={12} fill="currentColor" />
            <span>{descartandoLote ? 'Interrompendo...' : 'Interromper'}</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-semibold text-[#1D1D1F]">
            <span>
              {emExtracao
                ? `Etapa ${doneEtapas} de ${totalEtapas} • ${jobNotaAtual.total_itens || 0} item(ns) extraídos`
                : `${jobNotaAtual.itens_processados || 0} de ${jobNotaAtual.total_itens || 0} itens processados`}
            </span>
            <span className="tabular-nums">{pct}%</span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#F5F5F7] overflow-hidden">
            <div
              className="h-full bg-[#FFD60A] transition-all duration-300"
              style={{ width: `${Math.max(5, pct)}%` }}
            />
          </div>
        </div>

        <p className="text-xs text-[#6E6E73] leading-relaxed">
          Você pode navegar pelo sistema ou atender no caixa normalmente. Quando finalizar, o indicador discreto no canto da tela e a notificação avisarão.
        </p>
      </div>
    )
  }

  if (emRevisao || carregandoRevisao) {
    const qtdNovos = reviewItens.filter((i) => i.modo_acao === 'criar').length
    const qtdUpsert = reviewItens.filter((i) => i.modo_acao === 'atualizar_estoque').length
    const qtdGrades = reviewItens.filter((i) => i.dados_normalizados?.tipo === 'grade').length

    return (
      <div className="space-y-4 pb-8">
        <div className="bg-white rounded-3xl border border-black/[0.06] p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <BentoBadge>Revisão pré-cadastro</BentoBadge>
              <h2 className="text-lg sm:text-xl font-bold text-[#1D1D1F] mt-1">
                {jobNotaAtual?.titulo || 'Itens extraídos da nota'}
              </h2>
              <p className="text-xs text-[#6E6E73]">
                {reviewItens.length} linha(s) • {qtdNovos} novo(s) • {qtdUpsert} já existente(s) • {qtdGrades} grade(s)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start">
              <button
                type="button"
                disabled={descartandoLote}
                onClick={() =>
                  void handleDescartarLote(reviewJobId || jobNotaAtual?.id, {
                    recomecarArquivo: arquivoRetomadoRef.current,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
              >
                <RotateCcw size={13} />
                <span>
                  {descartandoLote ? 'Descartando...' : 'Descartar e recomeçar do zero'}
                </span>
              </button>
              <button
                type="button"
                disabled={descartandoLote}
                onClick={() => {
                  setReviewItens([])
                  setReviewJobId(null)
                  setRetomadoAviso(false)
                  arquivoRetomadoRef.current = null
                }}
                className="rounded-xl border border-black/10 px-3.5 py-2 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] disabled:opacity-50"
              >
                Voltar
              </button>
            </div>
          </div>

          {retomadoAviso && (
            <div className="rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] px-4 py-2.5 text-xs text-[#17140A]">
              Retomando a revisão pendente desta nota — os produtos ainda não foram gravados no estoque.
            </div>
          )}

          {avisoErro && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{avisoErro}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#F5F5F7] rounded-2xl p-3.5">
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                <Percent size={12} /> Margem / Markup em lote sobre custo
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {['50', '80', '100'].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      setMarkupLoteInput(pct)
                      aplicarMarkupEmLote(pct)
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-black/[0.08] hover:border-[#1D1D1F] text-xs font-bold text-[#1D1D1F]"
                  >
                    +{pct}%
                  </button>
                ))}
                <input
                  type="number"
                  min="0"
                  value={markupLoteInput}
                  onChange={(e) => setMarkupLoteInput(e.target.value)}
                  className="w-16 px-2 py-1.5 rounded-lg bg-white border border-black/[0.08] text-xs font-bold text-center"
                />
                <button
                  type="button"
                  onClick={() => aplicarMarkupEmLote()}
                  className="px-3 py-1.5 rounded-lg bg-[#1D1D1F] text-white text-xs font-bold hover:bg-black"
                >
                  Aplicar %
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73] block">
                Setor / Marca para itens sem categoria
              </label>
              <div className="flex flex-wrap gap-1.5">
                <select
                  value={setorPadraoId}
                  onChange={(e) => {
                    setSetorPadraoId(e.target.value)
                    setMarcaPadraoId('')
                  }}
                  className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-lg bg-white border border-black/[0.08] text-xs font-medium"
                >
                  <option value="">Setor...</option>
                  {setores.map((s) => (
                    <option key={s.id} value={s.id}>{s.nome}</option>
                  ))}
                </select>
                <select
                  value={marcaPadraoId}
                  onChange={(e) => setMarcaPadraoId(e.target.value)}
                  className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-lg bg-white border border-black/[0.08] text-xs font-medium"
                >
                  <option value="">Marca...</option>
                  {marcasFiltradasPadrao.map((m) => (
                    <option key={m.id} value={m.id}>{m.nome}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={aplicarCategoriaPadrao}
                  className="px-3 py-1.5 rounded-lg bg-white border border-black/15 text-xs font-bold text-[#1D1D1F] hover:bg-gray-50"
                >
                  Preencher
                </button>
              </div>
            </div>
          </div>
        </div>

        {carregandoRevisao ? (
          <div className="bg-white rounded-3xl p-10 text-center text-xs text-[#6E6E73]">
            <Loader2 size={20} className="animate-spin mx-auto mb-2" />
            Carregando itens para revisão...
          </div>
        ) : (
          <div className="space-y-3">
            {reviewItens.map((row) => {
              const dn = row.dados_normalizados || {}
              const isGrade = dn.tipo === 'grade'
              const fator = Math.max(0.0001, Number(row.fator_conversao || 1))
              const qtdConvertida = Math.round(Number(dn.quantidade || 0) * fator)
              const custoConvertido = Number(dn.preco_custo || 0) / fator

              return (
                <div
                  key={row.id}
                  className={`bg-white rounded-2xl border p-4 space-y-3 shadow-2xs ${
                    row.modo_acao === 'ignorar' ? 'opacity-55 border-black/[0.06]' : 'border-black/[0.08]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      {isGrade && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#1D1D1F] text-white px-2 py-0.5 text-[10px] font-bold uppercase">
                          <Layers size={11} /> Grade · {dn.variacoes?.length || 0}
                        </span>
                      )}
                      {row.produto_existente_id ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          Encontrado no catálogo ({dn.cruzamento_via || 'cadastro'}): {dn.produto_existente_nome}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-[#F5F5F7] px-2 py-0.5 text-[11px] font-semibold text-[#6E6E73]">
                          Novo item no catálogo
                        </span>
                      )}
                      {dn.ncm && (
                        <span className="text-[11px] font-mono text-[#86868B]">NCM {dn.ncm}</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        value={row.modo_acao}
                        onChange={(e) =>
                          atualizarItemRevisao(row.id, (r) => ({ ...r, modo_acao: e.target.value }))
                        }
                        className="rounded-lg border border-black/15 bg-[#FAFAFA] px-2.5 py-1 text-xs font-bold text-[#1D1D1F]"
                      >
                        {row.produto_existente_id && (
                          <option value="atualizar_estoque">Somar estoque / atualizar custo</option>
                        )}
                        <option value="criar">Criar novo item</option>
                        <option value="ignorar">Ignorar item</option>
                      </select>
                      <button
                        type="button"
                        disabled={excluindoItemId === row.id}
                        onClick={() => void handleExcluirItemRevisao(row.id)}
                        className="p-1.5 rounded-lg border border-black/10 text-[#6E6E73] hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors disabled:opacity-50"
                        title="Excluir item definitivamente"
                        aria-label="Excluir item"
                      >
                        {excluindoItemId === row.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Trash2 size={14} />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-4">
                      <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                        {isGrade ? 'Produto Pai' : 'Nome do Produto'}
                      </label>
                      <input
                        type="text"
                        value={isGrade ? (dn.nome_pai || dn.nome || '') : (dn.nome || '')}
                        onChange={(e) => {
                          const v = e.target.value
                          atualizarItemRevisao(row.id, (r) => ({
                            ...r,
                            dados_normalizados: { ...r.dados_normalizados, nome: v, nome_pai: v },
                          }))
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-black/10 text-xs font-semibold text-[#1D1D1F]"
                      />
                    </div>

                    {!isGrade && (
                      <>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                            Qtd ({dn.unidade_comercial || 'UN'})
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={dn.quantidade ?? 0}
                            onChange={(e) => {
                              const v = Number(e.target.value || 0)
                              atualizarItemRevisao(row.id, (r) => ({
                                ...r,
                                dados_normalizados: { ...r.dados_normalizados, quantidade: v },
                              }))
                            }}
                            className="w-full px-2.5 py-2 rounded-xl border border-black/10 text-xs font-semibold text-center"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                            Fator CX → UN
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={row.fator_conversao ?? 1}
                            onChange={(e) => {
                              const f = Math.max(1, Number(e.target.value || 1))
                              atualizarItemRevisao(row.id, (r) => ({ ...r, fator_conversao: f }))
                            }}
                            className="w-full px-2.5 py-2 rounded-xl border border-black/10 bg-[#FFFDF2] text-xs font-bold text-center"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                            Custo bruto
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={dn.preco_custo ?? 0}
                            onChange={(e) => {
                              const v = Number(e.target.value || 0)
                              atualizarItemRevisao(row.id, (r) => ({
                                ...r,
                                dados_normalizados: { ...r.dados_normalizados, preco_custo: v },
                              }))
                            }}
                            className="w-full px-2.5 py-2 rounded-xl border border-black/10 text-xs font-semibold text-right"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                            Venda UN (R$)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={dn.preco_venda ?? 0}
                            onChange={(e) => {
                              const v = Number(e.target.value || 0)
                              atualizarItemRevisao(row.id, (r) => ({
                                ...r,
                                dados_normalizados: { ...r.dados_normalizados, preco_venda: v },
                              }))
                            }}
                            className="w-full px-2.5 py-2 rounded-xl border border-black/10 text-xs font-bold text-right"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {!isGrade && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6E73] bg-[#F5F5F7] rounded-xl px-3 py-1.5">
                      <span>
                        Entrada convertida: <strong className="text-[#1D1D1F]">{qtdConvertida} UN</strong> • Custo unitário real:{' '}
                        <strong className="text-[#1D1D1F]">{formatBRL(custoConvertido)}</strong>
                      </span>
                      <span className="font-mono">{dn.codigo_barras || dn.sku || 'Sem EAN'}</span>
                    </div>
                  )}

                  {isGrade && Array.isArray(dn.variacoes) && (
                    <div className="rounded-xl border border-black/[0.06] divide-y divide-black/[0.05] overflow-hidden">
                      {dn.variacoes.map((v, vIdx) => (
                        <div key={vIdx} className="px-3 py-2 grid grid-cols-12 gap-2 items-center text-xs bg-[#FAFAFA]">
                          <span className="col-span-4 font-bold text-[#1D1D1F] truncate">
                            {v.variacao_label}
                          </span>
                          <input
                            type="number"
                            min="0"
                            value={v.quantidade ?? 0}
                            onChange={(e) => {
                              const q = Number(e.target.value || 0)
                              atualizarItemRevisao(row.id, (r) => ({
                                ...r,
                                dados_normalizados: {
                                  ...r.dados_normalizados,
                                  variacoes: r.dados_normalizados.variacoes.map((vr, i) =>
                                    i === vIdx ? { ...vr, quantidade: q } : vr,
                                  ),
                                },
                              }))
                            }}
                            className="col-span-2 px-2 py-1 rounded-lg border border-black/10 bg-white text-center font-semibold"
                            title="Quantidade"
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={v.preco_custo ?? 0}
                            onChange={(e) => {
                              const c = Number(e.target.value || 0)
                              atualizarItemRevisao(row.id, (r) => ({
                                ...r,
                                dados_normalizados: {
                                  ...r.dados_normalizados,
                                  variacoes: r.dados_normalizados.variacoes.map((vr, i) =>
                                    i === vIdx ? { ...vr, preco_custo: c } : vr,
                                  ),
                                },
                              }))
                            }}
                            className="col-span-3 px-2 py-1 rounded-lg border border-black/10 bg-white text-right font-medium"
                            title="Custo (R$)"
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={v.preco_venda ?? 0}
                            onChange={(e) => {
                              const pv = Number(e.target.value || 0)
                              atualizarItemRevisao(row.id, (r) => ({
                                ...r,
                                dados_normalizados: {
                                  ...r.dados_normalizados,
                                  variacoes: r.dados_normalizados.variacoes.map((vr, i) =>
                                    i === vIdx ? { ...vr, preco_venda: pv } : vr,
                                  ),
                                },
                              }))
                            }}
                            className="col-span-3 px-2 py-1 rounded-lg border border-black/10 bg-white text-right font-bold"
                            title="Venda (R$)"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        <div className="sticky bottom-0 pt-2">
          <button
            type="button"
            disabled={confirmandoRevisao || reviewItens.length === 0}
            onClick={() => void enviarParaFilaCadastro()}
            className="w-full py-4 rounded-2xl bg-[#1D1D1F] hover:bg-black text-white font-bold text-sm flex items-center justify-center gap-2 shadow-xl disabled:opacity-50"
          >
            {confirmandoRevisao ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>Enfileirando cadastro...</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={17} />
                <span>Enviar para Fila de Cadastro ({reviewItens.filter((i) => i.modo_acao !== 'ignorar').length})</span>
              </>
            )}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full max-w-2xl mx-auto space-y-4 pb-6">
      {lotesPendentesNota.length > 0 && (
        <div className="bg-white rounded-3xl border border-amber-200 p-4 sm:p-5 space-y-3 shadow-xs">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
              Lotes pendentes ou com falha ({lotesPendentesNota.length})
            </p>
            <p className="text-xs text-[#6E6E73]">
              Notas aguardando revisão antes da gravação no estoque ou que falharam durante a extração.
            </p>
          </div>
          <div className="space-y-2">
            {lotesPendentesNota.map((job) => {
              const isErro = job.fase === 'erro'
              return (
                <div
                  key={job.id}
                  className="rounded-2xl border border-black/[0.07] bg-[#FAFAFA] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isErro
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-[#FFF3BF] text-[#17140A]'
                        }`}
                      >
                        {isErro ? 'Falhou' : 'Aguardando revisão'}
                      </span>
                      <p className="text-xs font-bold text-[#1D1D1F] truncate">{job.titulo}</p>
                    </div>
                    <p className="text-[11px] text-[#6E6E73] mt-0.5 truncate">
                      {isErro
                        ? (job.erro_mensagem || 'Falha ao extrair os produtos do documento.')
                        : `${job.total_itens || 0} item(ns) aguardando confirmação`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!isErro && (
                      <button
                        type="button"
                        disabled={carregandoRevisao || descartandoLote}
                        onClick={() => void carregarItensRevisao(job.id, { retomado: true })}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-white px-3 py-2 text-xs font-bold disabled:opacity-50"
                      >
                        {carregandoRevisao ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Play size={12} fill="currentColor" />
                        )}
                        <span>Continuar revisão</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={descartandoLote}
                      onClick={() => void handleDescartarLote(job.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-[#6E6E73] px-3 py-2 text-xs font-semibold disabled:opacity-50"
                    >
                      {descartandoLote ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Trash2 size={13} />
                      )}
                      <span>Descartar</span>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {concluidaNota && (
        <div className="rounded-3xl bg-white border border-emerald-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-[#1D1D1F]">
                Último lote concluído: {jobNotaAtual.itens_sucesso || 0} item(ns) gravado(s)
              </p>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                {jobNotaAtual.itens_erro > 0
                  ? `${jobNotaAtual.itens_erro} item(ns) falharam isoladamente.`
                  : 'Todos os produtos estão no estoque.'}
                {jobNotaAtual.itens_pendentes_revisao > 0
                  ? ` (${jobNotaAtual.itens_pendentes_revisao} marcado(s) como pendência pós-importação)`
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {jobNotaAtual.itens_erro > 0 && (
              <button
                type="button"
                onClick={() => void retentarErrosImportacao(jobNotaAtual.id)}
                className="inline-flex items-center gap-1 rounded-xl bg-amber-100 text-amber-900 px-3 py-2 text-xs font-bold"
              >
                <RefreshCw size={13} /> Retentar falhas
              </button>
            )}
            {jobNotaAtual.itens_pendentes_revisao > 0 && (
              <button
                type="button"
                onClick={() => navigate('/cadastro-produto?pendencias=1')}
                className="inline-flex items-center gap-1 rounded-xl bg-[#FFD60A] text-[#17140A] px-3 py-2 text-xs font-bold"
              >
                Revisar pendências <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-black/[0.06] shadow-sm text-center space-y-5">
        <div className="w-14 h-14 bg-[#F5F5F7] rounded-2xl flex items-center justify-center text-[#1D1D1F] mx-auto">
          <FileCode2 size={28} />
        </div>

        <div>
          <div className="flex justify-center mb-2">
            <BentoBadge>Code-First XML + Fila Dupla</BentoBadge>
          </div>
          <h2 className="text-2xl font-bold text-[#1D1D1F] tracking-tight">
            Importar nota / XML / PDF
          </h2>
          <p className="text-xs sm:text-sm text-[#6E6E73] mt-1.5 max-w-md mx-auto">
            XML de NF-e é lido instantaneamente por código (zero IA). PDFs multipáginas e fotos passam por fila fatiada com proteção anti-duplicidade SHA-256.
          </p>
        </div>

        {avisoErro && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-left text-xs text-amber-900 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
              <span className="font-medium">{avisoErro}</span>
            </div>
            {duplicadoInfo?.sha256_hash && (
              <p className="text-[11px] font-mono text-amber-800 pl-6">
                Hash SHA-256: {duplicadoInfo.sha256_hash.slice(0, 16)}…
              </p>
            )}
            {arquivoDuplicadoConcluido?.file && (
              <div className="pl-6 flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={verificandoArquivo || enviandoFila}
                  onClick={handleAdicionarArquivoForcado}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-white px-3.5 py-2 text-xs font-bold disabled:opacity-50"
                >
                  <RefreshCw size={13} />
                  <span>Reimportar mesmo assim</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Input dedicado exclusivo para Documentos (XML e PDF) — não aciona câmera/filmadora no Android */}
        <input
          type="file"
          accept=".xml,.pdf,application/xml,text/xml,application/pdf"
          multiple
          ref={docFileInputRef}
          onChange={(e) => void handleSelecionarArquivos(e)}
          className="hidden"
        />

        {/* Input dedicado para Fotos da Nota na galeria (sem capture) */}
        <input
          type="file"
          accept="image/*"
          multiple
          ref={photoFileInputRef}
          onChange={(e) => void handleSelecionarArquivos(e)}
          className="hidden"
        />

        {verificandoArquivo && (
          <div className="rounded-2xl border border-black/[0.08] bg-[#FFFDF2] px-4 py-3 text-xs font-semibold text-[#1D1D1F] flex items-center justify-center gap-2">
            <Loader2 size={15} className="animate-spin text-[#B58900]" />
            <span>{statusLeitura || 'Lendo arquivo...'}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
          <button
            type="button"
            disabled={verificandoArquivo || enviandoFila}
            onClick={() => docFileInputRef.current?.click()}
            className="flex-1 py-3.5 px-4 rounded-2xl bg-[#1D1D1F] hover:bg-black text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {verificandoArquivo ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>{statusLeitura || 'Lendo arquivo...'}</span>
              </>
            ) : (
              <>
                <Upload size={17} />
                <span>Selecionar XML ou PDF</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={verificandoArquivo || enviandoFila}
            onClick={() => photoFileInputRef.current?.click()}
            className="py-3.5 px-4 rounded-2xl bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.08] text-[#1D1D1F] font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <ImagePlus size={16} />
            <span>Fotos da nota</span>
          </button>
          <button
            type="button"
            onClick={onVoltar}
            className="py-3.5 px-4 rounded-2xl bg-[#F5F5F7] hover:bg-[#EBEBED] text-[#6E6E73] hover:text-[#1D1D1F] font-semibold text-sm"
          >
            Voltar ao Chat
          </button>
        </div>

        {arquivosFila.length > 0 && (
          <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-4 text-left space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#6E6E73]">
                Prontos para fila ({arquivosFila.length})
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                <ShieldCheck size={13} /> Verificado contra duplicidade
              </span>
            </div>

            <div className="space-y-2 max-h-48 overflow-y-auto">
              {arquivosFila.map((item) => (
                <div
                  key={item.id}
                  className="bg-white rounded-xl px-3 py-2 border border-black/[0.06] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText size={16} className="text-[#1D1D1F] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1D1D1F] truncate">{item.name}</p>
                      <p className="text-[10px] font-mono text-[#86868B] truncate">
                        {item.isXml ? 'XML NF-e' : item.isPdf ? 'PDF' : 'Imagem'} • {formatFileSize(item.size)} • SHA {item.sha256.slice(0, 10)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setArquivosFila((prev) => prev.filter((a) => a.id !== item.id))}
                    className="p-1 text-[#86868B] hover:text-rose-600 shrink-0"
                    aria-label="Remover arquivo"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              disabled={enviandoFila}
              onClick={() => void handleIniciarExtracao()}
              className="w-full py-3.5 rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] text-[#17140A] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {enviandoFila ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Iniciando fila de extração...</span>
                </>
              ) : (
                <span>Iniciar Extração e Revisão ({arquivosFila.length})</span>
              )}
            </button>
          </div>
        )}
      </div>

      {historicoNotas.length > 0 && (
        <div className="bg-white rounded-3xl border border-black/[0.06] overflow-hidden">
          <button
            type="button"
            onClick={() => setHistoricoAberto((p) => !p)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-bold text-[#1D1D1F] hover:bg-[#FAFAFA]"
          >
            <span className="inline-flex items-center gap-2">
              <History size={15} /> Notas importadas e tags SHA-256 ({historicoNotas.length})
            </span>
            <span className="text-[#6E6E73]">{historicoAberto ? 'Ocultar' : 'Exibir'}</span>
          </button>

          {historicoAberto && (
            <div className="border-t border-black/[0.06] divide-y divide-black/[0.05]">
              {historicoNotas.map((arq) => (
                <div key={arq.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1D1D1F] truncate">{arq.nome_arquivo}</p>
                    <p className="text-[11px] font-mono text-[#86868B] truncate">
                      {new Date(arq.criado_em).toLocaleString('pt-BR')} • SHA {String(arq.sha256_hash || '').slice(0, 12)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="inline-block rounded-full bg-[#F5F5F7] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#1D1D1F]">
                      {arq.status}
                    </span>
                    <p className="text-[11px] text-[#6E6E73] mt-0.5">{arq.total_itens} item(ns)</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
