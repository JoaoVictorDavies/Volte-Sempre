import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../services/supabase'
import { authorizedFetch } from '../services/apiAuth'
import { useAuth } from './useAuth'
import { BentoJobsContext } from './useBentoJobs'
import { getOrCreateClientDeviceId } from '../utils/deviceId'
import {
  emitInAppBentoToast,
  getCurrentOneSignalSubscriptionId,
} from '../services/onesignal'
import { TEMP_STORAGE_BUCKET, uploadTempAudioToStorage, uploadTempMediaToStorage } from '../utils/mediaUpload'

const ATIVO_STATUSES = new Set(['pendente', 'processando', 'aguardando_retentativa'])
const TEMP_BUCKET = TEMP_STORAGE_BUCKET

function getDestinationPath(tipo) {
  if (tipo === 'financeiro') return '/financeiro?bento=1'
  if (tipo === 'catalogo') return '/organizacao-catalogo?bento=1'
  if (tipo === 'foto') return '/registro-ia?aba=foto'
  if (tipo === 'nota') return '/registro-ia?aba=lote'
  return '/registro-ia'
}

function mapDbMessageToUi(row) {
  if (!row) return null
  return {
    id: row.id,
    role: row.role,
    text: row.conteudo,
    proposedAction: row.proposed_action || null,
    actionStatus: row.action_status || (row.proposed_action ? 'pending' : null),
    status: row.status || 'concluida',
    tarefaId: row.tarefa_id || null,
    criadoEm: row.criado_em || new Date().toISOString(),
  }
}

async function callBentoTarefasApi(body, { signal } = {}) {
  const response = await authorizedFetch('/api/bento-tarefas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const err = new Error(data?.error || 'Não foi possível comunicar com o Bento.')
    err.motivo = data?.motivo || null
    err.status = response.status
    throw err
  }
  return data
}

