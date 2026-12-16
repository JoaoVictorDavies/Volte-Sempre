import { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../services/supabase'
import {
  Calendar, Search, Copy, Check, AlertTriangle, Clock, CheckCircle2, Package, Edit2, X,
} from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { dispararAlertaDiarioUnico } from '../services/notificacoes'
import ProductThumbnail from '../components/ProductThumbnail'

function parseLocalDate(isoDate) {
  if (!isoDate) return null
  const [year, month, day] = String(isoDate).split('-').map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

function formatDateBr(isoDate) {
  if (!isoDate) return 'Sem validade'
  const [year, month, day] = String(isoDate).split('-')
  if (!year || !month || !day) return isoDate
  return `${day}/${month}/${year}`
}

function getExpiryStatus(isoDate, today) {
  if (!isoDate) {
    return {
      key: 'sem_validade',
      label: 'Sem validade',
      badgeClass: 'bg-gray-100 text-gray-500 border-gray-200',
      barClass: 'bg-gray-300',
      rowClass: 'bg-white border-gray-200',
      qtyBadgeClass: 'bg-gray-600',
      diffDays: null,
    }
  }

  const expiryDate = parseLocalDate(isoDate)
  if (!expiryDate) {
    return {
      key: 'sem_validade',
      label: 'Sem validade',
      badgeClass: 'bg-gray-100 text-gray-500 border-gray-200',
      barClass: 'bg-gray-300',
      rowClass: 'bg-white border-gray-200',
      qtyBadgeClass: 'bg-gray-600',
      diffDays: null,
    }
  }

  const diffDays = Math.round((expiryDate - today) / 86400000)

  if (diffDays < 0) {
    const dias = Math.abs(diffDays)
    return {
      key: 'vencido',
      label: `Vencido há ${dias} ${dias === 1 ? 'dia' : 'dias'}`,
      badgeClass: 'bg-red-100 text-red-700 border-red-200',
      barClass: 'bg-red-500',
      rowClass: 'bg-red-50/40 border-red-200',
      qtyBadgeClass: 'bg-red-600',
      diffDays,
    }
  }

  if (diffDays === 0) {
    return {
      key: 'proximo',
      label: 'Vence hoje',
      badgeClass: 'bg-red-100 text-red-700 border-red-200',
      barClass: 'bg-red-500',
      rowClass: 'bg-red-50/30 border-red-200',
      qtyBadgeClass: 'bg-red-600',
      diffDays,
    }
  }

  if (diffDays <= 7) {
    return {
      key: 'proximo',
      label: `Vence em ${diffDays} ${diffDays === 1 ? 'dia' : 'dias'}`,
      badgeClass: 'bg-orange-100 text-orange-700 border-orange-200',
      barClass: 'bg-orange-500',
      rowClass: 'bg-orange-50/40 border-orange-200',
      qtyBadgeClass: 'bg-orange-600',
      diffDays,
    }
  }

  if (diffDays <= 30) {
    return {
      key: 'proximo',
      label: `Vence em ${diffDays} dias`,
      badgeClass: 'bg-amber-100 text-amber-700 border-amber-200',
      barClass: 'bg-amber-400',
      rowClass: 'bg-amber-50/30 border-amber-200',
      qtyBadgeClass: 'bg-amber-600',
      diffDays,
    }
  }

  return {
    key: 'em_dia',
    label: `Vence em ${diffDays} dias`,
    badgeClass: 'bg-green-50 text-green-700 border-green-200',
    barClass: 'bg-green-400',
    rowClass: 'bg-white border-gray-200',
    qtyBadgeClass: 'bg-blue-600',
    diffDays,
  }
}

function LoteValidadeCard({ lote, onAtualizar }) {
  const { profile } = useAuth()
  const [copiado, setCopiado] = useState(false)
  const [editando, setEditando] = useState(false)
  const [novaData, setNovaData] = useState(lote.dataValidade || '')
  const [salvando, setSalvando] = useState(false)

  const copiarCodigo = (e) => {
    e.stopPropagation()
    if (!lote.codigoBarras) return
    navigator.clipboard.writeText(lote.codigoBarras)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2000)
  }

  const salvarValidade = async () => {
    setSalvando(true)
    try {
      const { error } = await supabase
        .from('estoque_lotes')
        .update({ data_validade: novaData || null })
        .eq('id', lote.loteId)
        .eq('loja_id', profile.loja_id)

      if (error) throw error
      setEditando(false)
      onAtualizar()
    } catch (error) {
      alert('Erro ao atualizar a validade do lote: ' + error.message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border shadow-sm transition-all hover:shadow-md ${lote.statusInfo.rowClass}`}>
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <div className={`w-1.5 self-stretch min-h-[40px] rounded-full shrink-0 ${lote.statusInfo.barClass}`} />
        <ProductThumbnail
          src={lote.imagemUrl}
          alt={lote.produtoNome}
          className="w-10 h-10 rounded-xl"
          logoClassName="w-6 h-6"
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-bold text-base sm:text-lg text-gray-800 leading-snug">
              {lote.produtoNome}
            </h3>
            <span className="text-[11px] font-bold text-blue-600 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-md">
              {lote.setorNome}
            </span>
            {lote.marcaNome && (
              <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md">
                {lote.marcaNome}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 mt-2 flex-wrap">
            <button
              type="button"
              onClick={copiarCodigo}
              disabled={!lote.codigoBarras}
              title={lote.codigoBarras ? 'Clique para copiar' : 'Produto sem código'}
              className={`flex items-center gap-1.5 text-xs font-mono px-2 py-1 rounded-md transition-all active:scale-95 ${
                lote.codigoBarras
                  ? 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-800 cursor-pointer border border-gray-200'
                  : 'bg-gray-50 text-gray-400 cursor-default'
              }`}
            >
              <span>Cód: {lote.codigoBarras || 'Sem código'}</span>
              {lote.codigoBarras && (
                copiado ? <Check size={12} className="text-green-600" /> : <Copy size={12} className="text-gray-400" />
              )}
            </button>

            <span className={`text-xs font-bold px-2.5 py-1 rounded-md border flex items-center gap-1.5 ${lote.statusInfo.badgeClass}`}>
              <Calendar size={12} />
              <span>{formatDateBr(lote.dataValidade)}</span>
              {lote.dataValidade && <span>• {lote.statusInfo.label}</span>}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
        {editando ? (
          <div className="flex items-center gap-1.5 bg-white p-1.5 rounded-xl border-2 border-blue-200 shadow-sm">
            <input
              type="date"
              value={novaData}
              onChange={(e) => setNovaData(e.target.value)}
              className="text-xs font-bold text-gray-800 border-none focus:outline-none p-1"
            />
            <button
              type="button"
              onClick={salvarValidade}
              disabled={salvando}
              className="p-1.5 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors disabled:opacity-50"
              title="Salvar validade"
            >
              <Check size={14} />
            </button>
            <button
              type="button"
              onClick={() => { setEditando(false); setNovaData(lote.dataValidade || '') }}
              disabled={salvando}
              className="p-1.5 bg-gray-200 text-gray-600 rounded-lg hover:bg-gray-300 transition-colors"
              title="Cancelar"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => { setNovaData(lote.dataValidade || ''); setEditando(true) }}
            className="text-gray-400 hover:text-blue-600 bg-white border border-gray-200 shadow-sm p-2 rounded-xl transition-colors"
            title="Editar data de validade"
          >
            <Edit2 size={15} />
          </button>
        )}

        <div className={`text-white px-4 py-2 rounded-xl font-bold text-sm sm:text-base min-w-[74px] text-center shadow-sm ${lote.statusInfo.qtyBadgeClass}`}>
          {lote.quantidadeAtual} un.
        </div>
      </div>
    </div>
  )
}

export default function Validades() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [carregando, setCarregando] = useState(true)
  const [lotes, setLotes] = useState([])
  const [setorFiltro, setSetorFiltro] = useState('todos')
  const [statusFiltro, setStatusFiltro] = useState('todos')
  const [busca, setBusca] = useState('')

  const carregarValidades = useCallback(async () => {
    if (!profile) return
    try {
      const [resSetores, resMarcas, resProdutos] = await Promise.all([
        supabase.from('setores').select('*').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('marcas').select('*').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('produtos').select('*, estoque_lotes(*)')
          .eq('loja_id', profile.loja_id).eq('ativo', true).order('nome'),
      ])

      if (resSetores.error) throw resSetores.error
      if (resMarcas.error) throw resMarcas.error
      if (resProdutos.error) throw resProdutos.error

      const setorPorId = new Map((resSetores.data || []).map((s) => [s.id, s]))
      const marcaPorId = new Map((resMarcas.data || []).map((m) => [m.id, m]))
      const agora = new Date()
      const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())

      const lista = []
      ;(resProdutos.data || []).forEach((produto) => {
        if (produto.eh_produto_pai) return
        const marca = produto.marca_id ? marcaPorId.get(produto.marca_id) : null
        const setor = marca?.setor_id ? setorPorId.get(marca.setor_id) : null
        const setorNome = setor?.nome || 'Sem Setor'
        const marcaNome = marca?.nome || ''

        ;(produto.estoque_lotes || []).forEach((lote) => {
          if (lote.quantidade_atual <= 0 || lote.status === 'inativo') return
          lista.push({
            loteId: lote.id,
            produtoId: produto.id,
            produtoNome: produto.nome,
            imagemUrl: produto.imagem_url || null,
            codigoBarras: produto.codigo_barras || '',
            setorNome,
            marcaNome,
            quantidadeAtual: lote.quantidade_atual,
            dataValidade: lote.data_validade || null,
            criadoEm: lote.criado_em,
            statusInfo: getExpiryStatus(lote.data_validade, hoje),
          })
        })
      })

      setLotes(lista)

      const lotesVencidos = lista.filter((l) => l.statusInfo.key === 'vencido').length
      const lotesProximos7d = lista.filter(
        (l) => l.statusInfo.diffDays !== null && l.statusInfo.diffDays >= 0 && l.statusInfo.diffDays <= 7,
      ).length
      if (lotesVencidos > 0 || lotesProximos7d > 0) {
        const partes = []
        if (lotesVencidos > 0) partes.push(`${lotesVencidos} lote(s) vencido(s)`)
        if (lotesProximos7d > 0) partes.push(`${lotesProximos7d} lote(s) vencendo em até 7 dias`)
        void dispararAlertaDiarioUnico('validades_criticas', {
          modulo: 'validades',
          categoria: 'validade',
          tone: 'alerta',
          subtitulo: 'Controle de validades',
          titulo: 'Atenção às validades do estoque',
          mensagem: `Há ${partes.join(' e ')} aguardando conferência no controle de validades.`,
          url: '/validades',
        })
      }
    } catch (error) {
      console.error('Erro ao carregar validades:', error)
    } finally {
      setCarregando(false)
    }
  }, [profile])

  useEffect(() => {
    void Promise.resolve().then(carregarValidades)
  }, [carregarValidades])

  const setoresDisponiveis = useMemo(() => {
    const counts = new Map()
    lotes.forEach((lote) => {
      counts.set(lote.setorNome, (counts.get(lote.setorNome) || 0) + 1)
    })
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
  }, [lotes])

  const resumoStatus = useMemo(() => {
    return lotes.reduce(
      (acc, lote) => {
        acc[lote.statusInfo.key] += 1
        return acc
      },
      { vencido: 0, proximo: 0, em_dia: 0, sem_validade: 0 },
    )
  }, [lotes])

  const lotesFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return lotes.filter((lote) => {
      if (setorFiltro !== 'todos' && lote.setorNome !== setorFiltro) return false
      if (statusFiltro !== 'todos' && lote.statusInfo.key !== statusFiltro) return false
      if (termo) {
        const matchNome = lote.produtoNome.toLowerCase().includes(termo)
        const matchCodigo = lote.codigoBarras.toLowerCase().includes(termo)
        const matchMarca = lote.marcaNome.toLowerCase().includes(termo)
        if (!matchNome && !matchCodigo && !matchMarca) return false
      }
      return true
    })
  }, [busca, lotes, setorFiltro, statusFiltro])

  const { setoresComValidade, semValidade } = useMemo(() => {
    const comValidade = lotesFiltrados
      .filter((lote) => Boolean(lote.dataValidade))
      .sort((a, b) => {
        const cmp = a.dataValidade.localeCompare(b.dataValidade)
        if (cmp !== 0) return cmp
        const createdCmp = new Date(a.criadoEm) - new Date(b.criadoEm)
        if (createdCmp !== 0) return createdCmp
        return a.produtoNome.localeCompare(b.produtoNome, 'pt-BR')
      })

    const semVal = lotesFiltrados
      .filter((lote) => !lote.dataValidade)
      .sort((a, b) => {
        const setorCmp = a.setorNome.localeCompare(b.setorNome, 'pt-BR')
        if (setorCmp !== 0) return setorCmp
        return a.produtoNome.localeCompare(b.produtoNome, 'pt-BR')
      })

    const mapaSetores = new Map()
    comValidade.forEach((lote) => {
      if (!mapaSetores.has(lote.setorNome)) {
        mapaSetores.set(lote.setorNome, [])
      }
      mapaSetores.get(lote.setorNome).push(lote)
    })

    // Ordena setores pelo lote mais próximo de vencer em cada setor
    const gruposOrdenados = Array.from(mapaSetores.entries()).sort((a, b) => {
      const firstA = a[1][0]?.dataValidade || ''
      const firstB = b[1][0]?.dataValidade || ''
      return firstA.localeCompare(firstB)
    })

    return { setoresComValidade: gruposOrdenados, semValidade: semVal }
  }, [lotesFiltrados])

  const toggleStatusFiltro = (chave) => {
    setStatusFiltro((atual) => (atual === chave ? 'todos' : chave))
  }

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-8 animate-in fade-in duration-300 w-full">
      <header className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <button
            onClick={() => navigate('/admin-home')}
            className="text-blue-600 font-bold mb-2 flex items-center gap-1 hover:underline focus:outline-none"
          >
            ← Voltar ao Painel
          </button>
          <h1 className="text-3xl font-bold text-gray-800" style={{ letterSpacing: '-0.02em' }}>
            Controle de Validades
          </h1>
          <p className="text-[#86868B] mt-1 text-sm">
            Acompanhamento cronológico de vencimentos por setor e lote ativo.
          </p>
        </div>
      </header>

      {/* CARDS DE RESUMO / FILTRO RÁPIDO POR STATUS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <button
          type="button"
          onClick={() => toggleStatusFiltro('vencido')}
          className={`text-left p-4 rounded-2xl border transition-all bg-white shadow-sm hover:shadow-md ${
            statusFiltro === 'vencido' ? 'border-red-500 ring-2 ring-red-200' : 'border-gray-100'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-red-600">Vencidos</span>
            <AlertTriangle size={16} className="text-red-500" />
          </div>
          <p className="text-2xl font-black text-gray-800">{resumoStatus.vencido}</p>
        </button>

        <button
          type="button"
          onClick={() => toggleStatusFiltro('proximo')}
          className={`text-left p-4 rounded-2xl border transition-all bg-white shadow-sm hover:shadow-md ${
            statusFiltro === 'proximo' ? 'border-amber-500 ring-2 ring-amber-200' : 'border-gray-100'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-600">Próx. 30 dias</span>
            <Clock size={16} className="text-amber-500" />
          </div>
          <p className="text-2xl font-black text-gray-800">{resumoStatus.proximo}</p>
        </button>

        <button
          type="button"
          onClick={() => toggleStatusFiltro('em_dia')}
          className={`text-left p-4 rounded-2xl border transition-all bg-white shadow-sm hover:shadow-md ${
            statusFiltro === 'em_dia' ? 'border-green-500 ring-2 ring-green-200' : 'border-gray-100'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-green-600">Em dia</span>
            <CheckCircle2 size={16} className="text-green-500" />
          </div>
          <p className="text-2xl font-black text-gray-800">{resumoStatus.em_dia}</p>
        </button>

        <button
          type="button"
          onClick={() => toggleStatusFiltro('sem_validade')}
          className={`text-left p-4 rounded-2xl border transition-all bg-white shadow-sm hover:shadow-md ${
            statusFiltro === 'sem_validade' ? 'border-gray-500 ring-2 ring-gray-200' : 'border-gray-100'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Sem validade</span>
            <Package size={16} className="text-gray-400" />
          </div>
          <p className="text-2xl font-black text-gray-800">{resumoStatus.sem_validade}</p>
        </button>
      </div>

      {/* BUSCA E FILTRO RÁPIDO POR SETOR */}
      <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm mb-8 space-y-3">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Buscar por nome, código de barras ou marca..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-800 outline-none focus:bg-white focus:border-blue-400"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSetorFiltro('todos')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-colors ${
              setorFiltro === 'todos'
                ? 'bg-[#1D1D1F] text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            Todos os Setores ({lotes.length})
          </button>
          {setoresDisponiveis.map(([nome, qtd]) => (
            <button
              key={nome}
              type="button"
              onClick={() => setSetorFiltro(nome)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-colors ${
                setorFiltro === nome
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {nome} ({qtd})
            </button>
          ))}
        </div>
      </div>

      {carregando ? (
        <div className="text-center py-20 text-gray-500 font-bold animate-pulse">
          Sincronizando lotes e validades...
        </div>
      ) : lotesFiltrados.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-3xl border-2 border-dashed border-gray-200">
          <div className="text-4xl mb-3 opacity-50">📅</div>
          <p className="text-gray-500 font-medium">Nenhum lote ativo encontrado para os filtros selecionados.</p>
        </div>
      ) : (
        <div className="space-y-10">
          {setoresComValidade.map(([setorNome, lotesSetor]) => {
            const qtdAlertas = lotesSetor.filter(
              (l) => l.statusInfo.key === 'vencido' || l.statusInfo.key === 'proximo',
            ).length

            return (
              <div key={setorNome} className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="bg-[#1D1D1F] p-5 flex items-center justify-between gap-4 flex-wrap">
                  <div>
                    <h2 className="text-white font-bold text-xl uppercase tracking-widest">{setorNome}</h2>
                    <p className="text-gray-400 text-xs mt-0.5">
                      {lotesSetor.length} {lotesSetor.length === 1 ? 'lote com validade' : 'lotes com validade'} (ordenado do mais próximo ao mais distante)
                    </p>
                  </div>
                  {qtdAlertas > 0 && (
                    <span className="bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-bold px-3 py-1.5 rounded-full">
                      {qtdAlertas} {qtdAlertas === 1 ? 'atenção' : 'atenções'}
                    </span>
                  )}
                </div>

                <div className="p-5 md:p-8 space-y-3">
                  {lotesSetor.map((lote) => (
                    <LoteValidadeCard key={lote.loteId} lote={lote} onAtualizar={carregarValidades} />
                  ))}
                </div>
              </div>
            )
          })}

          {semValidade.length > 0 && (
            <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="bg-gray-100 p-5 border-b border-gray-200 flex items-center justify-between">
                <div>
                  <h2 className="text-gray-700 font-bold text-lg uppercase tracking-wider">
                    Itens sem validade definida
                  </h2>
                  <p className="text-gray-500 text-xs mt-0.5">
                    Lotes ativos sem data de vencimento cadastrada ({semValidade.length})
                  </p>
                </div>
              </div>

              <div className="p-5 md:p-8 space-y-3">
                {semValidade.map((lote) => (
                  <LoteValidadeCard key={lote.loteId} lote={lote} onAtualizar={carregarValidades} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
