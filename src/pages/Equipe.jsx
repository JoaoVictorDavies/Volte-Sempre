import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Check, ChevronDown, ChevronUp, Copy, Lock, ShieldCheck, SlidersHorizontal,
  User, UserRoundX, Users,
} from 'lucide-react'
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

export default function Equipe() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [equipe, setEquipe] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [convites, setConvites] = useState([])
  const [emailConvite, setEmailConvite] = useState('')
  const [linkConvite, setLinkConvite] = useState('')
  const [criandoConvite, setCriandoConvite] = useState(false)

  const [membroEditandoId, setMembroEditandoId] = useState(null)
  const [permissoesDraft, setPermissoesDraft] = useState({})
  const [salvandoPermissoesId, setSalvandoPermissoesId] = useState(null)
  const [salvoRecenteId, setSalvoRecenteId] = useState(null)

  const isOwner = profile?.role === 'dono'
  const canManageTeam = hasPermission(profile, 'equipe')

  const buscarEquipe = useCallback(async () => {
    if (!profile) return []
    let result = await supabase
      .from('usuarios')
      .select('id, nome, email, role, ativo, permissoes, criado_em')
      .eq('loja_id', profile.loja_id)
      .order('criado_em', { ascending: true })

    if (result.error && result.error.code === '42703') {
      result = await supabase
        .from('usuarios')
        .select('id, nome, email, role, ativo, criado_em')
        .eq('loja_id', profile.loja_id)
        .order('criado_em', { ascending: true })
    }

    if (result.error) throw result.error
    return result.data || []
  }, [profile])

  const buscarConvites = useCallback(async () => {
    if (!profile) return []
    const { data, error } = await supabase
      .from('convites_loja')
      .select('id, token, email, criado_em, expira_em')
      .eq('loja_id', profile.loja_id)
      .is('aceito_em', null)
      .is('revogado_em', null)
      .order('criado_em', { ascending: false })
    if (error) throw error
    return data || []
  }, [profile])

  useEffect(() => {
    let active = true
    Promise.all([buscarEquipe(), buscarConvites()])
      .then(([members, pendingInvites]) => {
        if (!active) return
        setEquipe(members)
        setConvites(pendingInvites)
      })
      .catch((error) => {
        console.error('Erro ao carregar equipe:', error)
        if (active) setErro('Não foi possível carregar os membros da loja.')
      })
      .finally(() => {
        if (active) setCarregando(false)
      })
    return () => { active = false }
  }, [buscarConvites, buscarEquipe])

  const criarConvite = async (event) => {
    event.preventDefault()
    setErro('')
    setCriandoConvite(true)
    try {
      const { data: token, error } = await supabase.rpc('criar_convite', {
        p_email: emailConvite.trim() || null,
      })
      if (error) throw error

      const link = new URL('/', window.location.origin)
      link.searchParams.set('convite', token)
      setLinkConvite(link.toString())
      setEmailConvite('')
      setConvites(await buscarConvites())
    } catch (error) {
      console.error('Erro ao criar convite:', error)
      setErro(error.message || 'Não foi possível gerar o convite.')
    } finally {
      setCriandoConvite(false)
    }
  }

  const copiarConvite = async (link = linkConvite) => {
    try {
      await navigator.clipboard.writeText(link)
    } catch (error) {
      console.error('Erro ao copiar convite:', error)
      setErro('Não foi possível copiar o link. Selecione e copie o endereço manualmente.')
    }
  }

  const revogarConvite = async (convite) => {
    if (!window.confirm('Revogar este convite? O link deixará de funcionar.')) return
    try {
      const { error } = await supabase
        .from('convites_loja')
        .update({ revogado_em: new Date().toISOString() })
        .eq('id', convite.id)
        .eq('loja_id', profile.loja_id)
      if (error) throw error
      setConvites(await buscarConvites())
      if (convite.token === new URL(window.location.href).searchParams.get('convite')) {
        setLinkConvite('')
      }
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

      setEquipe(await buscarEquipe())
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
      setTimeout(() => {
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
        ← Voltar ao painel
      </button>
      <header className="flex items-center gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff1b3] text-[#866600]">
          <Users size={22} />
        </span>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#191813]">Equipe da loja</h1>
          <p className="mt-1 text-sm text-black/55">
            Acesso identificado pela conta Google e permissões modulares por recurso.
          </p>
        </div>
      </header>

      {erro && <p role="alert" className="mt-5 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{erro}</p>}

      <section className="mt-7 rounded-3xl border border-black/[0.07] bg-white p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-[#191813]">Convidar funcionário</h2>
        <p className="mt-1 text-sm text-black/55">
          Gere um link para a pessoa entrar com a conta Google e acessar a loja com as permissões que você definir.
        </p>
        <form onSubmit={criarConvite} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="email"
            value={emailConvite}
            onChange={(event) => setEmailConvite(event.target.value)}
            placeholder="E-mail (opcional)"
            className="min-w-0 flex-1 rounded-xl border border-black/10 px-4 py-3 text-sm outline-none focus:border-[#c39b18]"
          />
          <button
            type="submit"
            disabled={criandoConvite}
            className="rounded-xl bg-[#ffd60a] px-5 py-3 text-sm font-semibold text-[#17140a] disabled:opacity-50"
          >
            {criandoConvite ? 'Gerando...' : 'Gerar convite'}
          </button>
        </form>
        {linkConvite && (
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              aria-label="Link do convite criado"
              readOnly
              value={linkConvite}
              onFocus={(event) => event.target.select()}
              className="min-w-0 flex-1 rounded-xl border border-black/10 bg-black/[0.02] px-4 py-3 text-sm"
            />
            <button
              type="button"
              onClick={() => copiarConvite()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-black/10 px-4 py-3 text-sm font-medium"
            >
              <Copy size={16} /> Copiar link
            </button>
          </div>
        )}
        {convites.length > 0 && (
          <ul className="mt-5 divide-y divide-black/[0.06]">
            {convites.map((convite) => {
              const link = new URL('/', window.location.origin)
              link.searchParams.set('convite', convite.token)
              return (
                <li key={convite.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{convite.email || 'Convite sem e-mail definido'}</p>
                    <p className="mt-1 text-xs text-black/45">
                      Expira em {new Date(convite.expira_em).toLocaleDateString('pt-BR')}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => copiarConvite(link.toString())}
                      className="rounded-lg border border-black/10 px-3 py-2 text-xs font-medium"
                    >
                      Copiar link
                    </button>
                    <button
                      type="button"
                      onClick={() => revogarConvite(convite)}
                      className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700"
                    >
                      Revogar
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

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
                        <p className="truncate text-sm text-black/50">{membro.email || 'E-mail não informado'}</p>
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
                            onClick={() => desativarMembro(membro)}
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
