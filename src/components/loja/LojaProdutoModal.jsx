import { useMemo, useState } from 'react'
import { Film, Minus, Package, Plus, ShoppingBag, Sparkles, X } from 'lucide-react'

function formatBRL(v) {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export default function LojaProdutoModal({
  produto,
  qtdNoCarrinho = 0,
  qtdMap = null,
  onFechar,
  onAdicionar,
}) {
  const isGrade = Boolean(produto?.eh_grade && Array.isArray(produto?.variacoes) && produto.variacoes.length > 0)
  const [variacaoSelecionadaId, setVariacaoSelecionadaId] = useState(
    () => (isGrade ? (produto.variacoes[0]?.id || null) : null),
  )

  const itemAtivo = useMemo(() => {
    if (!produto) return null
    if (!isGrade) return produto
    return produto.variacoes.find((v) => v.id === variacaoSelecionadaId) || produto.variacoes[0]
  }, [isGrade, produto, variacaoSelecionadaId])

  const galeria = useMemo(() => {
    if (!produto) return []
    if (Array.isArray(itemAtivo?.galeria) && itemAtivo.galeria.length > 0) return itemAtivo.galeria
    if (Array.isArray(produto.galeria) && produto.galeria.length > 0) return produto.galeria
    if (produto.imagem_url) return [{ id: 'main', tipo: 'imagem', url: produto.imagem_url }]
    return []
  }, [itemAtivo, produto])

  const [midiaIdx, setMidiaIdx] = useState(0)
  const [quantidade, setQuantidade] = useState(1)

  if (!produto || !itemAtivo) return null

  const qtdAtivaNoCarrinho = isGrade
    ? Number(qtdMap?.get(itemAtivo.id) || 0)
    : Number(qtdNoCarrinho || 0)
  const maxAdicionavel = Math.max(0, Number(itemAtivo.estoque || 0) - qtdAtivaNoCarrinho)
  const qtdValida = Math.min(Math.max(1, quantidade), Math.max(1, maxAdicionavel))
  const midiaAtual = galeria[midiaIdx] || galeria[0] || null
  const precoFinal = itemAtivo.preco_vip && itemAtivo.preco_vip < itemAtivo.preco_venda
    ? itemAtivo.preco_vip
    : itemAtivo.preco_venda

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onFechar()
      }}
      className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="bg-white rounded-t-3xl sm:rounded-3xl border border-black/[0.1] shadow-2xl w-full max-w-3xl max-h-[92dvh] flex flex-col sm:flex-row overflow-hidden">
        {/* Coluna de Mídias (Fotos + Vídeos) */}
        <div className="sm:w-1/2 bg-[#F5F5F7] p-4 flex flex-col gap-3 shrink-0">
          <div className="relative aspect-square w-full rounded-2xl bg-white border border-black/[0.06] overflow-hidden flex items-center justify-center">
            {midiaAtual ? (
              midiaAtual.tipo === 'video' ? (
                <video
                  src={midiaAtual.url}
                  controls
                  playsInline
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <img
                  src={midiaAtual.url}
                  alt={produto.nome}
                  className="w-full h-full object-cover"
                />
              )
            ) : (
              <Package size={44} className="text-[#86868B]" />
            )}

            {produto.selo_vip && (
              <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-[#FFD60A] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#17140A] shadow-xs">
                <Sparkles size={10} /> {produto.selo_vip}
              </span>
            )}
          </div>

          {galeria.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {galeria.map((m, idx) => (
                <button
                  key={m.id || idx}
                  type="button"
                  onClick={() => setMidiaIdx(idx)}
                  className={`relative w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer ${
                    idx === midiaIdx ? 'border-[#1D1D1F]' : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                >
                  {m.tipo === 'video' ? (
                    <div className="w-full h-full bg-black text-white flex items-center justify-center">
                      <Film size={18} />
                    </div>
                  ) : (
                    <img src={m.url} alt="" className="w-full h-full object-cover" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Coluna de Detalhes */}
        <div className="sm:w-1/2 flex flex-col justify-between p-5 sm:p-6 overflow-y-auto">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                  {produto.setor_nome}{produto.marca_nome ? ` • ${produto.marca_nome}` : ''}
                </p>
                <h2 className="text-xl font-bold text-[#1D1D1F] leading-snug mt-1">
                  {produto.nome}
                </h2>
              </div>
              <button
                type="button"
                onClick={onFechar}
                className="p-2 rounded-full bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F] shrink-0 cursor-pointer"
                aria-label="Fechar detalhes"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-bold text-[#1D1D1F]">
                {formatBRL(precoFinal)}
              </span>
              {itemAtivo.preco_vip && itemAtivo.preco_vip < itemAtivo.preco_venda && (
                <span className="text-sm text-[#86868B] line-through">
                  {formatBRL(itemAtivo.preco_venda)}
                </span>
              )}
            </div>

            {isGrade && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                  Escolha a variação
                </p>
                <div className="flex flex-wrap gap-2">
                  {produto.variacoes.map((v) => {
                    const ativa = v.id === itemAtivo.id
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setVariacaoSelecionadaId(v.id)
                          setQuantidade(1)
                        }}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                          ativa
                            ? 'bg-[#1D1D1F] text-[#FFD60A] border-[#1D1D1F] shadow-2xs'
                            : 'bg-[#F5F5F7] text-[#1D1D1F] border-black/[0.08] hover:border-black/25'
                        }`}
                      >
                        {v.variacao_label || v.nome}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] px-3 py-1 text-xs font-semibold text-[#1D1D1F]">
              <span>Estoque disponível agora: {itemAtivo.estoque} unidade(s)</span>
            </div>

            {produto.descricao_site && (
              <p className="text-xs sm:text-sm text-[#6E6E73] leading-relaxed whitespace-pre-line">
                {produto.descricao_site}
              </p>
            )}
          </div>

          <div className="pt-6 mt-6 border-t border-black/[0.08] space-y-3">
            {maxAdicionavel <= 0 ? (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs font-semibold text-amber-900 text-center">
                Você já adicionou todo o estoque disponível deste item na sua sacola.
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <div className="inline-flex items-center rounded-2xl border border-black/[0.1] bg-[#F5F5F7] p-1">
                  <button
                    type="button"
                    onClick={() => setQuantidade((q) => Math.max(1, q - 1))}
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-[#1D1D1F] hover:bg-white cursor-pointer"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="w-9 text-center text-sm font-bold text-[#1D1D1F]">
                    {qtdValida}
                  </span>
                  <button
                    type="button"
                    disabled={qtdValida >= maxAdicionavel}
                    onClick={() => setQuantidade((q) => Math.min(maxAdicionavel, q + 1))}
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-[#1D1D1F] hover:bg-white disabled:opacity-40 cursor-pointer"
                  >
                    <Plus size={14} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onAdicionar(itemAtivo, qtdValida)
                    onFechar()
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black py-3.5 px-5 text-xs sm:text-sm font-bold text-[#FFD60A] transition-colors cursor-pointer"
                >
                  <ShoppingBag size={16} />
                  <span>Adicionar • {formatBRL(precoFinal * qtdValida)}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
