import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Check, ChevronDown, ChevronUp, Copy, KeyRound, Lock, QrCode,
  ShieldCheck, SlidersHorizontal, User, UserPlus, UserRoundX, Users,
} from 'lucide-react'
import QrCodeBox from '../components/QrCodeBox'
import { supabase } from '../services/supabase'
import { useAuth } from '../context/useAuth'
import {
  ALL_DELEGABLE_PERMISSIONS,
  DEFAULT_EMPLOYEE_PERMISSIONS,
  PERMISSION_MODULES,
  getDefaultHomeRoute,
  hasPermission,
  sanitizeEmployeePermissions,
} from '../constants/permissions'

function buildAccessLink(convite) {
  if (!convite?.token) return ''
  const isDirectInvite = Boolean(convite.nome_funcionario || convite.tipo_acesso)
  const url = new URL(isDirectInvite ? '/acesso' : '/', window.location.origin)
  url.searchParams.set(isDirectInvite ? 'token' : 'convite', convite.token)
  return url.toString()
}

async function fetchEquipeAndConvites(lojaId) {
  let membersRes = await supabase
    .from('usuarios')
    .select('id, nome, email, role, ativo, permissoes, criado_em')
    .eq('loja_id', lojaId)
    .order('criado_em', { ascending: true })

  if (membersRes.error && membersRes.error.code === '42703') {
    membersRes = await supabase
      .from('usuarios')
      .select('id, nome, email, role, ativo, criado_em')
      .eq('loja_id', lojaId)
      .order('criado_em', { ascending: true })
  }
  if (membersRes.error) throw membersRes.error

  let invitesRes = await supabase
    .from('convites_loja')
    .select('id, token, email, nome_funcionario, tipo_acesso, usuario_alvo_id, criado_em, expira_em')
    .eq('loja_id', lojaId)
    .is('aceito_em', null)
    .is('revogado_em', null)
    .order('criado_em', { ascending: false })

  if (invitesRes.error && invitesRes.error.code === '42703') {
    invitesRes = await supabase
      .from('convites_loja')
      .select('id, token, email, criado_em, expira_em')
      .eq('loja_id', lojaId)
      .is('aceito_em', null)
      .is('revogado_em', null)
      .order('criado_em', { ascending: false })
  }
  if (invitesRes.error) throw invitesRes.error

  return {
    members: membersRes.data || [],
    pendingInvites: invitesRes.data || [],
  }
}

