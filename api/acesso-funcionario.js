import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { sendModularNotification } from '../lib/onesignalServer.js'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DELEGABLE_PERMISSION_KEYS = [
  'pdv',
  'fiado',
  'financeiro',
  'estoque',
  'validades',
  'cadastro_produto',
  'organizacao_catalogo',
  'agente_ia',
  'equipe',
]
const DEFAULT_EMPLOYEE_PERMISSIONS = { pdv: true, fiado: true }

function sanitizePermissions(raw) {
  const source = raw && typeof raw === 'object' ? raw : DEFAULT_EMPLOYEE_PERMISSIONS
  const clean = {}
  for (const key of DELEGABLE_PERMISSION_KEYS) {
    if (key in source) {
      clean[key] = Boolean(source[key])
    } else if (key in DEFAULT_EMPLOYEE_PERMISSIONS) {
      clean[key] = DEFAULT_EMPLOYEE_PERMISSIONS[key]
    } else {
      clean[key] = false
    }
  }
  return clean
}

function generateSyntheticEmail() {
  return `func.${crypto.randomBytes(8).toString('hex')}@voltesempre.app`
}

function generateStrongPassword() {
  return `${crypto.randomBytes(24).toString('base64url')}Aa1!`
}

function isMissingInviteColumnError(error) {
  if (!error) return false
  const msg = String(error.message || '').toLowerCase()
  return error.code === '42703'
    || error.code === 'PGRST204'
    || msg.includes('nome_funcionario')
    || msg.includes('tipo_acesso')
    || msg.includes('usuario_alvo_id')
}

async function authenticateCaller({ req, supabaseUrl, supabaseAnonKey }) {
  const authorization = req.headers.authorization
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) {
    return { status: 401, error: 'Autenticação obrigatória.' }
  }

  const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: authData, error: authError } = await supabaseUser.auth.getUser(token)
  if (authError || !authData?.user) {
    return { status: 401, error: 'Sessão inválida ou expirada.' }
  }

  let profileRes = await supabaseUser
    .from('usuarios')
    .select('id, loja_id, nome, email, role, ativo, permissoes')
    .eq('id', authData.user.id)
    .maybeSingle()

  if (profileRes.error && profileRes.error.code === '42703') {
    profileRes = await supabaseUser
      .from('usuarios')
      .select('id, loja_id, nome, email, role, ativo')
      .eq('id', authData.user.id)
      .maybeSingle()
  }

  if (profileRes.error) throw profileRes.error
  if (!profileRes.data?.ativo) {
    return { status: 403, error: 'Perfil ativo na loja não encontrado.' }
  }

  return { status: 200, profile: profileRes.data }
}

