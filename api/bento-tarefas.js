import { Buffer } from 'node:buffer'
import { authenticateSupabaseRequest } from '../lib/supabaseServerAuth.js'
import { sendModularNotification } from '../lib/onesignalServer.js'
import { shouldFallbackError } from '../lib/geminiResilient.js'
import {
  cleanString,
  runAgenteCatalogoInference,
  runFinanceiroInference,
  runMidiaAnalysisInference,
  transcribeAudioWithBento,
} from '../lib/bentoCore.js'
import { handleImportAction } from '../lib/importQueueEngine.js'

const TIPOS_VALIDOS = new Set(['agente', 'catalogo', 'financeiro', 'foto', 'nota'])
const CONTEXTOS_CHAT = new Set(['agente', 'catalogo', 'financeiro'])
const TEMP_BUCKET = 'produtos'
const TEMP_PREFIX = 'bento-temp'

function checkPermissionForTipo(profile, tipo) {
  if (!profile?.ativo) return false
  if (profile.role === 'dono') return true
  const perms = profile.permissoes || {}
  if (tipo === 'agente') return Boolean(perms.agente_ia)
  if (tipo === 'catalogo') return Boolean(perms.agente_ia || perms.organizacao_catalogo)
  if (tipo === 'financeiro') return Boolean(perms.financeiro)
  if (tipo === 'foto' || tipo === 'nota') return Boolean(perms.agente_ia || perms.cadastro_produto)
  return false
}

function getModuleForTipo(tipo) {
  if (tipo === 'financeiro') return 'financeiro'
  if (tipo === 'catalogo') return 'organizacao_catalogo'
  if (tipo === 'foto') return 'cadastro_produto'
  return 'agente_ia'
}

function getDestinationUrlForTipo(tipo) {
  if (tipo === 'financeiro') return '/financeiro?bento=1'
  if (tipo === 'catalogo') return '/organizacao-catalogo?bento=1'
  if (tipo === 'foto') return '/registro-ia?aba=foto'
  if (tipo === 'nota') return '/registro-ia?aba=lote'
  return '/registro-ia'
}

function isValidTempStoragePath(storagePath, lojaId, userId) {
  if (typeof storagePath !== 'string' || !lojaId || !userId) return false
  const trimmed = storagePath.trim()
  if (!trimmed || trimmed.includes('..')) return false
  const expectedPrefix = `${TEMP_PREFIX}/${lojaId}/${userId}/`
  if (!trimmed.startsWith(expectedPrefix)) return false
  const filePart = trimmed.slice(expectedPrefix.length)
  return /^[a-zA-Z0-9._-]+$/.test(filePart)
}

function collectStoragePathsFromTask(tarefa) {
  const paths = []
  if (tarefa?.storage_path) paths.push(String(tarefa.storage_path))
  const arquivos = Array.isArray(tarefa?.payload?.arquivos) ? tarefa.payload.arquivos : []
  for (const item of arquivos) {
    if (item?.storage_path) paths.push(String(item.storage_path))
  }
  return Array.from(new Set(paths.filter((p) => p.startsWith(`${TEMP_PREFIX}/`))))
}

async function deleteStoragePaths({ supabaseAdmin, supabaseUser, bucket = TEMP_BUCKET, paths = [] }) {
  const cleanPaths = Array.from(new Set((paths || []).filter(Boolean)))
  if (cleanPaths.length === 0) return
  const client = supabaseAdmin || supabaseUser
  if (!client?.storage) return
  try {
    await client.storage.from(bucket).remove(cleanPaths)
  } catch (err) {
    console.warn('Falha ao remover arquivos temporários do Bento:', err?.message || err)
  }
}

async function sweepExpiredTempFiles({ supabaseAdmin, lojaId, userId }) {
  if (!supabaseAdmin?.storage || !lojaId || !userId) return
  try {
    const folder = `${TEMP_PREFIX}/${lojaId}/${userId}`
    const { data: objects } = await supabaseAdmin.storage
      .from(TEMP_BUCKET)
      .list(folder, { limit: 60 })
    if (!Array.isArray(objects) || objects.length === 0) return

    const cutoffMs = Date.now() - 25 * 60 * 1000
    const expired = objects
      .filter((obj) => {
        const ts = obj?.created_at || obj?.updated_at
        if (!ts) return false
        return new Date(ts).getTime() < cutoffMs
      })
      .map((obj) => `${folder}/${obj.name}`)

    if (expired.length > 0) {
      await supabaseAdmin.storage.from(TEMP_BUCKET).remove(expired)
    }
  } catch {
    // limpeza oportunista não bloqueante
  }
}

async function downloadFileAsBase64({ supabaseAdmin, supabaseUser, bucket = TEMP_BUCKET, storagePath }) {
  const client = supabaseAdmin || supabaseUser
  const { data: blob, error } = await client.storage.from(bucket).download(storagePath)
  if (error || !blob) {
    throw new Error(error?.message || 'Não foi possível recuperar o arquivo temporário para análise.')
  }
  const arrayBuf = await blob.arrayBuffer()
  return Buffer.from(arrayBuf).toString('base64')
}

async function notifyOriginatingDeviceOnly({
  supabaseAdmin,
  env,
  tarefa,
  titulo,
  mensagem,
  tone = 'bento',
  subtitulo = 'Bento IA',
}) {
  if (!supabaseAdmin || !tarefa?.onesignal_subscription_id || tarefa.notificado_em) {
    return
  }
  try {
    const res = await sendModularNotification({
      supabaseAdmin,
      env,
      lojaId: tarefa.loja_id,
      modulo: getModuleForTipo(tarefa.tipo),
      categoria: 'bento',
      tone,
      subtitulo,
      titulo,
      mensagem: String(mensagem || '').replace(/\s+/g, ' ').slice(0, 140),
      url: getDestinationUrlForTipo(tarefa.tipo),
      onlyUserId: tarefa.usuario_id,
      onlySubscriptionId: tarefa.onesignal_subscription_id,
      deviceOnly: true,
    })

    if (res?.sent > 0) {
      await supabaseAdmin
        .from('bento_tarefas')
        .update({ notificado_em: new Date().toISOString() })
        .eq('id', tarefa.id)
    }
  } catch (err) {
    console.warn('Falha ao notificar dispositivo solicitante do Bento:', err?.message || err)
  }
}