export default function Equipe() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const acessoGeradoRef = useRef(null)

  const [equipe, setEquipe] = useState([])
  const [convites, setConvites] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)

  const [nomeNovo, setNomeNovo] = useState('')
  const [permissoesNovo, setPermissoesNovo] = useState(DEFAULT_EMPLOYEE_PERMISSIONS)
  const [configurarPermissoesNovo, setConfigurarPermissoesNovo] = useState(false)
  const [criandoConvite, setCriandoConvite] = useState(false)

  const [acessoGerado, setAcessoGerado] = useState(null)
  const [copiadoKey, setCopiadoKey] = useState('')
  const [reemitindoId, setReemitindoId] = useState(null)

  const [membroEditandoId, setMembroEditandoId] = useState(null)
  const [permissoesDraft, setPermissoesDraft] = useState({})
  const [salvandoPermissoesId, setSalvandoPermissoesId] = useState(null)
  const [salvoRecenteId, setSalvoRecenteId] = useState(null)

  const isOwner = profile?.role === 'dono'
  const canManageTeam = hasPermission(profile, 'equipe')

  useEffect(() => {
    if (!profile?.loja_id) return undefined
    let active = true

    void Promise.resolve().then(async () => {
      setCarregando(true)
      try {
        const { members, pendingInvites } = await fetchEquipeAndConvites(profile.loja_id)
        if (!active) return
        setEquipe(members)
        setConvites(pendingInvites)
      } catch (error) {
        console.error('Erro ao carregar equipe:', error)
        if (active) setErro('Não foi possível carregar os membros da loja.')
      } finally {
        if (active) setCarregando(false)
      }
    })

    return () => {
      active = false
    }
  }, [profile?.loja_id, reloadNonce])

  const recarregarLista = () => {
    setReloadNonce((prev) => prev + 1)
  }

  const mostrarAcessoGerado = (convite) => {
    const link = buildAccessLink(convite)
    setAcessoGerado({
      token: convite.token,
      nome: convite.nome_funcionario || convite.email || 'Funcionário',
      tipoAcesso: convite.tipo_acesso || 'novo_funcionario',
      expiraEm: convite.expira_em,
      link,
    })
    window.setTimeout(() => {
      acessoGeradoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 100)
  }

  const alternarPermissaoNovo = (moduleKey) => {
    if (moduleKey === 'planos') return
    setPermissoesNovo((prev) => ({
      ...prev,
      [moduleKey]: !prev[moduleKey],
    }))
  }

  const criarConvite = async (event) => {
    event.preventDefault()
    const nomeLimpo = nomeNovo.trim()
    if (nomeLimpo.length < 2) {
      setErro('Informe o nome do funcionário (mínimo 2 caracteres).')
      return
    }

    setErro('')
    setCriandoConvite(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Sessão expirada.')

      const response = await fetch('/api/acesso-funcionario', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          action: 'create_invite',
          nome: nomeLimpo,
          permissoes: isOwner ? sanitizeEmployeePermissions(permissoesNovo) : DEFAULT_EMPLOYEE_PERMISSIONS,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível gerar o convite.')

      setNomeNovo('')
      setPermissoesNovo(DEFAULT_EMPLOYEE_PERMISSIONS)
      setConfigurarPermissoesNovo(false)
      mostrarAcessoGerado(data.convite)
      recarregarLista()
    } catch (error) {
      console.error('Erro ao criar convite:', error)
      setErro(error.message || 'Não foi possível gerar o convite.')
    } finally {
      setCriandoConvite(false)
    }
  }

  const gerarNovoAcessoFuncionario = async (membro) => {
    if (!isOwner || membro.role === 'dono') return
    const msg = membro.ativo
      ? `Gerar um novo acesso para ${membro.nome}?\n\nPor segurança, qualquer link pendente e o acesso anterior de ${membro.nome} serão invalidados imediatamente.`
      : `Reativar ${membro.nome} e gerar um novo link/QR Code de acesso único?`
    if (!window.confirm(msg)) return

    setErro('')
    setReemitindoId(membro.id)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Sessão expirada.')

      const response = await fetch('/api/acesso-funcionario', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          action: 'reissue_access',
          usuario_id: membro.id,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível gerar o novo acesso.')

      mostrarAcessoGerado(data.convite)
      recarregarLista()
    } catch (error) {
      console.error('Erro ao reemitir acesso:', error)
      setErro(error.message || 'Não foi possível gerar o novo acesso.')
    } finally {
      setReemitindoId(null)
    }
  }

  const copiarLink = async (link, key = 'principal') => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopiadoKey(key)
      window.setTimeout(() => {
        setCopiadoKey((atual) => (atual === key ? '' : atual))
      }, 2200)
    } catch (error) {
      console.error('Erro ao copiar convite:', error)
      setErro('Não foi possível copiar o link. Selecione e copie o endereço manualmente.')
    }
  }

  const revogarConvite = async (convite) => {
    if (!window.confirm('Revogar este convite? O link e o QR Code deixarão de funcionar.')) return
    try {
      const { error } = await supabase
        .from('convites_loja')
        .update({ revogado_em: new Date().toISOString() })
        .eq('id', convite.id)
        .eq('loja_id', profile.loja_id)
      if (error) throw error

      if (acessoGerado?.token === convite.token) {
        setAcessoGerado(null)
      }
      recarregarLista()
    } catch (error) {
      console.error('Erro ao revogar convite:', error)
      setErro('Não foi possível revogar o convite.')
    }
  }

  const desativarMembro = async (membro) => {
    if (!isOwner || membro.role === 'dono') return
    if (!window.confirm(`Desativar o acesso de ${membro.nome}?`)) return

    setCarregando(true)
    try {
      const { error } = await supabase
        .from('usuarios')
        .update({ ativo: false })
        .eq('id', membro.id)
        .eq('loja_id', profile.loja_id)
      if (error) throw error

      recarregarLista()
    } catch (error) {
      console.error('Erro ao desativar membro:', error)
      setErro('Não foi possível desativar esse acesso.')
    } finally {
      setCarregando(false)
    }
  }

  const abrirEditorPermissoes = (membro) => {
    if (!isOwner || membro.role === 'dono') return
    if (membroEditandoId === membro.id) {
      setMembroEditandoId(null)
      return
    }
    setMembroEditandoId(membro.id)
    setPermissoesDraft(sanitizeEmployeePermissions(membro.permissoes))
    setErro('')
  }

  const alternarPermissao = (moduleKey) => {
    if (moduleKey === 'planos') return
    setPermissoesDraft((prev) => ({
      ...prev,
      [moduleKey]: !prev[moduleKey],
    }))
  }

  const salvarPermissoes = async (membro, permissoesParaSalvar = permissoesDraft) => {
    if (!isOwner || membro.role === 'dono') return
    const cleanPerms = sanitizeEmployeePermissions(permissoesParaSalvar)
    setSalvandoPermissoesId(membro.id)
    setErro('')
    try {
      const { error } = await supabase
        .from('usuarios')
        .update({ permissoes: cleanPerms })
        .eq('id', membro.id)
        .eq('loja_id', profile.loja_id)
      if (error) throw error

      setPermissoesDraft(cleanPerms)
      setEquipe((prev) => prev.map((item) => (
        item.id === membro.id ? { ...item, permissoes: cleanPerms } : item
      )))
      setSalvoRecenteId(membro.id)
      window.setTimeout(() => {
        setSalvoRecenteId((atual) => (atual === membro.id ? null : atual))
      }, 2500)
    } catch (error) {
      console.error('Erro ao salvar permissões:', error)
      setErro(error.message || 'Não foi possível salvar as permissões desse funcionário.')
    } finally {
      setSalvandoPermissoesId(null)
    }
  }

  const contarModulosAdmin = (membro) => {
    const perms = sanitizeEmployeePermissions(membro.permissoes)
    return PERMISSION_MODULES
      .filter((mod) => mod.group === 'gestao' && perms[mod.key])
      .length
  }

  const qtdPermissoesNovo = Object.values(sanitizeEmployeePermissions(permissoesNovo)).filter(Boolean).length

  if (!canManageTeam) {
    return (
      <main className="mx-auto w-full max-w-3xl px-5 py-12">
        <h1 className="text-2xl font-semibold text-[#191813]">Gestão da equipe</h1>
        <p className="mt-3 text-sm text-black/55">Você não possui permissão para acessar esta área.</p>
      </main>
    )
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-8">
      <button onClick={() => navigate(getDefaultHomeRoute(profile))} className="mb-5 text-sm font-medium text-[#866600] hover:underline">
        ← Voltar ao início
      </button>
      <header className="flex items-center gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff1b3] text-[#866600]">
          <Users size={22} />
        </span>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#191813]">Equipe da loja</h1>
          <p className="mt-1 text-sm text-black/55">
            Adicione funcionários pelo nome com entrada direta via QR Code ou link de uso único (sem exigir Gmail).
          </p>
        </div>
      </header>

      {erro && <p role="alert" className="mt-5 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{erro}</p>}

      {/* 1. ADICIONAR FUNCIONÁRIO + QR CODE E LINK ÚNICO */}
      <section className="mt-7 rounded-3xl border border-black/[0.07] bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F5F5F7] text-[#1D1D1F]">
            <UserPlus size={18} />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-[#191813]">Adicionar funcionário</h2>
            <p className="mt-0.5 text-sm text-black/55">
              Informe o nome do funcionário e gere um QR Code / link único para ele entrar direto no sistema.
            </p>
          </div>
        </div>

        <form onSubmit={criarConvite} className="mt-4 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={nomeNovo}
              onChange={(event) => setNomeNovo(event.target.value)}
              placeholder="Nome do funcionário (ex: Fernando)"
              className="min-w-0 flex-1 rounded-xl border border-black/10 px-4 py-3 text-sm outline-none focus:border-[#1D1D1F]"
            />
            <button
              type="submit"
              disabled={criandoConvite}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D1D1F] hover:bg-black px-5 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50"
            >
              <QrCode size={16} />
              {criandoConvite ? 'Gerando acesso...' : 'Gerar link e QR Code'}
            </button>
          </div>

          {isOwner && (
            <div className="rounded-2xl border border-black/[0.06] bg-[#FBFBFD] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setConfigurarPermissoesNovo((prev) => !prev)}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[#1D1D1F]"
                >
                  <SlidersHorizontal size={14} />
                  <span>Permissões iniciais ({qtdPermissoesNovo} selecionadas)</span>
                  {configurarPermissoesNovo ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setPermissoesNovo(DEFAULT_EMPLOYEE_PERMISSIONS)}
                    className="rounded-lg border border-black/10 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#6E6E73] hover:text-[#1D1D1F]"
                  >
                    Padrão (Caixa / Fichas)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPermissoesNovo(ALL_DELEGABLE_PERMISSIONS)}
                    className="rounded-lg bg-[#1D1D1F] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-black"
                  >
                    Liberar tudo
                  </button>
                </div>
              </div>

              {configurarPermissoesNovo && (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3 border-t border-black/[0.06]">
                  {PERMISSION_MODULES.map((mod) => {
                    const ativo = Boolean(permissoesNovo[mod.key])
                    return (
                      <button
                        key={mod.key}
                        type="button"
                        onClick={() => alternarPermissaoNovo(mod.key)}
                        className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-left transition-all ${
                          ativo
                            ? 'border-[#1D1D1F]/25 bg-white shadow-2xs'
                            : 'border-black/[0.06] bg-white/60 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1D1D1F]">{mod.label}</p>
                          <p className="text-[11px] text-[#6E6E73] mt-0.5 leading-snug">{mod.description}</p>
                        </div>
                        <span
                          className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                            ativo ? 'bg-emerald-500 justify-end' : 'bg-gray-300 justify-start'
                          }`}
                        >
                          <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </form>

        {/* PAINEL DE QR CODE E COPIAR LINK GERADO */}
        {acessoGerado && (
          <div
            ref={acessoGeradoRef}
            className="mt-6 rounded-3xl border border-emerald-200 bg-emerald-50/50 p-5 sm:p-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-emerald-200/70">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  Link único • Expira após o 1º login
                </span>
                <h3 className="mt-1.5 text-lg font-bold text-[#1D1D1F]">
                  {acessoGerado.tipoAcesso === 'reacesso_funcionario'
                    ? `Novo acesso gerado para ${acessoGerado.nome}`
                    : `Convite pronto para ${acessoGerado.nome}`}
                </h3>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  Peça para {acessoGerado.nome} apontar a câmera do celular para o QR Code ou envie o link abaixo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAcessoGerado(null)}
                className="self-start text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                Ocultar
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 md:grid-cols-[auto_1fr] gap-6 items-center">
              <div className="mx-auto md:mx-0">
                <QrCodeBox
                  value={acessoGerado.link}
                  size={200}
                  label={`QR Code de acesso para ${acessoGerado.nome}`}
                />
              </div>

              <div className="space-y-3 min-w-0">
                <label className="block text-xs font-semibold text-[#1D1D1F]">
                  Link direto de entrada (uso único)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    aria-label="Link de acesso gerado"
                    readOnly
                    value={acessoGerado.link}
                    onFocus={(event) => event.target.select()}
                    className="min-w-0 flex-1 rounded-xl border border-black/10 bg-white px-3.5 py-3 text-xs font-mono text-[#1D1D1F]"
                  />
                  <button
                    type="button"
                    onClick={() => void copiarLink(acessoGerado.link, 'principal')}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D1D1F] hover:bg-black px-4 py-3 text-xs font-semibold text-white transition-colors shrink-0"
                  >
                    {copiadoKey === 'principal' ? (
                      <>
                        <Check size={15} /> Copiado!
                      </>
                    ) : (
                      <>
                        <Copy size={15} /> Copiar link
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-[#6E6E73] leading-relaxed">
                  Ao abrir este link ou escanear o QR Code pela primeira vez, o funcionário entrará direto na loja e o link será expirado automaticamente.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* LISTA DE ACESSOS PENDENTES */}
        {convites.length > 0 && (
          <div className="mt-6">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#86868B] mb-2">
              Links aguardando primeiro acesso
            </h3>
            <ul className="divide-y divide-black/[0.06]">
              {convites.map((convite) => {
                const link = buildAccessLink(convite)
                const nomeConvite = convite.nome_funcionario || convite.email || 'Convite sem nome definido'
                return (
                  <li key={convite.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-[#1D1D1F]">{nomeConvite}</p>
                        <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          {convite.tipo_acesso === 'reacesso_funcionario' ? 'Novo acesso' : '1º acesso'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-black/45">
                        Expira em {new Date(convite.expira_em).toLocaleDateString('pt-BR')} (ou imediatamente ao entrar)
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => mostrarAcessoGerado(convite)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-black/10 bg-[#F5F5F7] hover:bg-[#EBEBED] px-3 py-2 text-xs font-semibold text-[#1D1D1F]"
                      >
                        <QrCode size={13} /> QR Code
                      </button>
                      <button
                        type="button"
                        onClick={() => void copiarLink(link, convite.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-black/10 px-3 py-2 text-xs font-medium text-[#1D1D1F] hover:bg-gray-50"
                      >
                        {copiadoKey === convite.id ? <Check size={13} /> : <Copy size={13} />}
                        {copiadoKey === convite.id ? 'Copiado!' : 'Copiar link'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void revogarConvite(convite)}
                        className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      >
                        Revogar
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </section>

      {/* 2. LISTA DE MEMBROS DA EQUIPE */}
      <section className="mt-6 overflow-hidden rounded-3xl border border-black/[0.07] bg-white">
        {carregando ? (
          <p className="p-8 text-sm text-black/50">Carregando equipe...</p>
        ) : equipe.length === 0 ? (
          <p className="p-8 text-sm text-black/50">Nenhum perfil foi encontrado nesta loja.</p>
        ) : (
          <ul className="divide-y divide-black/[0.06]">
            {equipe.map((membro) => {
              const editandoEste = membroEditandoId === membro.id
              const qtdAdmin = membro.role === 'dono' ? null : contarModulosAdmin(membro)

              return (
                <li key={membro.id} className="p-5 sm:px-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-4">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f2f0e9] text-black/55">
                        {membro.role === 'dono' ? <ShieldCheck size={18} /> : <User size={18} />}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[#191813]">{membro.nome}</p>
                        <p className="truncate text-sm text-black/50">
                          {membro.email || 'Acesso direto (sem Google vinculado)'}
                        </p>
                        {membro.role !== 'dono' && membro.ativo && (
                          <p className="mt-1 text-xs text-black/45">
                            {qtdAdmin > 0
                              ? `${qtdAdmin} ${qtdAdmin === 1 ? 'módulo administrativo liberado' : 'módulos administrativos liberados'}`
                              : 'Acesso padrão de operação (PDV / Ficha)'}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                      <span className={`rounded-full px-3 py-1 text-xs font-medium ${membro.ativo ? 'bg-emerald-50 text-emerald-700' : 'bg-black/5 text-black/45'}`}>
                        {membro.role === 'dono' ? 'Proprietário' : membro.ativo ? 'Funcionário' : 'Desativado'}
                      </span>

                      {isOwner && membro.role !== 'dono' && (
                        <button
                          type="button"
                          disabled={reemitindoId === membro.id}
                          onClick={() => void gerarNovoAcessoFuncionario(membro)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white hover:bg-[#F5F5F7] px-3.5 py-1.5 text-xs font-semibold text-[#1D1D1F] transition-colors disabled:opacity-50"
                        >
                          <KeyRound size={13} />
                          <span>
                            {reemitindoId === membro.id
                              ? 'Gerando...'
                              : membro.ativo
                                ? 'Novo acesso'
                                : 'Reativar acesso'}
                          </span>
                        </button>
                      )}

                      {isOwner && membro.role !== 'dono' && membro.ativo && (
                        <>
                          <button
                            type="button"
                            onClick={() => abrirEditorPermissoes(membro)}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                              editandoEste
                                ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white'
                                : 'border-black/10 bg-[#F5F5F7] text-[#1D1D1F] hover:bg-[#EBEBED]'
                            }`}
                          >
                            <SlidersHorizontal size={13} />
                            <span>Permissões</span>
                            {editandoEste ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          </button>

                          <button
                            type="button"
                            onClick={() => void desativarMembro(membro)}
                            title={`Desativar acesso de ${membro.nome}`}
                            className="rounded-full p-2 text-black/35 transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <UserRoundX size={17} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* PAINEL MODULAR DE PERMISSÕES (EXCLUSIVO DO PROPRIETÁRIO) */}
                  {isOwner && editandoEste && (
                    <div className="mt-5 rounded-2xl border border-black/[0.07] bg-[#FBFBFD] p-4 sm:p-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-black/[0.06]">
                        <div>
                          <h3 className="text-sm font-bold text-[#1D1D1F]">
                            Permissões de {membro.nome}
                          </h3>
                          <p className="text-xs text-[#6E6E73] mt-0.5">
                            Escolha exatamente quais botões e telas este funcionário pode acessar.
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={salvandoPermissoesId === membro.id}
                            onClick={() => void salvarPermissoes(membro, ALL_DELEGABLE_PERMISSIONS)}
                            className="rounded-xl bg-[#1D1D1F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-black transition-colors disabled:opacity-50"
                          >
                            Liberar tudo
                          </button>
                          <button
                            type="button"
                            disabled={salvandoPermissoesId === membro.id}
                            onClick={() => void salvarPermissoes(membro, DEFAULT_EMPLOYEE_PERMISSIONS)}
                            className="rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F] transition-colors disabled:opacity-50"
                          >
                            Revogar acesso admin
                          </button>
                        </div>
                      </div>

                      <div className="mt-4 space-y-4">
                        {['operacao', 'gestao'].map((grupo) => (
                          <div key={grupo}>
                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#86868B] mb-2">
                              {grupo === 'operacao' ? 'Operação de Loja' : 'Módulos Administrativos'}
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {PERMISSION_MODULES.filter((mod) => mod.group === grupo).map((mod) => {
                                const ativo = Boolean(permissoesDraft[mod.key])
                                return (
                                  <button
                                    key={mod.key}
                                    type="button"
                                    onClick={() => alternarPermissao(mod.key)}
                                    className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-left transition-all ${
                                      ativo
                                        ? 'border-[#1D1D1F]/25 bg-white shadow-sm'
                                        : 'border-black/[0.06] bg-white/50 opacity-75 hover:opacity-100'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-[#1D1D1F]">{mod.label}</p>
                                      <p className="text-[11px] text-[#6E6E73] mt-0.5 leading-snug">
                                        {mod.description}
                                      </p>
                                    </div>
                                    <span
                                      className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                                        ativo ? 'bg-emerald-500 justify-end' : 'bg-gray-300 justify-start'
                                      }`}
                                    >
                                      <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
                                    </span>
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-black/[0.06]">
                        <p className="flex items-center gap-1.5 text-[11px] text-[#6E6E73]">
                          <Lock size={12} className="shrink-0" />
                          <span>Planos, Assinaturas e Faturamento são exclusivos do proprietário.</span>
                        </p>

                        <div className="flex items-center gap-2">
                          {salvoRecenteId === membro.id && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <Check size={14} /> Salvo
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={salvandoPermissoesId === membro.id}
                            onClick={() => void salvarPermissoes(membro)}
                            className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors disabled:opacity-50"
                          >
                            {salvandoPermissoesId === membro.id ? 'Salvando...' : 'Salvar permissões'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </main>
  )
}