async function createSessionForUser({ supabaseAdmin, supabaseUrl, supabaseAnonKey, email, password }) {
  const supabaseAnon = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const signInRes = await supabaseAnon.auth.signInWithPassword({ email, password })
  if (signInRes.data?.session) {
    return signInRes.data.session
  }

  const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
    type: 'magiclink',
    email,
  })
  if (linkError || !linkData?.properties?.hashed_token) {
    throw linkError || new Error('Não foi possível gerar sessão autenticada.')
  }

  const otpRes = await supabaseAnon.auth.verifyOtp({
    token_hash: linkData.properties.hashed_token,
    type: 'magiclink',
  })
  if (otpRes.error || !otpRes.data?.session) {
    throw otpRes.error || new Error('Não foi possível autenticar a sessão do funcionário.')
  }

  return otpRes.data.session
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' })
  }

  const env = globalThis.process?.env || {}
  const supabaseUrl = env.VITE_SUPABASE_URL
  const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return res.status(500).json({
      error: 'Configuração de acesso direto incompleta no servidor (VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).',
    })
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const action = String(req.body?.action || '').trim()

  try {
    // 1. CRIAR CONVITE PARA NOVO FUNCIONÁRIO (NOME + PERMISSÕES)
    if (action === 'create_invite') {
      const caller = await authenticateCaller({ req, supabaseUrl, supabaseAnonKey })
      if (caller.status !== 200) {
        return res.status(caller.status).json({ error: caller.error })
      }
      const { profile } = caller
      const canManageTeam = profile.role === 'dono' || Boolean(profile.permissoes?.equipe)
      if (!canManageTeam) {
        return res.status(403).json({ error: 'Você não tem permissão para criar acessos de equipe.' })
      }

      const nome = String(req.body?.nome || '').trim()
      if (nome.length < 2 || nome.length > 100) {
        return res.status(400).json({ error: 'Informe o nome completo ou apelido do funcionário (2 a 100 caracteres).' })
      }

      const permissoes = profile.role === 'dono'
        ? sanitizePermissions(req.body?.permissoes)
        : sanitizePermissions(DEFAULT_EMPLOYEE_PERMISSIONS)

      const { data: convite, error: insertError } = await supabaseAdmin
        .from('convites_loja')
        .insert({
          loja_id: profile.loja_id,
          email: null,
          role: 'funcionario',
          criado_por: profile.id,
          nome_funcionario: nome,
          permissoes,
          tipo_acesso: 'novo_funcionario',
          usuario_alvo_id: null,
        })
        .select('id, token, nome_funcionario, permissoes, tipo_acesso, usuario_alvo_id, criado_em, expira_em')
        .single()

      if (insertError) {
        if (isMissingInviteColumnError(insertError)) {
          return res.status(500).json({
            error: 'Execute a migration SQL de acesso direto no Supabase para liberar convites sem Gmail.',
          })
        }
        throw insertError
      }

      return res.status(200).json({ convite })
    }

    // 2. GERAR NOVO ACESSO / ROTACIONAR CREDENCIAIS DE FUNCIONÁRIO EXISTENTE (EXCLUSIVO DO DONO)
    if (action === 'reissue_access') {
      const caller = await authenticateCaller({ req, supabaseUrl, supabaseAnonKey })
      if (caller.status !== 200) {
        return res.status(caller.status).json({ error: caller.error })
      }
      const { profile } = caller
      if (profile.role !== 'dono') {
        return res.status(403).json({ error: 'Somente o proprietário pode reemitir acessos de funcionários.' })
      }

      const usuarioId = String(req.body?.usuario_id || '').trim()
      if (!UUID_REGEX.test(usuarioId)) {
        return res.status(400).json({ error: 'Funcionário selecionado inválido.' })
      }

      const { data: membro, error: membroError } = await supabaseAdmin
        .from('usuarios')
        .select('id, loja_id, nome, email, role, ativo, permissoes')
        .eq('id', usuarioId)
        .eq('loja_id', profile.loja_id)
        .maybeSingle()

      if (membroError) throw membroError
      if (!membro || membro.role !== 'funcionario') {
        return res.status(404).json({ error: 'Funcionário não encontrado nesta loja.' })
      }

      const nowIso = new Date().toISOString()

      // Revoga quaisquer links pendentes anteriores desse funcionário
      const { error: revokeError } = await supabaseAdmin
        .from('convites_loja')
        .update({ revogado_em: nowIso })
        .eq('loja_id', profile.loja_id)
        .eq('usuario_alvo_id', membro.id)
        .is('aceito_em', null)
        .is('revogado_em', null)

      if (revokeError && !isMissingInviteColumnError(revokeError)) {
        throw revokeError
      }

      // Rotaciona a senha interna no Supabase Auth invalidando credenciais anteriores
      const authLookup = await supabaseAdmin.auth.admin.getUserById(membro.id)
      const currentAuthEmail = authLookup.data?.user?.email || generateSyntheticEmail()
      const { error: rotateError } = await supabaseAdmin.auth.admin.updateUserById(membro.id, {
        email: currentAuthEmail,
        password: generateStrongPassword(),
        email_confirm: true,
      })
      if (rotateError) throw rotateError

      if (!membro.ativo) {
        const { error: reactivateError } = await supabaseAdmin
          .from('usuarios')
          .update({ ativo: true, atualizado_em: nowIso })
          .eq('id', membro.id)
          .eq('loja_id', profile.loja_id)
        if (reactivateError) throw reactivateError
      }

      const { data: convite, error: insertError } = await supabaseAdmin
        .from('convites_loja')
        .insert({
          loja_id: profile.loja_id,
          email: null,
          role: 'funcionario',
          criado_por: profile.id,
          nome_funcionario: membro.nome,
          permissoes: sanitizePermissions(membro.permissoes),
          tipo_acesso: 'reacesso_funcionario',
          usuario_alvo_id: membro.id,
        })
        .select('id, token, nome_funcionario, permissoes, tipo_acesso, usuario_alvo_id, criado_em, expira_em')
        .single()

      if (insertError) {
        if (isMissingInviteColumnError(insertError)) {
          return res.status(500).json({
            error: 'Execute a migration SQL de acesso direto no Supabase para liberar reemissão de acesso.',
          })
        }
        throw insertError
      }

      return res.status(200).json({ convite })
    }

    // 3. INSPECIONAR TOKEN SEM CONSUMIR (USADO SE JÁ HOUVER SESSÃO ATIVA NO NAVEGADOR)
    if (action === 'inspect_token') {
      const token = String(req.body?.token || '').trim()
      if (!UUID_REGEX.test(token)) {
        return res.status(400).json({ valido: false, error: 'Link de convite inválido.' })
      }

      const { data: convite, error: conviteError } = await supabaseAdmin
        .from('convites_loja')
        .select('id, token, nome_funcionario, tipo_acesso, aceito_em, revogado_em, expira_em, lojas(nome, ativa)')
        .eq('token', token)
        .maybeSingle()

      if (conviteError) throw conviteError
      if (
        !convite
        || convite.aceito_em
        || convite.revogado_em
        || new Date(convite.expira_em) <= new Date()
        || convite.lojas?.ativa === false
      ) {
        return res.status(410).json({
          valido: false,
          error: 'Este link de convite já foi utilizado, revogado ou expirou.',
        })
      }

      return res.status(200).json({
        valido: true,
        nome_funcionario: convite.nome_funcionario || 'Funcionário',
        nome_loja: convite.lojas?.nome || 'Loja',
        tipo_acesso: convite.tipo_acesso || 'novo_funcionario',
      })
    }

    // 4. CONSUMIR TOKEN DE USO ÚNICO E AUTENTICAR DIRETO NO SUPABASE AUTH
    if (action === 'consume_token') {
      const token = String(req.body?.token || '').trim()
      if (!UUID_REGEX.test(token)) {
        return res.status(400).json({ error: 'Link de convite inválido.' })
      }

      const nowIso = new Date().toISOString()
      const { data: convite, error: claimError } = await supabaseAdmin
        .from('convites_loja')
        .update({ aceito_em: nowIso })
        .eq('token', token)
        .is('aceito_em', null)
        .is('revogado_em', null)
        .gt('expira_em', nowIso)
        .select('*')
        .maybeSingle()

      if (claimError) throw claimError
      if (!convite) {
        return res.status(410).json({
          error: 'Este link de convite já foi utilizado ou expirou. Solicite um novo link ao proprietário da loja.',
        })
      }

      try {
        const { data: loja, error: lojaError } = await supabaseAdmin
          .from('lojas')
          .select('id, nome, ativa')
          .eq('id', convite.loja_id)
          .maybeSingle()

        if (lojaError) throw lojaError
        if (!loja?.ativa) {
          throw new Error('Esta loja não está ativa no momento.')
        }

        const nomeFuncionario = String(convite.nome_funcionario || '').trim() || 'Funcionário'
        const permissoes = sanitizePermissions(convite.permissoes)
        let targetUserId = convite.usuario_alvo_id || null
        let authEmail = null
        let tempPassword = generateStrongPassword()

        if (!targetUserId) {
          authEmail = generateSyntheticEmail()
          const createdAuth = await supabaseAdmin.auth.admin.createUser({
            email: authEmail,
            password: tempPassword,
            email_confirm: true,
            user_metadata: {
              full_name: nomeFuncionario,
              name: nomeFuncionario,
              acesso_direto: true,
              loja_id: convite.loja_id,
            },
          })

          if (createdAuth.error || !createdAuth.data?.user?.id) {
            throw createdAuth.error || new Error('Não foi possível criar a credencial do funcionário.')
          }

          targetUserId = createdAuth.data.user.id

          const { error: insertUserError } = await supabaseAdmin.from('usuarios').insert({
            id: targetUserId,
            loja_id: convite.loja_id,
            nome: nomeFuncionario,
            email: null,
            role: 'funcionario',
            permissoes,
            ativo: true,
          })

          if (insertUserError) {
            await supabaseAdmin.auth.admin.deleteUser(targetUserId).catch(() => null)
            throw insertUserError
          }

          await supabaseAdmin
            .from('convites_loja')
            .update({ usuario_alvo_id: targetUserId })
            .eq('id', convite.id)
        } else {
          const { data: existingMember, error: memberError } = await supabaseAdmin
            .from('usuarios')
            .select('id, loja_id, nome, role, ativo')
            .eq('id', targetUserId)
            .eq('loja_id', convite.loja_id)
            .maybeSingle()

          if (memberError) throw memberError
          if (!existingMember || existingMember.role !== 'funcionario') {
            throw new Error('Cadastro de funcionário não localizado nesta loja.')
          }

          const authLookup = await supabaseAdmin.auth.admin.getUserById(targetUserId)
          if (authLookup.error || !authLookup.data?.user) {
            throw authLookup.error || new Error('Credencial de autenticação do funcionário não encontrada.')
          }

          authEmail = authLookup.data.user.email || generateSyntheticEmail()
          const updateAuth = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
            email: authEmail,
            password: tempPassword,
            email_confirm: true,
          })
          if (updateAuth.error) throw updateAuth.error

          if (!existingMember.ativo) {
            await supabaseAdmin
              .from('usuarios')
              .update({ ativo: true, atualizado_em: nowIso })
              .eq('id', targetUserId)
              .eq('loja_id', convite.loja_id)
          }
        }

        const session = await createSessionForUser({
          supabaseAdmin,
          supabaseUrl,
          supabaseAnonKey,
          email: authEmail,
          password: tempPassword,
        })

        const { data: aceite } = await supabaseAdmin
          .from('aceites_legais')
          .select('termos_versao, privacidade_versao')
          .eq('usuario_id', targetUserId)
          .eq('termos_versao', '1.0.0')
          .eq('privacidade_versao', '1.0.0')
          .maybeSingle()

        try {
          await sendModularNotification({
            supabaseAdmin,
            env: globalThis.process?.env || {},
            lojaId: convite.loja_id,
            modulo: 'equipe',
            categoria: 'equipe',
            tone: 'info',
            subtitulo: 'Equipe conectada',
            excludeUserId: targetUserId,
            titulo: 'Acesso de equipe ativado',
            mensagem: `${nomeFuncionario} ativou o acesso à loja por QR Code / link.`,
            url: '/equipe',
          })
        } catch (notifErr) {
          console.warn('Falha ao enviar notificação de ativação de funcionário:', notifErr)
        }

        return res.status(200).json({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          nome: nomeFuncionario,
          redirect_to: aceite ? '/inicio' : '/boas-vindas',
        })
      } catch (innerError) {
        // Reverte o consumo caso ocorra erro antes de entregar sessão válida
        await supabaseAdmin
          .from('convites_loja')
          .update({ aceito_em: null })
          .eq('id', convite.id)
          .eq('aceito_em', nowIso)
        throw innerError
      }
    }

    return res.status(400).json({ error: 'Ação inválida.' })
  } catch (error) {
    console.error('Erro no acesso direto de funcionário:', error)
    return res.status(500).json({
      error: error?.message || 'Não foi possível processar o acesso do funcionário.',
    })
  }
}
