import { useState, useRef, useEffect } from 'react'
import { supabase } from '../services/supabase'
import imageCompression from 'browser-image-compression'
import { motion } from 'framer-motion'
import { AlertTriangle, FileText, Trash2, CheckCircle, PackagePlus, Sparkles, DollarSign, Hash, Layers, Barcode, Calendar } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useBentoJobs } from '../context/useBentoJobs'
import { callIdempotentRpc } from '../services/idempotentRpc'
import { BentoBadge } from './BentoIdentity'
import BentoWorkingScene from './BentoWorkingScene'
import { dispararNotificacao } from '../services/notificacoes'

const STORAGE_CONSUMED_NOTA_KEY = 'volte_bento_nota_consumed_v1'

function getConsumedNotaIds() {
  try {
    const raw = sessionStorage.getItem(STORAGE_CONSUMED_NOTA_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function markConsumedNotaId(tarefaId) {
  if (!tarefaId) return
  try {
    const prev = getConsumedNotaIds()
    if (prev.includes(tarefaId)) return
    sessionStorage.setItem(
      STORAGE_CONSUMED_NOTA_KEY,
      JSON.stringify([tarefaId, ...prev].slice(0, 30)),
    )
  } catch {
    // ignore storage errors
  }
}

const parseNumber = (value) => {
  if (!value) return 0
  const stringValue = String(value).replace(',', '.')
  return parseFloat(stringValue) || 0
}

const normalize = (str) => str ? str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim() : ''

function normalizeDateInput(raw) {
  if (!raw || typeof raw !== 'string') return ''
  const value = raw.trim()
  if (!value) return ''

  let year
  let month
  let day
  const isoMatch = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  const brMatch = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  const monthYearMatch = value.match(/^(\d{1,2})\/(\d{4})$/)
  const yearMonthMatch = value.match(/^(\d{4})-(\d{1,2})$/)

  if (isoMatch) {
    [, year, month, day] = isoMatch
  } else if (brMatch) {
    [, day, month, year] = brMatch
  } else if (monthYearMatch) {
    [, month, year] = monthYearMatch
    day = '01'
  } else if (yearMonthMatch) {
    [, year, month] = yearMonthMatch
    day = '01'
  } else {
    return ''
  }

  const y = Number(year)
  const m = Number(month)
  const d = Number(day)
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return ''
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return ''
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export default function RegistroIALote({ onVoltar }) {
  const { profile, user } = useAuth()
  const {
    iniciarImportacaoLote,
    cancelarTarefa,
    getTarefaAtivaPorTipo,
    getUltimaTarefaPorTipo,
    setViewActive,
  } = useBentoJobs()

  const [setoresDoBanco, setSetoresDoBanco] = useState([])
  const [marcasDoBanco, setMarcasDoBanco] = useState([])

  const [etapa, setEtapa] = useState(1)
  const [carregando, setCarregando] = useState(false)
  const [statusIA, setStatusIA] = useState('')
  const [enviandoLote, setEnviandoLote] = useState(false)
  const [interrompendo, setInterrompendo] = useState(false)
  const [erroLoteAviso, setErroLoteAviso] = useState('')
  const [totalSalvos, setTotalSalvos] = useState(0)
  const [tarefaNotaAtualId, setTarefaNotaAtualId] = useState(null)

  // Referências
  const galeriaFotoRef = useRef(null)
  const localFilesRef = useRef(new Map())
  const hydratedNotaRef = useRef(null)

  // Fila e Revisão
  const [filaFotos, setFilaFotos] = useState([])
  const [produtosLote, setProdutosLote] = useState([])

  useEffect(() => {
    setViewActive('nota', true)
    return () => setViewActive('nota', false)
  }, [setViewActive])

  const tarefaNotaAtiva = getTarefaAtivaPorTipo('nota')
  const ultimaTarefaNota = getUltimaTarefaPorTipo('nota') 

  useEffect(() => {
    if (!profile) return
    async function carregarEstrutura() {
      try {
        const [resSetores, resMarcas] = await Promise.all([
          supabase.from('setores').select('*').eq('loja_id', profile.loja_id),
          supabase.from('marcas').select('*').eq('loja_id', profile.loja_id)
        ])
        if (resSetores.data) setSetoresDoBanco(resSetores.data)
        if (resMarcas.data) setMarcasDoBanco(resMarcas.data)
      } catch (error) {
        console.error("Erro ao carregar banco:", error)
      }
    }
    carregarEstrutura()
  }, [profile])

  useEffect(() => {
    if (tarefaNotaAtiva) return undefined
    if (!ultimaTarefaNota) return undefined
    if (getConsumedNotaIds().includes(ultimaTarefaNota.id)) return undefined
    if (hydratedNotaRef.current === `${ultimaTarefaNota.id}:${ultimaTarefaNota.status}`) return undefined

    if (!['concluida', 'imagem_invalida', 'erro'].includes(ultimaTarefaNota.status)) {
      return undefined
    }

    hydratedNotaRef.current = `${ultimaTarefaNota.id}:${ultimaTarefaNota.status}`

    void Promise.resolve().then(() => {
      setTarefaNotaAtualId(ultimaTarefaNota.id)

      if (ultimaTarefaNota.status === 'imagem_invalida') {
        setErroLoteAviso(
          ultimaTarefaNota.erro_mensagem
            || 'Os arquivos enviados estão borrados ou não mostram produtos identificáveis.',
        )
        markConsumedNotaId(ultimaTarefaNota.id)
        setEtapa(1)
        return
      }

      if (ultimaTarefaNota.status === 'erro') {
        setErroLoteAviso(
          ultimaTarefaNota.erro_mensagem || 'Não foi possível concluir a leitura do lote agora.',
        )
        markConsumedNotaId(ultimaTarefaNota.id)
        setEtapa(1)
        return
      }

      const itens = Array.isArray(ultimaTarefaNota.resultado?.itens)
        ? ultimaTarefaNota.resultado.itens
        : []

      const mapeados = itens.map((item) => {
        const jsonIA = item.dados || {}
        let matchedSetorId = jsonIA.setor_id_sugerido || ''
        let matchedMarcaId = jsonIA.marca_id_sugerida || ''

        if (!matchedSetorId && jsonIA.setor) {
          const iaSetor = normalize(jsonIA.setor)
          const iaMarca = normalize(jsonIA.marca)
          const setorEncontrado = setoresDoBanco.find(
            (s) => normalize(s.nome).includes(iaSetor) || iaSetor.includes(normalize(s.nome)),
          )
          if (setorEncontrado) {
            matchedSetorId = setorEncontrado.id
            if (!matchedMarcaId && iaMarca) {
              const marcaEncontrada = marcasDoBanco.find(
                (m) => m.setor_id === matchedSetorId
                  && (normalize(m.nome).includes(iaMarca) || iaMarca.includes(normalize(m.nome))),
              )
              if (marcaEncontrada) matchedMarcaId = marcaEncontrada.id
            }
          }
        }

        const localMeta = localFilesRef.current.get(item.id)
        const dataValidadeDetectada = normalizeDateInput(jsonIA.data_validade || '')

        return {
          idUnico: item.id || crypto.randomUUID(),
          arquivoOriginal: localMeta?.file || null,
          isPdf: Boolean(item.isPdf),
          fileName: item.fileName || localMeta?.file?.name || 'Documento',
          previewUrl: localMeta?.previewUrl || null,
          codigoBarras: item.codigoBarras || null,
          imagemInvalida: Boolean(item.imagem_invalida),
          motivoInvalida: item.motivo_invalida || '',
          nome: jsonIA.nome || '',
          setorId: matchedSetorId,
          marcaId: matchedMarcaId,
          estoque: '',
          precoCusto: '',
          precoVenda: '',
          dataValidade: dataValidadeDetectada,
          dataValidadeIA: Boolean(dataValidadeDetectada),
        }
      })

      setProdutosLote(mapeados)
      setEtapa(2)
    })

    return undefined
  }, [marcasDoBanco, setoresDoBanco, tarefaNotaAtiva, ultimaTarefaNota])

  // === PASSO 1: ADICIONAR PDF OU FOTOS DE DOCUMENTOS ===
  const handleAdicionarFotos = async (event) => {
    const files = Array.from(event.target.files)
    if (!files.length) return

    setCarregando(true)
    setStatusIA('Preparando arquivo...')

    try {
      const novasFotos = []
      for (const file of files) {
        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
        if (!isPdf && !file.type.startsWith('image/')) {
          throw new Error(`O arquivo "${file.name}" não é uma imagem ou PDF compatível.`)
        }
        if (isPdf && file.size > 15 * 1024 * 1024) {
          throw new Error(`O PDF "${file.name}" excede o limite de 15 MB.`)
        }
        const processedFile = isPdf
          ? file
          : await imageCompression(file, {
            maxSizeMB: 0.2,
            maxWidthOrHeight: 1200,
            useWebWorker: true,
            fileType: 'image/jpeg',
          })

        const itemObj = {
          id: crypto.randomUUID(),
          file: processedFile,
          fileName: file.name,
          isPdf,
          mimeType: isPdf ? 'application/pdf' : 'image/jpeg',
          previewUrl: isPdf ? null : URL.createObjectURL(processedFile),
          codigoBarras: null,
        }
        localFilesRef.current.set(itemObj.id, itemObj)
        novasFotos.push(itemObj)
      }

      setErroLoteAviso('')
      setFilaFotos((prev) => [...prev, ...novasFotos])
    } catch (error) {
      alert('Erro ao preparar o arquivo: ' + error.message)
    } finally {
      setCarregando(false)
      setStatusIA('')
      if (galeriaFotoRef.current) galeriaFotoRef.current.value = ''
    }
  }

  const removerFotoFila = (idParaRemover) => {
    setFilaFotos(prev => prev.filter(foto => foto.id !== idParaRemover))
  }

  // === PASSO 2: PROCESSAR LOTE EM SEGUNDO PLANO COM O BENTO ===
  const processarLoteIA = async () => {
    if (filaFotos.length === 0 || enviandoLote || tarefaNotaAtiva) return

    setErroLoteAviso('')
    setEnviandoLote(true)
    setStatusIA('Enviando arquivos para o Bento trabalhar em segundo plano...')

    try {
      const tarefaCriada = await iniciarImportacaoLote({ arquivos: filaFotos })
      if (tarefaCriada?.id) {
        setTarefaNotaAtualId(tarefaCriada.id)
      }
      setFilaFotos([])
    } catch (error) {
      setErroLoteAviso(error?.message || 'Não foi possível iniciar o processamento do lote.')
    } finally {
      setEnviandoLote(false)
      setStatusIA('')
    }
  }

  const handleInterromperLote = async () => {
    const alvoId = tarefaNotaAtiva?.id || tarefaNotaAtualId
    if (!alvoId || interrompendo) return
    setInterrompendo(true)
    try {
      markConsumedNotaId(alvoId)
      await cancelarTarefa(alvoId)
      setErroLoteAviso('Importação interrompida por você.')
      setEtapa(1)
    } finally {
      setInterrompendo(false)
    }
  }

  // === PASSO 3: GERENCIAR O FORMULÁRIO EM LOTE ===
  const atualizarProduto = (idUnico, campo, valor) => {
    setProdutosLote(prev => prev.map(prod => 
      prod.idUnico === idUnico ? { ...prod, [campo]: valor } : prod
    ))
  }

  const removerProdutoDaRevisao = (idUnico) => {
    setProdutosLote(prev => prev.filter(prod => prod.idUnico !== idUnico))
    if (produtosLote.length <= 1) {
      setFilaFotos([])
      setEtapa(1)
    }
  }

  // === PASSO 4: SALVAMENTO EM MASSA NO BANCO ===
  const salvarLoteFinal = async () => {
    const itensValidos = produtosLote.filter((p) => !p.imagemInvalida)
    if (itensValidos.length === 0) {
      alert('Remova os itens marcados como ilegíveis ou volte para enviar novas fotos.')
      return
    }
    for (const prod of itensValidos) {
      if (!prod.nome || prod.estoque === '' || prod.precoVenda === '' || !prod.setorId || !prod.marcaId) {
        alert(`Atenção! Verifique se todos os campos do produto "${prod.nome || 'Sem Nome'}" estão preenchidos.`)
        return
      }
    }

    setCarregando(true)
    const totalInicial = itensValidos.length
    let concluidos = 0

    try {
      for (let i = 0; i < itensValidos.length; i++) {
        const prod = itensValidos[i]
        setStatusIA(`Salvando item ${i + 1} de ${itensValidos.length}...`)
        
        let imageUrlFinal = null
        if (prod.arquivoOriginal && !prod.isPdf) {
          const fileName = `ia_lote_${user.id}_${prod.idUnico}.jpg`
          const { error: uploadError } = await supabase.storage.from('produtos').upload(fileName, prod.arquivoOriginal, { upsert: true })
          if (uploadError) throw uploadError
          const { data: publicData } = supabase.storage.from('produtos').getPublicUrl(fileName)
          imageUrlFinal = publicData.publicUrl
        }

        await callIdempotentRpc({
          userId: user.id,
          operation: `registro_ia_${prod.idUnico}`,
          functionName: 'registrar_entrada_estoque',
          payload: {
            name: prod.nome,
            codigo_barras: prod.codigoBarras || null,
            marca_id: prod.marcaId,
            unit_price: parseNumber(prod.precoVenda),
            unit_cost: parseNumber(prod.precoCusto),
            quantity: parseInt(prod.estoque, 10) || 0,
            data_validade: prod.dataValidade || null,
            imagem_url: imageUrlFinal,
            tipo: 'solo',
          },
        })
        setProdutosLote((pendentes) => pendentes.filter((item) => item.idUnico !== prod.idUnico))
        concluidos += 1
      }

      setTotalSalvos(concluidos)
      if (tarefaNotaAtualId) markConsumedNotaId(tarefaNotaAtualId)
      setEtapa(3)
      if (concluidos > 0) {
        void dispararNotificacao({
          modulo: 'agente_ia',
          categoria: 'bento',
          tone: 'bento',
          subtitulo: 'Bento IA • Importação em lote',
          titulo: `Lote cadastrado: ${concluidos} produto(s)`,
          mensagem: `${profile?.nome?.split(' ')[0] || 'Operador'} concluiu o cadastro em lote via nota/PDF com o Bento.`,
          url: '/estoque',
        })
      }
    } catch (error) {
      alert(
        `${concluidos} de ${totalInicial} produtos foram confirmados. Os itens restantes permanecem na lista; tente novamente para repetir a operação pendente sem duplicar registros. ${error.message}`,
      )
    } finally {
      setCarregando(false)
      setStatusIA('')
    }
  }


  // ================= RENDERIZAÇÕES CONDICIONAIS =================

  if (carregando || enviandoLote || tarefaNotaAtiva) {
    return (
      <div className="flex flex-col items-center justify-center py-10 px-4">
        <BentoWorkingScene
          variant="nota"
          layout="card"
          statusText={statusIA}
          subtitle="Conferindo nomes, marcas e validades de cada item do lote."
          tentativaAtual={tarefaNotaAtiva?.tentativas || 0}
          onStop={tarefaNotaAtiva ? () => void handleInterromperLote() : null}
          stopLoading={interrompendo}
        />
      </div>
    )
  }

  if (etapa === 3) {
    return (
      <div className="flex flex-col items-center justify-center py-10 px-4">
        <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} className="w-full max-w-sm bg-white rounded-3xl p-10 text-center shadow-xl">
          <div className="flex justify-center mb-6">
            <div className="w-16 h-16 rounded-full bg-green-50 flex items-center justify-center">
              <CheckCircle size={34} className="text-green-500" />
            </div>
          </div>
          <h2 className="font-bold text-[#1D1D1F] text-2xl mb-2">Lote Registrado!</h2>
          <p className="text-[#86868B] text-sm mb-10">Os {totalSalvos || 1} produto(s) foram cadastrados no sistema com sucesso.</p>
          <div className="flex flex-col gap-3">
            <button onClick={onVoltar} className="w-full py-4 bg-[#1D1D1F] text-white font-bold rounded-2xl shadow-lg hover:bg-black transition-colors">
              Voltar ao Menu
            </button>
          </div>
        </motion.div>
      </div>
    )
  }

  if (etapa === 1) {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="w-full max-w-md mx-auto">
        <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 mb-6 text-center">
          <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center text-blue-500 mx-auto mb-4 shadow-inner">
            <Layers size={32} />
          </div>
          <div className="flex justify-center mb-3">
            <BentoBadge>Pede para o Bento</BentoBadge>
          </div>
          <h2 className="text-2xl font-bold text-gray-800 mb-2">Importar Nota / PDF</h2>
          <p className="text-gray-500 text-sm mb-6">
            Selecione arquivos PDF de notas ou imagens de catálogo para cadastrar múltiplos itens em lote.
          </p>

          {erroLoteAviso && (
            <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-left text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle size={16} className="text-amber-700 shrink-0 mt-0.5" />
              <span>{erroLoteAviso}</span>
            </div>
          )}

          <input
            type="file"
            accept="image/*,application/pdf,.pdf"
            multiple
            ref={galeriaFotoRef}
            onChange={handleAdicionarFotos}
            className="hidden"
          />

          <div className="flex flex-col gap-3 mb-6">
            <button
              type="button"
              onClick={() => galeriaFotoRef.current?.click()}
              className="w-full py-4 font-bold text-white bg-[#1D1D1F] rounded-2xl hover:bg-black transition-colors flex items-center justify-center gap-2 text-base"
            >
              <FileText size={20} /> Selecionar PDF ou Imagens
            </button>
            <p className="text-xs text-gray-400">
              Para cadastrar um produto avulso bipando e fotografando, use a aba <strong>Cadastrar por Foto</strong> acima.
            </p>
          </div>

          {/* LISTA DA FILA */}
          {filaFotos.length > 0 ? (
            <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100 text-left">
              <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Fila de Processamento ({filaFotos.length})</h3>
              <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin">
                {filaFotos.map((foto, index) => (
                  <div key={foto.id} className="relative shrink-0 w-20 h-20 rounded-xl overflow-hidden border-2 border-white shadow-sm bg-gray-200 group">
                    {foto.isPdf ? (
                      <div className="flex h-full flex-col items-center justify-center gap-2 bg-rose-50 text-rose-600">
                        <FileText size={28} />
                        <span className="max-w-[90%] truncate text-[9px] font-semibold">{foto.file.name}</span>
                      </div>
                    ) : (
                      <img src={foto.previewUrl} alt={`Arquivo ${index + 1}`} className="w-full h-full object-cover" />
                    )}
                    
                    {/* Indicador Visual se tem Código de Barras */}
                    {foto.codigoBarras && (
                      <div className="absolute bottom-1 left-1 bg-black/60 text-white p-1 rounded backdrop-blur-sm" title={`Código: ${foto.codigoBarras}`}>
                        <Barcode size={12} />
                      </div>
                    )}
                    
                    <button onClick={() => removerFotoFila(foto.id)} className="absolute top-1 right-1 bg-red-500/80 text-white p-1 rounded-lg backdrop-blur-sm hover:bg-red-600">
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
              
              <button
                onClick={processarLoteIA}
                className="w-full mt-4 py-4 font-bold text-[#17140A] bg-[#FFD60A] hover:bg-[#F5CA00] border border-[#E6B800] rounded-xl shadow-sm transition-colors flex items-center justify-center gap-2"
              >
                <Sparkles size={18} /> Pede para o Bento processar ({filaFotos.length})
              </button>
            </div>
          ) : (
            <div className="py-6 px-4 bg-gray-50 rounded-2xl border border-dashed border-gray-300 text-gray-400 text-sm font-medium">
              A fila está vazia. Selecione um PDF ou imagens acima.
            </div>
          )}
        </div>
      </motion.div>
    )
  }

  if (etapa === 2) {
    return (
      <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="w-full max-w-lg mx-auto pb-20">
        
        <div className="flex justify-between items-end mb-6">
          <div>
            <h2 className="text-2xl font-bold text-gray-800 tracking-tight">Revisão do Lote</h2>
            <p className="text-gray-500 text-sm mt-1">Preencha os valores para os {produtosLote.length} itens capturados.</p>
          </div>
        </div>

        <div className="space-y-6">
          {produtosLote.map((produto, index) => {
            const marcasDisponiveisCard = marcasDoBanco.filter(m => m.setor_id === produto.setorId)

            return (
              <div key={produto.idUnico} className="bg-white rounded-3xl p-5 shadow-sm border border-gray-200 relative overflow-hidden">
                
                {/* Etiqueta de Código de Barras (Visual) */}
                {produto.codigoBarras && (
                  <div className="absolute top-0 right-0 bg-blue-50 text-blue-600 text-[10px] font-bold px-3 py-1 rounded-bl-xl border-b border-l border-blue-100 flex items-center gap-1">
                    <Barcode size={10} /> {produto.codigoBarras}
                  </div>
                )}

                <div className="flex gap-4 mb-5 mt-2">
                  <div className="w-20 h-20 shrink-0">
                    {produto.isPdf ? (
                      <div className="flex h-full min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-rose-100 bg-rose-50 p-2 text-center text-rose-600">
                        <FileText size={24} />
                        <span className="max-w-full truncate text-[9px] font-semibold">{produto.fileName}</span>
                      </div>
                    ) : produto.previewUrl ? (
                      <img src={produto.previewUrl} alt="Prévia do produto" className="w-full h-full rounded-xl border border-gray-100 object-cover shadow-sm" />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-1 rounded-xl border border-gray-200 bg-gray-50 p-2 text-center text-gray-500">
                        <Layers size={22} />
                        <span className="max-w-full truncate text-[9px] font-medium">{produto.fileName}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-center relative pr-8">
                    <p className="text-[10px] font-bold text-blue-500 uppercase tracking-widest mb-0.5">Produto {index + 1}</p>
                    <input
                      type="text"
                      placeholder="Nome do Produto"
                      value={produto.nome}
                      onChange={e => atualizarProduto(produto.idUnico, 'nome', e.target.value)}
                      className="w-full font-bold text-gray-800 text-sm bg-transparent border-b-2 border-gray-100 focus:border-blue-400 outline-none pb-1"
                    />
                    <button
                      onClick={() => removerProdutoDaRevisao(produto.idUnico)}
                      className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-300 hover:text-red-500 transition-colors p-2"
                      title="Remover deste lote"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>

                {produto.imagemInvalida && (
                  <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle size={15} className="text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      <strong>Imagem não reconhecida:</strong> {produto.motivoInvalida || 'Arquivo borrado ou sem produto identificável.'} Remova este item na lixeira acima.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 mb-4">
                  <select 
                    value={produto.setorId} 
                    onChange={e => {
                      atualizarProduto(produto.idUnico, 'setorId', e.target.value)
                      atualizarProduto(produto.idUnico, 'marcaId', '') 
                    }} 
                    className="w-full h-11 bg-gray-50 border border-gray-200 rounded-xl text-gray-800 px-3 font-semibold text-xs outline-none focus:bg-white focus:border-blue-400"
                  >
                    <option value="">Setor...</option>
                    {setoresDoBanco.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
                  </select>

                  <select 
                    value={produto.marcaId} 
                    onChange={e => atualizarProduto(produto.idUnico, 'marcaId', e.target.value)}
                    disabled={!produto.setorId}
                    className="w-full h-11 bg-gray-50 border border-gray-200 rounded-xl text-gray-800 px-3 font-semibold text-xs outline-none focus:bg-white focus:border-blue-400 disabled:opacity-50"
                  >
                    <option value="">Marca...</option>
                    {marcasDisponiveisCard.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="relative">
                    <div className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400"><Hash size={12} /></div>
                    <input type="number" inputMode="numeric" placeholder="Qtd" value={produto.estoque} onChange={e => atualizarProduto(produto.idUnico, 'estoque', e.target.value)}
                      className="w-full h-10 bg-gray-50 border border-gray-200 rounded-lg text-gray-800 pl-6 pr-1 font-bold text-xs outline-none focus:bg-white focus:border-blue-400"
                    />
                  </div>
                  <div className="relative">
                    <div className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400"><DollarSign size={12} /></div>
                    <input type="text" inputMode="decimal" placeholder="Custo" value={produto.precoCusto} onChange={e => atualizarProduto(produto.idUnico, 'precoCusto', e.target.value)}
                      className="w-full h-10 bg-gray-50 border border-gray-200 rounded-lg text-gray-800 pl-6 pr-1 font-bold text-xs outline-none focus:bg-white focus:border-blue-400"
                    />
                  </div>
                  <div className="relative">
                    <div className="absolute left-2 top-1/2 -translate-y-1/2 text-green-500"><DollarSign size={12} /></div>
                    <input type="text" inputMode="decimal" placeholder="Venda" value={produto.precoVenda} onChange={e => atualizarProduto(produto.idUnico, 'precoVenda', e.target.value)}
                      className="w-full h-10 bg-green-50 border border-green-200 rounded-lg text-gray-800 pl-6 pr-1 font-bold text-xs outline-none focus:bg-white focus:border-green-400"
                    />
                  </div>
                </div>

                <div className="mt-3">
                  <div className="flex items-center justify-between mb-1 pl-0.5">
                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                      Validade (Opcional)
                    </label>
                    {produto.dataValidadeIA && (
                      <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                        Identificada pela IA — confira
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400"><Calendar size={13} /></div>
                    <input
                      type="date"
                      value={produto.dataValidade || ''}
                      onChange={e => atualizarProduto(produto.idUnico, 'dataValidade', e.target.value)}
                      className="w-full h-10 bg-gray-50 border border-gray-200 rounded-lg text-gray-800 pl-8 pr-2 font-semibold text-xs outline-none focus:bg-white focus:border-blue-400"
                    />
                  </div>
                </div>

              </div>
            )
          })}
        </div>

        <div className="fixed bottom-0 left-0 right-0 p-4 bg-white/80 backdrop-blur-md border-t border-gray-200 z-50">
          <div className="max-w-lg mx-auto flex gap-3">
            <button
              onClick={() => {
                if (tarefaNotaAtualId) markConsumedNotaId(tarefaNotaAtualId)
                setEtapa(1)
              }}
              className="px-5 py-4 bg-gray-100 text-gray-600 font-bold rounded-2xl hover:bg-gray-200 transition-colors"
            >
              Adicionar Mais
            </button>
            <button onClick={salvarLoteFinal} className="flex-1 py-4 font-bold text-white bg-[#1D1D1F] rounded-2xl shadow-xl hover:bg-black transition-transform active:scale-95 flex items-center justify-center gap-2">
              <PackagePlus size={20} /> Salvar Tudo ({produtosLote.filter((p) => !p.imagemInvalida).length})
            </button>
          </div>
        </div>

      </motion.div>
    )
  }

  return null
}