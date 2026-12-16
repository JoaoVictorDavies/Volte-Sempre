import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  FileSpreadsheet,
  History,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react'
import { authorizedFetch } from '../services/apiAuth'
import { useAuth } from '../context/useAuth'
import { useBentoJobs } from '../context/useBentoJobs'
import { getCurrentOneSignalSubscriptionId } from '../services/onesignal'
import { BentoBadge } from './BentoIdentity'
import {
  computeFileSha256,
  uploadImportFileToBackupStorage,
} from '../utils/mediaUpload'

const ALLOWED_EXTERNAL_EXT_RE = /\.(csv|tsv|txt|json|ndjson|sql)$/i

const CANONICAL_FIELDS = [
  { key: 'nome', label: 'Nome do Produto', required: true },
  { key: 'preco_venda', label: 'Preço de Venda', required: true },
  { key: 'preco_custo', label: 'Preço de Custo', required: false },
  { key: 'estoque', label: 'Quantidade / Estoque', required: false },
  { key: 'codigo_barras', label: 'Código de Barras (EAN)', required: false },
  { key: 'sku', label: 'SKU / Cód. Interno', required: false },
  { key: 'setor', label: 'Setor / Categoria', required: false },
  { key: 'marca', label: 'Marca / Fabricante', required: false },
  { key: 'ncm', label: 'NCM', required: false },
  { key: 'data_validade', label: 'Data de Validade', required: false },
  { key: 'produto_pai', label: 'Produto Pai (Grade)', required: false },
  { key: 'tamanho', label: 'Tamanho / Numeração', required: false },
  { key: 'cor', label: 'Cor / Acabamento', required: false },
  { key: 'voltagem', label: 'Voltagem', required: false },
  { key: 'variacao', label: 'Variação Genérica', required: false },
]

async function callImportApi(body) {
  const response = await authorizedFetch('/api/bento-tarefas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const err = new Error(data?.error || 'Falha ao processar arquivo de sistema externo.')
    err.status = response.status
    err.data = data
    throw err
  }
  return data
}

