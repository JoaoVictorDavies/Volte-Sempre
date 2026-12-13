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

const ATIVO_STATUSES = new Set(['pendente', 'processando', 'aguardando_retentativa'])
const TEMP_BUCKET = 'produtos'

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

function getFileExtension(file, fallback = 'jpg') {
  const name = String(file?.name || '')
  const parts = name.split('.')
  if (parts.length > 1) {
    const ext = parts[parts.length - 1].toLowerCase().replace(/[^a-z0-9]/g, '')
    if (ext) return ext
  }
  if (file?.type === 'application/pdf') return 'pdf'
  if (file?.type === 'image/png') return 'png'
  if (file?.type === 'image/webp') return 'webp'
  return fallback
}

async function uploadTempFileToStorage({ file, lojaId, userId }) {
  const ext = getFileExtension(file)
  const storagePath = `bento-temp/${lojaId}/${userId}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage
    .from(TEMP_BUCKET)
    .upload(storagePath, file, {
      upsert: false,
      cacheControl: '3600',
      contentType: file?.type || (ext === 'pdf' ? 'application/pdf' : 'image/jpeg'),
    })
  if (error) {
    throw new Error(`Não foi possível enviar o arquivo temporário: ${error.message}`)
  }
  const { data: pub } = supabase.storage.from(TEMP_BUCKET).getPublicUrl(storagePath)
  return {
    storage_bucket: TEMP_BUCKET,
    storage_path: storagePath,
    preview_url: pub?.publicUrl || '',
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
  const localDeviceId = useMemo(() => getOrCreateClientDeviceId(), [])

  const [tarefas, setTarefas] = useState([])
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

  const tarefasRef = useRef([])
  const inFlightExecRef = useRef(new Set())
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

  const sincronizarEstado = useCallback(async ({ contexto = null, quiet = false } = {}) => {
    if (!user || !profile?.ativo || !profile?.loja_id) return null
    if (contexto && !quiet) {
      setCarregandoContexto((prev) => ({ ...prev, [contexto]: true }))
    }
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
        setConversasCarregadas((prev) => ({ ...prev, [contexto]: true }))
      }
      return data
    } catch (err) {
      console.warn('Não foi possível sincronizar estado do Bento:', err?.message || err)
      return null
    } finally {
      if (contexto && !quiet) {
        setCarregandoContexto((prev) => ({ ...prev, [contexto]: false }))
      }
    }
  }, [profile?.ativo, profile?.loja_id, user])

  const carregarConversa = useCallback(async (contexto, { force = false } = {}) => {
    if (!contexto) return
    if (conversasCarregadas[contexto] && !force) return
    await sincronizarEstado({ contexto })
  }, [conversasCarregadas, sincronizarEstado])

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

  const iniciarAnaliseFoto = useCallback(async ({ file, codigoBarras = '' }) => {
    if (!file || !user?.id || !profile?.loja_id) {
      throw new Error('Selecione uma imagem válida para analisar com o Bento.')
    }
    const uploaded = await uploadTempFileToStorage({
      file,
      lojaId: profile.loja_id,
      userId: user.id,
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
          mimeType: file.type || 'image/jpeg',
          fileName: file.name || 'produto.jpg',
          preview_url: uploaded.preview_url,
        },
      })

      if (res?.tarefa) {
        upsertTarefaLocal(res.tarefa)
        void executarTarefa(res.tarefa.id)
      }
      return res?.tarefa || null
    } catch (err) {
      await supabase.storage.from(TEMP_BUCKET).remove([uploaded.storage_path]).catch(() => {})
      throw err
    }
  }, [executarTarefa, localDeviceId, profile, upsertTarefaLocal, user])

  const iniciarImportacaoLote = useCallback(async ({ arquivos }) => {
    if (!Array.isArray(arquivos) || arquivos.length === 0 || !user?.id || !profile?.loja_id) {
      throw new Error('Adicione ao menos uma foto ou PDF antes de enviar para o Bento.')
    }

    const uploadedList = []
    try {
      for (const item of arquivos) {
        const up = await uploadTempFileToStorage({
          file: item.file,
          lojaId: profile.loja_id,
          userId: user.id,
        })
        uploadedList.push({
          id: item.id,
          fileName: item.fileName,
          isPdf: Boolean(item.isPdf),
          mimeType: item.file?.type || (item.isPdf ? 'application/pdf' : 'image/jpeg'),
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
        await supabase.storage.from(TEMP_BUCKET).remove(paths).catch(() => {})
      }
      throw err
    }
  }, [executarTarefa, localDeviceId, profile, upsertTarefaLocal, user])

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

  const limparArquivosTemporarios = useCallback(async (tarefaId) => {
    if (!tarefaId) return
    try {
      await callBentoTarefasApi({ action: 'limpar_temp', tarefa_id: tarefaId })
      setTarefas((prev) =>
        prev.map((t) => (t.id === tarefaId ? { ...t, storage_path: null } : t)),
      )
    } catch {
      // limpeza silenciosa
    }
  }, [])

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
    if (!user || !profile?.ativo || !profile?.loja_id) {
      if (initializedUserRef.current) {
        initializedUserRef.current = null
        void Promise.resolve().then(() => {
          setTarefas([])
          setMensagensPorContexto({ agente: [], catalogo: [], financeiro: [] })
          setConversasCarregadas({ agente: false, catalogo: false, financeiro: false })
        })
      }
      return undefined
    }

    if (initializedUserRef.current === `${user.id}:${profile.loja_id}`) {
      return undefined
    }
    initializedUserRef.current = `${user.id}:${profile.loja_id}`

    let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      const data = await sincronizarEstado({ quiet: true })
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
  }, [isLoading, profile?.ativo, profile?.loja_id, sincronizarEstado, user])

  // Realtime em bento_tarefas isolado por loja_id
  useEffect(() => {
    if (!user?.id || !profile?.ativo || !profile?.loja_id) return undefined

    const channel = supabase
      .channel(`bento-tarefas-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bento_tarefas',
          filter: `loja_id=eq.${profile.loja_id}`,
        },
        (payload) => {
          const row = payload?.new
          if (!row || row.usuario_id !== user.id) return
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
  }, [maybeNotifyCompletion, profile?.ativo, profile?.loja_id, sincronizarEstado, upsertTarefaLocal, user?.id])

  // Runner resiliente de retentativas + recuperação de tarefas travadas em segundo plano
  const temTarefasAtivas = useMemo(
    () => tarefas.some((t) => ATIVO_STATUSES.has(t.status)),
    [tarefas],
  )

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
      sincronizarEstado,
      carregarConversa,
      enviarMensagemBento,
      iniciarAnaliseFoto,
      iniciarImportacaoLote,
      cancelarTarefa,
      limparArquivosTemporarios,
      atualizarStatusAcaoMensagem,
      limparConversa,
      getTarefaAtivaPorTipo,
      getUltimaTarefaPorTipo,
      setViewActive,
    }),
    [
      atualizarStatusAcaoMensagem,
      cancelarTarefa,
      carregarConversa,
      carregandoContexto,
      conversasCarregadas,
      enviarMensagemBento,
      getTarefaAtivaPorTipo,
      getUltimaTarefaPorTipo,
      iniciarAnaliseFoto,
      iniciarImportacaoLote,
      limparArquivosTemporarios,
      limparConversa,
      localDeviceId,
      mensagensPorContexto,
      setViewActive,
      sincronizarEstado,
      tarefas,
      temTarefasAtivas,
    ],
  )

  return (
    <BentoJobsContext.Provider value={value}>
      {children}
    </BentoJobsContext.Provider>
  )
}
