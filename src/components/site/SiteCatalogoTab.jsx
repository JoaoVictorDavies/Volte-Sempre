import { useMemo, useState } from 'react'
import imageCompression from 'browser-image-compression'
import {
  Check,
  Film,
  ImagePlus,
  Loader2,
  Package,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '../../services/supabase'
import { authorizedFetch } from '../../services/apiAuth'
import { getSiteProductEligibility } from '../../../lib/sitePromocoesEngine'

function formatBRL(v) {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export default function SiteCatalogoTab({
  lojaId,
  margemSeguranca = 0,
  produtos = [],
  configs = [],
  midias = [],
  setores = [],
  marcas = [],
  onRecarregar,
  onMargemAtualizada,
}) {
  const [busca, setBusca] = useState('')
  const [filtroVisibilidade, setFiltroVisibilidade] = useState('todos')
  const [salvandoId, setSalvandoId] = useState('')
  const [margemDraft, setMargemDraft] = useState(() => String(margemSeguranca ?? 0))
  const [salvandoMargem, setSalvandoMargem] = useState(false)
  const [sucessoMargem, setSucessoMargem] = useState('')
  const [produtoEditor, setProdutoEditor] = useState(null)
  const [descricaoSiteDraft, setDescricaoSiteDraft] = useState('')
  const [subindoMidia, setSubindoMidia] = useState(false)
  const [erro, setErro] = useState('')

  const handleSalvarMargem = async (e) => {
    e.preventDefault()
    if (salvandoMargem) return
    setErro('')
    setSucessoMargem('')
    setSalvandoMargem(true)
    try {
      const valorInt = Math.max(0, Number.parseInt(String(margemDraft || '0'), 10) || 0)
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'atualizar_margem_estoque',
          margem_seguranca_estoque: valorInt,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Erro ao salvar margem de segurança.')
      setMargemDraft(String(valorInt))
      setSucessoMargem(`Margem atualizada: ${valorInt} unidade(s) reservadas para o balcão.`)
      onMargemAtualizada?.(valorInt)
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Não foi possível salvar a margem de estoque.')
    } finally {
      setSalvandoMargem(false)
    }
  }

  const configMap = useMemo(() => new Map(configs.map((c) => [c.produto_id, c])), [configs])
  const marcaMap = useMemo(() => new Map(marcas.map((m) => [m.id, m])), [marcas])
  const setorMap = useMemo(() => new Map(setores.map((s) => [s.id, s])), [setores])

  const midiasPorProduto = useMemo(() => {
    const map = new Map()
    for (const m of midias) {
      if (!map.has(m.produto_id)) map.set(m.produto_id, [])
      map.get(m.produto_id).push(m)
    }
    return map
  }, [midias])

  const produtosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return produtos.filter((p) => {
      const cfg = configMap.get(p.id)
      const publicadoSite = cfg ? cfg.publicado_site !== false : true
      if (filtroVisibilidade === 'publicados' && !publicadoSite) return false
      if (filtroVisibilidade === 'ocultos' && publicadoSite) return false
      if (filtroVisibilidade === 'esgotados' && Number(p.estoque || 0) > 0) return false
      if (!q) return true
      const marca = p.marca_id ? marcaMap.get(p.marca_id) : null
      const setor = marca?.setor_id ? setorMap.get(marca.setor_id) : null
      return (
        String(p.nome || '').toLowerCase().includes(q)
        || String(marca?.nome || '').toLowerCase().includes(q)
        || String(setor?.nome || '').toLowerCase().includes(q)
      )
    })
  }, [busca, configMap, filtroVisibilidade, marcaMap, produtos, setorMap])

  const salvarConfigProduto = async (produtoId, patch) => {
    const atual = configMap.get(produtoId) || {}
    setSalvandoId(produtoId)
    setErro('')
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'salvar_produto_site',
          produto_id: produtoId,
          publicado_site: patch.publicado_site ?? (atual.publicado_site !== false),
          destaque_vip: patch.destaque_vip ?? Boolean(atual.destaque_vip),
          descricao_site: patch.descricao_site ?? atual.descricao_site ?? '',
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Erro ao atualizar produto no site.')
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao salvar configuração do item.')
    } finally {
      setSalvandoId('')
    }
  }

  const handleUploadMidiaExtra = async (produtoId, files) => {
    const list = Array.from(files || [])
    if (list.length === 0 || !lojaId) return
    setSubindoMidia(true)
    setErro('')
    try {
      for (const file of list) {
        const isVideo = file.type.startsWith('video/')
        if (!isVideo && !file.type.startsWith('image/')) {
          throw new Error(`O arquivo "${file.name}" não é imagem ou vídeo válido.`)
        }
        if (isVideo && file.size > 35 * 1024 * 1024) {
          throw new Error(`O vídeo "${file.name}" ultrapassa 35 MB.`)
        }

        const arquivoFinal = isVideo
          ? file
          : await imageCompression(file, {
              maxSizeMB: 0.8,
              maxWidthOrHeight: 1400,
              useWebWorker: true,
              fileType: 'image/jpeg',
            })

        const ext = isVideo ? (file.name.split('.').pop() || 'mp4').toLowerCase() : 'jpg'
        const storagePath = `site-lojas/${lojaId}/produtos/${produtoId}/${crypto.randomUUID()}.${ext}`

        const { error: upErr } = await supabase.storage
          .from('produtos')
          .upload(storagePath, arquivoFinal, {
            upsert: false,
            contentType: arquivoFinal.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
          })
        if (upErr) throw upErr

        const { data: pubData } = supabase.storage.from('produtos').getPublicUrl(storagePath)
        const url = pubData?.publicUrl
        if (!url) throw new Error('Falha ao obter URL pública da mídia.')

        const resApi = await authorizedFetch('/api/site-gerenciar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'adicionar_midia_produto',
            produto_id: produtoId,
            tipo: isVideo ? 'video' : 'imagem',
            url,
            storage_path: storagePath,
            ordem: (midiasPorProduto.get(produtoId) || []).length,
          }),
        })
        const dataApi = await resApi.json().catch(() => ({}))
        if (!resApi.ok) throw new Error(dataApi?.error || 'Falha ao salvar mídia no catálogo do site.')
      }
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Não foi possível enviar os arquivos agora.')
    } finally {
      setSubindoMidia(false)
    }
  }

  const handleRemoverMidia = async (midiaId) => {
    setErro('')
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remover_midia_produto', midia_id: midiaId }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Erro ao remover mídia.')
      await onRecarregar?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao remover mídia.')
    }
  }

  const editorMidias = produtoEditor ? midiasPorProduto.get(produtoEditor.id) || [] : []

  return (
    <div className="space-y-5">
      {/* Barra de sincronização + filtros */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-5 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#1D1D1F]">Catálogo & Mídias Exclusivas</h2>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              Itens sem preço, cadastros de teste/rascunho ou abaixo da margem do balcão são filtrados automaticamente da vitrine pública.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFFDF2] border border-[#F4D03F] px-3 py-1 text-[11px] font-bold text-[#7A5D00] shrink-0">
            Sincronizado com PDV ({produtos.length} ativos)
          </span>
        </div>

        {/* Margem de segurança de estoque para o balcão */}
        <form
          onSubmit={handleSalvarMargem}
          className="rounded-2xl border border-black/[0.06] bg-[#FAFAFA] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#1D1D1F]">
              Margem de segurança do balcão (unidades reservadas)
            </p>
            <p className="text-[11px] text-[#6E6E73] mt-0.5">
              Define quantas unidades de cada produto ficam protegidas exclusivamente para venda física no balcão (ex.: 1 mantém a última unidade fora do site).
            </p>
            {sucessoMargem && (
              <p className="text-[11px] font-bold text-emerald-700 mt-1">{sucessoMargem}</p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="number"
              min="0"
              max="10000"
              value={margemDraft}
              onChange={(e) => setMargemDraft(e.target.value)}
              aria-label="Margem de segurança em unidades"
              className="w-20 rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs font-bold text-center text-[#1D1D1F] outline-none focus:border-[#1D1D1F]"
            />
            <button
              type="submit"
              disabled={salvandoMargem}
              className="rounded-xl bg-[#1D1D1F] hover:bg-black px-3.5 py-2 text-xs font-bold text-[#FFD60A] cursor-pointer disabled:opacity-50"
            >
              {salvandoMargem ? 'Salvando...' : 'Aplicar margem'}
            </button>
          </div>
        </form>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#86868B]" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar produto, marca ou setor..."
              className="w-full rounded-xl border border-black/[0.08] bg-[#F5F5F7] py-2.5 pl-9 pr-3 text-xs sm:text-sm text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
            />
          </div>

          <div className="inline-flex rounded-xl bg-[#F5F5F7] p-1 gap-0.5 border border-black/[0.06]">
            {[
              { id: 'todos', label: 'Todos' },
              { id: 'publicados', label: 'No site' },
              { id: 'ocultos', label: 'Ocultos' },
              { id: 'esgotados', label: 'Sem saldo' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFiltroVisibilidade(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  filtroVisibilidade === f.id
                    ? 'bg-white text-[#1D1D1F] shadow-2xs'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {erro && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {erro}
        </div>
      )}

      {/* Lista de Produtos */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {produtosFiltrados.map((prod) => {
          const cfg = configMap.get(prod.id)
          const publicadoSite = cfg ? cfg.publicado_site !== false : true
          const destaqueVip = Boolean(cfg?.destaque_vip)
          const extras = midiasPorProduto.get(prod.id) || []
          const marca = prod.marca_id ? marcaMap.get(prod.marca_id) : null
          const busy = salvandoId === prod.id
          const eligibility = getSiteProductEligibility({ ...prod, ativo: true }, margemSeguranca)
          const semEstoque = Number(prod.estoque || 0) <= 0

          return (
            <div
              key={prod.id}
              className="bg-white rounded-3xl border border-black/[0.06] p-4 sm:p-5 shadow-2xs flex flex-col justify-between gap-4"
            >
              <div className="flex gap-3.5 items-start">
                <div className="w-16 h-16 rounded-2xl bg-[#F5F5F7] border border-black/[0.06] overflow-hidden shrink-0 flex items-center justify-center">
                  {prod.imagem_url ? (
                    <img src={prod.imagem_url} alt={prod.nome} className="w-full h-full object-cover" />
                  ) : (
                    <Package size={20} className="text-[#86868B]" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#1D1D1F] leading-snug line-clamp-2">
                      {prod.nome}
                    </h3>
                    {destaqueVip && (
                      <span className="rounded-full bg-[#FFD60A] px-2 py-0.5 text-[10px] font-extrabold text-[#17140A] shrink-0">
                        VIP
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#6E6E73] mt-0.5">
                    {marca?.nome || 'Sem marca'} • {formatBRL(prod.preco_venda)}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        semEstoque
                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                          : !eligibility.eligible
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      {eligibility.eligible
                        ? `${eligibility.estoqueDisponivelSite} un. no site (${prod.estoque} total)`
                        : `Oculto: ${eligibility.motivoLabel}`}
                    </span>
                    {extras.length > 0 && (
                      <span className="rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[10px] font-semibold text-[#1D1D1F]">
                        +{extras.length} mídia(s) do site
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-black/[0.05]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void salvarConfigProduto(prod.id, { publicado_site: !publicadoSite })}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      publicadoSite
                        ? 'bg-[#1D1D1F] text-white'
                        : 'bg-[#F5F5F7] text-[#6E6E73] border border-black/[0.08]'
                    }`}
                  >
                    {publicadoSite ? 'Visível no site' : 'Oculto no site'}
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void salvarConfigProduto(prod.id, { destaque_vip: !destaqueVip })}
                    className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      destaqueVip
                        ? 'bg-[#FFD60A] text-[#17140A]'
                        : 'bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    <Sparkles size={12} /> VIP
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setProdutoEditor(prod)
                    setDescricaoSiteDraft(cfg?.descricao_site || '')
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] cursor-pointer"
                >
                  <ImagePlus size={13} /> Fotos, vídeos e descrição
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Modal de Fotos Extras, Vídeos e Descrição Exclusiva para o Site */}
      {produtoEditor && (
        <div className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-black/[0.1] shadow-2xl w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden">
            <header className="px-6 py-4 border-b border-black/[0.08] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#1D1D1F] truncate">
                  {produtoEditor.nome}
                </h3>
                <p className="text-xs text-[#6E6E73]">
                  Mídias e descrição exclusivas para a vitrine online
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProdutoEditor(null)}
                className="p-2 rounded-xl text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7]"
              >
                <X size={18} />
              </button>
            </header>

            <div className="p-6 overflow-y-auto space-y-5">
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1.5">
                  Descrição detalhada no site (opcional)
                </label>
                <textarea
                  rows={3}
                  value={descricaoSiteDraft}
                  onChange={(e) => setDescricaoSiteDraft(e.target.value)}
                  placeholder="Notas olfativas, medidas, modo de uso, garantia ou benefícios..."
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3.5 py-2.5 text-xs sm:text-sm text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
                />
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    disabled={salvandoId === produtoEditor.id}
                    onClick={() => void salvarConfigProduto(produtoEditor.id, { descricao_site: descricaoSiteDraft })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D1D1F] px-3.5 py-2 text-xs font-bold text-[#FFD60A] hover:bg-black cursor-pointer"
                  >
                    <Check size={13} /> Salvar descrição
                  </button>
                </div>
              </div>

              <div className="border-t border-black/[0.08] pt-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#1D1D1F]">Galeria do site (Fotos e Vídeos)</h4>
                    <p className="text-[11px] text-[#6E6E73]">
                      Somam-se à foto principal já cadastrada no estoque do PDV.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFD60A] hover:bg-[#F5CA00] px-3.5 py-2 text-xs font-bold text-[#17140A] cursor-pointer">
                    {subindoMidia ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                    <span>{subindoMidia ? 'Enviando...' : 'Adicionar fotos/vídeos'}</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,video/mp4,video/webm,video/quicktime"
                      disabled={subindoMidia}
                      className="hidden"
                      onChange={(e) => {
                        const fl = e.target.files
                        if (fl?.length) void handleUploadMidiaExtra(produtoEditor.id, fl)
                        e.target.value = ''
                      }}
                    />
                  </label>
                </div>

                {editorMidias.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-black/[0.12] bg-[#F5F5F7] p-6 text-center text-xs text-[#6E6E73]">
                    Nenhuma foto ou vídeo extra adicionado ainda. A vitrine exibirá a foto principal do PDV.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {editorMidias.map((m) => (
                      <div
                        key={m.id}
                        className="relative rounded-2xl border border-black/[0.08] bg-[#F5F5F7] overflow-hidden aspect-square flex items-center justify-center"
                      >
                        {m.tipo === 'video' ? (
                          <div className="w-full h-full relative bg-black flex items-center justify-center">
                            <video src={m.url} className="w-full h-full object-cover" muted playsInline />
                            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-bold text-white">
                              <Film size={10} /> Vídeo
                            </span>
                          </div>
                        ) : (
                          <img src={m.url} alt="Mídia extra" className="w-full h-full object-cover" />
                        )}
                        <button
                          type="button"
                          onClick={() => void handleRemoverMidia(m.id)}
                          className="absolute top-2 right-2 rounded-full bg-black/75 p-1.5 text-white hover:bg-rose-600 transition-colors cursor-pointer"
                          title="Excluir mídia"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
