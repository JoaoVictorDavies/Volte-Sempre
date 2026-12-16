import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { ChevronDown, ChevronUp, Calendar, DollarSign, Package, Edit2, Check, X, Trash2, Camera, AlertCircle, Image as ImageIcon, Copy, Plus, Layers } from 'lucide-react'
import LeitorCamera from '../components/LeitorCamera'
import UploadFotoProduto from '../components/UploadFotoProduto' // ← Nosso novo componente!
import ProductThumbnail from '../components/ProductThumbnail'
import { useAuth } from '../context/useAuth'
import { callIdempotentRpc } from '../services/idempotentRpc'
import { dispararAlertaDiarioUnico, dispararNotificacao } from '../services/notificacoes'
import { buildVariantFullName, compareVariantLabels, formatVariantLabel } from '../../lib/gradeUtils'

// Mini-componente para gerenciar a "gaveta" de lotes/variações e a exibição de cada produto
function ProdutoItem({ produto, onAtualizar, produtoDestacadoId, variacaoDestacadaId }) {
  const { profile } = useAuth()
  const [expandido, setExpandido] = useState(false)

  // Estado para a Foto do Produto
  const [urlImagem, setUrlImagem] = useState(produto.imagem_url)

  // Estados para a edição do nome do produto
  const [displayNome, setDisplayNome] = useState(produto.nome)
  const [isEditing, setIsEditing] = useState(false)
  const [editNome, setEditNome] = useState(produto.nome)
  const [isSaving, setIsSaving] = useState(false)

  // Estado para feedback visual de cópia do código de barras
  const [codigoCopiado, setCodigoCopiado] = useState(false)
  const [codigoVarCopiadoId, setCodigoVarCopiadoId] = useState(null)

  // Edição Rápida de Lotes (produto simples)
  const [loteEmEdicao, setLoteEmEdicao] = useState(null)
  const [novaQuantidadeLote, setNovaQuantidadeLote] = useState('')
  const [salvandoLote, setSalvandoLote] = useState(false)

  // Edição Rápida de Variações & Nova Variação (produto grade)
  const [variacaoEmEdicao, setVariacaoEmEdicao] = useState(null)
  const [novaQuantidadeVariacao, setNovaQuantidadeVariacao] = useState('')
  const [salvandoVariacao, setSalvandoVariacao] = useState(false)
  const [novaVarAberta, setNovaVarAberta] = useState(false)
  const [novaVarTamanho, setNovaVarTamanho] = useState('')
  const [novaVarCor, setNovaVarCor] = useState('')
  const [novaVarPreco, setNovaVarPreco] = useState(String(produto.precoMin || produto.preco_venda || ''))
  const [novaVarQtd, setNovaVarQtd] = useState('1')
  const [novaVarCodigo, setNovaVarCodigo] = useState('')
  const [salvandoNovaVar, setSalvandoNovaVar] = useState(false)

  // Verifica se o ID deste produto é o que foi encontrado pela câmera
  const isDestacado = produtoDestacadoId && produtoDestacadoId === produto.id

  useEffect(() => {
    if (isDestacado) {
      setTimeout(() => {
        document.getElementById(`produto-${produto.id}`)?.scrollIntoView({ 
          behavior: 'smooth', 
          block: 'center' 
        })
      }, 300)
    }
  }, [isDestacado, produto.id])

  const estaExpandido = expandido || Boolean(isDestacado)

  const handleSaveNome = async (e) => {
    e.stopPropagation() 
    if (!editNome.trim()) {
      setIsEditing(false)
      return
    }

    setIsSaving(true)
    try {
      const { error } = await supabase
        .from('produtos')
        .update({ nome: editNome.trim() })
        .eq('id', produto.id)
        .eq('loja_id', profile.loja_id)

      if (error) throw error

      setDisplayNome(editNome.trim())
      setIsEditing(false)
    } catch (error) {
      alert("Erro ao atualizar o nome do produto: " + error.message)
    } finally {
      setIsSaving(false)
    }
  }

  const cancelarEdicao = (e) => {
    e.stopPropagation()
    setEditNome(displayNome)
    setIsEditing(false)
  }

  // Arquivamento preserva o histórico e impede novas vendas.
  const handleExcluir = async (e) => {
    e.stopPropagation()

    // Regra de Negócio de Exclusão
    const confirma = window.confirm(
      produto.eh_produto_pai
        ? 'Arquivar este produto e todas as suas variações da grade? O histórico de vendas será preservado.'
        : 'Arquivar este produto? O histórico de vendas será preservado e o item deixará de aparecer no PDV.',
    )
    if (!confirma) return

    setIsSaving(true)
    try {
      const { error } = await supabase.from('produtos')
        .update({ ativo: false })
        .eq('id', produto.id)
        .eq('loja_id', profile.loja_id)

      if (error) throw error

      if (produto.eh_produto_pai) {
        await supabase.from('produtos')
          .update({ ativo: false })
          .eq('produto_pai_id', produto.id)
          .eq('loja_id', profile.loja_id)
      }

      onAtualizar()
    } catch (error) {
      alert("Erro ao excluir o produto: " + error.message)
      setIsSaving(false)
    }
  }

  // Função para copiar o código de barras
  const copiarCodigoBarras = (e) => {
    e.stopPropagation()
    if (!produto.codigo_barras) return

    navigator.clipboard.writeText(produto.codigo_barras)
    setCodigoCopiado(true)
    
    // Volta o ícone normal após 2 segundos
    setTimeout(() => {
      setCodigoCopiado(false)
    }, 2000)
  }

  // ==========================================
  // FUNÇÕES DE EDIÇÃO DE LOTE
  // ==========================================
  const iniciarEdicaoLote = (lote) => {
    setLoteEmEdicao(lote.id)
    setNovaQuantidadeLote(lote.quantidade_atual.toString())
  }

  const cancelarEdicaoLote = () => {
    setLoteEmEdicao(null)
    setNovaQuantidadeLote('')
  }

  const salvarEdicaoLote = async (lote) => {
    const qtdParsed = parseInt(novaQuantidadeLote, 10)
    if (isNaN(qtdParsed) || qtdParsed < 0) {
      alert("Por favor, insira um número válido (0 ou maior).")
      return
    }

    setSalvandoLote(true)
    try {
      const { error } = await supabase
        .from('estoque_lotes')
        .update({
          quantidade_atual: qtdParsed,
          quantidade_inicial: Math.max(lote.quantidade_inicial, qtdParsed),
          status: qtdParsed > 0 ? 'ativo' : 'esgotado',
        })
        .eq('id', lote.id)
        .eq('loja_id', profile.loja_id)

      if (error) throw error

      const saldoOutrosLotes = (produto.lotes || [])
        .filter((item) => item.id !== lote.id && item.status !== 'esgotado')
        .reduce((acc, item) => acc + Number(item.quantidade_atual || 0), 0)
      if (qtdParsed === 0 && saldoOutrosLotes <= 0 && Number(lote.quantidade_atual || 0) > 0) {
        void dispararNotificacao({
          modulo: 'estoque',
          broadcastAll: true,
          categoria: 'estoque_esgotado',
          tone: 'alerta',
          subtitulo: 'Produto esgotado na loja',
          titulo: `Estoque zerado: ${produto.nome}`,
          mensagem: `O ajuste de lote zerou o saldo de "${produto.nome}" no estoque da loja.`,
          url: '/estoque',
        })
      }

      setLoteEmEdicao(null)
      onAtualizar() // Recarrega os dados do estoque para atualizar o total e a lista
    } catch (err) {
      alert("Erro ao atualizar a quantidade do lote: " + err.message)
    } finally {
      setSalvandoLote(false)
    }
  }

  const copiarCodigoVariacao = (e, variacao) => {
    e.stopPropagation()
    if (!variacao.codigo_barras) return
    navigator.clipboard.writeText(variacao.codigo_barras)
    setCodigoVarCopiadoId(variacao.id)
    setTimeout(() => setCodigoVarCopiadoId(null), 2000)
  }

  const salvarEdicaoVariacao = async (variacao) => {
    const qtdParsed = parseInt(novaQuantidadeVariacao, 10)
    if (Number.isNaN(qtdParsed) || qtdParsed < 0) {
      alert('Por favor, insira uma quantidade válida (0 ou maior).')
      return
    }

    setSalvandoVariacao(true)
    try {
      const lotesAtivos = variacao.lotesValidos || []
      if (qtdParsed === 0) {
        if (lotesAtivos.length > 0) {
          const { error } = await supabase
            .from('estoque_lotes')
            .update({ quantidade_atual: 0, status: 'esgotado' })
            .eq('produto_id', variacao.id)
            .eq('loja_id', profile.loja_id)
            .gt('quantidade_atual', 0)
          if (error) throw error
        }
      } else if (lotesAtivos.length > 0) {
        const lotePrincipal = lotesAtivos[0]
        const outros = lotesAtivos.slice(1).reduce((acc, l) => acc + Number(l.quantidade_atual || 0), 0)
        const targetPrincipal = Math.max(0, qtdParsed - outros)
        const { error } = await supabase
          .from('estoque_lotes')
          .update({
            quantidade_atual: targetPrincipal,
            quantidade_inicial: Math.max(Number(lotePrincipal.quantidade_inicial || 0), targetPrincipal),
            status: targetPrincipal > 0 ? 'ativo' : 'esgotado',
          })
          .eq('id', lotePrincipal.id)
          .eq('loja_id', profile.loja_id)
        if (error) throw error

        if (outros > qtdParsed) {
          await supabase
            .from('estoque_lotes')
            .update({ quantidade_atual: 0, status: 'esgotado' })
            .eq('produto_id', variacao.id)
            .eq('loja_id', profile.loja_id)
            .neq('id', lotePrincipal.id)
        }
      } else {
        await callIdempotentRpc({
          userId: profile.id,
          operation: 'entrada_estoque',
          functionName: 'registrar_entrada_estoque',
          payload: {
            product_id: variacao.id,
            quantity: qtdParsed,
            unit_cost: Number(variacao.preco_custo || 0),
            unit_price: Number(variacao.preco_venda || 0),
          },
        })
      }

      if (qtdParsed === 0 && Number(variacao.estoqueReal || 0) > 0) {
        void dispararNotificacao({
          modulo: 'estoque',
          broadcastAll: true,
          categoria: 'estoque_esgotado',
          tone: 'alerta',
          subtitulo: 'Variação esgotada na loja',
          titulo: `Estoque zerado: ${variacao.nome}`,
          mensagem: `A variação ${variacao.variacao_label || variacao.nome} ficou sem saldo no estoque.`,
          url: '/estoque',
        })
      }

      setVariacaoEmEdicao(null)
      onAtualizar()
    } catch (err) {
      alert('Erro ao atualizar estoque da variação: ' + err.message)
    } finally {
      setSalvandoVariacao(false)
    }
  }

  const handleSalvarNovaVariacao = async (e) => {
    e.preventDefault()
    const tamanho = novaVarTamanho.trim()
    const cor = novaVarCor.trim()
    const attrs = {}
    if (tamanho) attrs.Tamanho = tamanho
    if (cor) attrs.Cor = cor
    const label = formatVariantLabel(attrs)
    if (!label) {
      alert('Informe o tamanho ou a cor da nova variação.')
      return
    }
    const precoNum = parseFloat(String(novaVarPreco || produto.precoMin || produto.preco_venda || '0').replace(',', '.'))
    const qtdNum = parseInt(novaVarQtd || '0', 10)
    if (Number.isNaN(precoNum) || precoNum < 0 || Number.isNaN(qtdNum) || qtdNum < 0) {
      alert('Informe preço e quantidade válidos.')
      return
    }

    setSalvandoNovaVar(true)
    try {
      await callIdempotentRpc({
        userId: profile.id,
        operation: 'cadastrar_produto_grade',
        functionName: 'cadastrar_produto_grade',
        payload: {
          produto_pai_id: produto.id,
          name: produto.nome,
          variacoes: [
            {
              variacao_label: label,
              nome: buildVariantFullName(produto.nome, label),
              atributos_grade: attrs,
              quantity: qtdNum,
              unit_price: Number(precoNum.toFixed(2)),
              unit_cost: Number(produto.preco_custo || 0),
              codigo_barras: novaVarCodigo.trim() || null,
            },
          ],
        },
      })

      setNovaVarTamanho('')
      setNovaVarCor('')
      setNovaVarCodigo('')
      setNovaVarQtd('1')
      setNovaVarAberta(false)
      onAtualizar()
    } catch (err) {
      alert('Erro ao adicionar variação: ' + err.message)
    } finally {
      setSalvandoNovaVar(false)
    }
  }

  return (
    <div 
      id={`produto-${produto.id}`}
      className={`flex flex-col rounded-xl border overflow-hidden mb-3 transition-all duration-500 ${isDestacado ? 'border-blue-400 ring-4 ring-blue-500/20 bg-blue-50/30 shadow-lg' : 'bg-white border-gray-200 shadow-sm hover:shadow-md'}`}
    >
      {/* LINHA PRINCIPAL DO PRODUTO (Clicável) */}
      <div 
        onClick={() => !isEditing && setExpandido(!estaExpandido)}
        className={`flex justify-between items-center p-4 transition-colors ${!isEditing ? 'cursor-pointer hover:bg-gray-50' : ''}`}
      >
        <div className="flex items-start gap-3 flex-1">
          <div className={`mt-2.5 ${isDestacado ? 'text-blue-500' : 'text-gray-400'}`}>
            {estaExpandido ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
          </div>
          <ProductThumbnail
            src={urlImagem}
            alt={displayNome}
            className="w-11 h-11 rounded-xl"
            logoClassName="w-6 h-6"
          />
          <div className="flex-1 min-w-0">

            {/* MODO EDIÇÃO VS MODO VISUALIZAÇÃO */}
            {isEditing ? (
              <div className="flex items-center gap-2 mb-1" onClick={e => e.stopPropagation()}>
                <input 
                  type="text" 
                  value={editNome}
                  onChange={(e) => setEditNome(e.target.value)}
                  className="border-2 border-blue-200 rounded-lg px-2 py-1 text-sm w-full max-w-xs focus:outline-none focus:border-blue-500 font-bold text-gray-800"
                  autoFocus
                />
                <button onClick={handleSaveNome} disabled={isSaving} className="p-1.5 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors disabled:opacity-50">
                  <Check size={16} />
                </button>
                <button onClick={cancelarEdicao} disabled={isSaving} className="p-1.5 bg-gray-200 text-gray-600 rounded-lg hover:bg-gray-300 transition-colors">
                  <X size={16} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`font-bold text-lg ${produto.estoqueReal === 0 ? 'text-gray-500' : 'text-gray-800'}`}>
                  {displayNome}
                </span>

                <div className="flex items-center gap-1">
                  {/* Botão de Editar Nome */}
                  <button 
                    onClick={(e) => {
                      e.stopPropagation()
                      setIsEditing(true)
                    }} 
                    className="text-gray-400 hover:text-blue-500 bg-gray-50 hover:bg-blue-50 p-1.5 rounded-lg transition-colors"
                    title="Editar Nome"
                  >
                    <Edit2 size={14} />
                  </button>

                  {/* Botão de Excluir Produto */}
                  <button 
                    onClick={handleExcluir} 
                    disabled={isSaving}
                    className="text-gray-400 hover:text-red-500 bg-gray-50 hover:bg-red-50 p-1.5 rounded-lg transition-colors disabled:opacity-50"
                    title="Excluir Produto"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                {/* Badge de Grade / Esgotado / Estoque Baixo */}
                {produto.eh_produto_pai && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#1D1D1F] text-white px-2 py-0.5 rounded-md uppercase tracking-wider">
                    <Layers size={11} />
                    Grade · {produto.variacoes?.length || 0}
                  </span>
                )}
                {produto.estoqueReal === 0 && (
                  <span className="text-[10px] font-bold text-red-600 bg-red-100 px-2 py-0.5 rounded-md uppercase tracking-wider ml-1">
                    Esgotado
                  </span>
                )}
                {produto.eh_produto_pai && produto.estoqueReal > 0 && produto.zeradasVariacoes?.length > 0 && (
                  <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md">
                    Sem estoque: {produto.zeradasVariacoes.slice(0, 3).map((v) => v.variacao_label || v.nome).join(', ')}
                    {produto.zeradasVariacoes.length > 3 ? ` +${produto.zeradasVariacoes.length - 3}` : ''}
                  </span>
                )}
                {produto.eh_produto_pai && produto.baixasVariacoes?.length > 0 && (
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                    Baixo: {produto.baixasVariacoes.slice(0, 3).map((v) => v.variacao_label || v.nome).join(', ')}
                    {produto.baixasVariacoes.length > 3 ? ` +${produto.baixasVariacoes.length - 3}` : ''}
                  </span>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {!produto.eh_produto_pai ? (
                <>
                  {/* CÓDIGO DE BARRAS CLICÁVEL PARA COPIAR */}
                  <button 
                    onClick={copiarCodigoBarras}
                    disabled={!produto.codigo_barras}
                    title={produto.codigo_barras ? "Clique para copiar" : "Produto sem código"}
                    className={`flex items-center gap-1.5 text-xs font-mono px-2 py-1 rounded-md transition-all active:scale-95 ${
                      produto.codigo_barras 
                        ? 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-800 cursor-pointer border border-gray-200' 
                        : 'bg-gray-50 text-gray-400 cursor-default'
                    }`}
                  >
                    <span>Cód: {produto.codigo_barras || 'Sem código'}</span>
                    {produto.codigo_barras && (
                      codigoCopiado ? (
                        <Check size={12} className="text-green-600" />
                      ) : (
                        <Copy size={12} className="text-gray-400" />
                      )
                    )}
                  </button>

                  <span className="text-xs text-gray-400">
                    {produto.lotesValidos.length} {produto.lotesValidos.length === 1 ? 'lote ativo' : 'lotes ativos'}
                  </span>
                </>
              ) : (
                <span className="text-xs text-gray-500">
                  Saldo consolidado em {produto.variacoes?.length || 0} variações
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-6 ml-4">
          <div className="text-right hidden sm:block">
            <p className="text-xs text-gray-400 uppercase tracking-wider font-bold">Preço de Venda</p>
            <p className="font-bold text-green-600">
              {produto.eh_produto_pai && produto.precoMin !== produto.precoMax
                ? `R$ ${Number(produto.precoMin).toFixed(2)} – R$ ${Number(produto.precoMax).toFixed(2)}`
                : `R$ ${Number(produto.eh_produto_pai && produto.precoMin > 0 ? produto.precoMin : produto.preco_venda).toFixed(2)}`}
            </p>
          </div>
          <div className={`text-white px-4 py-2 rounded-xl font-bold text-lg min-w-[50px] text-center shadow-sm ${produto.estoqueReal === 0 ? 'bg-red-500' : 'bg-blue-600'}`}>
            {produto.estoqueReal}
          </div>
        </div>
      </div>

      {/* GAVETA EXPANDIDA (Foto + Lotes) */}
      {estaExpandido && (
        <div className="bg-[#F9F9FB] border-t border-gray-100 p-5 flex flex-col md:flex-row gap-8">

          {/* COLUNA ESQUERDA: FOTO */}
          <div className="flex flex-col items-start shrink-0">
            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3 flex items-center gap-2">
              <ImageIcon size={14} /> Foto
            </h4>
            <UploadFotoProduto 
              produtoId={produto.id}
              urlAtual={urlImagem}
              onUploadConcluido={(novaUrl) => setUrlImagem(novaUrl)} // Atualiza a foto na tela instantaneamente
            />
          </div>

          {/* COLUNA DIREITA: VARIAÇÕES DA GRADE OU LOTES */}
          <div className="flex-1 flex flex-col">
            {produto.eh_produto_pai ? (
              <>
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest flex items-center gap-2">
                    <Layers size={14} /> Grade de Variações ({produto.variacoes?.length || 0})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setNovaVarAberta((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#1D1D1F] text-white hover:bg-black transition-colors"
                  >
                    <Plus size={13} />
                    <span>{novaVarAberta ? 'Fechar' : 'Nova variação'}</span>
                  </button>
                </div>

                {novaVarAberta && (
                  <form
                    onSubmit={handleSalvarNovaVariacao}
                    className="mb-3 bg-white p-3.5 rounded-xl border border-black/10 shadow-xs grid grid-cols-2 sm:grid-cols-5 gap-2 items-end"
                  >
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Tamanho / Var.</label>
                      <input
                        type="text"
                        placeholder="Ex: GG, 42"
                        value={novaVarTamanho}
                        onChange={(e) => setNovaVarTamanho(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Cor (opc.)</label>
                      <input
                        type="text"
                        placeholder="Ex: Preta"
                        value={novaVarCor}
                        onChange={(e) => setNovaVarCor(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Preço (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={novaVarPreco}
                        onChange={(e) => setNovaVarPreco(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">Qtd</label>
                      <input
                        type="number"
                        min="0"
                        value={novaVarQtd}
                        onChange={(e) => setNovaVarQtd(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-800"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex gap-1.5">
                      <input
                        type="text"
                        placeholder="EAN (opc.)"
                        value={novaVarCodigo}
                        onChange={(e) => setNovaVarCodigo(e.target.value)}
                        className="w-full px-2 py-1.5 rounded-lg border border-gray-200 text-xs font-mono text-gray-800"
                      />
                      <button
                        type="submit"
                        disabled={salvandoNovaVar}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 shrink-0"
                      >
                        {salvandoNovaVar ? '...' : 'Salvar'}
                      </button>
                    </div>
                  </form>
                )}

                {!produto.variacoes || produto.variacoes.length === 0 ? (
                  <p className="text-sm text-gray-500 italic">Nenhuma variação cadastrada nesta grade.</p>
                ) : (
                  <div className="space-y-2">
                    {produto.variacoes.map((variacao) => {
                      const varDestacada = Boolean(variacaoDestacadaId && variacaoDestacadaId === variacao.id)
                      const zerada = Number(variacao.estoqueReal || 0) === 0
                      const baixa = Number(variacao.estoqueReal || 0) > 0 && Number(variacao.estoqueReal || 0) <= 3
                      return (
                        <div
                          key={variacao.id}
                          className={`flex flex-wrap justify-between items-center gap-3 p-3 rounded-xl border shadow-xs ${
                            varDestacada
                              ? 'bg-blue-50 border-blue-400 ring-2 ring-blue-300'
                              : 'bg-white border-gray-200'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-2 h-8 rounded-full shrink-0 ${
                                zerada ? 'bg-red-500' : baixa ? 'bg-amber-400' : 'bg-emerald-500'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-gray-800">
                                  {variacao.variacao_label || variacao.nome}
                                </span>
                                {zerada && (
                                  <span className="text-[10px] font-bold uppercase text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">
                                    Esgotado
                                  </span>
                                )}
                                {baixa && (
                                  <span className="text-[10px] font-bold uppercase text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                    Estoque baixo
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <button
                                  type="button"
                                  disabled={!variacao.codigo_barras}
                                  onClick={(e) => copiarCodigoVariacao(e, variacao)}
                                  className="inline-flex items-center gap-1 text-[11px] font-mono text-gray-500 hover:text-gray-800 disabled:cursor-default"
                                >
                                  <span>{variacao.codigo_barras || 'Sem código'}</span>
                                  {variacao.codigo_barras && (
                                    codigoVarCopiadoId === variacao.id
                                      ? <Check size={11} className="text-emerald-600" />
                                      : <Copy size={11} className="text-gray-400" />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-4">
                            <div className="text-right">
                              <p className="text-[11px] text-gray-400">Venda</p>
                              <p className="text-sm font-bold text-green-600 tabular-nums">
                                R$ {Number(variacao.preco_venda).toFixed(2)}
                              </p>
                            </div>

                            {variacaoEmEdicao === variacao.id ? (
                              <div className="flex items-center gap-1 bg-white p-1 rounded-md border-2 border-blue-200 shadow-sm">
                                <input
                                  type="number"
                                  min="0"
                                  value={novaQuantidadeVariacao}
                                  onChange={(e) => setNovaQuantidadeVariacao(e.target.value)}
                                  className="w-14 text-center font-bold text-gray-800 border-none focus:outline-none p-1"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => salvarEdicaoVariacao(variacao)}
                                  disabled={salvandoVariacao}
                                  className="p-1 bg-green-500 text-white rounded hover:bg-green-600 transition-colors"
                                >
                                  <Check size={16} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setVariacaoEmEdicao(null)}
                                  disabled={salvandoVariacao}
                                  className="p-1 bg-gray-200 text-gray-600 rounded hover:bg-gray-300 transition-colors"
                                >
                                  <X size={16} />
                                </button>
                              </div>
                            ) : (
                              <div className="bg-gray-100 px-3 py-1.5 rounded-md flex items-center gap-3">
                                <div>
                                  <p className="text-[11px] text-gray-400">Saldo</p>
                                  <p className={`text-sm font-bold tabular-nums ${zerada ? 'text-red-600' : 'text-gray-800'}`}>
                                    {variacao.estoqueReal} un.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVariacaoEmEdicao(variacao.id)
                                    setNovaQuantidadeVariacao(String(variacao.estoqueReal || 0))
                                  }}
                                  className="text-gray-400 hover:text-blue-600 bg-white shadow-sm p-1 rounded transition-colors"
                                  title="Ajustar estoque desta variação"
                                >
                                  <Edit2 size={14} />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            ) : (
              <>
                <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3 flex items-center gap-2">
                  <Package size={14} /> Detalhamento de Lotes (Fila)
                </h4>

                {produto.lotesValidos.length === 0 ? (
                  <p className="text-sm text-gray-500 italic">Nenhum lote com saldo disponível no momento.</p>
                ) : (
              <div className="space-y-2">
                {produto.lotesValidos.map((lote, index) => (
                  <div key={lote.id} className="flex justify-between items-center bg-white p-3 rounded-lg border border-gray-200 shadow-sm">

                    <div className="flex items-center gap-4">
                      <div className={`w-2 h-8 rounded-full ${lote.status === 'ativo' ? 'bg-green-400' : 'bg-orange-400'}`} title={`Status: ${lote.status}`}></div>
                      <div>
                        <p className="text-sm font-bold text-gray-700">Lote {index + 1} <span className="text-xs font-normal text-gray-400 ml-1">({lote.status})</span></p>
                        <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5 flex-wrap">
                          <Calendar size={12} /> {new Date(lote.criado_em).toLocaleDateString('pt-BR')}
                          {lote.data_validade && (
                            <span className="ml-2 text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-semibold">
                              Validade: {lote.data_validade.split('-').reverse().join('/')}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right hidden sm:block">
                        <p className="text-xs text-gray-400">Valor Venda</p>
                        <p className="text-sm font-bold text-green-600 flex items-center gap-1">
                          <DollarSign size={12} /> {Number(produto.preco_venda).toFixed(2)}
                        </p>
                      </div>
                      
                      {/* === CONTROLE DE EDIÇÃO DE QUANTIDADE DO LOTE === */}
                      <div className="flex items-center">
                        {loteEmEdicao === lote.id ? (
                          <div className="flex items-center gap-1 bg-white p-1 rounded-md border-2 border-blue-200 shadow-sm">
                            <input 
                              type="number"
                              min="0"
                              value={novaQuantidadeLote}
                              onChange={(e) => setNovaQuantidadeLote(e.target.value)}
                              className="w-14 text-center font-bold text-gray-800 border-none focus:outline-none focus:ring-0 p-1"
                              autoFocus
                            />
                            <button onClick={() => salvarEdicaoLote(lote)} disabled={salvandoLote} className="p-1 bg-green-500 text-white rounded hover:bg-green-600 transition-colors">
                              <Check size={16} />
                            </button>
                            <button onClick={cancelarEdicaoLote} disabled={salvandoLote} className="p-1 bg-gray-200 text-gray-600 rounded hover:bg-gray-300 transition-colors">
                              <X size={16} />
                            </button>
                          </div>
                        ) : (
                          <div className="bg-gray-100 px-3 py-1.5 rounded-md flex items-center gap-3">
                            <div>
                              <p className="text-xs text-gray-400">Restam</p>
                              <p className="text-sm font-bold text-gray-800">{lote.quantidade_atual} un.</p>
                            </div>
                            <button 
                              onClick={() => iniciarEdicaoLote(lote)}
                              className="text-gray-400 hover:text-blue-600 bg-white shadow-sm p-1 rounded transition-colors"
                              title="Ajustar quantidade do lote"
                            >
                              <Edit2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                  </div>
                ))}
              </div>
            )}
              </>
            )}
          </div>

        </div>
      )}
    </div>
  )
}

// Mini-componente para gerenciar a "gaveta" das MARCAS (Recolhido por Padrão)
function MarcaItem({ marcaNome, produtos, onAtualizar, produtoDestacadoId, variacaoDestacadaId }) {
  const [expandido, setExpandido] = useState(false)
  const destacada = Boolean(produtoDestacadoId && produtos.some(p => p.id === produtoDestacadoId))
  const estaExpandida = expandido || destacada

  return (
    <div className="relative border-b border-gray-100 last:border-0 pb-4 mb-4 last:mb-0 last:pb-0">
      {/* INDICADOR DE MARCA (Clicável) */}
      <div 
        onClick={() => setExpandido(!estaExpandida)}
        className="flex items-center gap-3 mb-2 cursor-pointer hover:bg-gray-50 p-2 -ml-2 rounded-xl transition-colors select-none"
      >
        <div className="w-1.5 h-6 bg-blue-500 rounded-full"></div>
        <h3 className="text-blue-600 font-bold text-xl tracking-tight">{marcaNome}</h3>
        <div className="text-blue-500 flex items-center gap-2">
          {estaExpandida ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
        </div>

        {/* Pílula informativa mostrando a quantidade de itens na marca (só aparece se estiver fechado) */}
        {!estaExpandida && (
          <span className="text-xs font-bold text-blue-400 bg-blue-50 px-2 py-1 rounded-lg ml-2">
            {produtos.length} {produtos.length === 1 ? 'item' : 'itens'}
          </span>
        )}
      </div>

      {/* LISTA DE PRODUTOS DA MARCA (Expansível) */}
      {estaExpandida && (
        <div className="pl-0 md:pl-4 mt-4 animate-in fade-in slide-in-from-top-2 duration-200">
          {produtos.map(p => (
            <ProdutoItem 
              key={p.id} 
              produto={p} 
              onAtualizar={onAtualizar} 
              produtoDestacadoId={produtoDestacadoId}
              variacaoDestacadaId={variacaoDestacadaId}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export default function Estoque() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [carregando, setCarregando] = useState(true)
  const [dadosAgrupados, setDadosAgrupados] = useState({})

  // Estados para o Leitor de Câmera
  const [cameraAtiva, setCameraAtiva] = useState(false)
  const [produtoDestacadoId, setProdutoDestacadoId] = useState(null)
  const [variacaoDestacadaId, setVariacaoDestacadaId] = useState(null)

  // Estado para quando a câmera lê um código inexistente
  const [codigoNaoEncontrado, setCodigoNaoEncontrado] = useState(null)

  const carregarEstoque = useCallback(async () => {
    if (!profile) return
    try {
      const [resSetores, resMarcas, resProdutos] = await Promise.all([
        supabase.from('setores').select('*').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('marcas').select('*').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('produtos').select('*, estoque_lotes(*)')
          .eq('loja_id', profile.loja_id).eq('ativo', true).order('nome')
      ])

      if (resSetores.error) throw resSetores.error
      if (resMarcas.error) throw resMarcas.error
      if (resProdutos.error) throw resProdutos.error

      const todosProdutos = resProdutos.data || []
      const parentIdsSet = new Set(todosProdutos.filter((p) => p.eh_produto_pai).map((p) => p.id))
      const variacoesPorPai = new Map()

      todosProdutos.forEach((p) => {
        if (!p.eh_produto_pai && p.produto_pai_id) {
          const lotesValidos = (p.estoque_lotes || []).filter((l) => l.quantidade_atual > 0)
          lotesValidos.sort((a, b) => {
            if (a.status === 'ativo' && b.status !== 'ativo') return -1
            if (a.status !== 'ativo' && b.status === 'ativo') return 1
            return new Date(a.criado_em) - new Date(b.criado_em)
          })
          const estoqueReal = lotesValidos.reduce((acc, lote) => acc + lote.quantidade_atual, 0)
          const lista = variacoesPorPai.get(p.produto_pai_id) || []
          lista.push({ ...p, lotesValidos, estoqueReal })
          variacoesPorPai.set(p.produto_pai_id, lista)
        }
      })

      const estrutura = {}

      resSetores.data.forEach(setor => {
        const dictMarcas = {}

        const marcasDoSetor = resMarcas.data.filter(m => m.setor_id === setor.id)
        marcasDoSetor.forEach(marca => {
          const produtosDaMarca = todosProdutos.filter(
            (p) => p.marca_id === marca.id && (p.eh_produto_pai || !p.produto_pai_id || !parentIdsSet.has(p.produto_pai_id)),
          )

          const produtosValidos = produtosDaMarca.map(p => {
            if (p.eh_produto_pai) {
              const variacoes = [...(variacoesPorPai.get(p.id) || [])].sort((a, b) =>
                compareVariantLabels(a.variacao_label || a.nome, b.variacao_label || b.nome),
              )
              const estoqueReal = variacoes.reduce((acc, v) => acc + Number(v.estoqueReal || 0), 0)
              const precos = variacoes.map((v) => Number(v.preco_venda || 0)).filter((v) => v > 0)
              const precoMin = precos.length > 0 ? Math.min(...precos) : Number(p.preco_venda || 0)
              const precoMax = precos.length > 0 ? Math.max(...precos) : Number(p.preco_venda || 0)
              const zeradasVariacoes = variacoes.filter((v) => Number(v.estoqueReal || 0) === 0)
              const baixasVariacoes = variacoes.filter((v) => Number(v.estoqueReal || 0) > 0 && Number(v.estoqueReal || 0) <= 3)
              return {
                ...p,
                lotesValidos: [],
                variacoes,
                estoqueReal,
                precoMin,
                precoMax,
                zeradasVariacoes,
                baixasVariacoes,
              }
            }

            const lotesValidos = (p.estoque_lotes || []).filter(l => l.quantidade_atual > 0)

            lotesValidos.sort((a, b) => {
              if (a.status === 'ativo' && b.status !== 'ativo') return -1;
              if (a.status !== 'ativo' && b.status === 'ativo') return 1;
              return new Date(a.criado_em) - new Date(b.criado_em);
            });

            const estoqueReal = lotesValidos.reduce((acc, lote) => acc + lote.quantidade_atual, 0)

            return { ...p, lotesValidos, estoqueReal }
          })

          if (produtosValidos.length > 0) {
            dictMarcas[marca.nome] = produtosValidos
          }
        })

        if (Object.keys(dictMarcas).length > 0) {
          estrutura[setor.nome] = dictMarcas
        }
      })

      setDadosAgrupados(estrutura)

      const itensAgrupados = Object.values(estrutura).flatMap((marcasObj) => Object.values(marcasObj).flat())
      const produtosVendaveis = itensAgrupados.flatMap((p) => (p.eh_produto_pai ? (p.variacoes || []) : [p]))
      const zeradosCount = produtosVendaveis.filter((p) => Number(p.estoqueReal || 0) === 0).length
      const baixosCount = produtosVendaveis.filter((p) => Number(p.estoqueReal || 0) > 0 && Number(p.estoqueReal || 0) <= 3).length
      if (zeradosCount > 0 || baixosCount > 0) {
        const partes = []
        if (zeradosCount > 0) partes.push(`${zeradosCount} produto(s) zerado(s)`)
        if (baixosCount > 0) partes.push(`${baixosCount} com estoque baixo (até 3 un.)`)
        void dispararAlertaDiarioUnico('estoque_critico', {
          modulo: 'estoque',
          broadcastAll: zeradosCount > 0,
          categoria: zeradosCount > 0 ? 'estoque_esgotado' : 'cadastro',
          tone: 'alerta',
          subtitulo: zeradosCount > 0 ? 'Itens esgotados na loja' : 'Nível de estoque',
          titulo: zeradosCount > 0 ? 'Produtos esgotados no estoque' : 'Alerta de estoque baixo',
          mensagem: `Resumo do estoque: ${partes.join(' e ')}.`,
          url: '/estoque',
        })
      }
    } catch (error) {
      console.error("Erro ao carregar dados:", error)
    } finally {
      setCarregando(false)
    }
  }, [profile])

  useEffect(() => {
    void Promise.resolve().then(carregarEstoque)
  }, [carregarEstoque])

  // Função disparada quando o componente sniper (LeitorCamera) finaliza a leitura
  const handleCameraSucesso = (codigo) => {
    setCameraAtiva(false)

    // Busca o ID único do produto lido para evitar conflitos de "null" ou repetidos
    let idEncontrado = null
    let variacaoIdEncontrada = null
    Object.values(dadosAgrupados).forEach(marcas => {
      Object.values(marcas).forEach(produtos => {
        if (!idEncontrado) {
          const pDireto = produtos.find(p => p.codigo_barras && p.codigo_barras === codigo)
          if (pDireto) {
            idEncontrado = pDireto.id
          } else {
            for (const p of produtos) {
              const varMatch = (p.variacoes || []).find((v) => v.codigo_barras && v.codigo_barras === codigo)
              if (varMatch) {
                idEncontrado = p.id
                variacaoIdEncontrada = varMatch.id
                break
              }
            }
          }
        }
      })
    })

    if (idEncontrado) {
      setProdutoDestacadoId(idEncontrado)
      setVariacaoDestacadaId(variacaoIdEncontrada)
      // Limpa o destaque após 5 segundos para não ficar azul para sempre
      setTimeout(() => {
        setProdutoDestacadoId(null)
        setVariacaoDestacadaId(null)
      }, 5000)
    } else {
      // Abre o modal de produto não encontrado
      setCodigoNaoEncontrado(codigo)
    }
  }

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-8 animate-in fade-in duration-300">
      <header className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <button onClick={() => navigate('/admin-home')} className="text-blue-600 font-bold mb-2 flex items-center gap-1 hover:underline focus:outline-none">
            ← Voltar ao Painel
          </button>
          <h1 className="text-3xl font-bold text-gray-800" style={{ letterSpacing: '-0.02em' }}>
            Visão de Estoque
          </h1>
          <p className="text-[#86868B] mt-1 text-sm">Controle detalhado de remessas e capital.</p>
        </div>

        {/* Botão que aciona a Câmera */}
        <button 
          onClick={() => setCameraAtiva(true)}
          className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-6 py-3 rounded-xl flex items-center justify-center gap-2 shadow-md transition-transform active:scale-95"
        >
          <Camera size={20} />
          <span>Localizar Produto</span>
        </button>
      </header>

      {carregando ? (
        <div className="text-center py-20 text-gray-500 font-bold animate-pulse">Sincronizando com o banco de dados...</div>
      ) : Object.keys(dadosAgrupados).length === 0 ? (
        <div className="text-center py-20 bg-white rounded-3xl border-2 border-dashed border-gray-200">
          <Package size={36} className="mx-auto mb-3 text-gray-300" />
          <p className="text-gray-500 font-medium">Nenhum produto cadastrado no sistema.</p>
        </div>
      ) : (
        <div className="space-y-10">
          {Object.entries(dadosAgrupados).map(([setorNome, marcas]) => (
            <div key={setorNome} className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">

              <div className="bg-[#1D1D1F] p-5">
                <h2 className="text-white font-bold text-xl uppercase tracking-widest">{setorNome}</h2>
              </div>

              <div className="p-5 md:p-8 space-y-2">
                {Object.entries(marcas).map(([marcaNome, produtos]) => (
                  <MarcaItem 
                    key={marcaNome} 
                    marcaNome={marcaNome} 
                    produtos={produtos} 
                    onAtualizar={carregarEstoque} 
                    produtoDestacadoId={produtoDestacadoId}
                    variacaoDestacadaId={variacaoDestacadaId}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL DO LEITOR DE CÂMERA SNIPER */}
      {cameraAtiva && (
        <div className="fixed inset-0 z-[100] bg-black">
          <LeitorCamera 
            onSucesso={handleCameraSucesso}
            onFechar={() => setCameraAtiva(false)}
          />
        </div>
      )}

      {/* MODAL: PRODUTO NÃO ENCONTRADO */}
      {codigoNaoEncontrado && (
        <div className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl p-8 max-w-sm w-full shadow-2xl text-center animate-in zoom-in-95">
            <div className="w-16 h-16 bg-red-50 border border-red-100 rounded-2xl flex items-center justify-center mx-auto mb-5 text-red-500">
              <AlertCircle size={32} />
            </div>

            <h3 className="text-xl font-bold text-gray-800 mb-2">Produto não localizado</h3>
            <p className="text-gray-500 text-sm mb-4">
              O código <strong className="text-gray-800 font-mono text-base ml-1">{codigoNaoEncontrado}</strong> não foi encontrado.
            </p>
            <p className="text-gray-600 font-medium mb-8">Deseja registrar este produto em sua loja agora?</p>

            <div className="flex flex-col gap-3">
              <button 
                onClick={() => navigate('/cadastro-produto')}
                className="w-full py-4 bg-blue-600 text-white font-bold rounded-xl shadow-lg shadow-blue-500/30 hover:bg-blue-700 transition-colors active:scale-95"
              >
                Sim, Cadastrar Produto
              </button>
              <button 
                onClick={() => setCodigoNaoEncontrado(null)}
                className="w-full py-4 bg-gray-100 text-gray-600 font-bold rounded-xl hover:bg-gray-200 transition-colors active:scale-95"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}