import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowLeft, Layers, Tags, Plus, Trash2, ChevronRight, Edit2, Check, X } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { dispararNotificacao } from '../services/notificacoes'
import { BentoAvatar, BentoBadge, BentoButton } from '../components/BentoIdentity'
import BentoCatalogoAssistant from '../components/BentoCatalogoAssistant'

async function buscarSetores(lojaId) {
  const { data, error } = await supabase.from('setores')
    .select('*').eq('loja_id', lojaId).order('nome')
  if (error) throw error
  return data || []
}

async function buscarMarcas(lojaId, setorId) {
  const { data, error } = await supabase.from('marcas')
    .select('*').eq('loja_id', lojaId).eq('setor_id', setorId).order('nome')
  if (error) throw error
  return data || []
}

export default function OrganizacaoCatalogo() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { profile } = useAuth()

  const [setores, setSetores] = useState([])
  const [setorSelecionado, setSetorSelecionado] = useState(null)
  const [marcas, setMarcas] = useState([])

  const [novoSetor, setNovoSetor] = useState('')
  const [novaMarca, setNovaMarca] = useState('')
  const [carregando, setCarregando] = useState(true)

  // Estados de Edição (Inline)
  const [editandoSetorId, setEditandoSetorId] = useState(null)
  const [textoEdicaoSetor, setTextoEdicaoSetor] = useState('')
  
  const [editandoMarcaId, setEditandoMarcaId] = useState(null)
  const [textoEdicaoMarca, setTextoEdicaoMarca] = useState('')

  // Assistente Bento (Organizar Catálogo)
  const bentoParam = searchParams.get('bento') === '1'
  const [bentoAberto, setBentoAberto] = useState(() => bentoParam)

  useEffect(() => {
    if (!bentoParam) return undefined
    void Promise.resolve().then(() => setBentoAberto(true))
    return undefined
  }, [bentoParam])

  const recarregarCatalogo = useCallback(async () => {
    if (!profile) return
    try {
      const data = await buscarSetores(profile.loja_id)
      setSetores(data)
      setSetorSelecionado((atual) => (
        atual ? data.find((setor) => setor.id === atual.id) || data[0] || null : data[0] || null
      ))
      const setorAlvo = setorSelecionado
        ? data.find((setor) => setor.id === setorSelecionado.id) || data[0]
        : data[0]
      if (setorAlvo) {
        const marcasAtualizadas = await buscarMarcas(profile.loja_id, setorAlvo.id)
        setMarcas(marcasAtualizadas)
      } else {
        setMarcas([])
      }
    } catch (error) {
      console.error('Erro ao atualizar catálogo:', error)
    }
  }, [profile, setorSelecionado])

  // ==========================================
  // 1. BUSCAR DADOS
  // ==========================================
  useEffect(() => {
    if (!profile) return undefined
    let active = true
    buscarSetores(profile.loja_id)
      .then((data) => {
        if (!active) return
        setSetores(data)
        setSetorSelecionado((atual) => (
          atual ? data.find(setor => setor.id === atual.id) || null : null
        ))
      })
      .catch((error) => {
        console.error('Erro ao carregar setores:', error)
      })
      .finally(() => {
        if (active) setCarregando(false)
      })
    return () => { active = false }
  }, [profile])

  useEffect(() => {
    if (!setorSelecionado || !profile) return undefined
    let active = true
    buscarMarcas(profile.loja_id, setorSelecionado.id)
      .then((data) => {
        if (active) setMarcas(data)
      })
      .catch((error) => {
        console.error('Erro ao carregar marcas:', error)
      })
    return () => { active = false }
  }, [profile, setorSelecionado])

  // ==========================================
  // 2. CRUD SETORES
  // ==========================================
  const adicionarSetor = async (e) => {
    e.preventDefault()
    if (!novoSetor.trim() || !profile) return
    try {
      const { data, error } = await supabase.from('setores')
        .insert([{ nome: novoSetor.trim(), loja_id: profile.loja_id }]).select().single()
      if (error) throw error
      setNovoSetor('')
      setSetores([...setores, data].sort((a, b) => a.nome.localeCompare(b.nome)))
      setSetorSelecionado(data)
      setMarcas([])
      void dispararNotificacao({
        modulo: 'organizacao_catalogo',
        categoria: 'cadastro',
        tone: 'info',
        subtitulo: 'Catálogo atualizado',
        titulo: `Novo setor: ${data.nome}`,
        mensagem: `${profile.nome?.split(' ')[0] || 'Equipe'} adicionou o setor "${data.nome}" ao catálogo.`,
        url: '/organizacao-catalogo',
      })
    } catch (error) {
      alert("Erro ao adicionar setor: " + error.message)
    }
  }

  const salvarEdicaoSetor = async (id) => {
    if (!textoEdicaoSetor.trim()) return cancelarEdicaoSetor()
    try {
      const { error } = await supabase.from('setores').update({ nome: textoEdicaoSetor.trim() })
        .eq('id', id).eq('loja_id', profile.loja_id)
      if (error) throw error
      
      setSetores(setores.map(s => s.id === id ? { ...s, nome: textoEdicaoSetor.trim() } : s))
      if (setorSelecionado?.id === id) {
        setSetorSelecionado({ ...setorSelecionado, nome: textoEdicaoSetor.trim() })
      }
      setEditandoSetorId(null)
    } catch (error) {
      alert("Erro ao renomear: " + error.message)
    }
  }

  const excluirSetor = async (id, nome) => {
    if (!confirm(`ATENÇÃO! Excluir o setor "${nome}" apagará TODAS as marcas e produtos atrelados a ele. Confirma?`)) return
    try {
      const { error } = await supabase.from('setores').delete()
        .eq('id', id).eq('loja_id', profile.loja_id)
      if (error) throw error
      if (setorSelecionado?.id === id) {
        setSetorSelecionado(null)
        setMarcas([])
      }
      setSetores(setores.filter(s => s.id !== id))
      setEditandoSetorId(null)
    } catch (error) {
      alert("Erro ao excluir setor: " + error.message)
    }
  }

  const iniciarEdicaoSetor = (setor, e) => {
    e.stopPropagation()
    setEditandoSetorId(setor.id)
    setTextoEdicaoSetor(setor.nome)
  }

  const cancelarEdicaoSetor = () => {
    setEditandoSetorId(null)
    setTextoEdicaoSetor('')
  }

  // ==========================================
  // 3. CRUD MARCAS
  // ==========================================
  const adicionarMarca = async (e) => {
    e.preventDefault()
    if (!novaMarca.trim() || !setorSelecionado || !profile) return
    try {
      const { data, error } = await supabase.from('marcas')
        .insert([{
          nome: novaMarca.trim(),
          setor_id: setorSelecionado.id,
          loja_id: profile.loja_id,
        }]).select().single()
      if (error) throw error
      setNovaMarca('')
      setMarcas([...marcas, data].sort((a, b) => a.nome.localeCompare(b.nome)))
      void dispararNotificacao({
        modulo: 'organizacao_catalogo',
        categoria: 'cadastro',
        tone: 'info',
        subtitulo: 'Catálogo atualizado',
        titulo: `Nova marca: ${data.nome}`,
        mensagem: `${profile.nome?.split(' ')[0] || 'Equipe'} vinculou a marca "${data.nome}" ao setor ${setorSelecionado.nome}.`,
        url: '/organizacao-catalogo',
      })
    } catch (error) {
      alert("Erro ao adicionar marca: " + error.message)
    }
  }

  const salvarEdicaoMarca = async (id) => {
    if (!textoEdicaoMarca.trim()) return cancelarEdicaoMarca()
    try {
      const { error } = await supabase.from('marcas').update({ nome: textoEdicaoMarca.trim() })
        .eq('id', id).eq('loja_id', profile.loja_id)
      if (error) throw error
      setMarcas(marcas.map(m => m.id === id ? { ...m, nome: textoEdicaoMarca.trim() } : m))
      setEditandoMarcaId(null)
    } catch (error) {
      alert("Erro ao renomear: " + error.message)
    }
  }

  const excluirMarca = async (id, nome) => {
    if (!confirm(`Excluir a marca "${nome}" apagará TODOS os produtos atrelados a ela. Confirma?`)) return
    try {
      const { error } = await supabase.from('marcas').delete()
        .eq('id', id).eq('loja_id', profile.loja_id)
      if (error) throw error
      setMarcas(marcas.filter(m => m.id !== id))
      setEditandoMarcaId(null)
    } catch (error) {
      alert("Erro ao excluir marca: " + error.message)
    }
  }

  const iniciarEdicaoMarca = (marca) => {
    setEditandoMarcaId(marca.id)
    setTextoEdicaoMarca(marca.nome)
  }

  const cancelarEdicaoMarca = () => {
    setEditandoMarcaId(null)
    setTextoEdicaoMarca('')
  }

  return (
    <div className="min-h-screen bg-[#F5F5F7] px-4 py-10 animate-in fade-in duration-300">
      <div className="max-w-5xl mx-auto">
        
        <header className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <button onClick={() => navigate('/admin-home')} className="text-blue-600 font-bold mb-4 flex items-center gap-1 hover:underline focus:outline-none">
              <ArrowLeft size={16} /> Voltar ao Painel
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-3xl font-bold text-[#1D1D1F]" style={{ letterSpacing: '-0.02em' }}>
                Estrutura do Catálogo
              </h1>
              <BentoBadge>Pede para o Bento</BentoBadge>
            </div>
            <p className="text-[#86868B] mt-1 text-sm">Crie as categorias (Setores) e as linhas (Marcas) da sua loja, ou peça para o Bento organizar tudo para você.</p>
          </div>

          <BentoButton onClick={() => setBentoAberto(true)} />
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          
          {/* SETORES */}
          <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 flex flex-col h-[480px]">
            <div className="flex items-center gap-2 mb-6">
              <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center">
                <Layers size={20} />
              </div>
              <div>
                <h2 className="font-bold text-lg text-[#1D1D1F]">1. Setores</h2>
                <p className="text-xs text-[#86868B]">A categoria geral do produto.</p>
              </div>
            </div>

            <form onSubmit={adicionarSetor} className="flex gap-2 mb-4">
              <input 
                type="text" 
                placeholder="Novo setor..."
                value={novoSetor}
                onChange={e => setNovoSetor(e.target.value)}
                className="flex-1 bg-[#F5F5F7] border border-transparent focus:border-blue-500 focus:bg-white rounded-xl px-4 py-3 text-sm outline-none transition-all"
              />
              <button type="submit" disabled={!novoSetor.trim()} className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white rounded-xl px-4 flex items-center justify-center transition-colors">
                <Plus size={20} />
              </button>
            </form>

            <div className="relative flex-1 overflow-hidden">
              <div className="absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-white to-transparent pointer-events-none z-10"></div>
              <div className="h-full overflow-y-auto space-y-2 pr-2 custom-scrollbar pb-6">
                {carregando ? <p className="text-center text-sm text-gray-400 mt-10">Carregando...</p> : null}
                
                {setores.map(setor => (
                  <div key={setor.id}>
                    {editandoSetorId === setor.id ? (
                      <div className="flex items-center gap-2 p-2 bg-blue-50 border border-blue-200 rounded-xl">
                        <input 
                          type="text" autoFocus value={textoEdicaoSetor} onChange={(e) => setTextoEdicaoSetor(e.target.value)}
                          className="flex-1 bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500"
                        />
                        <button onClick={() => salvarEdicaoSetor(setor.id)} className="p-2 bg-green-500 text-white rounded-lg hover:bg-green-600"><Check size={16}/></button>
                        <button onClick={() => excluirSetor(setor.id, setor.nome)} className="p-2 bg-red-50 text-red-500 rounded-lg hover:bg-red-100"><Trash2 size={16}/></button>
                        <button onClick={cancelarEdicaoSetor} className="p-2 bg-gray-200 text-gray-600 rounded-lg hover:bg-gray-300"><X size={16}/></button>
                      </div>
                    ) : (
                      <div 
                        onClick={() => {
                          setSetorSelecionado(setor)
                          setMarcas([])
                        }}
                        className={`flex items-center justify-between p-3 rounded-xl cursor-pointer transition-all border-2 ${setorSelecionado?.id === setor.id ? 'bg-blue-50 border-blue-500' : 'bg-white border-gray-100 hover:border-blue-200'}`}
                      >
                        <span className={`font-bold ml-1 ${setorSelecionado?.id === setor.id ? 'text-blue-700' : 'text-gray-700'}`}>
                          {setor.nome}
                        </span>
                        <div className="flex items-center gap-1">
                          {/* BOTÃO DE EDIÇÃO AGORA É SEMPRE VISÍVEL */}
                          <button 
                            onClick={(e) => iniciarEdicaoSetor(setor, e)}
                            className="text-blue-500 bg-blue-50 hover:bg-blue-100 p-2 rounded-lg transition-colors"
                            title="Editar / Excluir"
                          >
                            <Edit2 size={16} />
                          </button>
                          <ChevronRight size={20} className={setorSelecionado?.id === setor.id ? 'text-blue-500 ml-1' : 'text-gray-300 ml-1'} />
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                {!carregando && setores.length === 0 && (
                  <div className="text-center p-8 border-2 border-dashed rounded-xl text-gray-400 text-sm">Nenhum setor criado.</div>
                )}
              </div>
            </div>
          </div>

          {/* MARCAS */}
          <div className={`bg-white rounded-3xl p-6 shadow-sm border border-gray-100 flex flex-col h-[480px] transition-opacity duration-300 ${!setorSelecionado ? 'opacity-50 pointer-events-none grayscale-[0.5]' : ''}`}>
            <div className="flex items-center gap-2 mb-6">
              <div className="w-10 h-10 bg-purple-50 text-purple-600 rounded-xl flex items-center justify-center">
                <Tags size={20} />
              </div>
              <div>
                <h2 className="font-bold text-lg text-[#1D1D1F]">2. Marcas</h2>
                <p className="text-xs text-[#86868B]">
                  {setorSelecionado ? `Pertencentes a: ${setorSelecionado.nome}` : 'Selecione um setor primeiro.'}
                </p>
              </div>
            </div>

            <form onSubmit={adicionarMarca} className="flex gap-2 mb-4">
              <input 
                type="text" 
                placeholder="Nova marca..."
                value={novaMarca}
                onChange={e => setNovaMarca(e.target.value)}
                disabled={!setorSelecionado}
                className="flex-1 bg-[#F5F5F7] border border-transparent focus:border-purple-500 focus:bg-white rounded-xl px-4 py-3 text-sm outline-none transition-all"
              />
              <button type="submit" disabled={!novaMarca.trim() || !setorSelecionado} className="bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 text-white rounded-xl px-4 flex items-center justify-center transition-colors">
                <Plus size={20} />
              </button>
            </form>

            <div className="relative flex-1 overflow-hidden">
              <div className="absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-white to-transparent pointer-events-none z-10"></div>
              <div className="h-full overflow-y-auto space-y-2 pr-2 custom-scrollbar pb-6">
                {setorSelecionado && marcas.length === 0 && (
                  <div className="text-center p-8 border-2 border-dashed rounded-xl text-gray-400 text-sm mt-4">Nenhuma marca neste setor.</div>
                )}
                <AnimatePresence>
                  {marcas.map(marca => (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} key={marca.id}>
                      {editandoMarcaId === marca.id ? (
                        <div className="flex items-center gap-2 p-2 bg-purple-50 border border-purple-200 rounded-xl">
                          <input 
                            type="text" autoFocus value={textoEdicaoMarca} onChange={(e) => setTextoEdicaoMarca(e.target.value)}
                            className="flex-1 bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-purple-500"
                          />
                          <button onClick={() => salvarEdicaoMarca(marca.id)} className="p-2 bg-green-500 text-white rounded-lg hover:bg-green-600"><Check size={16}/></button>
                          <button onClick={() => excluirMarca(marca.id, marca.nome)} className="p-2 bg-red-50 text-red-500 rounded-lg hover:bg-red-100"><Trash2 size={16}/></button>
                          <button onClick={cancelarEdicaoMarca} className="p-2 bg-gray-200 text-gray-600 rounded-lg hover:bg-gray-300"><X size={16}/></button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between p-3 rounded-xl bg-[#F9F9FB] border border-transparent transition-colors">
                          <span className="font-bold text-gray-700 ml-1">{marca.nome}</span>
                          {/* BOTÃO DE EDIÇÃO AGORA É SEMPRE VISÍVEL */}
                          <button 
                            onClick={() => iniciarEdicaoMarca(marca)}
                            className="text-purple-500 bg-purple-50 hover:bg-purple-100 p-2 rounded-lg transition-colors"
                            title="Editar / Excluir"
                          >
                            <Edit2 size={16} />
                          </button>
                        </div>
                      )}
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>

        {/* SEÇÃO: COMO ORGANIZAR SUA LOJA? -> BENTO */}
        <div className="mb-10">
          <button
            type="button"
            onClick={() => setBentoAberto(true)}
            className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 rounded-3xl bg-[#1D1D1F] hover:bg-black text-white shadow-lg border border-black/20 transition-all text-left cursor-pointer group"
          >
            <div className="flex items-start sm:items-center gap-3.5">
              <BentoAvatar size="lg" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-base sm:text-lg tracking-tight text-white">
                    Como organizar sua loja?
                  </span>
                  <BentoBadge dark>Pede para o Bento</BentoBadge>
                </div>
                <p className="mt-1 text-xs sm:text-sm text-white/70 leading-relaxed">
                  Converse com o Bento para entender como Setores e Marcas funcionam e envie as marcas da sua loja para ele cadastrar nos setores certos.
                </p>
              </div>
            </div>

            <span className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#FFD60A] group-hover:bg-[#f5ca00] px-4 py-2.5 text-xs font-extrabold text-[#17140A] transition-colors">
              Falar com o Bento <ChevronRight size={15} />
            </span>
          </button>
        </div>

        <BentoCatalogoAssistant
          aberto={bentoAberto}
          onFechar={() => setBentoAberto(false)}
          setores={setores}
          onCatalogoAtualizado={recarregarCatalogo}
        />

      </div>
    </div>
  )
}