export default function ImportarSistemaExterno({ onVoltar }) {
  const navigate = useNavigate()
  const { profile, user } = useAuth()
  const {
    localDeviceId,
    importJobs,
    importArquivos,
    upsertImportJobLocal,
    recarregarImportacoes,
    cancelarImportacao,
    retentarErrosImportacao,
  } = useBentoJobs()

  const fileRef = useRef(null)
  const arquivoRetomadoRef = useRef(null)
  const [analisando, setAnalisando] = useState(false)
  const [statusLeitura, setStatusLeitura] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [descartandoJobId, setDescartandoJobId] = useState(null)
  const [abrindoJobId, setAbrindoJobId] = useState(null)
  const [erro, setErro] = useState('')
  const [duplicadoInfo, setDuplicadoInfo] = useState(null)
  const [arquivoDuplicadoConcluido, setArquivoDuplicadoConcluido] = useState(null)
  const [retomadoAviso, setRetomadoAviso] = useState(false)

  const [analiseData, setAnaliseData] = useState(null)
  const [mapaColunas, setMapaColunas] = useState({})
  const [agruparGrade, setAgruparGrade] = useState(true)
  const [markupPct, setMarkupPct] = useState('0')
  const [custoPctSobreVenda, setCustoPctSobreVenda] = useState('0')
  const [exigirCustoPendente, setExigirCustoPendente] = useState(false)
  const [gruposEditaveis, setGruposEditaveis] = useState({})
  const [avancadoAberto, setAvancadoAberto] = useState(false)
  const [modoDuplicados, setModoDuplicados] = useState('atualizar_estoque')
  const [historicoAberto, setHistoricoAberto] = useState(false)

  const aplicarEstadoAnalise = (res) => {
    const mapping = res?.mapa_colunas || {}
    const listaGrupos = Array.isArray(res?.resumo_grupos)
      ? res.resumo_grupos
      : (Array.isArray(res?.diagnostico?.resumo_grupos) ? res.diagnostico.resumo_grupos : [])
    const nextGrupos = {}
    for (const g of listaGrupos) {
      if (g?.key) {
        nextGrupos[g.key] = {
          marca: g.marca || 'Diversos',
          setor: g.setor || 'Geral',
        }
      }
    }
    setAnaliseData(res)
    setMapaColunas(mapping)
    setAgruparGrade(Boolean(res?.diagnostico?.grade_detected))
    setExigirCustoPendente(false)
    setCustoPctSobreVenda('0')
    setGruposEditaveis(nextGrupos)
    setAvancadoAberto(!mapping.nome || !mapping.preco_venda)
  }

  const jobSistemaAtual = useMemo(
    () => importJobs.find((j) => j.tipo === 'sistema' && j.fase !== 'cancelada') || null,
    [importJobs],
  )

  const lotesPendentesSistema = useMemo(
    () => (importJobs || []).filter((j) => j.tipo === 'sistema' && (j.fase === 'revisao' || j.fase === 'erro')),
    [importJobs],
  )

  const historicoSistema = useMemo(
    () => (importArquivos || []).filter((a) => String(a.tipo_origem || '').startsWith('sistema_')),
    [importArquivos],
  )

  const abrirRevisaoSistema = async (jobId, { retomado = true, fileOverride = null } = {}) => {
    if (!jobId) return
    setErro('')
    setAbrindoJobId(jobId)
    try {
      const res = await callImportApi({ action: 'import_obter_analise_sistema', job_id: jobId })
      arquivoRetomadoRef.current = fileOverride
      setRetomadoAviso(Boolean(retomado))
      aplicarEstadoAnalise(res)
      if (res?.job) upsertImportJobLocal(res.job)
    } catch (err) {
      setErro(err?.message || 'Não foi possível retomar a revisão deste arquivo.')
    } finally {
      setAbrindoJobId(null)
    }
  }

  const processarArquivoSistema = async (file, { forcarReimportacao = false } = {}) => {
    if (!file || !profile?.loja_id || !user?.id) return

    setErro('')
    setDuplicadoInfo(null)
    setArquivoDuplicadoConcluido(null)
    setRetomadoAviso(false)

    if (!ALLOWED_EXTERNAL_EXT_RE.test(String(file.name || ''))) {
      setErro(`Formato não suportado em "${file.name}". Selecione um arquivo .csv, .tsv, .txt, .json, .ndjson ou .sql.`)
      return
    }

    setAnalisando(true)
    setStatusLeitura(`Lendo arquivo "${file.name}"...`)

    try {
      const sha256 = await computeFileSha256(file)

      if (!forcarReimportacao) {
        setStatusLeitura('Verificando histórico do arquivo...')
        const dupRes = await callImportApi({
          action: 'import_verificar_hash',
          sha256_hash: sha256,
        })

        if (dupRes?.estado === 'retomar_revisao' && dupRes?.job?.id) {
          setStatusLeitura('Retomando revisão pendente deste arquivo...')
          await abrirRevisaoSistema(dupRes.job.id, { retomado: true, fileOverride: file })
          return
        }

        if (dupRes?.estado === 'em_persistencia' && dupRes?.job) {
          upsertImportJobLocal(dupRes.job)
          return
        }

        if (dupRes?.duplicado) {
          setDuplicadoInfo(dupRes.importacao_anterior)
          setArquivoDuplicadoConcluido(file)
          setErro(
            `O arquivo "${file.name}" já foi importado e gravado no estoque em ${dupRes.importacao_anterior?.data_formatada || 'data anterior'}.`,
          )
          return
        }
      }

      setStatusLeitura('Enviando documento para o backup auxiliar...')
      const uploaded = await uploadImportFileToBackupStorage({
        file,
        lojaId: profile.loja_id,
        userId: user.id,
        optimizeIfImage: false,
      })

      setStatusLeitura('Analisando amostra e colunas...')
      const res = await callImportApi({
        action: 'import_analisar_sistema',
        ...uploaded,
        forcar_reimportacao: Boolean(forcarReimportacao),
        dispositivo_id: localDeviceId,
        onesignal_subscription_id: getCurrentOneSignalSubscriptionId(),
      })

      if (res?.retomado && res?.em_persistencia && res?.job) {
        upsertImportJobLocal(res.job)
        return
      }

      arquivoRetomadoRef.current = file
      setRetomadoAviso(Boolean(res?.retomado))
      aplicarEstadoAnalise(res)
      if (res?.job) upsertImportJobLocal(res.job)
      void recarregarImportacoes()
    } catch (err) {
      if (err?.data?.duplicado) {
        setDuplicadoInfo(err.data.importacao_anterior || null)
        setArquivoDuplicadoConcluido(file)
      }
      setErro(err?.message || 'Não foi possível analisar o arquivo enviado.')
    } finally {
      setAnalisando(false)
      setStatusLeitura('')
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const handleSelecionarArquivo = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    await processarArquivoSistema(file, { forcarReimportacao: false })
  }

  const handleDescartarJobSistema = async (jobId, { recomecarArquivo = null } = {}) => {
    if (!jobId || descartandoJobId) return
    setErro('')
    setDescartandoJobId(jobId)
    try {
      await cancelarImportacao(jobId)
      if (analiseData?.job?.id === jobId) {
        setAnaliseData(null)
        setRetomadoAviso(false)
      }
      arquivoRetomadoRef.current = null
    } catch (err) {
      setErro(err?.message || 'Não foi possível descartar o lote.')
      return
    } finally {
      setDescartandoJobId(null)
    }

    if (recomecarArquivo) {
      await processarArquivoSistema(recomecarArquivo, { forcarReimportacao: true })
    }
  }

  const handleIniciarCargaEmFila = async () => {
    const targetJobId = analiseData?.job?.id
    if (!targetJobId || confirmando) return
    if (!mapaColunas.nome) {
      setErro('Selecione qual coluna do arquivo representa o Nome do Produto antes de continuar.')
      return
    }

    setErro('')
    setConfirmando(true)
    try {
      const res = await callImportApi({
        action: 'import_confirmar_sistema',
        job_id: targetJobId,
        mapa_colunas: mapaColunas,
        agrupar_grade: agruparGrade,
        markup_pct: Math.max(0, Number(String(markupPct || 0).replace(',', '.')) || 0),
        custo_pct_sobre_venda: Math.max(0, Math.min(100, Number(String(custoPctSobreVenda || 0).replace(',', '.')) || 0)),
        exigir_custo_pendente: exigirCustoPendente,
        ajustes_grupos: gruposEditaveis,
        modo_duplicados: modoDuplicados,
      })
      if (res?.job) {
        upsertImportJobLocal(res.job)
      }
      setAnaliseData(null)
    } catch (err) {
      setErro(err?.message || 'Erro ao iniciar a fila de importação em lotes.')
    } finally {
      setConfirmando(false)
    }
  }

  // =========================================================================
  // TELA DE PROGRESSO DA FILA DE CARGA (+2.000 ITENS)
  // =========================================================================
  if (jobSistemaAtual?.fase === 'persistencia') {
    const pct = Math.min(
      99,
      Math.round(((jobSistemaAtual.itens_processados || 0) / Math.max(1, jobSistemaAtual.total_itens || 1)) * 100),
    )

    return (
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 sm:p-8 max-w-xl mx-auto shadow-sm space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#FFD60A] text-[#17140A] flex items-center justify-center shrink-0">
              <Loader2 size={20} className="animate-spin" />
            </div>
            <div>
              <BentoBadge>Migração em Fila Progressiva</BentoBadge>
              <h2 className="text-lg font-bold text-[#1D1D1F] mt-1">
                Importando estoque em lotes seguros...
              </h2>
              <p className="text-xs text-[#6E6E73]">{jobSistemaAtual.titulo}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              setErro('')
              try {
                await cancelarImportacao(jobSistemaAtual.id)
              } catch (err) {
                setErro(err?.message || 'Não foi possível interromper a importação.')
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 px-3 py-2 text-xs font-semibold text-[#1D1D1F] hover:bg-gray-50"
          >
            <Square size={12} fill="currentColor" />
            <span>Interromper</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-semibold text-[#1D1D1F]">
            <span>
              {jobSistemaAtual.itens_processados || 0} de {jobSistemaAtual.total_itens || 0} registros
            </span>
            <span className="tabular-nums">{pct}%</span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#F5F5F7] overflow-hidden">
            <div
              className="h-full bg-[#FFD60A] transition-all duration-300"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="rounded-xl bg-[#F5F5F7] p-2.5">
            <p className="text-[10px] font-bold uppercase text-[#6E6E73]">Salvos</p>
            <p className="text-base font-extrabold text-emerald-700 tabular-nums">
              {jobSistemaAtual.itens_sucesso || 0}
            </p>
          </div>
          <div className="rounded-xl bg-[#F5F5F7] p-2.5">
            <p className="text-[10px] font-bold uppercase text-[#6E6E73]">P/ Revisar</p>
            <p className="text-base font-extrabold text-amber-700 tabular-nums">
              {jobSistemaAtual.itens_pendentes_revisao || 0}
            </p>
          </div>
          <div className="rounded-xl bg-[#F5F5F7] p-2.5">
            <p className="text-[10px] font-bold uppercase text-[#6E6E73]">Falhas isoladas</p>
            <p className="text-base font-extrabold text-rose-700 tabular-nums">
              {jobSistemaAtual.itens_erro || 0}
            </p>
          </div>
        </div>

        <p className="text-xs text-[#6E6E73] leading-relaxed">
          O arquivo original e todas as colunas excedentes já estão salvos no Backup Auxiliar. A carga continua rodando mesmo se você trocar de tela ou fechar a aba.
        </p>
      </div>
    )
  }

  // =========================================================================
  // TELA DE REVISÃO LIMPA + CLASSIFICAÇÃO SEMÂNTICA POR IA
  // =========================================================================
  if (analiseData?.job) {
    const diag = analiseData.diagnostico || {}
    const visibleHeaders = analiseData.visible_headers || analiseData.headers || []
    const resumoGrupos = Array.isArray(analiseData.resumo_grupos)
      ? analiseData.resumo_grupos
      : (Array.isArray(diag.resumo_grupos) ? diag.resumo_grupos : [])
    const temCusto = Boolean(analiseData.tem_custo_no_arquivo ?? diag.tem_custo_no_arquivo)

    return (
      <div className="space-y-4 pb-8">
        <div className="bg-white rounded-3xl border border-black/[0.06] p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <BentoBadge>Catálogo Pronto para Importar</BentoBadge>
              <h2 className="text-xl font-bold text-[#1D1D1F] mt-1">
                {analiseData.arquivo?.nome_arquivo}
              </h2>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                <strong>{diag.total_linhas || 0}</strong> produto(s) detectado(s)
                {diag.usado_ia_classificacao
                  ? ' • Marcas e setores organizados pela IA'
                  : ' • Estrutura identificada automaticamente'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start">
              <button
                type="button"
                disabled={descartandoJobId === analiseData.job.id}
                onClick={() =>
                  void handleDescartarJobSistema(analiseData.job.id, {
                    recomecarArquivo: arquivoRetomadoRef.current,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
              >
                <RotateCcw size={13} />
                <span>
                  {descartandoJobId === analiseData.job.id
                    ? 'Descartando...'
                    : 'Descartar e recomeçar'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnaliseData(null)
                  setRetomadoAviso(false)
                  arquivoRetomadoRef.current = null
                }}
                className="rounded-xl border border-black/10 px-3.5 py-2 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                Voltar
              </button>
            </div>
          </div>

          {retomadoAviso && (
            <div className="rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] px-4 py-2.5 text-xs text-[#17140A]">
              Retomando a revisão pendente deste arquivo — os produtos ainda não foram gravados no estoque.
            </div>
          )}

          {erro && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{erro}</span>
            </div>
          )}

          {(!mapaColunas.nome || !mapaColunas.preco_venda) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-1.5">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle size={14} /> Precisamos confirmar alguma coluna essencial
              </p>
              <p>
                {!mapaColunas.nome && '• Nome do produto ainda não foi identificado. '}
                {!mapaColunas.preco_venda && '• Coluna de preço de venda não identificada automaticamente.'}
              </p>
            </div>
          )}

          {/* Resumo Semântico Agrupado de Marcas e Setores */}
          <div className="rounded-2xl border border-black/[0.08] bg-[#FAFAFA] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-xs font-bold text-[#1D1D1F] flex items-center gap-1.5">
                  <Sparkles size={14} className="text-[#B8860B]" />
                  <span>Marcas e Setores identificados ({resumoGrupos.length})</span>
                </p>
                <p className="text-[11px] text-[#6E6E73] mt-0.5">
                  Revise ou renomeie rapidamente abaixo. Nenhum código técnico ou UUID será gravado.
                </p>
              </div>
              {diag.usado_ia_classificacao && (
                <span className="rounded-full bg-[#FFF3BF] px-2.5 py-0.5 text-[10px] font-bold text-[#17140A]">
                  Classificação Semântica IA
                </span>
              )}
            </div>

            {resumoGrupos.length === 0 ? (
              <p className="text-xs text-[#6E6E73]">
                Nenhum agrupamento encontrado — os produtos serão organizados automaticamente durante a gravação.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {resumoGrupos.map((g) => {
                  const edited = gruposEditaveis[g.key] || { marca: g.marca, setor: g.setor }
                  return (
                    <div
                      key={g.key}
                      className="rounded-xl bg-white border border-black/[0.06] p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                    >
                      <div className="sm:col-span-6 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-[#1D1D1F] text-white px-2 py-0.5 text-[10px] font-bold tabular-nums shrink-0">
                            {g.quantidade} {g.quantidade === 1 ? 'item' : 'itens'}
                          </span>
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#86868B]">
                            {g.origem === 'ia' ? 'Sugerido por IA' : g.origem === 'arquivo' ? 'Do arquivo' : 'Padrão'}
                          </span>
                        </div>
                        {Array.isArray(g.exemplos) && g.exemplos.length > 0 && (
                          <p className="text-[11px] text-[#6E6E73] truncate mt-1">
                            {g.exemplos.join(' • ')}
                          </p>
                        )}
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold uppercase text-[#86868B] mb-0.5">
                          Marca
                        </label>
                        <input
                          type="text"
                          value={edited.marca}
                          onChange={(e) => {
                            const val = e.target.value
                            setGruposEditaveis((prev) => ({
                              ...prev,
                              [g.key]: { ...edited, marca: val },
                            }))
                          }}
                          className="w-full rounded-lg border border-black/10 bg-[#FAFAFA] focus:bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1D1D1F] outline-none"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold uppercase text-[#86868B] mb-0.5">
                          Setor
                        </label>
                        <input
                          type="text"
                          value={edited.setor}
                          onChange={(e) => {
                            const val = e.target.value
                            setGruposEditaveis((prev) => ({
                              ...prev,
                              [g.key]: { ...edited, setor: val },
                            }))
                          }}
                          className="w-full rounded-lg border border-black/10 bg-[#FAFAFA] focus:bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1D1D1F] outline-none"
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Configurações Essenciais e Controle Inteligente de Pendências */}
          <div className="rounded-2xl bg-[#F5F5F7] p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                  Produtos já cadastrados na loja
                </label>
                <select
                  value={modoDuplicados}
                  onChange={(e) => setModoDuplicados(e.target.value)}
                  className="w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-semibold text-[#1D1D1F]"
                >
                  <option value="atualizar_estoque">Somar estoque / atualizar preço</option>
                  <option value="ignorar">Pular duplicados (manter atual)</option>
                </select>
              </div>

              {!temCusto ? (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                    Estimar custo (% da venda) — opcional
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={custoPctSobreVenda}
                    onChange={(e) => setCustoPctSobreVenda(e.target.value)}
                    placeholder="0 = manter zerado"
                    className="w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-bold text-[#1D1D1F]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                    Markup (%) se venda = 0
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={markupPct}
                    onChange={(e) => setMarkupPct(e.target.value)}
                    className="w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs font-bold text-[#1D1D1F]"
                  />
                </div>
              )}
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={exigirCustoPendente}
                onChange={(e) => setExigirCustoPendente(e.target.checked)}
                className="rounded mt-0.5"
              />
              <div>
                <span className="font-semibold text-[#1D1D1F] block">
                  Exigir preço de custo como pendência
                </span>
                <span className="text-[11px] text-[#6E6E73]">
                  {temCusto
                    ? 'O arquivo já contém custos. Marque apenas se quiser revisar itens que estiverem com custo R$ 0,00.'
                    : 'Este arquivo não trouxe custos preenchidos. Mantendo desmarcado, produtos completos (nome, venda e código de barras) entram prontos no catálogo.'}
                </span>
              </div>
            </label>
          </div>

          {/* Painel Recolhido por Padrão: Mapeamento Avançado de Colunas */}
          <div className="rounded-2xl border border-black/[0.08] overflow-hidden">
            <button
              type="button"
              onClick={() => setAvancadoAberto((prev) => !prev)}
              className="w-full px-4 py-3 bg-[#FAFAFA] hover:bg-[#F5F5F7] flex items-center justify-between text-xs font-bold text-[#1D1D1F] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal size={14} className="text-[#6E6E73]" />
                <span>Ajustar mapeamento de colunas (avançado)</span>
              </span>
              {avancadoAberto ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>

            {avancadoAberto && (
              <div className="p-4 space-y-4 bg-white border-t border-black/[0.06]">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {CANONICAL_FIELDS.map((field) => (
                    <div key={field.key} className="rounded-xl border border-black/[0.07] bg-[#FAFAFA] p-2.5">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#6E6E73] mb-1">
                        {field.label} {field.required ? '*' : ''}
                      </label>
                      <select
                        value={mapaColunas[field.key] || ''}
                        onChange={(e) => {
                          const val = e.target.value
                          setMapaColunas((prev) => ({
                            ...prev,
                            [field.key]: val || null,
                          }))
                        }}
                        className="w-full rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1D1D1F]"
                      >
                        <option value="">Não importar</option>
                        {visibleHeaders.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#F5F5F7] rounded-xl p-3 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#1D1D1F]">
                    <input
                      type="checkbox"
                      checked={agruparGrade}
                      onChange={(e) => setAgruparGrade(e.target.checked)}
                      className="rounded"
                    />
                    <span className="inline-flex items-center gap-1">
                      <Layers size={14} /> Agrupar Grade (Pai + SKUs)
                    </span>
                  </label>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                      Markup (%) caso venda = 0
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={markupPct}
                      onChange={(e) => setMarkupPct(e.target.value)}
                      className="w-full rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                </div>

                {Array.isArray(analiseData.sample_rows) && analiseData.sample_rows.length > 0 && visibleHeaders.length > 0 && (
                  <div className="rounded-xl border border-black/[0.08] overflow-hidden">
                    <div className="px-3 py-2 bg-[#FAFAFA] border-b border-black/[0.06] text-[11px] font-bold text-[#1D1D1F]">
                      Amostra do arquivo ({Math.min(5, analiseData.sample_rows.length)} linhas)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#F5F5F7] text-[#6E6E73]">
                          <tr>
                            {visibleHeaders.slice(0, 6).map((h) => (
                              <th key={h} className="px-3 py-1.5 font-semibold whitespace-nowrap">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.05]">
                          {analiseData.sample_rows.slice(0, 5).map((r, rIdx) => (
                            <tr key={rIdx}>
                              {visibleHeaders.slice(0, 6).map((h) => (
                                <td key={h} className="px-3 py-1.5 text-[#1D1D1F] max-w-[160px] truncate">
                                  {String(r[h] ?? '')}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={confirmando}
            onClick={() => void handleIniciarCargaEmFila()}
            className="w-full py-4 rounded-2xl bg-[#1D1D1F] hover:bg-black text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
          >
            {confirmando ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>Montando fila de {diag.total_linhas || 0} itens...</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={17} />
                <span>Confirmar e Importar ({diag.total_linhas || 0} produtos)</span>
              </>
            )}
          </button>
        </div>
      </div>
    )
  }

  // =========================================================================
  // TELA INICIAL: UPLOAD + RESULTADO + HISTÓRICO SHA-256
  // =========================================================================
  return (
    <div className="w-full max-w-2xl mx-auto space-y-4 pb-6">
      {jobSistemaAtual?.fase === 'concluida' && (
        <div className="rounded-3xl bg-white border border-emerald-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-[#1D1D1F]">
                Migração concluída: {jobSistemaAtual.itens_sucesso || 0} item(ns) importado(s)
              </p>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                {jobSistemaAtual.itens_erro > 0
                  ? `${jobSistemaAtual.itens_erro} item(ns) falharam isoladamente.`
                  : 'Carga finalizada sem falhas.'}
                {jobSistemaAtual.itens_pendentes_revisao > 0
                  ? ` • ${jobSistemaAtual.itens_pendentes_revisao} com pendências pós-importação.`
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {jobSistemaAtual.itens_erro > 0 && (
              <button
                type="button"
                onClick={() => void retentarErrosImportacao(jobSistemaAtual.id)}
                className="inline-flex items-center gap-1 rounded-xl bg-amber-100 text-amber-900 px-3 py-2 text-xs font-bold"
              >
                <RefreshCw size={13} /> Retentar falhas
              </button>
            )}
            {jobSistemaAtual.itens_pendentes_revisao > 0 && (
              <button
                type="button"
                onClick={() => navigate('/cadastro-produto?pendencias=1')}
                className="inline-flex items-center gap-1 rounded-xl bg-[#FFD60A] text-[#17140A] px-3 py-2 text-xs font-bold"
              >
                Pendências pós-importação <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      {lotesPendentesSistema.length > 0 && (
        <div className="bg-white rounded-3xl border border-amber-200 p-4 sm:p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
                Lotes pendentes ou com falha ({lotesPendentesSistema.length})
              </p>
              <p className="text-xs text-[#6E6E73]">
                Arquivos enviados que aguardam confirmação no mapeamento ou falharam antes de gravar no estoque.
              </p>
            </div>
          </div>
          <div className="space-y-2">
            {lotesPendentesSistema.map((job) => {
              const isErro = job.fase === 'erro'
              const isBusy = descartandoJobId === job.id || abrindoJobId === job.id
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
                        ? (job.erro_mensagem || 'Erro durante o processamento deste arquivo.')
                        : `${job.total_itens || 0} linha(s) prontas para mapear e importar`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!isErro && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void abrirRevisaoSistema(job.id, { retomado: true })}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-white px-3 py-2 text-xs font-bold disabled:opacity-50"
                      >
                        {abrindoJobId === job.id ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Play size={12} fill="currentColor" />
                        )}
                        <span>Continuar revisão</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDescartarJobSistema(job.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-[#6E6E73] px-3 py-2 text-xs font-semibold disabled:opacity-50"
                    >
                      {descartandoJobId === job.id ? (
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

      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-black/[0.06] shadow-sm text-center space-y-5">
        <div className="w-14 h-14 bg-[#F5F5F7] rounded-2xl flex items-center justify-center text-[#1D1D1F] mx-auto">
          <Database size={28} />
        </div>

        <div>
          <div className="flex justify-center mb-2">
            <BentoBadge>Migração Massiva (+2.000 itens)</BentoBadge>
          </div>
          <h2 className="text-2xl font-bold text-[#1D1D1F] tracking-tight">
            Importar estoque de outro sistema
          </h2>
          <p className="text-xs sm:text-sm text-[#6E6E73] mt-1.5 max-w-lg mx-auto">
            Suporta arquivos <strong>.csv, .json, .sql e tabulares</strong> com milhares de produtos e grades. O arquivo original e colunas extras ficam salvos em backup auxiliar privado com assinatura SHA-256.
          </p>
        </div>

        {erro && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-left text-xs text-amber-900 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
              <span className="font-medium">{erro}</span>
            </div>
            {duplicadoInfo?.sha256_hash && (
              <p className="text-[11px] font-mono text-amber-800 pl-6">
                Hash SHA-256: {duplicadoInfo.sha256_hash.slice(0, 16)}…
              </p>
            )}
            {arquivoDuplicadoConcluido && (
              <div className="pl-6 flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={analisando}
                  onClick={() =>
                    void processarArquivoSistema(arquivoDuplicadoConcluido, { forcarReimportacao: true })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-white px-3.5 py-2 text-xs font-bold disabled:opacity-50"
                >
                  <RefreshCw size={13} />
                  <span>Reimportar mesmo assim</span>
                </button>
              </div>
            )}
          </div>
        )}

        <input
          type="file"
          accept=".csv,.tsv,.json,.ndjson,.sql,.txt,text/csv,application/json,application/sql,text/plain"
          ref={fileRef}
          onChange={(e) => void handleSelecionarArquivo(e)}
          className="hidden"
        />

        <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
          <button
            type="button"
            disabled={analisando}
            onClick={() => fileRef.current?.click()}
            className="flex-1 py-3.5 px-5 rounded-2xl bg-[#1D1D1F] hover:bg-black text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {analisando ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>{statusLeitura || 'Lendo arquivo...'}</span>
              </>
            ) : (
              <>
                <Upload size={17} />
                <span>Selecionar CSV, JSON, SQL ou TXT</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onVoltar}
            className="py-3.5 px-5 rounded-2xl bg-[#F5F5F7] hover:bg-[#EBEBED] text-[#1D1D1F] font-semibold text-sm"
          >
            Voltar ao Chat
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-left pt-2">
          <div className="rounded-2xl bg-[#F5F5F7] p-3">
            <p className="text-[11px] font-bold text-[#1D1D1F] flex items-center gap-1.5">
              <FileSpreadsheet size={13} /> Análise por amostra
            </p>
            <p className="text-[11px] text-[#6E6E73] mt-1">
              Detecta Setor, Marca, Grade e colunas ausentes sem estourar limites.
            </p>
          </div>
          <div className="rounded-2xl bg-[#F5F5F7] p-3">
            <p className="text-[11px] font-bold text-[#1D1D1F] flex items-center gap-1.5">
              <ShieldCheck size={13} /> Zero perda de dados
            </p>
            <p className="text-[11px] text-[#6E6E73] mt-1">
              Campos extras ficam no backup auxiliar vinculados aos itens.
            </p>
          </div>
          <div className="rounded-2xl bg-[#F5F5F7] p-3">
            <p className="text-[11px] font-bold text-[#1D1D1F] flex items-center gap-1.5">
              <Layers size={13} /> Filas em segundo plano
            </p>
            <p className="text-[11px] text-[#6E6E73] mt-1">
              Progresso persistido por lotes isolados de 50 itens.
            </p>
          </div>
        </div>
      </div>

      {historicoSistema.length > 0 && (
        <div className="bg-white rounded-3xl border border-black/[0.06] overflow-hidden">
          <button
            type="button"
            onClick={() => setHistoricoAberto((p) => !p)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-bold text-[#1D1D1F] hover:bg-[#FAFAFA]"
          >
            <span className="inline-flex items-center gap-2">
              <History size={15} /> Backups e migrações anteriores ({historicoSistema.length})
            </span>
            <span className="text-[#6E6E73]">{historicoAberto ? 'Ocultar' : 'Exibir'}</span>
          </button>

          {historicoAberto && (
            <div className="border-t border-black/[0.06] divide-y divide-black/[0.05]">
              {historicoSistema.map((arq) => (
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
