import { useState } from 'react'
import imageCompression from 'browser-image-compression'
import { Check, Eye, Globe, ImagePlus, Loader2, Save, Trash2 } from 'lucide-react'
import { supabase } from '../../services/supabase'
import { authorizedFetch } from '../../services/apiAuth'
import { slugifyStoreName } from '../../../lib/sitePromocoesEngine'

export default function SiteAparenciaTab({ site, lojaId, onSiteAtualizado }) {
  const [nomeExibicao, setNomeExibicao] = useState(site?.nome_exibicao || '')
  const [slug, setSlug] = useState(site?.slug || '')
  const [bio, setBio] = useState(site?.bio || '')
  const [whatsapp, setWhatsapp] = useState(site?.whatsapp || '')
  const [instagram, setInstagram] = useState(site?.instagram || '')
  const [bannerUrl, setBannerUrl] = useState(site?.banner_url || '')
  const [logoUrl, setLogoUrl] = useState(site?.logo_url || '')
  const [publicado, setPublicado] = useState(site?.publicado !== false)

  const [subindoBanner, setSubindoBanner] = useState(false)
  const [subindoLogo, setSubindoLogo] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [sucesso, setSucesso] = useState('')

  const uploadImagem = async (file, tipo) => {
    if (!file || !lojaId) return
    const setterLoading = tipo === 'banner' ? setSubindoBanner : setSubindoLogo
    setterLoading(true)
    setErro('')
    try {
      const comprimida = await imageCompression(file, {
        maxSizeMB: tipo === 'banner' ? 1.0 : 0.45,
        maxWidthOrHeight: tipo === 'banner' ? 1600 : 600,
        useWebWorker: true,
        fileType: 'image/jpeg',
      })
      const filePath = `site-lojas/${lojaId}/${tipo}-${Date.now()}.jpg`
      const { error: upErr } = await supabase.storage
        .from('produtos')
        .upload(filePath, comprimida, { upsert: true, contentType: 'image/jpeg' })
      if (upErr) throw upErr

      const { data: pubData } = supabase.storage.from('produtos').getPublicUrl(filePath)
      const url = pubData?.publicUrl || ''
      if (tipo === 'banner') setBannerUrl(url)
      else setLogoUrl(url)
    } catch (error) {
      setErro(error?.message || 'Não foi possível enviar a imagem agora.')
    } finally {
      setterLoading(false)
    }
  }

  const handleSalvar = async (e) => {
    e.preventDefault()
    if (salvando) return
    setErro('')
    setSucesso('')
    setSalvando(true)
    try {
      const cleanSlug = slugifyStoreName(slug || nomeExibicao)
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'atualizar_site',
          nome_exibicao: nomeExibicao,
          slug: cleanSlug,
          bio,
          whatsapp,
          instagram,
          banner_url: bannerUrl,
          logo_url: logoUrl,
          retirada_ativa: site?.retirada_ativa !== false,
          endereco_retirada: site?.endereco_retirada || '',
          instrucoes_retirada: site?.instrucoes_retirada || '',
          publicado,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível salvar as alterações do site.')

      if (data?.site) {
        setSlug(data.site.slug)
        onSiteAtualizado?.(data.site)
      }
      setSucesso('Configurações de identidade e publicação atualizadas!')
    } catch (error) {
      setErro(error?.message || 'Erro ao atualizar configurações do site.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={handleSalvar} className="space-y-6">
      {/* Status do Site */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${publicado ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-[#6E6E73]'}`}>
            <Eye size={18} />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#1D1D1F]">Visibilidade do Site</h2>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              {publicado
                ? 'Vitrine no ar e acessível pelo link exclusivo da sua loja.'
                : 'Vitrine pausada: visitantes verão uma página informando que a loja está temporariamente fechada.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPublicado((prev) => !prev)}
          className={`rounded-2xl px-4 py-2.5 text-xs font-bold transition-colors shrink-0 cursor-pointer ${
            publicado
              ? 'bg-[#1D1D1F] text-[#FFD60A] hover:bg-black'
              : 'bg-[#F5F5F7] text-[#1D1D1F] border border-black/[0.1] hover:bg-gray-200'
          }`}
        >
          {publicado ? 'Site Publicado (Pausar)' : 'Site Pausado (Publicar)'}
        </button>
      </div>

      {/* Identidade e Endereço */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 sm:p-7 shadow-2xs space-y-5">
        <div>
          <h3 className="text-base font-bold text-[#1D1D1F]">Identidade e Contato</h3>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Personalize como sua marca aparece para os compradores locais. Base visual minimalista branco, preto e detalhes em amarelo.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#1D1D1F] mb-1.5">
              Nome de exibição da loja *
            </label>
            <input
              type="text"
              required
              value={nomeExibicao}
              onChange={(e) => setNomeExibicao(e.target.value)}
              placeholder="Ex: Volte Perfumaria"
              className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3.5 py-2.5 text-sm font-medium text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#1D1D1F] mb-1.5">
              Link exclusivo (slug) *
            </label>
            <div className="flex items-center rounded-xl border border-black/[0.1] bg-[#F5F5F7] overflow-hidden focus-within:bg-white focus-within:border-[#1D1D1F]">
              <span className="pl-3 text-xs font-mono text-[#6E6E73] select-none">/loja/</span>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                placeholder="minha-loja"
                className="flex-1 bg-transparent px-1.5 py-2.5 text-sm font-mono font-semibold text-[#1D1D1F] outline-none"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#1D1D1F] mb-1.5">
            Bio / Descrição da loja
          </label>
          <textarea
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Conte rapidamente seus diferenciais, horário de atendimento ou política de entrega..."
            className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3.5 py-2.5 text-sm text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#1D1D1F] mb-1.5">
              WhatsApp de atendimento (com DDD)
            </label>
            <input
              type="text"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="Ex: 41999999999"
              className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3.5 py-2.5 text-sm font-medium text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#1D1D1F] mb-1.5">
              Instagram da loja (opcional)
            </label>
            <div className="flex items-center rounded-xl border border-black/[0.1] bg-[#F5F5F7] overflow-hidden focus-within:bg-white focus-within:border-[#1D1D1F]">
              <span className="pl-3 text-sm font-semibold text-[#6E6E73]">@</span>
              <input
                type="text"
                value={instagram}
                onChange={(e) => setInstagram(e.target.value.replace(/^@+/, ''))}
                placeholder="minhaloja"
                className="flex-1 bg-transparent px-1.5 py-2.5 text-sm font-medium text-[#1D1D1F] outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Logo & Banner */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 sm:p-7 shadow-2xs space-y-5">
        <div>
          <h3 className="text-base font-bold text-[#1D1D1F]">Logo e Banner de Capa</h3>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Imagens opcionais para personalizar o topo da vitrine da sua loja.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-start">
          {/* Logo */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#1D1D1F]">Logo quadrada</p>
            <div className="h-32 w-32 rounded-3xl border border-black/[0.08] bg-[#F5F5F7] overflow-hidden flex items-center justify-center relative">
              {logoUrl ? (
                <>
                  <img src={logoUrl} alt="Logo da loja" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setLogoUrl('')}
                    className="absolute top-2 right-2 rounded-full bg-black/70 p-1.5 text-white hover:bg-black"
                    title="Remover logo"
                  >
                    <Trash2 size={12} />
                  </button>
                </>
              ) : (
                <Globe size={26} className="text-[#86868B]" />
              )}
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200/70 px-3 py-2 text-xs font-semibold text-[#1D1D1F] cursor-pointer">
              {subindoLogo ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}
              <span>{subindoLogo ? 'Enviando...' : 'Enviar logo'}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void uploadImagem(file, 'logo')
                }}
              />
            </label>
          </div>

          {/* Banner */}
          <div className="md:col-span-2 space-y-2">
            <p className="text-xs font-bold text-[#1D1D1F]">Banner horizontal da vitrine</p>
            <div className="h-32 w-full rounded-3xl border border-black/[0.08] bg-[#F5F5F7] overflow-hidden flex items-center justify-center relative">
              {bannerUrl ? (
                <>
                  <img src={bannerUrl} alt="Banner da loja" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setBannerUrl('')}
                    className="absolute top-2 right-2 rounded-full bg-black/70 p-1.5 text-white hover:bg-black"
                    title="Remover banner"
                  >
                    <Trash2 size={12} />
                  </button>
                </>
              ) : (
                <p className="text-xs text-[#86868B] px-4 text-center">
                  Sem banner — exibiremos um topo editorial minimalista em preto e amarelo.
                </p>
              )}
            </div>
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200/70 px-3 py-2 text-xs font-semibold text-[#1D1D1F] cursor-pointer">
              {subindoBanner ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}
              <span>{subindoBanner ? 'Enviando...' : 'Enviar banner (16:5 recomendado)'}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void uploadImagem(file, 'banner')
                }}
              />
            </label>
          </div>
        </div>
      </div>

      {erro && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {erro}
        </div>
      )}
      {sucesso && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <Check size={15} /> {sucesso}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={salvando || subindoBanner || subindoLogo}
          className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-6 py-3.5 text-xs sm:text-sm font-bold text-[#FFD60A] transition-colors disabled:opacity-50 cursor-pointer"
        >
          {salvando ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          <span>{salvando ? 'Salvando...' : 'Salvar configurações do site'}</span>
        </button>
      </div>
    </form>
  )
}
