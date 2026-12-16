import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Barcode,
  Calendar,
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  PackageCheck,
  RefreshCw,
  ScanLine,
  Sparkles,
  X,
} from 'lucide-react'
import { supabase } from '../services/supabase'
import { useAuth } from '../context/useAuth'
import { useBentoJobs } from '../context/useBentoJobs'
import { dispararNotificacao } from '../services/notificacoes'
import { callIdempotentRpc } from '../services/idempotentRpc'
import { formatFileSize, optimizeImageForUpload } from '../utils/mediaUpload'
import LeitorCamera from './LeitorCamera'
import { BentoAvatar, BentoBadge } from './BentoIdentity'
import BentoWorkingScene from './BentoWorkingScene'

const STORAGE_CONSUMED_FOTO_KEY = 'volte_bento_foto_consumed_v1'

function getConsumedFotoIds() {
  try {
    const raw = sessionStorage.getItem(STORAGE_CONSUMED_FOTO_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function markConsumedFotoId(tarefaId) {
  if (!tarefaId) return
  try {
    const prev = getConsumedFotoIds()
    if (prev.includes(tarefaId)) return
    sessionStorage.setItem(
      STORAGE_CONSUMED_FOTO_KEY,
      JSON.stringify([tarefaId, ...prev].slice(0, 30)),
    )
  } catch {
    // ignore storage errors
  }
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export default function CadastroPorFoto({
  lojaId,
  setores = [],
  marcas = [],
  origemOnboarding = false,
  onProdutoCadastrado,
}) {
  const navigate = useNavigate()
  const { user, profile } = useAuth()
  const {
    iniciarAnaliseFoto,
    cancelarTarefa,
    limparArquivosTemporarios,
    getTarefaAtivaPorTipo,
    getUltimaTarefaPorTipo,
    setViewActive,
  } = useBentoJobs()

  // 'escolha' | 'scanner' | 'captura' | 'analisando' | 'invalida' | 'revisao' | 'sucesso'
  const [etapa, setEtapa] = useState('escolha')
  const [codigoBarras, setCodigoBarras] = useState('')
  const [avisoDuplicado, setAvisoDuplicado] = useState(null)
  const [interrompendo, setInterrompendo] = useState(false)
  const [erroFotoInvalida, setErroFotoInvalida] = useState('')
  const [qualidadeImagemInvalida, setQualidadeImagemInvalida] = useState('')
  const [tarefaFotoAtual, setTarefaFotoAtual] = useState(null)
  const hydratedTaskRef = useRef(null)

  // Captura ao vivo por câmera + seletor explícito Câmera vs Galeria
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const cameraFileInputRef = useRef(null)
  const galeriaFileInputRef = useRef(null)
  const [iniciandoCamera, setIniciandoCamera] = useState(false)
  const [cameraErro, setCameraErro] = useState('')
  const [otimizandoFoto, setOtimizandoFoto] = useState(false)
  const [tamanhoFotoInfo, setTamanhoFotoInfo] = useState('')

  // Foto capturada + revisão
  const [fotoArquivo, setFotoArquivo] = useState(null)
  const [fotoPreviewUrl, setFotoPreviewUrl] = useState('')
  const [avisoIA, setAvisoIA] = useState('')
  const [volumePesoIA, setVolumePesoIA] = useState('')
  const [caracteristicasIA, setCaracteristicasIA] = useState('')

  // Campos do modal de revisão
  const [nome, setNome] = useState('')
  const [setorId, setSetorId] = useState('')
  const [novoSetorNome, setNovoSetorNome] = useState('')
  const [marcaId, setMarcaId] = useState('')
  const [novaMarcaNome, setNovaMarcaNome] = useState('')
  const [precoCusto, setPrecoCusto] = useState('')
  const [precoVenda, setPrecoVenda] = useState('')
  const [estoqueInicial, setEstoqueInicial] = useState('1')
  const [dataValidade, setDataValidade] = useState('')

  const [erroSalvar, setErroSalvar] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [ultimoSalvoNome, setUltimoSalvoNome] = useState('')
  const [operacaoKey, setOperacaoKey] = useState('')

  const pararStreamCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }

  useEffect(() => () => {
    pararStreamCamera()
  }, [])

  useEffect(() => () => {
    if (fotoPreviewUrl && fotoPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(fotoPreviewUrl)
    }
  }, [fotoPreviewUrl])

  useEffect(() => {
    setViewActive('foto', true)
    return () => setViewActive('foto', false)
  }, [setViewActive])

  const tarefaFotoAtiva = getTarefaAtivaPorTipo('foto')
  const ultimaTarefaFoto = getUltimaTarefaPorTipo('foto')

  useEffect(() => {
    if (tarefaFotoAtiva) {
      if (etapa === 'scanner' || etapa === 'captura' || etapa === 'revisao') return undefined
      void Promise.resolve().then(() => {
        setTarefaFotoAtual(tarefaFotoAtiva)
        if (!fotoPreviewUrl && tarefaFotoAtiva.payload?.preview_url) {
          setFotoPreviewUrl(tarefaFotoAtiva.payload.preview_url)
        }
        if (etapa !== 'analisando') setEtapa('analisando')
      })
      return undefined
    }

    if (!ultimaTarefaFoto) return undefined
    const consumed = getConsumedFotoIds()
    if (consumed.includes(ultimaTarefaFoto.id)) return undefined
    if (hydratedTaskRef.current === `${ultimaTarefaFoto.id}:${ultimaTarefaFoto.status}`) return undefined

    if (!['concluida', 'imagem_invalida', 'erro'].includes(ultimaTarefaFoto.status)) {
      return undefined
    }

    hydratedTaskRef.current = `${ultimaTarefaFoto.id}:${ultimaTarefaFoto.status}`

    void Promise.resolve().then(() => {
      setTarefaFotoAtual(ultimaTarefaFoto)
      if (ultimaTarefaFoto.payload?.codigoBarras) {
        setCodigoBarras(String(ultimaTarefaFoto.payload.codigoBarras))
      }
      if (!fotoPreviewUrl && ultimaTarefaFoto.payload?.preview_url) {
        setFotoPreviewUrl(ultimaTarefaFoto.payload.preview_url)
      }

      if (ultimaTarefaFoto.status === 'imagem_invalida') {
        setErroFotoInvalida(
          ultimaTarefaFoto.erro_mensagem
            || 'A foto enviada não parece mostrar um produto legível ou ficou muito borrada.',
        )
        setQualidadeImagemInvalida(ultimaTarefaFoto.resultado?.qualidade_imagem || '')
        setEtapa('invalida')
        return
      }

      if (ultimaTarefaFoto.status === 'erro') {
        setAvisoIA(
          `${ultimaTarefaFoto.erro_mensagem || 'Não foi possível ler a embalagem automaticamente.'} Preencha os campos manualmente para concluir o cadastro.`,
        )
        setEtapa('revisao')
        return
      }

      const dados = ultimaTarefaFoto.resultado?.dados || {}
      setVolumePesoIA(String(dados.volume_peso || '').trim())
      setCaracteristicasIA(String(dados.caracteristicas || '').trim())
      setNome(String(dados.nome || '').trim())
      setDataValidade(String(dados.data_validade || '').trim())
      setAvisoIA('')

      if (dados.setor_id_sugerido) {
        setSetorId(dados.setor_id_sugerido)
        setNovoSetorNome('')
      } else if (dados.setor) {
        setSetorId('__novo__')
        setNovoSetorNome(dados.setor)
      } else {
        setSetorId('')
        setNovoSetorNome('')
      }

      if (dados.marca_id_sugerida) {
        setMarcaId(dados.marca_id_sugerida)
        setNovaMarcaNome('')
      } else if (dados.marca) {
        setMarcaId('__nova__')
        setNovaMarcaNome(dados.marca)
      } else {
        setMarcaId('')
        setNovaMarcaNome('')
      }

      setEtapa('revisao')
    })

    return undefined
  }, [etapa, fotoPreviewUrl, tarefaFotoAtiva, ultimaTarefaFoto])

  // Inicia getUserMedia automaticamente ao entrar na etapa 'captura'
  useEffect(() => {
    if (etapa !== 'captura') {
      pararStreamCamera()
      return undefined
    }

    let cancelado = false
    void Promise.resolve().then(async () => {
      if (cancelado) return
      setCameraErro('')
      setIniciandoCamera(true)

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraErro('Seu navegador não permite acesso direto à câmera ao vivo. Use o botão abaixo para fotografar ou enviar da galeria.')
        setIniciandoCamera(false)
        return
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (cancelado) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }
      } catch (err) {
        console.warn('Falha ao abrir câmera ao vivo:', err)
        if (!cancelado) {
          setCameraErro('Não foi possível ativar a câmera ao vivo. Você pode usar o botão abaixo para tirar foto ou selecionar uma imagem.')
        }
      } finally {
        if (!cancelado) setIniciandoCamera(false)
      }
    })

    return () => {
      cancelado = true
      pararStreamCamera()
    }
  }, [etapa])

  const resetarFluxo = (proximaEtapa = 'escolha') => {
    pararStreamCamera()
    if (tarefaFotoAtual?.id) {
      markConsumedFotoId(tarefaFotoAtual.id)
      void limparArquivosTemporarios(tarefaFotoAtual.id)
    }
    if (fotoPreviewUrl && fotoPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(fotoPreviewUrl)
    }
    setTarefaFotoAtual(null)
    hydratedTaskRef.current = null
    setFotoArquivo(null)
    setFotoPreviewUrl('')
    setCodigoBarras('')
    setAvisoDuplicado(null)
    setErroFotoInvalida('')
    setQualidadeImagemInvalida('')
    setAvisoIA('')
    setVolumePesoIA('')
    setCaracteristicasIA('')
    setNome('')
    setSetorId('')
    setNovoSetorNome('')
    setMarcaId('')
    setNovaMarcaNome('')
    setPrecoCusto('')
    setPrecoVenda('')
    setEstoqueInicial('1')
    setDataValidade('')
    setErroSalvar('')
    setOperacaoKey('')
    setCameraErro('')
    setTamanhoFotoInfo('')
    setEtapa(proximaEtapa)
  }

  const abrirGaleriaDispositivo = () => {
    setCameraErro('')
    galeriaFileInputRef.current?.click()
  }

  const abrirCameraDispositivoFallback = () => {
    setCameraErro('')
    cameraFileInputRef.current?.click()
  }

  const handleBarcodeLido = async (codigo) => {
    const codigoLimpo = String(codigo || '').trim()
    setCodigoBarras(codigoLimpo)
    setAvisoDuplicado(null)

    try {
      const { data: existente, error } = await supabase
        .from('produtos')
        .select('id, nome')
        .eq('loja_id', lojaId)
        .eq('codigo_barras', codigoLimpo)
        .eq('ativo', true)
        .maybeSingle()

      if (!error && existente) {
        setAvisoDuplicado({
          codigo: codigoLimpo,
          nome: existente.nome,
        })
        setEtapa('escolha')
        return
      }
    } catch (err) {
      console.warn('Erro ao verificar código duplicado:', err)
    }

    // Transição imediata para captura de foto
    setEtapa('captura')
  }

  const processarFotoCapturada = async (arquivoBruto) => {
    if (!arquivoBruto) return
    pararStreamCamera()
    setOtimizandoFoto(true)

    try {
      const otimizada = await optimizeImageForUpload(arquivoBruto, { profile: 'produto' })

      if (fotoPreviewUrl && fotoPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(fotoPreviewUrl)
      }
      const preview = URL.createObjectURL(otimizada.file)
      setFotoArquivo(otimizada.file)
      setFotoPreviewUrl(preview)
      setTamanhoFotoInfo(
        `${formatFileSize(otimizada.compressedSize)} (original ${formatFileSize(otimizada.originalSize)})`,
      )
      setOperacaoKey(crypto.randomUUID())
      setEtapa('analisando')
      setAvisoIA('')
      setErroFotoInvalida('')
      setQualidadeImagemInvalida('')
      setErroSalvar('')

      const tarefaCriada = await iniciarAnaliseFoto({
        file: otimizada.file,
        codigoBarras,
        alreadyOptimized: true,
      })
      if (tarefaCriada) {
        setTarefaFotoAtual(tarefaCriada)
      }
    } catch (error) {
      console.error('Erro ao enviar imagem para análise em segundo plano:', error)
      setAvisoIA(
        `${error?.message || 'Não foi possível enviar a embalagem para análise automática.'} Preencha os campos manualmente para concluir o cadastro.`,
      )
      setEtapa('revisao')
    } finally {
      setOtimizandoFoto(false)
    }
  }

  const handleInterromperAnalise = async () => {
    const alvoId = tarefaFotoAtiva?.id || tarefaFotoAtual?.id
    if (!alvoId || interrompendo) return
    setInterrompendo(true)
    try {
      markConsumedFotoId(alvoId)
      await cancelarTarefa(alvoId)
      resetarFluxo('escolha')
    } finally {
      setInterrompendo(false)
    }
  }

  const capturarFrameAoVivo = () => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob((blob) => {
      if (!blob) return
      const file = new File([blob], `produto_${Date.now()}.jpg`, { type: 'image/jpeg' })
      void processarFotoCapturada(file)
    }, 'image/jpeg', 0.88)
  }

  const handleFileInputChange = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const isImageByExt = /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(String(file.name || ''))
    if (!file.type.startsWith('image/') && !isImageByExt) {
      setCameraErro('Selecione um arquivo de imagem válido (JPG, PNG ou WEBP).')
      return
    }
    void processarFotoCapturada(file)
  }

  const ensureSetor = async () => {
    if (setorId && setorId !== '__novo__') return setorId
    const nomeLimpo = novoSetorNome.trim()
    if (!nomeLimpo) throw new Error('Selecione um setor existente ou informe o nome do novo setor.')

    const existente = setores.find((s) => normalizeText(s.nome) === normalizeText(nomeLimpo))
    if (existente) return existente.id

    const { data, error } = await supabase
      .from('setores')
      .insert([{ nome: nomeLimpo, loja_id: lojaId }])
      .select('id')
      .single()
    if (error) throw error
    return data.id
  }

  const ensureMarca = async (resolvedSetorId) => {
    if (marcaId && marcaId !== '__nova__') return marcaId
    const nomeLimpo = novaMarcaNome.trim()
    if (!nomeLimpo) throw new Error('Selecione uma marca existente ou informe o nome da nova marca.')

    const existente = marcas.find(
      (m) => m.setor_id === resolvedSetorId && normalizeText(m.nome) === normalizeText(nomeLimpo),
    )
    if (existente) return existente.id

    const { data, error } = await supabase
      .from('marcas')
      .insert([{ nome: nomeLimpo, setor_id: resolvedSetorId, loja_id: lojaId }])
      .select('id')
      .single()
    if (error) throw error
    return data.id
  }

  const salvarProduto = async (e) => {
    e.preventDefault()
    if (salvando || !user || !lojaId) return

    const nomeLimpo = nome.trim()
    if (!nomeLimpo) {
      setErroSalvar('Informe o nome do produto.')
      return
    }

    const custoNum = precoCusto === '' ? 0 : Number(String(precoCusto).replace(',', '.'))
    const vendaNum = Number(String(precoVenda).replace(',', '.'))
    const qtdNum = Number.parseInt(String(estoqueInicial || '0'), 10)

    if (!Number.isFinite(custoNum) || custoNum < 0) {
      setErroSalvar('Informe um preço de custo válido (zero ou positivo).')
      return
    }
    if (precoVenda === '' || !Number.isFinite(vendaNum) || vendaNum < 0) {
      setErroSalvar('Informe o preço de venda.')
      return
    }
    if (!Number.isFinite(qtdNum) || qtdNum < 0) {
      setErroSalvar('Informe uma quantidade inicial válida (0 ou maior).')
      return
    }

    setErroSalvar('')
    setSalvando(true)

    try {
      const opId = operacaoKey || crypto.randomUUID()
      const resolvedSetorId = await ensureSetor()
      const resolvedMarcaId = await ensureMarca(resolvedSetorId)

      let imagemUrl = null
      let arquivoParaUpload = fotoArquivo
      if (!arquivoParaUpload && tarefaFotoAtual?.storage_path) {
        try {
          const { data: downloaded } = await supabase.storage
            .from(tarefaFotoAtual.storage_bucket || 'produtos')
            .download(tarefaFotoAtual.storage_path)
          if (downloaded) {
            arquivoParaUpload = downloaded
          }
        } catch {
          // fallback sem foto caso arquivo temporário já tenha expirado
        }
      }

      if (arquivoParaUpload) {
        const fileName = `foto_ia_${user.id}_${opId}.jpg`
        const { error: uploadError } = await supabase.storage
          .from('produtos')
          .upload(fileName, arquivoParaUpload, { upsert: true })
        if (!uploadError) {
          const { data: publicData } = supabase.storage.from('produtos').getPublicUrl(fileName)
          imagemUrl = publicData?.publicUrl || null
        } else {
          console.warn('Upload de imagem não concluído, salvando cadastro sem foto:', uploadError)
        }
      }

      await callIdempotentRpc({
        userId: user.id,
        operation: `cadastro_foto_${opId}`,
        functionName: 'registrar_entrada_estoque',
        payload: {
          product_id: null,
          name: nomeLimpo,
          tipo: 'solo',
          codigo_barras: codigoBarras.trim() || null,
          marca_id: resolvedMarcaId,
          unit_cost: Number(custoNum.toFixed(2)),
          unit_price: Number(vendaNum.toFixed(2)),
          quantity: qtdNum,
          data_validade: dataValidade || null,
          imagem_url: imagemUrl,
        },
      })

      setUltimoSalvoNome(nomeLimpo)
      if (tarefaFotoAtual?.id) {
        markConsumedFotoId(tarefaFotoAtual.id)
        void limparArquivosTemporarios(tarefaFotoAtual.id)
      }
      void dispararNotificacao({
        modulo: 'agente_ia',
        categoria: 'bento',
        tone: 'bento',
        subtitulo: 'Bento IA • Cadastro por foto',
        titulo: `Produto cadastrado: ${nomeLimpo}`,
        mensagem: `${profile?.nome?.split(' ')[0] || 'Operador'} salvou ${qtdNum} un. via leitura visual do Bento.`,
        url: '/estoque',
      })
      if (onProdutoCadastrado) await onProdutoCadastrado()
      setEtapa('sucesso')
    } catch (error) {
      console.error('Erro ao salvar produto cadastrado por foto:', error)
      setErroSalvar(error?.message || 'Não foi possível salvar o produto no banco.')
    } finally {
      setSalvando(false)
    }
  }

  const marcasFiltradas = setorId && setorId !== '__novo__'
    ? marcas.filter((m) => m.setor_id === setorId)
    : marcas

  return (
    <div className="space-y-4">
      {/* Input dedicado exclusivo para câmera do dispositivo */}
      <input
        ref={cameraFileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Input dedicado exclusivo para galeria / seletor de arquivos (sem capture) */}
      <input
        ref={galeriaFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* ETAPA 1: ESCOLHA ENTRE BIPAR E FOTOGRAFAR, TIRAR FOTO OU GALERIA */}
      {etapa === 'escolha' && (
        <div className="bg-white rounded-3xl border border-black/[0.06] shadow-sm p-6 sm:p-8 space-y-6">
          {origemOnboarding && (
            <div className="rounded-2xl border border-[#F4D03F] bg-[#FFF8D6] px-4 py-3 text-xs text-[#17140A] flex items-start gap-2.5">
              <BentoAvatar size="xs" className="mt-0.5" />
              <div>
                <p className="font-bold">Pede para o Bento cadastrar seu primeiro produto</p>
                <p className="text-[#6E6E73] mt-0.5 leading-relaxed">
                  Pegue qualquer produto com embalagem por perto e fotografe agora para ver o Bento preencher o cadastro em segundos.
                </p>
              </div>
            </div>
          )}

          <div className="max-w-xl">
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <h2 className="text-xl font-bold text-[#1D1D1F] tracking-tight">Cadastro por foto</h2>
              <BentoBadge>Pede para o Bento</BentoBadge>
            </div>
            <p className="text-sm text-[#6E6E73] leading-relaxed">
              Fotografe a embalagem para o Bento ler nome, marca, setor e validade visíveis no rótulo, e finalize o cadastro na tela de conferência.
            </p>
          </div>

          {avisoDuplicado && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-900">
                <AlertTriangle size={18} className="text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Código de barras já cadastrado</p>
                  <p className="mt-0.5">
                    O código <span className="font-mono font-semibold">{avisoDuplicado.codigo}</span> já pertence ao produto{' '}
                    <strong>{avisoDuplicado.nome}</strong>.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setAvisoDuplicado(null)
                    setEtapa('captura')
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Fotografar mesmo assim
                </button>
                <button
                  type="button"
                  onClick={() => resetarFluxo('escolha')}
                  className="p-1.5 text-amber-700 hover:text-amber-950"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Opção 1: Bipar e Fotografar */}
            <button
              type="button"
              onClick={() => {
                resetarFluxo('scanner')
              }}
              className="group rounded-2xl bg-[#1D1D1F] text-white p-6 text-left hover:bg-black transition-colors flex flex-col justify-between gap-5 shadow-sm cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-xl bg-white/12 flex items-center justify-center">
                  <ScanLine size={22} />
                </div>
                <span className="rounded-full bg-white/12 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/85">
                  Sequencial
                </span>
              </div>
              <div>
                <h3 className="text-base font-bold">Bipar e Fotografar</h3>
                <p className="text-xs text-white/75 mt-1 leading-relaxed">
                  Lê o código de barras primeiro e abre a câmera na sequência.
                </p>
              </div>
            </button>

            {/* Opção 2: Tirar foto (exclusivamente câmera) */}
            <button
              type="button"
              onClick={() => {
                resetarFluxo('captura')
              }}
              className="group rounded-2xl bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.08] text-[#1D1D1F] p-6 text-left transition-colors flex flex-col justify-between gap-5 cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-xl bg-white border border-black/[0.06] flex items-center justify-center text-[#1D1D1F]">
                  <Camera size={22} />
                </div>
                <span className="rounded-full bg-white border border-black/[0.06] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73]">
                  Câmera
                </span>
              </div>
              <div>
                <h3 className="text-base font-bold">Tirar foto</h3>
                <p className="text-xs text-[#6E6E73] mt-1 leading-relaxed">
                  Abre diretamente a câmera do aparelho para fotografar o rótulo.
                </p>
              </div>
            </button>

            {/* Opção 3: Galeria (exclusivamente seletor de arquivos / galeria) */}
            <button
              type="button"
              onClick={() => {
                resetarFluxo('escolha')
                abrirGaleriaDispositivo()
              }}
              className="group rounded-2xl bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.08] text-[#1D1D1F] p-6 text-left transition-colors flex flex-col justify-between gap-5 cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-xl bg-white border border-black/[0.06] flex items-center justify-center text-[#1D1D1F]">
                  <ImagePlus size={22} />
                </div>
                <span className="rounded-full bg-white border border-black/[0.06] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73]">
                  Arquivos
                </span>
              </div>
              <div>
                <h3 className="text-base font-bold">Galeria</h3>
                <p className="text-xs text-[#6E6E73] mt-1 leading-relaxed">
                  Escolha uma foto já salva na galeria ou arquivos do dispositivo.
                </p>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* ETAPA 2A: SCANNER DE CÓDIGO DE BARRAS */}
      {etapa === 'scanner' && (
        <div className="fixed inset-0 z-[100] bg-black">
          <LeitorCamera
            onSucesso={(codigo) => void handleBarcodeLido(codigo)}
            onFechar={() => resetarFluxo('escolha')}
          />
        </div>
      )}

      {/* ETAPA 2B: CAPTURA DE FOTO AO VIVO + FALLBACK FILE/GALERIA */}
      {etapa === 'captura' && (
        <div className="bg-white rounded-3xl border border-black/[0.08] shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Camera size={18} className="text-[#1D1D1F]" />
              <div>
                <h3 className="text-sm font-bold text-[#1D1D1F]">Fotografar Embalagem</h3>
                <p className="text-xs text-[#6E6E73]">
                  Enquadre a frente do produto com boa iluminação para leitura do rótulo
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {codigoBarras && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F5F7] border border-black/[0.08] px-3 py-1 text-xs font-mono font-semibold text-[#1D1D1F]">
                  <Barcode size={13} />
                  {codigoBarras}
                </span>
              )}
              <button
                type="button"
                onClick={() => resetarFluxo('escolha')}
                className="p-2 rounded-xl text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7]"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {cameraErro ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 flex items-start gap-2.5">
                <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
                <span>{cameraErro}</span>
              </div>
            ) : (
              <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3] max-h-[380px] mx-auto flex items-center justify-center">
                {iniciandoCamera && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white gap-2 bg-black/75 z-10">
                    <Loader2 size={28} className="animate-spin" />
                    <span className="text-xs font-medium">Abrindo câmera...</span>
                  </div>
                )}
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <button
                type="button"
                disabled={(!cameraErro && iniciandoCamera) || otimizandoFoto}
                onClick={cameraErro ? abrirCameraDispositivoFallback : capturarFrameAoVivo}
                className="flex-1 sm:max-w-xs py-3.5 px-5 rounded-xl bg-[#1D1D1F] hover:bg-black text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {otimizandoFoto ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
                <span>{otimizandoFoto ? 'Otimizando imagem...' : 'Tirar foto'}</span>
              </button>

              <button
                type="button"
                disabled={otimizandoFoto}
                onClick={abrirGaleriaDispositivo}
                className="py-3.5 px-5 rounded-xl bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.08] text-[#1D1D1F] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <ImagePlus size={16} />
                <span>Galeria</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ETAPA 3: ANALISANDO COM IA */}
      {etapa === 'analisando' && (
        <div className="py-4 space-y-2">
          <BentoWorkingScene
            variant="foto"
            layout="card"
            previewUrl={fotoPreviewUrl || tarefaFotoAtual?.payload?.preview_url || ''}
            subtitle="Extraindo apenas as informações visíveis do rótulo sem inventar dados."
            tentativaAtual={tarefaFotoAtiva?.tentativas || 0}
            onStop={() => void handleInterromperAnalise()}
            stopLoading={interrompendo}
          />
          {tamanhoFotoInfo && (
            <p className="text-center text-[11px] font-medium text-[#86868B]">
              Imagem otimizada para envio rápido: {tamanhoFotoInfo}
            </p>
          )}
        </div>
      )}

      {/* ETAPA 3B: IMAGEM INVÁLIDA / BORRADA (SEM RETENTATIVA) */}
      {etapa === 'invalida' && (
        <div className="bg-white rounded-3xl border border-amber-200 shadow-sm p-7 sm:p-8 max-w-lg mx-auto text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-700">
            <AlertTriangle size={26} />
          </div>
          <div className="space-y-1.5">
            <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">
              {qualidadeImagemInvalida === 'nao_eh_produto' ? 'Imagem fora de foco' : 'Foto ilegível'}
            </span>
            <h3 className="text-lg font-bold text-[#1D1D1F]">Não foi possível identificar um produto</h3>
            <p className="text-xs sm:text-sm text-[#6E6E73] leading-relaxed">
              {erroFotoInvalida}
            </p>
            <p className="text-[11px] text-[#86868B] pt-1">
              O arquivo temporário foi descartado automaticamente. Enquadre o rótulo em local iluminado e tente novamente.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                const codigoAtual = codigoBarras
                resetarFluxo('captura')
                if (codigoAtual) setCodigoBarras(codigoAtual)
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <Camera size={15} /> Tirar foto
            </button>
            <button
              type="button"
              onClick={() => {
                const codigoAtual = codigoBarras
                resetarFluxo('escolha')
                if (codigoAtual) setCodigoBarras(codigoAtual)
                abrirGaleriaDispositivo()
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.08] text-xs font-semibold text-[#1D1D1F] cursor-pointer"
            >
              <ImagePlus size={15} /> Galeria
            </button>
            <button
              type="button"
              onClick={() => resetarFluxo('escolha')}
              className="px-4 py-2.5 rounded-xl bg-white hover:bg-[#F5F5F7] border border-black/[0.08] text-xs font-semibold text-[#6E6E73] cursor-pointer"
            >
              Voltar
            </button>
          </div>
        </div>
      )}

      {/* ETAPA 4: MODAL DE CONFERÊNCIA E SALVAMENTO */}
      {etapa === 'revisao' && (
        <div className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={salvarProduto}
            className="bg-white rounded-2xl border border-black/[0.1] shadow-2xl w-full max-w-xl max-h-[92vh] overflow-hidden flex flex-col"
          >
            <header className="px-6 py-4 border-b border-black/[0.08] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#1D1D1F]">Conferir Dados do Produto</h3>
                <p className="text-xs text-[#6E6E73]">
                  Revise o que o Bento leu na foto e preencha os campos faltantes para salvar
                </p>
              </div>
              <button
                type="button"
                disabled={salvando}
                onClick={() => resetarFluxo('escolha')}
                className="p-1.5 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7]"
              >
                <X size={18} />
              </button>
            </header>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
              {avisoIA && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle size={15} className="text-amber-700 shrink-0 mt-0.5" />
                  <span>{avisoIA}</span>
                </div>
              )}

              {erroSalvar && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">
                  {erroSalvar}
                </div>
              )}

              {/* Miniatura + Código de barras + Notas da IA */}
              <div className="flex flex-col sm:flex-row gap-4 items-start bg-[#F5F5F7] p-3.5 rounded-xl border border-black/[0.06]">
                <div className="w-24 h-24 rounded-xl bg-white border border-black/[0.08] overflow-hidden shrink-0 flex items-center justify-center">
                  {fotoPreviewUrl ? (
                    <img src={fotoPreviewUrl} alt="Miniatura do produto" className="w-full h-full object-cover" />
                  ) : (
                    <ImagePlus size={24} className="text-[#86868B]" />
                  )}
                </div>

                <div className="flex-1 min-w-0 w-full space-y-2">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#6E6E73] mb-1">
                      Código de Barras (opcional)
                    </label>
                    <div className="relative">
                      <Barcode size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6E6E73]" />
                      <input
                        type="text"
                        value={codigoBarras}
                        onChange={(e) => setCodigoBarras(e.target.value)}
                        placeholder="Sem código ou digite/bipe"
                        className="w-full bg-white border border-black/[0.1] rounded-lg py-2 pl-9 pr-3 text-xs font-mono font-semibold text-[#1D1D1F] outline-none focus:border-[#1D1D1F]"
                      />
                    </div>
                  </div>

                  {(volumePesoIA || caracteristicasIA) && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {volumePesoIA && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-white border border-black/[0.08] px-2 py-0.5 text-[11px] font-medium text-[#1D1D1F]">
                          <Sparkles size={11} className="text-[#6E6E73]" /> {volumePesoIA}
                        </span>
                      )}
                      {caracteristicasIA && (
                        <span className="inline-flex items-center rounded-md bg-white border border-black/[0.08] px-2 py-0.5 text-[11px] text-[#6E6E73]">
                          {caracteristicasIA}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Nome do produto */}
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                  Nome do Produto *
                </label>
                <input
                  type="text"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Ex: Colônia Volte Essências 100ml"
                  className="w-full bg-[#F5F5F7] border border-black/[0.1] rounded-xl px-3.5 py-2.5 text-sm font-medium text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
                />
              </div>

              {/* Setor e Marca */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Setor *</label>
                  <select
                    value={setorId}
                    onChange={(e) => {
                      const val = e.target.value
                      setSetorId(val)
                      setMarcaId('')
                    }}
                    className="w-full bg-[#F5F5F7] border border-black/[0.1] rounded-xl px-3 py-2.5 text-xs font-semibold text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
                  >
                    <option value="">Selecione o setor...</option>
                    {setores.map((s) => (
                      <option key={s.id} value={s.id}>{s.nome}</option>
                    ))}
                    <option value="__novo__">+ Criar novo setor</option>
                  </select>
                  {setorId === '__novo__' && (
                    <input
                      type="text"
                      value={novoSetorNome}
                      onChange={(e) => setNovoSetorNome(e.target.value)}
                      placeholder="Nome do novo setor"
                      className="mt-2 w-full bg-white border border-black/[0.15] rounded-lg px-3 py-2 text-xs font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F]"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Marca *</label>
                  <select
                    value={marcaId}
                    onChange={(e) => setMarcaId(e.target.value)}
                    disabled={!setorId}
                    className="w-full bg-[#F5F5F7] border border-black/[0.1] rounded-xl px-3 py-2.5 text-xs font-semibold text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F] disabled:opacity-50"
                  >
                    <option value="">Selecione a marca...</option>
                    {marcasFiltradas.map((m) => (
                      <option key={m.id} value={m.id}>{m.nome}</option>
                    ))}
                    <option value="__nova__">+ Criar nova marca</option>
                  </select>
                  {marcaId === '__nova__' && (
                    <input
                      type="text"
                      value={novaMarcaNome}
                      onChange={(e) => setNovaMarcaNome(e.target.value)}
                      placeholder="Nome da nova marca"
                      className="mt-2 w-full bg-white border border-black/[0.15] rounded-lg px-3 py-2 text-xs font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F]"
                    />
                  )}
                </div>
              </div>

              {/* Preços e Estoque */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                    Preço de Custo (R$)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={precoCusto}
                    onChange={(e) => setPrecoCusto(e.target.value)}
                    placeholder="0,00"
                    className="w-full bg-[#F5F5F7] border border-black/[0.1] rounded-xl px-3 py-2.5 text-sm font-semibold text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                    Preço de Venda (R$) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={precoVenda}
                    onChange={(e) => setPrecoVenda(e.target.value)}
                    placeholder="0,00"
                    className="w-full bg-[#F5F5F7] border border-black/[0.1] rounded-xl px-3 py-2.5 text-sm font-bold text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                    Estoque Inicial *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="1"
                    value={estoqueInicial}
                    onChange={(e) => setEstoqueInicial(e.target.value)}
                    className="w-full bg-[#F5F5F7] border border-black/[0.1] rounded-xl px-3 py-2.5 text-sm font-bold text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F] tabular-nums"
                  />
                </div>
              </div>

              {/* Data de validade */}
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">
                  Data de Validade (opcional)
                </label>
                <div className="relative">
                  <Calendar size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6E6E73]" />
                  <input
                    type="date"
                    value={dataValidade}
                    onChange={(e) => setDataValidade(e.target.value)}
                    className="w-full bg-[#F5F5F7] border border-black/[0.1] rounded-xl py-2.5 pl-9 pr-3 text-xs font-semibold text-[#1D1D1F] outline-none focus:bg-white focus:border-[#1D1D1F]"
                  />
                </div>
              </div>
            </div>

            <footer className="px-6 py-4 bg-[#FAFAFA] border-t border-black/[0.08] flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={salvando}
                onClick={() => {
                  setEtapa('captura')
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-black/[0.12] text-xs font-semibold text-[#1D1D1F] hover:bg-[#F5F5F7] disabled:opacity-50"
              >
                <RefreshCw size={14} /> Tirar outra foto
              </button>

              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  disabled={salvando}
                  onClick={() => resetarFluxo('escolha')}
                  className="px-4 py-2.5 rounded-xl bg-white border border-black/[0.12] text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={salvando}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors disabled:opacity-50"
                >
                  {salvando ? <Loader2 size={15} className="animate-spin" /> : <PackageCheck size={15} />}
                  {salvando ? 'Salvando...' : 'Salvar Produto'}
                </button>
              </div>
            </footer>
          </form>
        </div>
      )}

      {/* ETAPA 5: CONFIRMAÇÃO DE SALVAMENTO */}
      {etapa === 'sucesso' && (
        <div className="bg-white rounded-3xl border border-black/[0.06] shadow-sm p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto text-emerald-700">
            <CheckCircle2 size={28} />
          </div>
          <div>
            <h3 className="text-lg font-bold text-[#1D1D1F]">Produto cadastrado com sucesso</h3>
            <p className="text-xs text-[#6E6E73] mt-1">
              <strong>{ultimoSalvoNome}</strong> já está disponível no catálogo e no PDV da loja.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => resetarFluxo('scanner')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D1D1F] hover:bg-black text-white text-xs font-semibold transition-colors"
            >
              <ScanLine size={15} /> Bipar e Fotografar próximo
            </button>
            <button
              type="button"
              onClick={() => resetarFluxo('escolha')}
              className="px-4 py-2.5 rounded-xl bg-[#F5F5F7] hover:bg-[#EBEBED] border border-black/[0.08] text-xs font-semibold text-[#1D1D1F]"
            >
              Voltar para opções
            </button>
            {origemOnboarding && (
              <button
                type="button"
                onClick={() => navigate('/inicio', { replace: true })}
                className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-bold text-white transition-colors"
              >
                Ir para o início da loja
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