async function loadProfile(supabase, userId) {
  let profileResult = await supabase
    .from('usuarios')
    .select('loja_id, role, ativo, permissoes, lojas(nome, nicho)')
    .eq('id', userId)
    .maybeSingle()

  if (profileResult.error && profileResult.error.code === '42703') {
    profileResult = await supabase
      .from('usuarios')
      .select('loja_id, role, ativo, lojas(nome)')
      .eq('id', userId)
      .maybeSingle()
  }
  if (profileResult.error) throw profileResult.error
  return profileResult.data
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const env = globalThis.process?.env || {}
  const geminiApiKey = env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY
  const auth = await authenticateSupabaseRequest(req, { env, routeName: 'bento-tarefas' })
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, code: auth.code })
  }

  const supabase = auth.supabaseUser
  const supabaseAdmin = auth.supabaseAdmin
  const dbWrite = supabaseAdmin || supabase
  const userId = auth.user.id
  const action = String(req.body?.action || '').trim()

  try {
    if (typeof action === 'string' && action.startsWith('import_')) {
      return await handleImportAction({ action, req, res, auth, env, geminiApiKey })
    }

    const profile = await loadProfile(supabase, userId)
    if (!profile?.ativo || !profile?.loja_id) {
      return res.status(403).json({ error: 'Perfil ativo da loja não encontrado.' })
    }
    const lojaId = profile.loja_id

    // ========================================================================
    // 1. LISTAR ESTADO (tarefas recentes + conversa persistida opcional)
    // ========================================================================
    if (action === 'listar_estado') {
      const contexto = req.body?.contexto
      const resTarefas = await supabase
        .from('bento_tarefas')
        .select('*')
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .order('criado_em', { ascending: false })
        .limit(25)
      if (resTarefas.error) throw resTarefas.error

      let conversa = null
      let mensagens = []
      if (contexto && CONTEXTOS_CHAT.has(contexto)) {
        const resConv = await supabase
          .from('bento_conversas')
          .select('*')
          .eq('loja_id', lojaId)
          .eq('usuario_id', userId)
          .eq('contexto', contexto)
          .maybeSingle()
        if (resConv.error) throw resConv.error
        conversa = resConv.data || null

        if (conversa) {
          const resMsgs = await supabase
            .from('bento_mensagens')
            .select('*')
            .eq('conversa_id', conversa.id)
            .eq('loja_id', lojaId)
            .order('criado_em', { ascending: true })
            .limit(80)
          if (resMsgs.error) throw resMsgs.error
          mensagens = resMsgs.data || []
        }
      }

      return res.status(200).json({
        ok: true,
        tarefas: resTarefas.data || [],
        conversa,
        mensagens,
        conversa_virgem: !conversa || mensagens.length === 0,
      })
    }

    // ========================================================================
    // 2. CRIAR SOLICITAÇÃO PERSISTIDA (+ MENSAGEM DO USUÁRIO PARA CHATS)
    // ========================================================================
    if (action === 'criar') {
      const tipo = String(req.body?.tipo || '').trim()
      if (!TIPOS_VALIDOS.has(tipo)) {
        return res.status(400).json({ error: 'Tipo de solicitação inválido para o Bento.' })
      }
      if (!checkPermissionForTipo(profile, tipo)) {
        return res.status(403).json({ error: 'Você não tem permissão para usar o Bento nesta seção.' })
      }

      if (
        req.body?.imageBase64
        || req.body?.base64
        || req.body?.payload?.imageBase64
        || req.body?.payload?.base64
      ) {
        return res.status(400).json({
          error: 'Envie imagens e documentos diretamente ao Storage usando apenas a referência storage_path.',
        })
      }

      const preCheck = await supabase.rpc('verificar_e_registrar_uso_ia', {
        p_tokens: 0,
        p_somente_verificar: true,
      })
      if (preCheck.error && preCheck.error.code !== '42883') throw preCheck.error
      if (preCheck.data && preCheck.data.permitido === false) {
        const statusCode = preCheck.data.motivo === 'rate_limit' ? 429 : 403
        return res.status(statusCode).json({
          error: preCheck.data.mensagem || 'Uso de IA indisponível no momento.',
          motivo: preCheck.data.motivo,
        })
      }

      const dispositivoId = cleanString(req.body?.dispositivo_id, 120) || 'web-device'
      const subscriptionId = cleanString(req.body?.onesignal_subscription_id, 160) || null
      const payload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {}
      const storageBucket = req.body?.storage_bucket ? cleanString(req.body.storage_bucket, 80) : null
      const storagePath = req.body?.storage_path ? cleanString(req.body.storage_path, 300) : null

      if (tipo === 'foto') {
        if (storageBucket !== TEMP_BUCKET || !isValidTempStoragePath(storagePath, lojaId, userId)) {
          return res.status(400).json({
            error: 'Referência de Storage inválida para a foto do produto.',
          })
        }
      }

      if (tipo === 'nota') {
        const arquivosLote = Array.isArray(payload?.arquivos) ? payload.arquivos : []
        if (arquivosLote.length === 0 || arquivosLote.length > 20) {
          return res.status(400).json({
            error: 'Envie entre 1 e 20 arquivos válidos por lote via Storage.',
          })
        }
        for (const item of arquivosLote) {
          if (
            !item
            || item.storage_bucket !== TEMP_BUCKET
            || !isValidTempStoragePath(item.storage_path, lojaId, userId)
          ) {
            return res.status(400).json({
              error: 'Um dos arquivos do lote possui referência de Storage inválida.',
            })
          }
        }
      }

      let conversa = null
      let mensagemUsuario = null

      if (CONTEXTOS_CHAT.has(tipo)) {
        const isAudioInput = Boolean(storagePath && payload?.origem === 'audio')
        if (isAudioInput && (storageBucket !== TEMP_BUCKET || !isValidTempStoragePath(storagePath, lojaId, userId))) {
          return res.status(400).json({
            error: 'Referência de Storage inválida para o áudio enviado.',
          })
        }

        const textoMensagem = isAudioInput
          ? (cleanString(payload?.texto, 2000) || '[Áudio enviado — transcrevendo...]')
          : cleanString(payload?.texto, 2000)

        if (!textoMensagem) {
          return res.status(400).json({ error: 'Digite uma mensagem ou grave um áudio para enviar ao Bento.' })
        }

        const { data: convData, error: errConv } = await dbWrite
          .from('bento_conversas')
          .upsert(
            {
              loja_id: lojaId,
              usuario_id: userId,
              contexto: tipo,
              atualizado_em: new Date().toISOString(),
            },
            { onConflict: 'loja_id,usuario_id,contexto' },
          )
          .select('*')
          .single()
        if (errConv) throw errConv
        conversa = convData

        // Se existir alguma tarefa ativa antiga nessa conversa, interrompe para não responder fora de ordem
        await dbWrite
          .from('bento_tarefas')
          .update({
            status: 'cancelada',
            cancelado_em: new Date().toISOString(),
            atualizado_em: new Date().toISOString(),
          })
          .eq('loja_id', lojaId)
          .eq('usuario_id', userId)
          .eq('conversa_id', conversa.id)
          .in('status', ['pendente', 'processando', 'aguardando_retentativa'])

        const { data: msgRow, error: errMsg } = await dbWrite
          .from('bento_mensagens')
          .insert({
            conversa_id: conversa.id,
            loja_id: lojaId,
            usuario_id: userId,
            role: 'user',
            conteudo: textoMensagem,
            status: 'concluida',
          })
          .select('*')
          .single()
        if (errMsg) throw errMsg
        mensagemUsuario = msgRow
      }

      const payloadComMsg = mensagemUsuario
        ? { ...payload, mensagem_usuario_id: mensagemUsuario.id }
        : payload

      const { data: tarefaRow, error: errTarefa } = await dbWrite
        .from('bento_tarefas')
        .insert({
          loja_id: lojaId,
          usuario_id: userId,
          conversa_id: conversa?.id || null,
          tipo,
          status: 'pendente',
          dispositivo_id: dispositivoId,
          onesignal_subscription_id: subscriptionId,
          payload: payloadComMsg,
          storage_bucket: storageBucket,
          storage_path: storagePath,
          tentativas: 0,
          max_tentativas: 4,
        })
        .select('*')
        .single()
      if (errTarefa) throw errTarefa

      if (mensagemUsuario) {
        await dbWrite
          .from('bento_mensagens')
          .update({ tarefa_id: tarefaRow.id })
          .eq('id', mensagemUsuario.id)
      }

      return res.status(200).json({
        ok: true,
        tarefa: tarefaRow,
        conversa,
        mensagem_usuario: mensagemUsuario ? { ...mensagemUsuario, tarefa_id: tarefaRow.id } : null,
      })
    }

    // ========================================================================
    // 3. EXECUTAR TAREFA EM SEGUNDO PLANO (COM RETENTATIVA E TRIAGEM DE IMAGEM)
    // ========================================================================
    if (action === 'executar') {
      const tarefaId = req.body?.tarefa_id
      if (!tarefaId) {
        return res.status(400).json({ error: 'Identificador da tarefa não informado.' })
      }
      if (!geminiApiKey) {
        return res.status(500).json({ error: 'Chave GEMINI_API_KEY não configurada no servidor.' })
      }

      const { data: tarefaAtual, error: errFetch } = await dbWrite
        .from('bento_tarefas')
        .select('*')
        .eq('id', tarefaId)
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .maybeSingle()
      if (errFetch) throw errFetch
      if (!tarefaAtual) {
        return res.status(404).json({ error: 'Solicitação do Bento não encontrada.' })
      }

      if (['concluida', 'cancelada', 'imagem_invalida', 'erro'].includes(tarefaAtual.status)) {
        return res.status(200).json({ ok: true, tarefa: tarefaAtual })
      }

      // Evita concorrência se outro worker já estiver no meio da execução nos últimos 25s
      if (tarefaAtual.status === 'processando') {
        const startedMs = new Date(tarefaAtual.atualizado_em || tarefaAtual.iniciado_em || 0).getTime()
        if (Date.now() - startedMs < 25000) {
          return res.status(200).json({ ok: true, tarefa: tarefaAtual, already_running: true })
        }
      }

      const tentativaAtual = Number(tarefaAtual.tentativas || 0) + 1
      const nowIso = new Date().toISOString()

      const { data: claimed, error: errClaim } = await dbWrite
        .from('bento_tarefas')
        .update({
          status: 'processando',
          tentativas: tentativaAtual,
          iniciado_em: tarefaAtual.iniciado_em || nowIso,
          atualizado_em: nowIso,
        })
        .eq('id', tarefaId)
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .in('status', ['pendente', 'aguardando_retentativa', 'processando'])
        .select('*')
        .maybeSingle()
      if (errClaim) throw errClaim
      if (!claimed) {
        const { data: latest } = await dbWrite
          .from('bento_tarefas')
          .select('*')
          .eq('id', tarefaId)
          .maybeSingle()
        return res.status(200).json({ ok: true, tarefa: latest || tarefaAtual })
      }

      let mensagemAssistente = null
      let mensagemUsuarioAtualizada = null

      try {
        if (CONTEXTOS_CHAT.has(claimed.tipo)) {
          let payloadWorking = claimed.payload && typeof claimed.payload === 'object' ? claimed.payload : {}
          let textoTranscrito = cleanString(payloadWorking.transcricao || '', 2000)

          if (claimed.storage_path && !textoTranscrito) {
            const audioBase64 = await downloadFileAsBase64({
              supabaseAdmin,
              supabaseUser: supabase,
              bucket: claimed.storage_bucket || TEMP_BUCKET,
              storagePath: claimed.storage_path,
            })

            const transcricaoRes = await transcribeAudioWithBento({
              apiKey: geminiApiKey,
              env,
              base64Data: audioBase64,
              mimeType: payloadWorking.mimeType || 'audio/webm',
            })

            await deleteStoragePaths({
              supabaseAdmin,
              supabaseUser: supabase,
              bucket: claimed.storage_bucket || TEMP_BUCKET,
              paths: [claimed.storage_path],
            })

            textoTranscrito = cleanString(transcricaoRes.text, 2000)
            if (transcricaoRes.tokenCount > 0) {
              try {
                await supabase.rpc('verificar_e_registrar_uso_ia', {
                  p_tokens: transcricaoRes.tokenCount,
                  p_somente_verificar: false,
                })
              } catch {
                // registro não bloqueante
              }
            }

            const conteudoUsuarioFinal = textoTranscrito || 'Áudio inaudível ou vazio. Tente gravar novamente.'
            if (payloadWorking.mensagem_usuario_id) {
              const { data: msgUpd } = await dbWrite
                .from('bento_mensagens')
                .update({ conteudo: conteudoUsuarioFinal })
                .eq('id', payloadWorking.mensagem_usuario_id)
                .eq('loja_id', lojaId)
                .select('*')
                .maybeSingle()
              if (msgUpd) mensagemUsuarioAtualizada = msgUpd
            }

            payloadWorking = {
              ...payloadWorking,
              texto: textoTranscrito,
              transcricao: textoTranscrito,
            }
            await dbWrite
              .from('bento_tarefas')
              .update({
                payload: payloadWorking,
                storage_path: null,
                atualizado_em: new Date().toISOString(),
              })
              .eq('id', claimed.id)

            if (!textoTranscrito) {
              const { data: doneSilent } = await dbWrite
                .from('bento_tarefas')
                .update({
                  status: 'concluida',
                  resultado: {
                    reply: 'Não consegui ouvir nenhuma fala clara nesse áudio. Pode gravar novamente ou digitar sua mensagem?',
                    proposed_action: null,
                  },
                  concluido_em: new Date().toISOString(),
                  atualizado_em: new Date().toISOString(),
                })
                .eq('id', claimed.id)
                .select('*')
                .single()

              if (claimed.conversa_id) {
                const { data: assistantSilent } = await dbWrite
                  .from('bento_mensagens')
                  .insert({
                    conversa_id: claimed.conversa_id,
                    loja_id: lojaId,
                    usuario_id: userId,
                    tarefa_id: claimed.id,
                    role: 'assistant',
                    conteudo: 'Não consegui ouvir nenhuma fala clara nesse áudio. Pode gravar novamente ou digitar sua mensagem?',
                    proposed_action: null,
                    action_status: null,
                    status: 'concluida',
                  })
                  .select('*')
                  .single()
                mensagemAssistente = assistantSilent
              }

              return res.status(200).json({
                ok: true,
                tarefa: doneSilent,
                mensagem_usuario_atualizada: mensagemUsuarioAtualizada,
                mensagem_assistente: mensagemAssistente,
              })
            }
          }

          let mensagensHistorico = []
          let convMetaRow = null
          if (claimed.conversa_id) {
            let convRes = await dbWrite
              .from('bento_conversas')
              .select('id, metadados')
              .eq('id', claimed.conversa_id)
              .eq('loja_id', lojaId)
              .maybeSingle()
            if (convRes.error?.code === '42703') {
              convRes = await dbWrite
                .from('bento_conversas')
                .select('id')
                .eq('id', claimed.conversa_id)
                .eq('loja_id', lojaId)
                .maybeSingle()
            }
            convMetaRow = convRes.data || null

            const { data: msgsDb } = await supabase
              .from('bento_mensagens')
              .select('id, role, conteudo, proposed_action, action_status')
              .eq('conversa_id', claimed.conversa_id)
              .eq('loja_id', lojaId)
              .in('role', ['user', 'assistant'])
              .neq('status', 'interrompida')
              .order('criado_em', { ascending: true })
              .limit(24)

            mensagensHistorico = (msgsDb || []).map((m) => {
              const baseText = textoTranscrito && payloadWorking.mensagem_usuario_id && m.id === payloadWorking.mensagem_usuario_id
                ? textoTranscrito
                : m.conteudo
              let actionNote = ''
              if (m.role === 'assistant' && m.proposed_action) {
                if (m.action_status === 'confirmed') {
                  const targetNome = m.proposed_action.data?.nome_pai || m.proposed_action.data?.nome || ''
                  actionNote = `\n[Ação JÁ APLICADA com sucesso no banco — não recriar como novo cadastro: ${m.proposed_action.type}${targetNome ? ` (${targetNome})` : ''}]`
                } else if (m.action_status === 'cancelled') {
                  actionNote = '\n[Proposta anterior cancelada pelo usuário]'
                } else {
                  actionNote = `\n[Rascunho pendente nessa rodada: ${JSON.stringify(m.proposed_action.data || m.proposed_action)}]`
                }
              }
              return {
                role: m.role,
                text: `${baseText || ''}${actionNote}`,
              }
            })
          }
          if (mensagensHistorico.length === 0 && (textoTranscrito || payloadWorking.texto)) {
            mensagensHistorico = [{ role: 'user', text: String(textoTranscrito || payloadWorking.texto) }]
          }

          const draftMemory = convMetaRow?.metadados?.rascunho_ativo || null

          const out = claimed.tipo === 'financeiro'
            ? await runFinanceiroInference({
                supabase,
                env,
                apiKey: geminiApiKey,
                profile,
                messages: mensagensHistorico,
                periodoInicio: claimed.payload?.periodoInicio,
                periodoFim: claimed.payload?.periodoFim,
                periodoLabel: claimed.payload?.periodoLabel,
                taxasCartao: claimed.payload?.taxasCartao || null,
              })
            : await runAgenteCatalogoInference({
                supabase,
                env,
                apiKey: geminiApiKey,
                profile,
                messages: mensagensHistorico,
                isCatalogoMode: claimed.tipo === 'catalogo',
                draftMemory,
              })

          // Verifica se usuário interrompeu enquanto o modelo respondia
          const { data: freshCheck } = await dbWrite
            .from('bento_tarefas')
            .select('status')
            .eq('id', claimed.id)
            .maybeSingle()
          if (freshCheck?.status === 'cancelada') {
            return res.status(200).json({ ok: true, tarefa: { ...claimed, status: 'cancelada' } })
          }

          if (out.tokenCount > 0) {
            try {
              await supabase.rpc('verificar_e_registrar_uso_ia', {
                p_tokens: out.tokenCount,
                p_somente_verificar: false,
              })
            } catch {
              // registro não bloqueante
            }
          }

          if (claimed.conversa_id) {
            const { data: assistantRow, error: errInsMsg } = await dbWrite
              .from('bento_mensagens')
              .insert({
                conversa_id: claimed.conversa_id,
                loja_id: lojaId,
                usuario_id: userId,
                tarefa_id: claimed.id,
                role: 'assistant',
                conteudo: out.reply,
                proposed_action: out.proposedAction || null,
                action_status: out.proposedAction ? 'pending' : null,
                status: 'concluida',
              })
              .select('*')
              .single()
            if (errInsMsg) throw errInsMsg
            mensagemAssistente = assistantRow

            const nextMeta = convMetaRow?.metadados && typeof convMetaRow.metadados === 'object'
              ? { ...convMetaRow.metadados }
              : {}
            if (out.updatedDraft !== undefined) {
              nextMeta.rascunho_ativo = out.updatedDraft || null
            }

            const updConvRes = await dbWrite
              .from('bento_conversas')
              .update({
                metadados: nextMeta,
                atualizado_em: new Date().toISOString(),
              })
              .eq('id', claimed.conversa_id)
            if (updConvRes.error?.code === '42703') {
              await dbWrite
                .from('bento_conversas')
                .update({ atualizado_em: new Date().toISOString() })
                .eq('id', claimed.conversa_id)
            }
          }

          const { data: doneRow } = await dbWrite
            .from('bento_tarefas')
            .update({
              status: 'concluida',
              resultado: {
                reply: out.reply,
                proposed_action: out.proposedAction || null,
                modelo_usado: out.modelUsed || null,
              },
              concluido_em: new Date().toISOString(),
              atualizado_em: new Date().toISOString(),
            })
            .eq('id', claimed.id)
            .select('*')
            .single()

          await notifyOriginatingDeviceOnly({
            supabaseAdmin,
            env,
            tarefa: doneRow,
            titulo: claimed.tipo === 'financeiro'
              ? 'Bento concluiu sua análise financeira'
              : 'Bento respondeu sua solicitação',
            mensagem: out.reply,
          })

          return res.status(200).json({
            ok: true,
            tarefa: doneRow,
            mensagem_usuario_atualizada: mensagemUsuarioAtualizada,
            mensagem_assistente: mensagemAssistente,
          })
        }

        // ====== EXECUÇÃO DE FOTO ÚNICA ======
        if (claimed.tipo === 'foto') {
          if (!claimed.storage_path) {
            throw new Error('Imagem temporária da solicitação não localizada.')
          }
          const base64Data = await downloadFileAsBase64({
            supabaseAdmin,
            supabaseUser: supabase,
            bucket: claimed.storage_bucket || TEMP_BUCKET,
            storagePath: claimed.storage_path,
          })

          const analise = await runMidiaAnalysisInference({
            supabase,
            env,
            apiKey: geminiApiKey,
            profile,
            base64Data,
            mimeType: claimed.payload?.mimeType || 'image/jpeg',
            codigoBarras: cleanString(claimed.payload?.codigoBarras, 64),
          })

          const { data: freshCheck } = await dbWrite
            .from('bento_tarefas')
            .select('status')
            .eq('id', claimed.id)
            .maybeSingle()
          if (freshCheck?.status === 'cancelada') {
            await deleteStoragePaths({
              supabaseAdmin,
              supabaseUser: supabase,
              bucket: claimed.storage_bucket || TEMP_BUCKET,
              paths: collectStoragePathsFromTask(claimed),
            })
            return res.status(200).json({ ok: true, tarefa: { ...claimed, status: 'cancelada' } })
          }

          if (analise.tokenCount > 0) {
            try {
              await supabase.rpc('verificar_e_registrar_uso_ia', {
                p_tokens: analise.tokenCount,
                p_somente_verificar: false,
              })
            } catch {
              // registro não bloqueante
            }
          }

          if (!analise.imagemValida) {
            await deleteStoragePaths({
              supabaseAdmin,
              supabaseUser: supabase,
              bucket: claimed.storage_bucket || TEMP_BUCKET,
              paths: collectStoragePathsFromTask(claimed),
            })

            const { data: invalidRow } = await dbWrite
              .from('bento_tarefas')
              .update({
                status: 'imagem_invalida',
                erro_mensagem: analise.motivoInvalida,
                storage_path: null,
                resultado: {
                  eh_produto_valido: false,
                  qualidade_imagem: analise.qualidadeImagem,
                  motivo_invalida: analise.motivoInvalida,
                },
                concluido_em: new Date().toISOString(),
                atualizado_em: new Date().toISOString(),
              })
              .eq('id', claimed.id)
              .select('*')
              .single()

            await notifyOriginatingDeviceOnly({
              supabaseAdmin,
              env,
              tarefa: invalidRow,
              titulo: 'Foto não reconhecida pelo Bento',
              mensagem: analise.motivoInvalida,
              tone: 'alerta',
            })

            return res.status(200).json({ ok: true, tarefa: invalidRow })
          }

          const { data: doneRow } = await dbWrite
            .from('bento_tarefas')
            .update({
              status: 'concluida',
              resultado: {
                eh_produto_valido: true,
                dados: analise.dadosExtraidos,
                codigoBarras: claimed.payload?.codigoBarras || '',
                modelo_usado: analise.modelUsed || null,
              },
              concluido_em: new Date().toISOString(),
              atualizado_em: new Date().toISOString(),
            })
            .eq('id', claimed.id)
            .select('*')
            .single()

          await notifyOriginatingDeviceOnly({
            supabaseAdmin,
            env,
            tarefa: doneRow,
            titulo: analise.dadosExtraidos?.nome
              ? `Produto lido: ${analise.dadosExtraidos.nome}`
              : 'Leitura da embalagem concluída',
            mensagem: 'Toque para conferir os dados extraídos pelo Bento e concluir o cadastro.',
          })

          void sweepExpiredTempFiles({ supabaseAdmin, lojaId, userId })
          return res.status(200).json({ ok: true, tarefa: doneRow })
        }

        // ====== EXECUÇÃO EM LOTE (NOTA / PDF) ======
        if (claimed.tipo === 'nota') {
          const arquivos = Array.isArray(claimed.payload?.arquivos) ? claimed.payload.arquivos : []
          if (arquivos.length === 0) {
            throw new Error('Nenhum arquivo encontrado nesta solicitação de importação.')
          }

          const itensResultados = new Array(arquivos.length)
          let totalTokens = 0

          const processarArquivoItem = async (item, index) => {
            try {
              const base64Data = await downloadFileAsBase64({
                supabaseAdmin,
                supabaseUser: supabase,
                bucket: item.storage_bucket || TEMP_BUCKET,
                storagePath: item.storage_path,
              })
              const analise = await runMidiaAnalysisInference({
                supabase,
                env,
                apiKey: geminiApiKey,
                profile,
                base64Data,
                mimeType: item.mimeType || 'image/jpeg',
                codigoBarras: cleanString(item.codigoBarras, 64),
              })
              totalTokens += Number(analise.tokenCount || 0)

              if (!analise.imagemValida) {
                itensResultados[index] = {
                  id: item.id,
                  fileName: item.fileName,
                  isPdf: Boolean(item.isPdf),
                  codigoBarras: item.codigoBarras || null,
                  imagem_invalida: true,
                  qualidade_imagem: analise.qualidadeImagem,
                  motivo_invalida: analise.motivoInvalida,
                  dados: null,
                }
                return
              }

              itensResultados[index] = {
                id: item.id,
                fileName: item.fileName,
                isPdf: Boolean(item.isPdf),
                codigoBarras: item.codigoBarras || null,
                imagem_invalida: false,
                dados: analise.dadosExtraidos,
              }
            } catch (itemErr) {
              itensResultados[index] = {
                id: item.id,
                fileName: item.fileName,
                isPdf: Boolean(item.isPdf),
                codigoBarras: item.codigoBarras || null,
                imagem_invalida: false,
                erro_leitura: itemErr?.message || 'Não foi possível ler este arquivo automaticamente.',
                dados: { nome: '', marca: '', setor: '', data_validade: '' },
              }
            }
          }

          for (let i = 0; i < arquivos.length; i += 2) {
            const slice = arquivos.slice(i, i + 2)
            await Promise.all(slice.map((item, offset) => processarArquivoItem(item, i + offset)))
          }

          const { data: freshCheck } = await dbWrite
            .from('bento_tarefas')
            .select('status')
            .eq('id', claimed.id)
            .maybeSingle()

          // Para lote, não precisamos manter os arquivos no Storage após extração dos textos/campos
          await deleteStoragePaths({
            supabaseAdmin,
            supabaseUser: supabase,
            bucket: TEMP_BUCKET,
            paths: collectStoragePathsFromTask(claimed),
          })

          if (freshCheck?.status === 'cancelada') {
            return res.status(200).json({ ok: true, tarefa: { ...claimed, status: 'cancelada' } })
          }

          if (totalTokens > 0) {
            try {
              await supabase.rpc('verificar_e_registrar_uso_ia', {
                p_tokens: totalTokens,
                p_somente_verificar: false,
              })
            } catch {
              // registro não bloqueante
            }
          }

          const validos = itensResultados.filter((it) => it && !it.imagem_invalida)
          const invalidos = itensResultados.filter((it) => it && it.imagem_invalida)

          if (validos.length === 0 && invalidos.length > 0) {
            const motivoGeral = invalidos[0].motivo_invalida
              || 'As imagens enviadas não mostram produtos legíveis ou estão muito borradas.'
            const { data: invalidRow } = await dbWrite
              .from('bento_tarefas')
              .update({
                status: 'imagem_invalida',
                erro_mensagem: motivoGeral,
                storage_path: null,
                resultado: { itens: itensResultados, total_validos: 0, total_invalidos: invalidos.length },
                concluido_em: new Date().toISOString(),
                atualizado_em: new Date().toISOString(),
              })
              .eq('id', claimed.id)
              .select('*')
              .single()

            await notifyOriginatingDeviceOnly({
              supabaseAdmin,
              env,
              tarefa: invalidRow,
              titulo: 'Arquivos não reconhecidos pelo Bento',
              mensagem: motivoGeral,
              tone: 'alerta',
            })

            return res.status(200).json({ ok: true, tarefa: invalidRow })
          }

          const { data: doneRow } = await dbWrite
            .from('bento_tarefas')
            .update({
              status: 'concluida',
              storage_path: null,
              resultado: {
                itens: itensResultados,
                total_validos: validos.length,
                total_invalidos: invalidos.length,
              },
              concluido_em: new Date().toISOString(),
              atualizado_em: new Date().toISOString(),
            })
            .eq('id', claimed.id)
            .select('*')
            .single()

          await notifyOriginatingDeviceOnly({
            supabaseAdmin,
            env,
            tarefa: doneRow,
            titulo: `Lote lido pelo Bento (${validos.length} item(ns))`,
            mensagem: 'Toque para revisar e confirmar o cadastro dos produtos no estoque.',
          })

          void sweepExpiredTempFiles({ supabaseAdmin, lojaId, userId })
          return res.status(200).json({ ok: true, tarefa: doneRow })
        }
      } catch (execError) {
        const canRetry = tentativaAtual < Number(claimed.max_tentativas || 4)
          && shouldFallbackError(execError)

        const { data: latestStatusRow } = await dbWrite
          .from('bento_tarefas')
          .select('status')
          .eq('id', claimed.id)
          .maybeSingle()
        if (latestStatusRow?.status === 'cancelada') {
          await deleteStoragePaths({
            supabaseAdmin,
            supabaseUser: supabase,
            bucket: TEMP_BUCKET,
            paths: collectStoragePathsFromTask(claimed),
          })
          return res.status(200).json({ ok: true, tarefa: { ...claimed, status: 'cancelada' } })
        }

        if (canRetry) {
          const backoffSeconds = Math.min(25, Math.pow(2, tentativaAtual) * 2)
          const nextRetryIso = new Date(Date.now() + backoffSeconds * 1000).toISOString()
          const { data: retryRow } = await dbWrite
            .from('bento_tarefas')
            .update({
              status: 'aguardando_retentativa',
              erro_mensagem: String(execError?.message || execError).slice(0, 260),
              proxima_tentativa_em: nextRetryIso,
              atualizado_em: new Date().toISOString(),
            })
            .eq('id', claimed.id)
            .select('*')
            .single()

          return res.status(200).json({ ok: true, tarefa: retryRow, will_retry: true })
        }

        // Erro definitivo: limpa arquivos temporários para não deixar lixo no Storage
        await deleteStoragePaths({
          supabaseAdmin,
          supabaseUser: supabase,
          bucket: TEMP_BUCKET,
          paths: collectStoragePathsFromTask(claimed),
        })

        const errText = execError?.message || 'Não foi possível concluir sua solicitação com o Bento.'
        if (claimed.conversa_id) {
          try {
            await dbWrite
              .from('bento_mensagens')
              .insert({
                conversa_id: claimed.conversa_id,
                loja_id: lojaId,
                usuario_id: userId,
                tarefa_id: claimed.id,
                role: 'system',
                conteudo: `Não consegui concluir esta resposta agora: ${errText}`,
                status: 'erro',
              })
          } catch {
            // falha silenciosa ao registrar mensagem de erro
          }
        }

        const { data: errorRow } = await dbWrite
          .from('bento_tarefas')
          .update({
            status: 'erro',
            erro_mensagem: String(errText).slice(0, 300),
            storage_path: null,
            concluido_em: new Date().toISOString(),
            atualizado_em: new Date().toISOString(),
          })
          .eq('id', claimed.id)
          .select('*')
          .single()

        return res.status(200).json({ ok: false, tarefa: errorRow, error: errText })
      }
    }

    // ========================================================================
    // 4. INTERROMPER / CANCELAR SOLICITAÇÃO IMEDIATAMENTE
    // ========================================================================
    if (action === 'cancelar') {
      const tarefaId = req.body?.tarefa_id
      if (!tarefaId) {
        return res.status(400).json({ error: 'Informe a tarefa para interromper.' })
      }

      const { data: existing, error: errFind } = await dbWrite
        .from('bento_tarefas')
        .select('*')
        .eq('id', tarefaId)
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .maybeSingle()
      if (errFind) throw errFind
      if (!existing) {
        return res.status(404).json({ error: 'Solicitação não encontrada.' })
      }

      await deleteStoragePaths({
        supabaseAdmin,
        supabaseUser: supabase,
        bucket: existing.storage_bucket || TEMP_BUCKET,
        paths: collectStoragePathsFromTask(existing),
      })

      const nowIso = new Date().toISOString()
      const { data: canceledRow, error: errCancel } = await dbWrite
        .from('bento_tarefas')
        .update({
          status: 'cancelada',
          storage_path: null,
          cancelado_em: nowIso,
          atualizado_em: nowIso,
        })
        .eq('id', existing.id)
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .select('*')
        .single()
      if (errCancel) throw errCancel

      let msgInterrupcao = null
      if (existing.conversa_id && !['concluida', 'cancelada', 'erro'].includes(existing.status)) {
        const { data: sysMsg } = await dbWrite
          .from('bento_mensagens')
          .insert({
            conversa_id: existing.conversa_id,
            loja_id: lojaId,
            usuario_id: userId,
            tarefa_id: existing.id,
            role: 'system',
            conteudo: 'Solicitação interrompida por você.',
            status: 'interrompida',
          })
          .select('*')
          .maybeSingle()
        msgInterrupcao = sysMsg || null
      }

      return res.status(200).json({
        ok: true,
        tarefa: canceledRow,
        mensagem_interrupcao: msgInterrupcao,
      })
    }

    // ========================================================================
    // 5. LIMPAR ARQUIVOS TEMPORÁRIOS / DESCARTAR TAREFA DEFINITIVAMENTE NO BANCO
    // ========================================================================
    if (action === 'descartar_tarefa') {
      const tarefaId = req.body?.tarefa_id
      if (!tarefaId) {
        return res.status(400).json({ error: 'Identificador da tarefa não informado.' })
      }
      const { data: tarefa, error: errFind } = await dbWrite
        .from('bento_tarefas')
        .select('*')
        .eq('id', tarefaId)
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .maybeSingle()
      if (errFind) throw errFind
      if (!tarefa) {
        return res.status(404).json({ error: 'Solicitação não encontrada.' })
      }

      await deleteStoragePaths({
        supabaseAdmin,
        supabaseUser: supabase,
        bucket: tarefa.storage_bucket || TEMP_BUCKET,
        paths: collectStoragePathsFromTask(tarefa),
      })

      const nowIso = new Date().toISOString()
      const { data: discardedRow, error: errUpd } = await dbWrite
        .from('bento_tarefas')
        .update({
          status: 'cancelada',
          storage_path: null,
          resultado: null,
          erro_mensagem: null,
          cancelado_em: nowIso,
          atualizado_em: nowIso,
        })
        .eq('id', tarefa.id)
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .select('*')
        .single()
      if (errUpd) throw errUpd

      return res.status(200).json({ ok: true, tarefa: discardedRow })
    }

    if (action === 'limpar_temp') {
      const tarefaId = req.body?.tarefa_id
      const marcarConsumida = Boolean(req.body?.marcar_consumida)
      if (!tarefaId) {
        return res.status(400).json({ error: 'Identificador da tarefa não informado.' })
      }
      const { data: tarefa } = await dbWrite
        .from('bento_tarefas')
        .select('*')
        .eq('id', tarefaId)
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .maybeSingle()

      let updatedTask = tarefa || null
      if (tarefa) {
        await deleteStoragePaths({
          supabaseAdmin,
          supabaseUser: supabase,
          bucket: tarefa.storage_bucket || TEMP_BUCKET,
          paths: collectStoragePathsFromTask(tarefa),
        })
        const nowIso = new Date().toISOString()
        const updFields = marcarConsumida
          ? {
              status: 'cancelada',
              storage_path: null,
              cancelado_em: nowIso,
              atualizado_em: nowIso,
            }
          : {
              storage_path: null,
              atualizado_em: nowIso,
            }
        const { data: updRow } = await dbWrite
          .from('bento_tarefas')
          .update(updFields)
          .eq('id', tarefa.id)
          .select('*')
          .maybeSingle()
        if (updRow) updatedTask = updRow
      }

      return res.status(200).json({ ok: true, tarefa: updatedTask })
    }

    // ========================================================================
    // 6. PERSISTIR STATUS DE CARD DE AÇÃO NA CONVERSA
    // ========================================================================
    if (action === 'atualizar_acao_mensagem') {
      const mensagemId = req.body?.mensagem_id
      const actionStatus = req.body?.action_status
      if (!mensagemId || !['confirmed', 'cancelled'].includes(actionStatus)) {
        return res.status(400).json({ error: 'Parâmetros inválidos para atualizar ação.' })
      }

      const { data: updatedMsg, error: errUpd } = await dbWrite
        .from('bento_mensagens')
        .update({ action_status: actionStatus })
        .eq('id', mensagemId)
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .select('*')
        .maybeSingle()
      if (errUpd) throw errUpd

      if ((actionStatus === 'confirmed' || actionStatus === 'cancelled') && updatedMsg?.conversa_id) {
        try {
          const { data: conv } = await dbWrite
            .from('bento_conversas')
            .select('id, metadados')
            .eq('id', updatedMsg.conversa_id)
            .maybeSingle()
          if (conv?.id) {
            const metaClean = { ...(conv.metadados || {}), rascunho_ativo: null }
            await dbWrite
              .from('bento_conversas')
              .update({ metadados: metaClean, atualizado_em: new Date().toISOString() })
              .eq('id', conv.id)
          }
        } catch {
          // não bloqueante caso coluna metadados ainda não exista
        }
      }

      return res.status(200).json({ ok: true, mensagem: updatedMsg })
    }

    // ========================================================================
    // 7. LIMPAR CONVERSA DE UM CONTEXTO
    // ========================================================================
    if (action === 'limpar_conversa') {
      const contexto = req.body?.contexto
      if (!contexto || !CONTEXTOS_CHAT.has(contexto)) {
        return res.status(400).json({ error: 'Contexto de conversa inválido.' })
      }

      const { data: conv } = await dbWrite
        .from('bento_conversas')
        .select('id')
        .eq('loja_id', lojaId)
        .eq('usuario_id', userId)
        .eq('contexto', contexto)
        .maybeSingle()

      if (conv) {
        await dbWrite
          .from('bento_tarefas')
          .update({
            status: 'cancelada',
            cancelado_em: new Date().toISOString(),
            atualizado_em: new Date().toISOString(),
          })
          .eq('conversa_id', conv.id)
          .eq('loja_id', lojaId)
          .eq('usuario_id', userId)
          .in('status', ['pendente', 'processando', 'aguardando_retentativa'])

        await dbWrite
          .from('bento_mensagens')
          .delete()
          .eq('conversa_id', conv.id)
          .eq('loja_id', lojaId)
          .eq('usuario_id', userId)

        try {
          await dbWrite
            .from('bento_conversas')
            .update({ metadados: {}, atualizado_em: new Date().toISOString() })
            .eq('id', conv.id)
        } catch {
          // não bloqueante
        }
      }

      return res.status(200).json({ ok: true })
    }

    return res.status(400).json({ error: 'Ação não reconhecida em bento-tarefas.' })
  } catch (error) {
    console.error('Erro em api/bento-tarefas:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível processar a solicitação do Bento.',
    })
  }
}