export function BentoJobsProvider({ children }) {
  const { user, profile, isLoading } = useAuth()
  const userId = user?.id || null
  const lojaId = profile?.loja_id || null
  const profileAtivo = Boolean(profile?.ativo)
  const localDeviceId = useMemo(() => getOrCreateClientDeviceId(), [])

  const [tarefas, setTarefas] = useState([])
  const [importJobs, setImportJobs] = useState([])
  const [importArquivos, setImportArquivos] = useState([])
  const [mensagensPorContexto, setMensagensPorContexto] = useState({
    agente: [],
    catalogo: [],
    financeiro: [],
  })
  const [conversasCarregadas, setConversasCarregadas] = useState({
    agente: false,
    catalogo: false,
    financeiro: false,
  })
  const [carregandoContexto, setCarregandoContexto] = useState({
    agente: false,
    catalogo: false,
    financeiro: false,
  })
  const [erroContexto, setErroContexto] = useState({
    agente: '',
    catalogo: '',
    financeiro: '',
  })

  const tarefasRef = useRef([])
  const importJobsRef = useRef([])
  const inFlightExecRef = useRef(new Set())
  const inFlightImportRef = useRef(new Set())
  const inFlightSyncRef = useRef(new Map())
  const conversasCarregadasRef = useRef({
    agente: false,
    catalogo: false,
    financeiro: false,
  })
  const controllersRef = useRef(new Map())
  const notifiedFinishedRef = useRef(new Set())
  const activeViewsRef = useRef({
    agente: false,
    catalogo: false,
    financeiro: false,
    foto: false,
    nota: false,
  })
  const initializedUserRef = useRef(null)

  useEffect(() => {
    tarefasRef.current = tarefas
  }, [tarefas])

  useEffect(() => {
    importJobsRef.current = importJobs
  }, [importJobs])

  const upsertImportJobLocal = useCallback((jobRow) => {
    if (!jobRow?.id) return
    setImportJobs((prev) => {
      const exists = prev.some((j) => j.id === jobRow.id)
      const next = exists
        ? prev.map((j) => (j.id === jobRow.id ? { ...j, ...jobRow } : j))
        : [jobRow, ...prev]
      return next
        .slice()
        .sort((a, b) => new Date(b.atualizado_em || b.criado_em || 0).getTime() - new Date(a.atualizado_em || a.criado_em || 0).getTime())
        .slice(0, 15)
    })
  }, [])

  const recarregarImportacoes = useCallback(async () => {
    if (!userId || !profileAtivo || !lojaId) return null
    try {
      const res = await callBentoTarefasApi({ action: 'import_historico' })
      if (Array.isArray(res?.jobs)) setImportJobs(res.jobs)
      if (Array.isArray(res?.arquivos)) setImportArquivos(res.arquivos)
      return res
    } catch {
      return null
    }
  }, [lojaId, profileAtivo, userId])

  const processarEtapaImportacao = useCallback(async (jobId) => {
    if (!jobId || inFlightImportRef.current.has(jobId)) return null
    inFlightImportRef.current.add(jobId)
    try {
      const res = await callBentoTarefasApi({ action: 'import_processar_etapa', job_id: jobId })
      if (res?.job) {
        upsertImportJobLocal(res.job)
        if (res.job.fase === 'concluida' || res.job.fase === 'revisao') {
          void recarregarImportacoes()
        }
      }
      return res?.job || null
    } catch (error) {
      console.warn('Falha momentânea na fila de importação:', error?.message || error)
      return null
    } finally {
      inFlightImportRef.current.delete(jobId)
    }
  }, [recarregarImportacoes, upsertImportJobLocal])

  const cancelarImportacao = useCallback(async (jobId) => {
    if (!jobId) return null
    const res = await callBentoTarefasApi({ action: 'import_cancelar', job_id: jobId })
    setImportJobs((prev) => prev.filter((j) => j.id !== jobId))
    void recarregarImportacoes()
    return res?.job || null
  }, [recarregarImportacoes])

  const excluirItemImportacao = useCallback(async (jobId, itemId) => {
    if (!jobId || !itemId) return null
    const res = await callBentoTarefasApi({
      action: 'import_excluir_item',
      job_id: jobId,
      item_id: itemId,
    })
    if (res?.job_canceled) {
      setImportJobs((prev) => prev.filter((j) => j.id !== jobId))
      void recarregarImportacoes()
    } else if (res?.job) {
      upsertImportJobLocal(res.job)
    }
    return res
  }, [recarregarImportacoes, upsertImportJobLocal])

  const retentarErrosImportacao = useCallback(async (jobId) => {
    if (!jobId) return null
    const res = await callBentoTarefasApi({ action: 'import_retentar_erros', job_id: jobId })
    if (res?.job) upsertImportJobLocal(res.job)
    return res?.job || null
  }, [upsertImportJobLocal])

  const setViewActive = useCallback((tipo, isActive) => {
    if (!tipo) return
    activeViewsRef.current[tipo] = Boolean(isActive)
  }, [])

  const upsertTarefaLocal = useCallback((novaTarefa) => {
    if (!novaTarefa?.id) return
    setTarefas((prev) => {
      const exists = prev.some((t) => t.id === novaTarefa.id)
      const next = exists
        ? prev.map((t) => (t.id === novaTarefa.id ? { ...t, ...novaTarefa } : t))
        : [novaTarefa, ...prev]
      return next
        .slice()
        .sort((a, b) => new Date(b.criado_em || 0).getTime() - new Date(a.criado_em || 0).getTime())
        .slice(0, 30)
    })
  }, [])

  const appendMensagemContexto = useCallback((contexto, msgObj) => {
    if (!contexto || !msgObj) return
    setMensagensPorContexto((prev) => {
      const lista = prev[contexto] || []
      if (msgObj.id && lista.some((m) => m.id === msgObj.id)) {
        return {
          ...prev,
          [contexto]: lista.map((m) => (m.id === msgObj.id ? msgObj : m)),
        }
      }
      return {
        ...prev,
        [contexto]: [...lista, msgObj],
      }
    })
  }, [])

  const maybeNotifyCompletion = useCallback((tarefa) => {
    if (!tarefa?.id) return
    if (tarefa.dispositivo_id !== localDeviceId) return
    if (tarefa.status !== 'concluida' && tarefa.status !== 'imagem_invalida') return
    if (notifiedFinishedRef.current.has(tarefa.id)) return
    notifiedFinishedRef.current.add(tarefa.id)

    // Se o usuário já está olhando exatamente a tela daquela solicitação, não dispara toast redundante
    if (activeViewsRef.current[tarefa.tipo]) return

    let titulo = 'Bento concluiu sua solicitação'
    let mensagem = 'Toque para visualizar o resultado.'
    let tone = 'bento'

    if (tarefa.status === 'imagem_invalida') {
      tone = 'alerta'
      titulo = tarefa.tipo === 'nota'
        ? 'Arquivos não reconhecidos pelo Bento'
        : 'Foto não reconhecida pelo Bento'
      mensagem = tarefa.erro_mensagem || 'Envie uma foto mais nítida de um produto para tentar novamente.'
    } else if (tarefa.tipo === 'financeiro') {
      titulo = 'Bento concluiu sua análise financeira'
      mensagem = String(tarefa.resultado?.reply || '').replace(/\s+/g, ' ').slice(0, 120) || 'Análise pronta no Financeiro.'
    } else if (tarefa.tipo === 'catalogo') {
      titulo = 'Bento organizou seu catálogo'
      mensagem = String(tarefa.resultado?.reply || '').replace(/\s+/g, ' ').slice(0, 120) || 'Sugestão pronta para revisar.'
    } else if (tarefa.tipo === 'agente') {
      titulo = 'Bento respondeu sua solicitação'
      mensagem = String(tarefa.resultado?.reply || '').replace(/\s+/g, ' ').slice(0, 120) || 'Resposta pronta no chat.'
    } else if (tarefa.tipo === 'foto') {
      const prodNome = tarefa.resultado?.dados?.nome
      titulo = prodNome ? `Produto lido: ${prodNome}` : 'Foto lida pelo Bento'
      mensagem = 'Toque para conferir os campos preenchidos e concluir o cadastro.'
    } else if (tarefa.tipo === 'nota') {
      const qtd = Number(tarefa.resultado?.total_validos || 0)
      titulo = `Lote lido pelo Bento (${qtd} item(ns))`
      mensagem = 'Toque para revisar e confirmar os produtos no estoque.'
    }

    emitInAppBentoToast({
      titulo,
      mensagem,
      subtitulo: 'Bento IA • Neste aparelho',
      path: getDestinationPath(tarefa.tipo),
      tone,
      categoria: 'bento',
    })
  }, [localDeviceId])

  const sincronizarEstado = useCallback(({ contexto = null, quiet = false } = {}) => {
    if (!userId || !profileAtivo || !lojaId) {
      if (contexto) {
        conversasCarregadasRef.current[contexto] = true
        setConversasCarregadas((prev) => (prev[contexto] ? prev : { ...prev, [contexto]: true }))
        setCarregandoContexto((prev) => (prev[contexto] ? { ...prev, [contexto]: false } : prev))
      }
      return Promise.resolve(null)
    }

    const syncKey = contexto || '__global__'
    const existingPromise = inFlightSyncRef.current.get(syncKey)
    if (existingPromise) {
      return existingPromise
    }

    const jaCarregada = Boolean(contexto && conversasCarregadasRef.current[contexto])
    const mostrarLoading = Boolean(contexto && !quiet && !jaCarregada)

    if (mostrarLoading) {
      setCarregandoContexto((prev) => (prev[contexto] ? prev : { ...prev, [contexto]: true }))
    }

    const promise = (async () => {
      try {
        const data = await callBentoTarefasApi({
          action: 'listar_estado',
          contexto,
        })

        const novasTarefas = Array.isArray(data?.tarefas) ? data.tarefas : []
        setTarefas(novasTarefas)

        if (contexto) {
          const mapped = (Array.isArray(data?.mensagens) ? data.mensagens : [])
            .map(mapDbMessageToUi)
            .filter(Boolean)
          setMensagensPorContexto((prev) => ({ ...prev, [contexto]: mapped }))
          setErroContexto((prev) => (prev[contexto] ? { ...prev, [contexto]: '' } : prev))
        }
        return data
      } catch (err) {
        console.warn('Não foi possível sincronizar estado do Bento:', err?.message || err)
        if (contexto && !quiet) {
          setErroContexto((prev) => ({
            ...prev,
            [contexto]: err?.message || 'Não foi possível carregar o histórico agora.',
          }))
        }
        return null
      } finally {
        inFlightSyncRef.current.delete(syncKey)
        if (contexto) {
          conversasCarregadasRef.current[contexto] = true
          setConversasCarregadas((prev) => (prev[contexto] ? prev : { ...prev, [contexto]: true }))
          setCarregandoContexto((prev) => (prev[contexto] ? { ...prev, [contexto]: false } : prev))
        }
      }
    })()

    inFlightSyncRef.current.set(syncKey, promise)
    return promise
  }, [lojaId, profileAtivo, userId])

  const carregarConversa = useCallback(async (contexto, { force = false, quiet = false } = {}) => {
    if (!contexto) return null
    const jaCarregada = Boolean(conversasCarregadasRef.current[contexto])
    if (jaCarregada && !force) return null
    return sincronizarEstado({ contexto, quiet: quiet || jaCarregada })
  }, [sincronizarEstado])

  const executarTarefa = useCallback(async (tarefaId) => {
    if (!tarefaId || inFlightExecRef.current.has(tarefaId)) return null
    inFlightExecRef.current.add(tarefaId)

    const controller = new AbortController()
    controllersRef.current.set(tarefaId, controller)

    try {
      const data = await callBentoTarefasApi(
        { action: 'executar', tarefa_id: tarefaId },
        { signal: controller.signal },
      )

      if (data?.tarefa) {
        upsertTarefaLocal(data.tarefa)
        if (data.mensagem_usuario_atualizada && ['agente', 'catalogo', 'financeiro'].includes(data.tarefa.tipo)) {
          appendMensagemContexto(data.tarefa.tipo, mapDbMessageToUi(data.mensagem_usuario_atualizada))
        }
        if (data.mensagem_assistente && ['agente', 'catalogo', 'financeiro'].includes(data.tarefa.tipo)) {
          appendMensagemContexto(data.tarefa.tipo, mapDbMessageToUi(data.mensagem_assistente))
        }
        if (data.tarefa.status === 'erro' && ['agente', 'catalogo', 'financeiro'].includes(data.tarefa.tipo)) {
          // Resincroniza a conversa para refletir a mensagem de erro gravada no banco
          void sincronizarEstado({ contexto: data.tarefa.tipo, quiet: true })
        }
        if (data.tarefa.status === 'concluida' || data.tarefa.status === 'imagem_invalida') {
          maybeNotifyCompletion(data.tarefa)
        }
      }
      return data?.tarefa || null
    } catch (error) {
      if (error?.name === 'AbortError') {
        return null
      }
      console.warn('Falha momentânea ao executar tarefa do Bento:', error?.message || error)
      void sincronizarEstado({ quiet: true })
      return null
    } finally {
      inFlightExecRef.current.delete(tarefaId)
      controllersRef.current.delete(tarefaId)
    }
  }, [appendMensagemContexto, maybeNotifyCompletion, sincronizarEstado, upsertTarefaLocal])

  const enviarMensagemBento = useCallback(async ({ contexto, texto, payloadExtra = {} }) => {
    const cleanText = String(texto || '').trim()
    if (!cleanText || !contexto) {
      throw new Error('Mensagem inválida para o Bento.')
    }

    const res = await callBentoTarefasApi({
      action: 'criar',
      tipo: contexto,
      dispositivo_id: localDeviceId,
      onesignal_subscription_id: getCurrentOneSignalSubscriptionId(),
      payload: {
        ...payloadExtra,
        texto: cleanText,
      },
    })

    if (res?.mensagem_usuario) {
      appendMensagemContexto(contexto, mapDbMessageToUi(res.mensagem_usuario))
    }
    if (res?.tarefa) {
      upsertTarefaLocal(res.tarefa)
      void executarTarefa(res.tarefa.id)
    }
    return res
  }, [appendMensagemContexto, executarTarefa, localDeviceId, upsertTarefaLocal])

  const enviarAudioBento = useCallback(async ({ contexto = 'agente', blob, payloadExtra = {} }) => {
    if (!blob || !userId || !lojaId) {
      throw new Error('Áudio ou sessão inválida para enviar ao Bento.')
    }

    const uploaded = await uploadTempAudioToStorage({ blob, lojaId, userId })

    try {
      const res = await callBentoTarefasApi({
        action: 'criar',
        tipo: contexto,
        dispositivo_id: localDeviceId,
        onesignal_subscription_id: getCurrentOneSignalSubscriptionId(),
        storage_bucket: uploaded.storage_bucket,
        storage_path: uploaded.storage_path,
        payload: {
          ...payloadExtra,
          origem: 'audio',
          mimeType: uploaded.mime_type,
        },
      })

      if (res?.mensagem_usuario) {
        appendMensagemContexto(contexto, mapDbMessageToUi(res.mensagem_usuario))
      }
      if (res?.tarefa) {
        upsertTarefaLocal(res.tarefa)
        void executarTarefa(res.tarefa.id)
      }
      return res
    } catch (error) {
      try {
        await supabase.storage.from(uploaded.storage_bucket).remove([uploaded.storage_path])
      } catch {
        // limpeza não bloqueante
      }
      throw error
    }
  }, [appendMensagemContexto, executarTarefa, localDeviceId, lojaId, upsertTarefaLocal, userId])

  const iniciarAnaliseFoto = useCallback(async ({ file, codigoBarras = '', alreadyOptimized = false }) => {
    if (!file || !userId || !lojaId) {
      throw new Error('Selecione uma imagem válida para analisar com o Bento.')
    }
    const uploaded = await uploadTempMediaToStorage({
      file,
      lojaId,
      userId,
      profile: 'produto',
      alreadyOptimized,
    })

    try {
      const res = await callBentoTarefasApi({
        action: 'criar',
        tipo: 'foto',
        dispositivo_id: localDeviceId,
        onesignal_subscription_id: getCurrentOneSignalSubscriptionId(),
        storage_bucket: uploaded.storage_bucket,
        storage_path: uploaded.storage_path,
        payload: {
          codigoBarras: String(codigoBarras || '').trim(),
          mimeType: uploaded.mime_type || 'image/jpeg',
          fileName: uploaded.file_name || 'produto.jpg',
          sizeBytes: uploaded.size_bytes,
          preview_url: uploaded.preview_url,
        },
      })

      if (res?.tarefa) {
        upsertTarefaLocal(res.tarefa)
        void executarTarefa(res.tarefa.id)
      }
      return res?.tarefa || null
    } catch (err) {
      try {
        await supabase.storage.from(TEMP_BUCKET).remove([uploaded.storage_path])
      } catch {
        // limpeza silenciosa
      }
      throw err
    }
  }, [executarTarefa, localDeviceId, lojaId, upsertTarefaLocal, userId])

  const iniciarImportacaoLote = useCallback(async ({ arquivos }) => {
    if (!Array.isArray(arquivos) || arquivos.length === 0 || !userId || !lojaId) {
      throw new Error('Adicione ao menos uma foto ou PDF antes de enviar para o Bento.')
    }

    const uploadedList = []
    try {
      for (const item of arquivos) {
        const up = await uploadTempMediaToStorage({
          file: item.file,
          lojaId,
          userId,
          profile: 'documento',
          alreadyOptimized: Boolean(item.alreadyOptimized),
        })
        uploadedList.push({
          id: item.id,
          fileName: up.file_name || item.fileName,
          isPdf: Boolean(item.isPdf),
          mimeType: up.mime_type || (item.isPdf ? 'application/pdf' : 'image/jpeg'),
          sizeBytes: up.size_bytes,
          codigoBarras: item.codigoBarras || null,
          storage_bucket: up.storage_bucket,
          storage_path: up.storage_path,
        })
      }

      const res = await callBentoTarefasApi({
        action: 'criar',
        tipo: 'nota',
        dispositivo_id: localDeviceId,
        onesignal_subscription_id: getCurrentOneSignalSubscriptionId(),
        storage_bucket: TEMP_BUCKET,
        storage_path: uploadedList[0]?.storage_path || null,
        payload: {
          arquivos: uploadedList,
        },
      })

      if (res?.tarefa) {
        upsertTarefaLocal(res.tarefa)
        void executarTarefa(res.tarefa.id)
      }
      return res?.tarefa || null
    } catch (err) {
      const paths = uploadedList.map((u) => u.storage_path).filter(Boolean)
      if (paths.length > 0) {
        try {
          await supabase.storage.from(TEMP_BUCKET).remove(paths)
        } catch {
          // limpeza silenciosa
        }
      }
      throw err
    }
  }, [executarTarefa, localDeviceId, lojaId, upsertTarefaLocal, userId])

  const cancelarTarefa = useCallback(async (tarefaId) => {
    if (!tarefaId) return null
    const controller = controllersRef.current.get(tarefaId)
    if (controller) {
      controller.abort()
      controllersRef.current.delete(tarefaId)
    }
    inFlightExecRef.current.delete(tarefaId)

    const res = await callBentoTarefasApi({
      action: 'cancelar',
      tarefa_id: tarefaId,
    })

    if (res?.tarefa) {
      upsertTarefaLocal(res.tarefa)
      if (res.mensagem_interrupcao && ['agente', 'catalogo', 'financeiro'].includes(res.tarefa.tipo)) {
        appendMensagemContexto(res.tarefa.tipo, mapDbMessageToUi(res.mensagem_interrupcao))
      }
    }
    return res?.tarefa || null
  }, [appendMensagemContexto, upsertTarefaLocal])

  const descartarTarefa = useCallback(async (tarefaId) => {
    if (!tarefaId) return null
    const controller = controllersRef.current.get(tarefaId)
    if (controller) {
      controller.abort()
      controllersRef.current.delete(tarefaId)
    }
    inFlightExecRef.current.delete(tarefaId)

    const res = await callBentoTarefasApi({
      action: 'descartar_tarefa',
      tarefa_id: tarefaId,
    })
    if (res?.tarefa) {
      upsertTarefaLocal(res.tarefa)
    }
    return res?.tarefa || null
  }, [upsertTarefaLocal])

  const limparArquivosTemporarios = useCallback(async (tarefaId, { marcarConsumida = false } = {}) => {
    if (!tarefaId) return
    try {
      const res = await callBentoTarefasApi({
        action: 'limpar_temp',
        tarefa_id: tarefaId,
        marcar_consumida: Boolean(marcarConsumida),
      })
      if (res?.tarefa) {
        upsertTarefaLocal(res.tarefa)
      } else {
        setTarefas((prev) =>
          prev.map((t) => (t.id === tarefaId
            ? { ...t, storage_path: null, ...(marcarConsumida ? { status: 'cancelada' } : {}) }
            : t)),
        )
      }
    } catch {
      // limpeza silenciosa
    }
  }, [upsertTarefaLocal])

  const atualizarStatusAcaoMensagem = useCallback(async (contexto, mensagemId, actionStatus) => {
    setMensagensPorContexto((prev) => ({
      ...prev,
      [contexto]: (prev[contexto] || []).map((m) =>
        m.id === mensagemId ? { ...m, actionStatus } : m,
      ),
    }))
    try {
      await callBentoTarefasApi({
        action: 'atualizar_acao_mensagem',
        mensagem_id: mensagemId,
        action_status: actionStatus,
      })
    } catch (err) {
      console.warn('Falha ao salvar status da ação do Bento:', err?.message || err)
    }
  }, [])

  const limparConversa = useCallback(async (contexto) => {
    if (!contexto) return
    await callBentoTarefasApi({ action: 'limpar_conversa', contexto })
    setMensagensPorContexto((prev) => ({ ...prev, [contexto]: [] }))
    setTarefas((prev) =>
      prev.map((t) =>
        t.tipo === contexto && ATIVO_STATUSES.has(t.status)
          ? { ...t, status: 'cancelada' }
          : t,
      ),
    )
  }, [])

  const getTarefaAtivaPorTipo = useCallback(
    (tipo) => tarefas.find((t) => t.tipo === tipo && ATIVO_STATUSES.has(t.status)) || null,
    [tarefas],
  )

  const getUltimaTarefaPorTipo = useCallback(
    (tipo) => tarefas.find((t) => t.tipo === tipo) || null,
    [tarefas],
  )

  // Carrega estado inicial ao autenticar e limpa ao sair
  useEffect(() => {
    if (isLoading) return undefined
    if (!userId || !profileAtivo || !lojaId) {
      if (initializedUserRef.current) {
        initializedUserRef.current = null
        conversasCarregadasRef.current = { agente: false, catalogo: false, financeiro: false }
        inFlightSyncRef.current.clear()
        void Promise.resolve().then(() => {
          setTarefas([])
          setImportJobs([])
          setImportArquivos([])
          setMensagensPorContexto({ agente: [], catalogo: [], financeiro: [] })
          setConversasCarregadas({ agente: false, catalogo: false, financeiro: false })
          setCarregandoContexto({ agente: false, catalogo: false, financeiro: false })
          setErroContexto({ agente: '', catalogo: '', financeiro: '' })
        })
      }
      return undefined
    }

    if (initializedUserRef.current === `${userId}:${lojaId}`) {
      return undefined
    }
    initializedUserRef.current = `${userId}:${lojaId}`

    let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      const [data] = await Promise.all([
        sincronizarEstado({ quiet: true }),
        recarregarImportacoes(),
      ])
      if (!active || !data?.tarefas) return
      // Marca tarefas antigas já concluídas para não disparar toast atrasado ao abrir o app
      for (const t of data.tarefas) {
        if (t.status === 'concluida' || t.status === 'imagem_invalida') {
          if (t.notificado_em) notifiedFinishedRef.current.add(t.id)
        }
      }
    })

    return () => {
      active = false
    }
  }, [isLoading, lojaId, profileAtivo, recarregarImportacoes, sincronizarEstado, userId])

  // Realtime em bento_tarefas isolado por loja_id
  useEffect(() => {
    if (!userId || !profileAtivo || !lojaId) return undefined

    const channel = supabase
      .channel(`bento-tarefas-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bento_tarefas',
          filter: `loja_id=eq.${lojaId}`,
        },
        (payload) => {
          const row = payload?.new
          if (!row || row.usuario_id !== userId) return
          upsertTarefaLocal(row)

          if (row.status === 'concluida' || row.status === 'imagem_invalida') {
            if (['agente', 'catalogo', 'financeiro'].includes(row.tipo)) {
              void sincronizarEstado({ contexto: row.tipo, quiet: true })
            }
            maybeNotifyCompletion(row)
          }
        },
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [lojaId, maybeNotifyCompletion, profileAtivo, sincronizarEstado, upsertTarefaLocal, userId])

  // Runner resiliente de retentativas + recuperação de tarefas travadas em segundo plano
  const temTarefasAtivas = useMemo(
    () => tarefas.some((t) => ATIVO_STATUSES.has(t.status)),
    [tarefas],
  )

  const temImportacoesAtivas = useMemo(
    () => importJobs.some((j) => j.fase === 'extracao' || j.fase === 'persistencia'),
    [importJobs],
  )

  const runActiveImportQueues = useCallback(() => {
    const agora = Date.now()
    for (const job of importJobsRef.current) {
      if (job.fase !== 'extracao' && job.fase !== 'persistencia') continue
      if (inFlightImportRef.current.has(job.id)) continue
      if (job.proxima_tentativa_em) {
        const nextTs = new Date(job.proxima_tentativa_em).getTime()
        if (agora < nextTs) continue
      }
      void processarEtapaImportacao(job.id)
    }
  }, [processarEtapaImportacao])

  useEffect(() => {
    if (!temImportacoesAtivas) return undefined
    const timer0 = window.setTimeout(() => runActiveImportQueues(), 120)
    const interval = window.setInterval(() => runActiveImportQueues(), 1400)
    return () => {
      window.clearTimeout(timer0)
      window.clearInterval(interval)
    }
  }, [runActiveImportQueues, temImportacoesAtivas])

  const runPendingOrDueTasks = useCallback(() => {
    const agora = Date.now()
    for (const tarefa of tarefasRef.current) {
      if (inFlightExecRef.current.has(tarefa.id)) continue

      if (tarefa.status === 'pendente') {
        void executarTarefa(tarefa.id)
        continue
      }

      if (tarefa.status === 'aguardando_retentativa') {
        const nextTs = new Date(tarefa.proxima_tentativa_em || 0).getTime()
        if (agora >= nextTs) {
          void executarTarefa(tarefa.id)
        }
        continue
      }

      if (tarefa.status === 'processando') {
        const startedTs = new Date(tarefa.atualizado_em || tarefa.iniciado_em || 0).getTime()
        if (agora - startedTs > 32000) {
          void executarTarefa(tarefa.id)
        }
      }
    }
  }, [executarTarefa])

  useEffect(() => {
    if (!temTarefasAtivas) return undefined

    const immediateTimer = window.setTimeout(() => {
      runPendingOrDueTasks()
    }, 50)

    const pollTimer = window.setInterval(() => {
      runPendingOrDueTasks()
      const activeContexts = Array.from(
        new Set(
          tarefasRef.current
            .filter((t) => ATIVO_STATUSES.has(t.status) && ['agente', 'catalogo', 'financeiro'].includes(t.tipo))
            .map((t) => t.tipo),
        ),
      )
      void sincronizarEstado({
        contexto: activeContexts[0] || null,
        quiet: true,
      })
    }, 4000)

    return () => {
      window.clearTimeout(immediateTimer)
      window.clearInterval(pollTimer)
    }
  }, [runPendingOrDueTasks, sincronizarEstado, temTarefasAtivas])

  const value = useMemo(
    () => ({
      localDeviceId,
      tarefas,
      temTarefasAtivas,
      mensagensPorContexto,
      conversasCarregadas,
      carregandoContexto,
      erroContexto,
      sincronizarEstado,
      carregarConversa,
      enviarMensagemBento,
      enviarAudioBento,
      iniciarAnaliseFoto,
      iniciarImportacaoLote,
      cancelarTarefa,
      descartarTarefa,
      limparArquivosTemporarios,
      atualizarStatusAcaoMensagem,
      limparConversa,
      getTarefaAtivaPorTipo,
      getUltimaTarefaPorTipo,
      setViewActive,
      importJobs,
      importArquivos,
      temImportacoesAtivas,
      upsertImportJobLocal,
      recarregarImportacoes,
      processarEtapaImportacao,
      cancelarImportacao,
      excluirItemImportacao,
      retentarErrosImportacao,
    }),
    [
      atualizarStatusAcaoMensagem,
      cancelarImportacao,
      cancelarTarefa,
      carregarConversa,
      carregandoContexto,
      conversasCarregadas,
      descartarTarefa,
      enviarAudioBento,
      enviarMensagemBento,
      erroContexto,
      excluirItemImportacao,
      getTarefaAtivaPorTipo,
      getUltimaTarefaPorTipo,
      importArquivos,
      importJobs,
      iniciarAnaliseFoto,
      iniciarImportacaoLote,
      limparArquivosTemporarios,
      limparConversa,
      localDeviceId,
      mensagensPorContexto,
      processarEtapaImportacao,
      recarregarImportacoes,
      retentarErrosImportacao,
      setViewActive,
      sincronizarEstado,
      tarefas,
      temImportacoesAtivas,
      temTarefasAtivas,
      upsertImportJobLocal,
    ],
  )

  return (
    <BentoJobsContext.Provider value={value}>
      {children}
    </BentoJobsContext.Provider>
  )
}
