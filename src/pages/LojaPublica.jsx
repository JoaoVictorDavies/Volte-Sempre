import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  Clock,
  Loader2,
  MapPin,
  MessageCircle,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
} from 'lucide-react'
import BrandWordmark from '../components/BrandWordmark'
import LojaProdutoModal from '../components/loja/LojaProdutoModal'
import LojaCheckoutDrawer from '../components/loja/LojaCheckoutDrawer'

function formatBRL(v) {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export default function LojaPublica() {
  const { slug } = useParams()
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [dadosLoja, setDadosLoja] = useState(null)

  const [busca, setBusca] = useState('')
  const [setorFiltro, setSetorFiltro] = useState('todos')
  const [produtoModal, setProdutoModal] = useState(null)
  const [sacolaAberta, setSacolaAberta] = useState(false)
  const [carrinho, setCarrinho] = useState([])

  const carregarVitrine = useCallback(async ({ quiet = false } = {}) => {
    if (!slug) return
    if (!quiet) setCarregando(true)
    setErro('')
    try {
      const response = await fetch(`/api/site-publico?slug=${encodeURIComponent(slug)}`)
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Vitrine indisponível no momento.')
      setDadosLoja(data)
    } catch (error) {
      setErro(error?.message || 'Não foi possível carregar esta loja.')
    } finally {
      if (!quiet) setCarregando(false)
    }
  }, [slug])

  useEffect(() => {
    void Promise.resolve().then(() => carregarVitrine())
  }, [carregarVitrine])

  const produtos = useMemo(() => dadosLoja?.produtos || [], [dadosLoja?.produtos])
  const setores = useMemo(() => dadosLoja?.setores || [], [dadosLoja?.setores])
  const promocoes = useMemo(() => dadosLoja?.promocoes || [], [dadosLoja?.promocoes])
  const areasEntrega = useMemo(() => dadosLoja?.areas_entrega || [], [dadosLoja?.areas_entrega])
  const site = dadosLoja?.site || null

  const produtosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return produtos.filter((p) => {
      if (setorFiltro !== 'todos' && p.setor_id !== setorFiltro) return false
      if (!q) return true
      return (
        String(p.nome || '').toLowerCase().includes(q)
        || String(p.marca_nome || '').toLowerCase().includes(q)
        || String(p.setor_nome || '').toLowerCase().includes(q)
      )
    })
  }, [busca, produtos, setorFiltro])

  const productsByIdMap = useMemo(() => {
    const map = new Map()
    for (const p of produtos) {
      map.set(p.id, p)
      if (Array.isArray(p.variacoes)) {
        for (const v of p.variacoes) map.set(v.id, v)
      }
    }
    return map
  }, [produtos])

  const qtdMap = useMemo(
    () => new Map(carrinho.map((c) => [c.produto_id, c.quantidade])),
    [carrinho],
  )

  const adicionarAoCarrinho = (produto, qtd = 1) => {
    if (!produto || produto.eh_grade || Number(produto.estoque || 0) <= 0) return
    setCarrinho((prev) => {
      const existing = prev.find((i) => i.produto_id === produto.id)
      const maxEstoque = Number(produto.estoque || 0)
      if (existing) {
        const nextQty = Math.min(maxEstoque, existing.quantidade + qtd)
        return prev.map((i) => (i.produto_id === produto.id ? { ...i, quantidade: nextQty } : i))
      }
      return [
        ...prev,
        {
          produto_id: produto.id,
          nome: produto.nome,
          preco_venda: produto.preco_venda,
          preco_vip: produto.preco_vip,
          estoque: maxEstoque,
          quantidade: Math.min(maxEstoque, qtd),
        },
      ]
    })
  }

  const alterarQuantidadeCarrinho = (produtoId, novaQtd) => {
    if (novaQtd <= 0) {
      setCarrinho((prev) => prev.filter((i) => i.produto_id !== produtoId))
      return
    }
    const prod = productsByIdMap.get(produtoId)
    const max = Number(prod?.estoque || 0)
    setCarrinho((prev) =>
      prev.map((i) =>
        i.produto_id === produtoId ? { ...i, quantidade: Math.min(max, novaQtd) } : i,
      ),
    )
  }

  const totalItensSacola = useMemo(
    () => carrinho.reduce((sum, i) => sum + Number(i.quantidade || 0), 0),
    [carrinho],
  )

  const subtotalSacola = useMemo(
    () => carrinho.reduce((sum, i) => {
      const prod = productsByIdMap.get(i.produto_id) || i
      const unit = prod.preco_vip && prod.preco_vip < prod.preco_venda ? prod.preco_vip : prod.preco_venda
      return sum + Number(unit || 0) * Number(i.quantidade || 0)
    }, 0),
    [carrinho, productsByIdMap],
  )

  if (carregando) {
    return (
      <main className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <Loader2 size={28} className="animate-spin mx-auto text-[#1D1D1F]" />
          <p className="text-xs font-medium text-[#6E6E73]">Carregando vitrine exclusiva...</p>
        </div>
      </main>
    )
  }

  if (erro || !site) {
    return (
      <main className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-6">
        <section className="max-w-md w-full rounded-3xl bg-white border border-black/[0.06] p-8 text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center mx-auto">
            <Store size={22} />
          </div>
          <h1 className="text-xl font-bold text-[#1D1D1F]">Vitrine indisponível</h1>
          <p className="text-sm text-[#6E6E73] leading-relaxed">
            {erro || 'Esta loja está temporariamente pausada ou o endereço informado não existe.'}
          </p>
        </section>
      </main>
    )
  }

  const whatsappUrl = site.whatsapp
    ? `https://wa.me/55${String(site.whatsapp).replace(/\D/g, '')}`
    : null

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] flex flex-col">
      {/* Cabeçalho / Hero Exclusivo da Loja */}
      <header className="bg-white border-b border-black/[0.06]">
        {site.banner_url ? (
          <div className="h-36 sm:h-52 w-full bg-[#1D1D1F] overflow-hidden relative">
            <img src={site.banner_url} alt={site.nome_exibicao} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
          </div>
        ) : (
          <div className="h-2 w-full bg-[#FFD60A]" />
        )}

        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-2xl border border-black/[0.08] bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
              {site.logo_url ? (
                <img src={site.logo_url} alt={site.nome_exibicao} className="w-full h-full object-cover" />
              ) : (
                <Store size={24} />
              )}
            </div>

            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold text-[#1D1D1F] tracking-tight">
                {site.nome_exibicao}
              </h1>
              {site.bio && (
                <p className="text-xs sm:text-sm text-[#6E6E73] mt-0.5 line-clamp-2 max-w-xl">
                  {site.bio}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] font-semibold text-[#1D1D1F]">
                {site.retirada_valida && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F7] px-2.5 py-0.5">
                    <MapPin size={11} /> Retirada no local
                  </span>
                )}
                {areasEntrega.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFFDF2] border border-[#F4D03F] px-2.5 py-0.5 text-[#7A5D00]">
                    <Truck size={11} /> Entrega em {areasEntrega.map((a) => a.cidade).slice(0, 3).join(', ')}
                    {areasEntrega.length > 3 ? ` +${areasEntrega.length - 3}` : ''}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-2xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200 px-3.5 py-2.5 text-xs font-bold text-[#1D1D1F]"
              >
                <MessageCircle size={14} /> WhatsApp
              </a>
            )}
            <button
              type="button"
              onClick={() => setSacolaAberta(true)}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-4 py-2.5 text-xs font-bold text-[#FFD60A] cursor-pointer"
            >
              <ShoppingBag size={15} />
              <span>Sacola ({totalItensSacola})</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 pb-24">
        {/* Aviso elegante quando pagamentos Asaas ou logística ainda estão em liberação */}
        {!site.compras_liberadas && (
          <section className="rounded-3xl border border-[#F4D03F] bg-[#FFFDF2] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-2xl bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center shrink-0 mt-0.5">
                <Clock size={16} />
              </div>
              <div>
                <p className="text-xs font-bold text-[#1D1D1F]">
                  Vitrine em ativação para pagamentos online
                </p>
                <p className="text-xs text-[#6E6E73] mt-0.5 leading-relaxed">
                  {site.motivo_bloqueio_compras
                    || 'Esta loja está concluindo a ativação dos pagamentos online e será liberada para compras em breve.'}
                </p>
              </div>
            </div>
            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1D1D1F] hover:bg-black px-4 py-2 text-xs font-bold text-[#FFD60A] shrink-0"
              >
                <MessageCircle size={13} /> Falar no WhatsApp
              </a>
            )}
          </section>
        )}

        {/* Faixa de Promoções VIPs Ativas */}
        {promocoes.length > 0 && (
          <section className="flex gap-3 overflow-x-auto pb-1 no-scrollbar">
            {promocoes.map((promo) => (
              <div
                key={promo.id}
                className="shrink-0 min-w-[240px] max-w-xs rounded-2xl border border-[#F4D03F] bg-[#FFFDF2] px-4 py-3 space-y-1 shadow-2xs"
              >
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FFD60A] px-2 py-0.5 text-[10px] font-extrabold text-[#17140A]">
                  <Sparkles size={10} /> {promo.selo_vip || 'VIP'}
                </span>
                <p className="text-xs font-bold text-[#1D1D1F]">{promo.nome}</p>
                {promo.descricao && (
                  <p className="text-[11px] text-[#6E6E73] line-clamp-2">{promo.descricao}</p>
                )}
              </div>
            ))}
          </section>
        )}

        {/* Busca e Setores */}
        <section className="space-y-3">
          <div className="relative">
            <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#86868B]" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={`Buscar produtos exclusivos em ${site.nome_exibicao}...`}
              className="w-full rounded-2xl border border-black/[0.08] bg-white py-3 pl-11 pr-4 text-sm text-[#1D1D1F] shadow-2xs outline-none focus:border-[#1D1D1F]"
            />
          </div>

          {setores.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setSetorFiltro('todos')}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                  setorFiltro === 'todos'
                    ? 'bg-[#1D1D1F] text-[#FFD60A]'
                    : 'bg-white border border-black/[0.06] text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                Todos
              </button>
              {setores.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSetorFiltro(s.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                    setorFiltro === s.id
                      ? 'bg-[#1D1D1F] text-[#FFD60A]'
                      : 'bg-white border border-black/[0.06] text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {s.nome}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Grade de Produtos Exclusivos da Loja */}
        {produtosFiltrados.length === 0 ? (
          <div className="rounded-3xl bg-white border border-black/[0.06] p-12 text-center space-y-2">
            <Package size={30} className="mx-auto text-[#86868B]" />
            <p className="text-sm font-bold text-[#1D1D1F]">Nenhum produto encontrado neste filtro</p>
            <p className="text-xs text-[#6E6E73]">Tente buscar outro termo ou limpar os filtros acima.</p>
          </div>
        ) : (
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {produtosFiltrados.map((prod) => {
              const isGrade = Boolean(prod.eh_grade && Array.isArray(prod.variacoes) && prod.variacoes.length > 0)
              const temDescontoVip = prod.preco_vip && prod.preco_vip < prod.preco_venda
              const precoExibido = temDescontoVip ? prod.preco_vip : prod.preco_venda
              const qtdNaSacola = isGrade
                ? prod.variacoes.reduce((sum, v) => sum + (qtdMap.get(v.id) || 0), 0)
                : (qtdMap.get(prod.id) || 0)
              const limiteAtingido = qtdNaSacola >= prod.estoque

              return (
                <article
                  key={prod.id}
                  className="bg-white rounded-3xl border border-black/[0.06] shadow-2xs overflow-hidden flex flex-col justify-between transition-all hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => setProdutoModal(prod)}
                    className="text-left cursor-pointer group"
                  >
                    <div className="relative aspect-square bg-[#F5F5F7] overflow-hidden flex items-center justify-center">
                      {prod.imagem_url ? (
                        <img
                          src={prod.imagem_url}
                          alt={prod.nome}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <Package size={32} className="text-[#86868B]" />
                      )}

                      {prod.selo_vip && (
                        <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-[#FFD60A] px-2 py-0.5 text-[10px] font-extrabold text-[#17140A] shadow-xs">
                          <Sparkles size={9} /> {prod.selo_vip}
                        </span>
                      )}

                      {isGrade && (
                        <span className="absolute top-2.5 right-2.5 rounded-full bg-[#1D1D1F] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                          {prod.variacoes.length} opções
                        </span>
                      )}

                      {prod.estoque <= 3 && (
                        <span className="absolute bottom-2 right-2 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white">
                          Últimas {prod.estoque} un.
                        </span>
                      )}
                    </div>

                    <div className="p-3.5 pb-2 space-y-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#86868B] truncate">
                        {prod.marca_nome || prod.setor_nome}
                      </p>
                      <h2 className="text-xs sm:text-sm font-bold text-[#1D1D1F] leading-snug line-clamp-2 min-h-[2.4em]">
                        {prod.nome}
                      </h2>
                    </div>
                  </button>

                  <div className="px-3.5 pb-3.5 pt-1 flex items-center justify-between gap-2">
                    <div>
                      {temDescontoVip && (
                        <p className="text-[10px] text-[#86868B] line-through leading-none">
                          {formatBRL(prod.preco_venda)}
                        </p>
                      )}
                      <p className="text-sm sm:text-base font-bold text-[#1D1D1F]">
                        {isGrade && prod.preco_max > prod.preco_venda
                          ? `A partir de ${formatBRL(precoExibido)}`
                          : formatBRL(precoExibido)}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={!isGrade && limiteAtingido}
                      onClick={() => (isGrade ? setProdutoModal(prod) : adicionarAoCarrinho(prod, 1))}
                      aria-label={isGrade ? `Escolher variação de ${prod.nome}` : `Adicionar ${prod.nome} à sacola`}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#1D1D1F] hover:bg-black px-3 py-2 text-xs font-bold text-[#FFD60A] disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      {isGrade ? (
                        <span>{qtdNaSacola > 0 ? `Opções (${qtdNaSacola})` : 'Escolher'}</span>
                      ) : (
                        <>
                          <Plus size={13} />
                          <span>{qtdNaSacola > 0 ? `${qtdNaSacola}` : 'Sacola'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </article>
              )
            })}
          </section>
        )}
      </main>

      {/* Barra Flutuante Mobile da Sacola */}
      {totalItensSacola > 0 && !sacolaAberta && (
        <div className="fixed bottom-4 left-4 right-4 z-40 max-w-md mx-auto">
          <button
            type="button"
            onClick={() => setSacolaAberta(true)}
            className="w-full rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-3.5 text-white shadow-2xl flex items-center justify-between cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-xs font-bold">
              <span className="rounded-lg bg-[#FFD60A] px-2 py-0.5 text-[#17140A]">
                {totalItensSacola}
              </span>
              <span>Ver sacola e finalizar</span>
            </div>
            <span className="text-sm font-bold text-[#FFD60A]">{formatBRL(subtotalSacola)}</span>
          </button>
        </div>
      )}

      {/* Assinatura discreta Volte!Sempre */}
      <footer className="border-t border-black/[0.06] bg-white py-5 px-4 text-center text-[11px] text-[#86868B]">
        Loja oficial operada com <BrandWordmark variant="light" /> • 2024
      </footer>

      <LojaProdutoModal
        key={produtoModal?.id || 'closed'}
        produto={produtoModal}
        qtdNoCarrinho={produtoModal ? qtdMap.get(produtoModal.id) || 0 : 0}
        qtdMap={qtdMap}
        onFechar={() => setProdutoModal(null)}
        onAdicionar={(p, q) => adicionarAoCarrinho(p, q)}
      />

      <LojaCheckoutDrawer
        aberto={sacolaAberta}
        onFechar={() => setSacolaAberta(false)}
        site={site}
        produtos={produtos}
        promocoes={promocoes}
        areasEntrega={areasEntrega}
        carrinho={carrinho}
        onAlterarQtd={alterarQuantidadeCarrinho}
        onRemoverItem={(id) => setCarrinho((prev) => prev.filter((i) => i.produto_id !== id))}
        onLimparCarrinho={() => setCarrinho([])}
        onRefreshVitrine={() => void carregarVitrine({ quiet: true })}
      />
    </div>
  )
}
