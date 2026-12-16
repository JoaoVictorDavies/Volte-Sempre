import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../services/supabase'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowLeft, ArrowRight, CheckCircle, Tag, FileText, Barcode, DollarSign, Hash, ChevronRight, PackagePlus, Camera, Check, X, Calendar, Layers, Plus, Sparkles, Trash2 } from 'lucide-react'
import LeitorCamera from '../components/LeitorCamera'
import { useAuth } from '../context/useAuth'
import { callIdempotentRpc } from '../services/idempotentRpc'
import { dispararNotificacao } from '../services/notificacoes'
import {
  buildVariantFullName,
  generateGradeCombinations,
  getGradePresetsForNiche,
} from '../../lib/gradeUtils'

const stepVariants = {
  initial: (dir) => ({ x: dir * 50, opacity: 0 }),
  animate: { x: 0, opacity: 1, transition: { duration: 0.32, ease: [0.25, 0.46, 0.45, 0.94] } },
  exit: (dir) => ({ x: dir * -50, opacity: 0, transition: { duration: 0.22, ease: [0.25, 0.46, 0.45, 0.94] } }),
}

function StepDots({ etapa, total }) {
  return (
    <div className="flex items-center justify-center gap-2 mb-8">
      {Array.from({ length: total }).map((_, i) => (
        <motion.div
          key={i}
          animate={{
            width: i + 1 === etapa ? 24 : 8,
            opacity: i + 1 <= etapa ? 1 : 0.25,
            backgroundColor: i + 1 <= etapa ? '#1D1D1F' : '#86868B',
          }}
          transition={{ duration: 0.3, ease: 'easeInOut' }}
          className="h-2 rounded-full"
        />
      ))}
    </div>
  )
}

function StepLabel({ children }) {
  return (
    <h2
      className="font-bold text-[#1D1D1F] mb-6 leading-snug"
      style={{ fontSize: 'clamp(1.2rem, 4vw, 1.5rem)', letterSpacing: '-0.02em' }}
    >
      {children}
    </h2>
  )
}

function SelectButton({ onClick, children, subtitle }) {
  return (
    <motion.button
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      className="group w-full flex items-center justify-between p-5 bg-[#F5F5F7] hover:bg-[#EBEBED] rounded-2xl text-left transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      <div>
        <p className="font-semibold text-[#1D1D1F] text-base">{children}</p>
        {subtitle && <p className="text-[#86868B] text-sm mt-0.5">{subtitle}</p>}
      </div>
      <ChevronRight size={18} strokeWidth={1.8} className="text-[#86868B] shrink-0 group-hover:translate-x-0.5 transition-transform duration-200" />
    </motion.button>
  )
}

function BackButton({ onClick, label = 'Voltar' }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5 text-sm text-[#86868B] hover:text-[#1D1D1F] font-medium transition-colors focus:outline-none focus-visible:underline"
    >
      <ArrowLeft size={15} strokeWidth={2} />
      {label}
    </button>
  )
}

function PrimaryButton({ onClick, disabled, children, icon: Icon = ArrowRight }) {
  return (
    <motion.button
      whileHover={{ scale: disabled ? 1 : 1.02 }}
      whileTap={{ scale: disabled ? 1 : 0.98 }}
      transition={{ type: 'spring', stiffness: 400, damping: 20 }}
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="w-full h-14 flex items-center justify-center gap-2 rounded-2xl font-semibold text-white text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 transition-opacity"
      style={{
        background: disabled ? '#C7C7CC' : '#1D1D1F',
        boxShadow: disabled ? 'none' : '0 8px 24px rgba(0,0,0,0.14)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        letterSpacing: '-0.01em',
      }}
    >
      {children}
      {Icon && <Icon size={18} strokeWidth={2} />}
    </motion.button>
  )
}

function StyledInput({ icon: Icon, label, ...props }) {
  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wide pl-1">
          {label}
        </label>
      )}
      <div className="relative">
        {Icon && (
          <div className="absolute left-4 top-1/2 -translate-y-1/2 text-[#86868B] pointer-events-none">
            <Icon size={17} strokeWidth={1.6} />
          </div>
        )}
        <input
          {...props}
          className={`w-full h-14 bg-white border border-gray-200 rounded-2xl text-[#1D1D1F] placeholder-[#C7C7CC] text-base
            focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent
            transition-all duration-200 disabled:opacity-50 disabled:bg-gray-50
            ${Icon ? 'pl-11 pr-4' : 'px-4'}`}
        />
      </div>
    </div>
  )
}

export default function CadastroProduto() {
  const navigate = useNavigate()
  const { profile } = useAuth()

  // Controle de Fluxo
  const [etapa, setEtapa] = useState(1)
  const [slideDirection, setSlideDirection] = useState(1)
  const [isLoteMode, setIsLoteMode] = useState(false)
  const [totalEtapas, setTotalEtapas] = useState(5)

  // Estados de Interface e Câmera
  const [carregando, setCarregando] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const [sucesso, setSucesso] = useState(false)

  const [cameraAtiva, setCameraAtiva] = useState(false)
  const [codigoLidoCamera, setCodigoLidoCamera] = useState(null)

  const travaCameraRef = useRef(false)

  // Dados do Banco
  const [setoresDoBanco, setSetoresDoBanco] = useState([])
  const [marcasDoBanco, setMarcasDoBanco] = useState([])
  const [produtoExistente, setProdutoExistente] = useState(null)

  const debounceRef = useRef(null)

  const [dados, setDados] = useState({
    setorId: '', setorNome: '', marcaId: '', marcaNome: '',
    tipo: 'solo', nome: '', precoCusto: '', precoVenda: '',
    estoque: '', codigoBarras: '', dataValidade: ''
  })

  // Configuração de grade e construtor de variações
  const [lojaConfig, setLojaConfig] = useState({ usa_grade_variacoes: false, nicho: '' })
  const [eixo1Nome, setEixo1Nome] = useState('Tamanho')
  const [eixo1Valores, setEixo1Valores] = useState('P, M, G, GG')
  const [eixo2Ativo, setEixo2Ativo] = useState(false)
  const [eixo2Nome, setEixo2Nome] = useState('Cor')
  const [eixo2Valores, setEixo2Valores] = useState('')
  const [variacoesGrade, setVariacoesGrade] = useState([])

  // === VALIDAÇÃO DE CAMPOS VAZIOS ===
  const formValido = isLoteMode
    ? (dados.estoque !== '' && dados.precoCusto !== '' && dados.precoVenda !== '')
    : dados.tipo === 'grade'
      ? (
        dados.nome.trim() !== ''
        && variacoesGrade.length > 0
        && variacoesGrade.every((v) => v.variacao_label.trim() !== '' && v.precoVenda !== '' && Number(v.precoVenda) >= 0)
      )
      : (dados.nome.trim() !== '' && dados.estoque !== '' && dados.precoCusto !== '' && dados.precoVenda !== '')

  useEffect(() => {
    if (!profile) return
    async function buscarSetoresELoja() {
      const [resSetores, resLoja] = await Promise.all([
        supabase.from('setores').select('*').eq('loja_id', profile.loja_id).order('nome'),
        supabase.from('lojas').select('usa_grade_variacoes, nicho').eq('id', profile.loja_id).maybeSingle(),
      ])
      if (resSetores.error) {
        console.error('Erro ao carregar setores:', resSetores.error)
      } else if (resSetores.data) {
        setSetoresDoBanco(resSetores.data)
      }
      if (!resLoja.error && resLoja.data) {
        setLojaConfig({
          usa_grade_variacoes: Boolean(resLoja.data.usa_grade_variacoes),
          nicho: resLoja.data.nicho || '',
        })
      }
    }
    buscarSetoresELoja()
  }, [profile])

  useEffect(() => {
    if (dados.setorId && profile) {
      async function buscarMarcas() {
        const { data, error } = await supabase.from('marcas').select('*')
          .eq('loja_id', profile.loja_id).eq('setor_id', dados.setorId).order('nome')
        if (error) {
          console.error('Erro ao carregar marcas:', error)
          return
        }
        if (data) setMarcasDoBanco(data)
      }
      buscarMarcas()
    }
  }, [dados.setorId, profile])

  const avancar = () => { setSlideDirection(1); setEtapa(e => e + 1) }
  const voltar = () => { setSlideDirection(-1); setEtapa(e => e - 1) }

  const handleBarcodeChange = (e) => {
    const codigo = e.target.value
    setDados(prev => ({ ...prev, codigoBarras: codigo }))

    if (debounceRef.current) clearTimeout(debounceRef.current)

    if (codigo.length >= 4) {
      setBuscando(true)
      debounceRef.current = setTimeout(async () => {
        const { data } = await supabase
          .from('produtos')
          .select('*, marcas(nome, setores(nome)), estoque_lotes(quantidade_atual)')
          .eq('loja_id', profile.loja_id)
          .eq('codigo_barras', codigo)
          .maybeSingle()

        if (data) {
          const estoqueTotal = data.estoque_lotes 
            ? data.estoque_lotes.reduce((acc, lote) => acc + (lote.quantidade_atual || 0), 0) 
            : 0;
          data.estoqueTotal = estoqueTotal;

          setProdutoExistente(data)
          setDados(prev => ({ ...prev, nome: data.nome, precoVenda: data.preco_venda }))
        } else {
          setProdutoExistente(null)
        }
        setBuscando(false)
      }, 400)
    } else {
      setProdutoExistente(null)
      setBuscando(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && produtoExistente) {
      iniciarModoLote()
    } else if (e.key === 'Enter' && !produtoExistente && dados.codigoBarras.length >= 4) {
      iniciarModoManual()
    }
  }

  const handleCameraSucesso = (codigo) => {
    if (travaCameraRef.current) return;
    travaCameraRef.current = true;
    setCodigoLidoCamera(codigo);
  }

  const confirmarCodigoLido = async () => {
    if (!profile) return
    setCameraAtiva(false)
    setDados(prev => ({ ...prev, codigoBarras: codigoLidoCamera }))
    setBuscando(true)

    const codigoFinal = codigoLidoCamera
    setCodigoLidoCamera(null)

    setTimeout(() => { travaCameraRef.current = false }, 400)

    const { data } = await supabase
      .from('produtos')
      .select('*, marcas(nome, setores(nome)), estoque_lotes(quantidade_atual)')
      .eq('loja_id', profile.loja_id)
      .eq('codigo_barras', codigoFinal)
      .maybeSingle()

    if (data) {
      const estoqueTotal = data.estoque_lotes 
        ? data.estoque_lotes.reduce((acc, lote) => acc + (lote.quantidade_atual || 0), 0) 
        : 0;
      data.estoqueTotal = estoqueTotal;

      setProdutoExistente(data)
      setDados(prev => ({ ...prev, codigoBarras: codigoFinal, nome: data.nome, precoVenda: data.preco_venda }))
    } else {
      setProdutoExistente(null)
    }
    setBuscando(false)
  }

  const iniciarModoLote = () => {
    setIsLoteMode(true)
    setTotalEtapas(2) 
    avancar()
  }

  const iniciarModoManual = () => {
    setIsLoteMode(false)
    setTotalEtapas(5) 
    avancar()
  }

  // ==========================================
  // LÓGICA DE GERAR CÓDIGO/SKU AUTOMÁTICO
  // ==========================================
  const gerarCodigoUnico = async () => {
    if (!profile) throw new Error('Perfil da loja não carregado.')
    let isUnique = false;
    let newCode = '';

    while (!isUnique) {
      // Gera um código de 12 dígitos, começando com '200' (Padrão para uso interno)
      // Perfeito para imprimir como código de barras Code 128 depois.
      newCode = '200' + Math.floor(100000000 + Math.random() * 900000000).toString();
      
      // Verifica se o código já existe no banco
      const { data } = await supabase
        .from('produtos')
        .select('id')
        .eq('loja_id', profile.loja_id)
        .eq('codigo_barras', newCode)
        .maybeSingle();
        
      // Se não retornou dados, o código é único e podemos sair do loop
      if (!data) {
        isUnique = true;
      }
    }
    return newCode;
  }

  const gerarCombinacoesGrade = (overrideEixo1Nome, overrideEixo1Valores, overrideEixo2Ativo, overrideEixo2Nome, overrideEixo2Valores) => {
    const e1N = overrideEixo1Nome ?? eixo1Nome
    const e1V = overrideEixo1Valores ?? eixo1Valores
    const e2Atv = overrideEixo2Ativo ?? eixo2Ativo
    const e2N = overrideEixo2Nome ?? eixo2Nome
    const e2V = overrideEixo2Valores ?? eixo2Valores

    const eixos = [{ nome: e1N || 'Variação', valores: e1V }]
    if (e2Atv && String(e2V || '').trim()) {
      eixos.push({ nome: e2N || 'Cor', valores: e2V })
    }

    const combos = generateGradeCombinations(eixos)
    const qtdPadrao = dados.estoque !== '' ? String(Math.max(0, parseInt(dados.estoque, 10) || 0)) : '1'
    const custoPadrao = dados.precoCusto !== '' ? dados.precoCusto : '0'
    const vendaPadrao = dados.precoVenda !== '' ? dados.precoVenda : ''

    setVariacoesGrade(
      combos.map((c, idx) => ({
        key: `${c.variacao_label}_${idx}`,
        variacao_label: c.variacao_label,
        atributos_grade: c.atributos_grade,
        estoque: qtdPadrao,
        precoCusto: custoPadrao,
        precoVenda: vendaPadrao,
        codigoBarras: '',
      })),
    )
  }

  const aplicarPresetGrade = (preset) => {
    if (preset.id === 'cores') {
      setEixo2Ativo(true)
      setEixo2Nome(preset.eixo)
      const valStr = preset.valores.slice(0, 4).join(', ')
      setEixo2Valores(valStr)
      gerarCombinacoesGrade(eixo1Nome, eixo1Valores, true, preset.eixo, valStr)
    } else {
      setEixo1Nome(preset.eixo)
      const valStr = preset.valores.join(', ')
      setEixo1Valores(valStr)
      gerarCombinacoesGrade(preset.eixo, valStr, eixo2Ativo, eixo2Nome, eixo2Valores)
    }
  }

  const iniciarCadastroGrade = () => {
    setDados((prev) => ({ ...prev, tipo: 'grade' }))
    if (variacoesGrade.length === 0) {
      const presets = getGradePresetsForNiche(lojaConfig.nicho)
      const primeiro = presets[0]
      if (primeiro) {
        setEixo1Nome(primeiro.eixo)
        const valStr = primeiro.valores.slice(0, 5).join(', ')
        setEixo1Valores(valStr)
        gerarCombinacoesGrade(primeiro.eixo, valStr, false, eixo2Nome, eixo2Valores)
      }
    }
    avancar()
  }

  async function finalizarCadastro() {
    if (!profile) {
      alert('Seu perfil de loja não foi carregado. Atualize a página e tente novamente.')
      return
    }
    setCarregando(true)
    try {
      if (!isLoteMode && dados.tipo === 'grade') {
        const variacoesPayload = variacoesGrade.map((v) => ({
          variacao_label: v.variacao_label.trim(),
          nome: buildVariantFullName(dados.nome.trim(), v.variacao_label.trim()),
          atributos_grade: v.atributos_grade,
          quantity: Math.max(0, parseInt(v.estoque, 10) || 0),
          unit_cost: Number((parseFloat(String(v.precoCusto || dados.precoCusto || '0').replace(',', '.')) || 0).toFixed(2)),
          unit_price: Number((parseFloat(String(v.precoVenda || dados.precoVenda || '0').replace(',', '.')) || 0).toFixed(2)),
          codigo_barras: v.codigoBarras?.trim() || null,
          data_validade: dados.dataValidade || null,
        }))

        const atributosPai = {
          [eixo1Nome || 'Variação']: variacoesPayload
            .map((v) => v.atributos_grade?.[eixo1Nome || 'Variação'])
            .filter(Boolean),
        }

        await callIdempotentRpc({
          userId: profile.id,
          operation: 'cadastrar_produto_grade',
          functionName: 'cadastrar_produto_grade',
          payload: {
            name: dados.nome.trim(),
            marca_id: dados.marcaId || null,
            unit_cost: Number((parseFloat(String(dados.precoCusto || '0').replace(',', '.')) || 0).toFixed(2)),
            unit_price: Number((parseFloat(String(dados.precoVenda || variacoesPayload[0]?.unit_price || '0').replace(',', '.')) || 0).toFixed(2)),
            atributos_grade: atributosPai,
            variacoes: variacoesPayload,
          },
        })

        setSucesso(true)
        const totalUnidades = variacoesPayload.reduce((acc, v) => acc + v.quantity, 0)
        void dispararNotificacao({
          modulo: 'cadastro_produto',
          categoria: 'cadastro',
          tone: 'info',
          subtitulo: 'Produto com grade cadastrado',
          titulo: `Grade cadastrada: ${dados.nome.trim()}`,
          mensagem: `${profile?.nome?.split(' ')[0] || 'Equipe'} criou ${variacoesPayload.length} variações (${totalUnidades} un.).`,
          url: '/estoque',
        })
        return
      }

      let codigoFinal = dados.codigoBarras?.trim()
      if (!isLoteMode && !codigoFinal) codigoFinal = await gerarCodigoUnico()

      await callIdempotentRpc({
        userId: profile.id,
        operation: 'entrada_estoque',
        functionName: 'registrar_entrada_estoque',
        payload: {
          product_id: isLoteMode ? produtoExistente?.id : null,
          name: isLoteMode ? null : dados.nome.trim(),
          tipo: isLoteMode ? null : dados.tipo,
          codigo_barras: isLoteMode ? null : codigoFinal,
          marca_id: isLoteMode ? null : (dados.marcaId || null),
          quantity: parseInt(dados.estoque, 10) || 0,
          unit_cost: Number((parseFloat(dados.precoCusto) || 0).toFixed(2)),
          unit_price: Number((parseFloat(dados.precoVenda) || 0).toFixed(2)),
          data_validade: dados.dataValidade || null,
        },
      })

      setSucesso(true)

      const nomeItem = isLoteMode ? (produtoExistente?.nome || 'Produto existente') : dados.nome.trim()
      const qtdEntrada = parseInt(dados.estoque, 10) || 0
      void dispararNotificacao({
        modulo: 'cadastro_produto',
        categoria: 'cadastro',
        tone: 'info',
        subtitulo: isLoteMode ? 'Novo lote registrado' : 'Novo produto cadastrado',
        titulo: isLoteMode ? `Lote adicionado: ${nomeItem}` : `Produto cadastrado: ${nomeItem}`,
        mensagem: `${profile?.nome?.split(' ')[0] || 'Equipe'} registrou ${qtdEntrada} un. no estoque.`,
        url: '/estoque',
      })
    } catch (error) {
      alert('Erro ao cadastrar: ' + error.message)
    } finally {
      setCarregando(false)
    }
  }

  const reiniciarFormulario = () => {
    setDados({
      setorId: '', setorNome: '', marcaId: '', marcaNome: '',
      tipo: 'solo', nome: '', precoCusto: '', precoVenda: '', estoque: '', codigoBarras: '', dataValidade: ''
    })
    setVariacoesGrade([])
    setEixo2Ativo(false)
    setEixo2Valores('')
    setProdutoExistente(null)
    setIsLoteMode(false)
    setSucesso(false)
    setEtapa(1)
  }

  if (sucesso) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] flex items-center justify-center px-4 py-12">
        <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.45 }}
          className="w-full max-w-sm bg-white rounded-3xl p-10 text-center shadow-xl"
        >
          <div className="flex justify-center mb-6">
            <div className="w-16 h-16 rounded-full bg-green-50 flex items-center justify-center">
              <CheckCircle size={34} strokeWidth={1.5} className="text-green-500" />
            </div>
          </div>
          <h2 className="font-bold text-[#1D1D1F] text-2xl mb-2 tracking-tight">
            {isLoteMode ? 'Lote adicionado!' : 'Produto salvo!'}
          </h2>
          <p className="text-[#86868B] text-sm mb-10">
            {isLoteMode ? 'As novas unidades já estão na fila do seu estoque.' : 'O produto foi cadastrado com sucesso.'}
          </p>
          <div className="flex flex-col gap-3">
            <PrimaryButton onClick={reiniciarFormulario} icon={null}>Cadastrar outro produto</PrimaryButton>
            <button onClick={() => navigate('/admin-home')} className="h-14 w-full rounded-2xl bg-[#F5F5F7] text-[#1D1D1F] font-semibold text-base hover:bg-[#EBEBED] transition-colors focus:outline-none">
              Voltar ao Painel
            </button>
          </div>
        </motion.div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#F5F5F7] flex flex-col items-center px-4 py-10 relative">

      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm mb-4 px-1">
        <p className="text-xs font-semibold tracking-widest text-[#86868B] uppercase">Cadastro Manual</p>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }}
        className="w-full max-w-sm bg-white rounded-3xl px-7 pt-8 pb-7" style={{ boxShadow: '0 4px 40px rgba(0,0,0,0.08)' }}
      >
        <StepDots etapa={etapa} total={totalEtapas} />

        <div className="overflow-hidden">
          <AnimatePresence mode="wait" custom={slideDirection}>

            {etapa === 1 && (
              <motion.div key="etapa1" custom={slideDirection} variants={stepVariants} initial="initial" animate="animate" exit="exit">
                <StepLabel>Identifique o Produto</StepLabel>

                <div className="flex items-start gap-2">
                  <StyledInput
                    icon={Barcode}
                    placeholder="Aponte a câmera para o código de barras ou digite..."
                    value={dados.codigoBarras}
                    onChange={handleBarcodeChange}
                    onKeyDown={handleKeyDown}
                    inputMode="numeric"
                    autoFocus
                  />
                  <button 
                    onClick={() => setCameraAtiva(true)}
                    className="h-14 px-5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl shadow-md flex items-center justify-center transition-transform active:scale-95 shrink-0"
                    title="Ativar Câmera"
                  >
                    <Camera size={24} />
                  </button>
                </div>

                <div className="mt-4 min-h-[120px]">
                  {buscando ? (
                    <div className="text-center py-6 text-blue-500 font-medium animate-pulse">Consultando acervo...</div>
                  ) : produtoExistente ? (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-green-50 p-5 rounded-2xl border border-green-200">
                      <div className="flex items-center gap-2 mb-3 text-green-700">
                        <CheckCircle size={20} /> <span className="font-bold">Produto Localizado!</span>
                      </div>

                      <p className="font-bold text-gray-800 text-lg leading-tight mb-3">{produtoExistente.nome}</p>

                      <div className="flex flex-col gap-2 text-sm text-gray-600 mb-5 bg-white p-3 rounded-xl border border-green-100 shadow-sm">
                        <div className="flex justify-between items-center">
                          <span className="font-medium text-gray-500">Preço:</span>
                          <span className="font-bold text-green-700">R$ {Number(produtoExistente.preco_venda).toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="font-medium text-gray-500">Unidades Registradas:</span>
                          <span className={`font-bold ${produtoExistente.estoqueTotal === 0 ? 'text-red-500' : 'text-gray-800'}`}>
                            {produtoExistente.estoqueTotal}
                          </span>
                        </div>
                        <div className="flex justify-between items-center border-t border-gray-100 pt-2 mt-1">
                          <span className="font-medium text-gray-500">Setor:</span>
                          <span className="font-semibold text-gray-700">{produtoExistente.marcas?.setores?.nome || 'N/A'}</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="font-medium text-gray-500">Marca:</span>
                          <span className="font-semibold text-gray-700">{produtoExistente.marcas?.nome || 'N/A'}</span>
                        </div>
                      </div>

                      <PrimaryButton onClick={iniciarModoLote} icon={PackagePlus}>Adicionar Estoque</PrimaryButton>
                    </motion.div>
                  ) : dados.codigoBarras.length >= 4 ? (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-blue-50 p-5 rounded-2xl border border-blue-100">
                      <p className="font-bold text-blue-800 mb-2">✨ Código Novo!</p>
                      <p className="text-sm text-blue-600 mb-4">Este produto ainda não existe no sistema.</p>
                      <PrimaryButton onClick={iniciarModoManual}>Cadastrar Produto</PrimaryButton>
                    </motion.div>
                  ) : null}
                </div>

                {!produtoExistente && (
                  <div className="mt-8 text-center">
                    <button onClick={() => { setDados({ ...dados, codigoBarras: '' }); iniciarModoManual(); }} className="text-[#86868B] text-sm font-medium hover:text-[#1D1D1F] transition-colors focus:outline-none">
                      Não possui código? Pular etapa
                    </button>
                  </div>
                )}
              </motion.div>
            )}

            {etapa === 2 && isLoteMode && (
              <motion.div key="etapaLote" custom={slideDirection} variants={stepVariants} initial="initial" animate="animate" exit="exit">
                <StepLabel>Nova Remessa</StepLabel>

                <div className="bg-[#F5F5F7] p-4 rounded-xl mb-6 border border-gray-200">
                  <p className="text-xs text-[#86868B] uppercase tracking-wider font-bold mb-1">Produto</p>
                  <p className="font-bold text-[#1D1D1F]">{dados.nome}</p>
                </div>

                <div className="flex flex-col gap-4">
                  <StyledInput
                    icon={Hash} label="Unidades entrando" type="number" placeholder="0" inputMode="numeric"
                    value={dados.estoque} onChange={e => setDados({ ...dados, estoque: e.target.value })}
                  />
                  <StyledInput
                    icon={DollarSign} label="Custo Unitário (R$)" type="number" placeholder="0,00" inputMode="decimal"
                    value={dados.precoCusto} onChange={e => setDados({ ...dados, precoCusto: e.target.value })}
                  />
                  <StyledInput
                    icon={Tag} label="Atualizar Preço de Venda?" type="number" placeholder="0,00" inputMode="decimal"
                    value={dados.precoVenda} onChange={e => setDados({ ...dados, precoVenda: e.target.value })}
                  />
                  <StyledInput
                    icon={Calendar} label="Data de Validade (Opcional)" type="date"
                    value={dados.dataValidade} onChange={e => setDados({ ...dados, dataValidade: e.target.value })}
                  />

                  <div className="mt-4">
                    <PrimaryButton onClick={finalizarCadastro} disabled={carregando || !formValido} icon={carregando ? null : CheckCircle}>
                      {carregando ? 'Salvando…' : 'Finalizar Adição'}
                    </PrimaryButton>
                  </div>
                </div>

                <div className="mt-5">
                  <BackButton 
                    onClick={() => { 
                      setProdutoExistente(null); 
                      setDados(prev => ({ ...prev, codigoBarras: '' })); 
                      voltar(); 
                    }} 
                    label="Voltar ao Leitor" 
                  />
                </div>
              </motion.div>
            )}

            {etapa === 2 && !isLoteMode && (
              <motion.div key="etapa2" custom={slideDirection} variants={stepVariants} initial="initial" animate="animate" exit="exit">
                <StepLabel>Em qual setor se encaixa?</StepLabel>
                <div className="flex flex-col gap-3">
                  {setoresDoBanco.map(s => (
                    <SelectButton key={s.id} onClick={() => { setDados({ ...dados, setorId: s.id, setorNome: s.nome }); avancar() }}>
                      {s.nome}
                    </SelectButton>
                  ))}
                </div>
                <div className="mt-6"><BackButton onClick={voltar} label="Voltar" /></div>
              </motion.div>
            )}

            {etapa === 3 && !isLoteMode && (
              <motion.div key="etapa3" custom={slideDirection} variants={stepVariants} initial="initial" animate="animate" exit="exit">
                <StepLabel>Qual a marca de {dados.setorNome}?</StepLabel>
                <div className="flex flex-col gap-3">
                  {marcasDoBanco.map(m => (
                    <SelectButton key={m.id} onClick={() => { setDados({ ...dados, marcaId: m.id, marcaNome: m.nome }); avancar() }}>
                      {m.nome}
                    </SelectButton>
                  ))}
                  {marcasDoBanco.length === 0 && <p className="text-[#86868B] text-sm text-center py-4">Nenhuma marca cadastrada.</p>}
                </div>
                <div className="mt-6"><BackButton onClick={voltar} label="Voltar para Setores" /></div>
              </motion.div>
            )}

            {etapa === 4 && !isLoteMode && (
              <motion.div key="etapa4" custom={slideDirection} variants={stepVariants} initial="initial" animate="animate" exit="exit">
                <StepLabel>Como esse item é vendido?</StepLabel>
                <div className="flex flex-col gap-3">
                  <SelectButton onClick={() => { setDados({ ...dados, tipo: 'solo' }); avancar() }} subtitle="Item individual na prateleira.">
                    Produto Solo
                  </SelectButton>
                  <SelectButton onClick={iniciarCadastroGrade} subtitle="Tamanhos, cores, numerações ou voltagem em um só produto.">
                    <span className="inline-flex items-center gap-2 flex-wrap">
                      <span>Produto com Grade / Variações</span>
                      {lojaConfig.usa_grade_variacoes && (
                        <span className="text-[10px] uppercase tracking-wider font-bold bg-[#FFD60A] text-[#1D1D1F] px-2 py-0.5 rounded-full">
                          Ideal para seu segmento
                        </span>
                      )}
                    </span>
                  </SelectButton>
                  <SelectButton onClick={() => { setDados({ ...dados, tipo: 'kit_fixo' }); avancar() }} subtitle="Conjunto pronto da marca.">
                    Kit Fixo
                  </SelectButton>
                </div>
                <div className="mt-6"><BackButton onClick={voltar} label="Voltar para Marcas" /></div>
              </motion.div>
            )}

            {etapa === 5 && !isLoteMode && dados.tipo !== 'grade' && (
              <motion.div key="etapa5" custom={slideDirection} variants={stepVariants} initial="initial" animate="animate" exit="exit">
                <StepLabel>Informações Finais</StepLabel>

                <div className="flex flex-col gap-4">
                  <StyledInput icon={FileText} label="Nome do Produto" placeholder="Ex: Colônia Volte 100ml" value={dados.nome} onChange={e => setDados({ ...dados, nome: e.target.value })} />
                  <StyledInput icon={Hash} label="Estoque Inicial" type="number" placeholder="0" inputMode="numeric" value={dados.estoque} onChange={e => setDados({ ...dados, estoque: e.target.value })} />
                  <StyledInput icon={DollarSign} label="Custo Unitário (R$)" type="number" placeholder="0,00" inputMode="decimal" value={dados.precoCusto} onChange={e => setDados({ ...dados, precoCusto: e.target.value })} />
                  <StyledInput icon={Tag} label="Preço de Venda (R$)" type="number" placeholder="0,00" inputMode="decimal" value={dados.precoVenda} onChange={e => setDados({ ...dados, precoVenda: e.target.value })} />
                  <StyledInput icon={Calendar} label="Data de Validade (Opcional)" type="date" value={dados.dataValidade} onChange={e => setDados({ ...dados, dataValidade: e.target.value })} />

                  <div className="mt-2">
                    <PrimaryButton onClick={finalizarCadastro} disabled={carregando || !formValido} icon={carregando ? null : CheckCircle}>
                      {carregando ? 'Salvando…' : 'Finalizar Cadastro'}
                    </PrimaryButton>
                  </div>
                </div>

                <div className="mt-5">
                  <BackButton onClick={voltar} label="Voltar para Tipo" />
                </div>
              </motion.div>
            )}

            {etapa === 5 && !isLoteMode && dados.tipo === 'grade' && (
              <motion.div key="etapa5grade" custom={slideDirection} variants={stepVariants} initial="initial" animate="animate" exit="exit">
                <StepLabel>Construtor de Grade e Variações</StepLabel>

                <div className="flex flex-col gap-4">
                  <StyledInput
                    icon={Layers}
                    label="Nome do Produto Pai"
                    placeholder="Ex: Bermuda Linho Slim ou Tênis Urbano"
                    value={dados.nome}
                    onChange={(e) => setDados({ ...dados, nome: e.target.value })}
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <StyledInput
                      icon={DollarSign}
                      label="Custo Padrão (R$)"
                      type="number"
                      placeholder="0,00"
                      inputMode="decimal"
                      value={dados.precoCusto}
                      onChange={(e) => {
                        const val = e.target.value
                        setDados({ ...dados, precoCusto: val })
                        setVariacoesGrade((prev) => prev.map((v) => ({ ...v, precoCusto: val })))
                      }}
                    />
                    <StyledInput
                      icon={Tag}
                      label="Preço Padrão (R$)"
                      type="number"
                      placeholder="0,00"
                      inputMode="decimal"
                      value={dados.precoVenda}
                      onChange={(e) => {
                        const val = e.target.value
                        setDados({ ...dados, precoVenda: val })
                        setVariacoesGrade((prev) => prev.map((v) => ({ ...v, precoVenda: val })))
                      }}
                    />
                    <StyledInput
                      icon={Hash}
                      label="Qtd por variação"
                      type="number"
                      placeholder="1"
                      inputMode="numeric"
                      value={dados.estoque}
                      onChange={(e) => {
                        const val = e.target.value
                        setDados({ ...dados, estoque: val })
                        if (val !== '') {
                          setVariacoesGrade((prev) => prev.map((v) => ({ ...v, estoque: val })))
                        }
                      }}
                    />
                  </div>

                  <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#1D1D1F] flex items-center gap-1.5">
                        <Sparkles size={13} /> Modelos rápidos de grade
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {getGradePresetsForNiche(lojaConfig.nicho).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => aplicarPresetGrade(preset)}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-black/[0.08] hover:border-[#1D1D1F] text-xs font-semibold text-[#1D1D1F] transition-colors"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">Atributo 1</label>
                        <input
                          type="text"
                          value={eixo1Nome}
                          onChange={(e) => setEixo1Nome(e.target.value)}
                          placeholder="Ex: Tamanho"
                          className="w-full px-3 py-2 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">
                          Valores (ex: P ao GG ou 34, 36, 38)
                        </label>
                        <input
                          type="text"
                          value={eixo1Valores}
                          onChange={(e) => setEixo1Valores(e.target.value)}
                          placeholder="P, M, G, GG ou 34 ao 40"
                          className="w-full px-3 py-2 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F]"
                        />
                      </div>
                    </div>

                    {eixo2Ativo ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">Atributo 2</label>
                          <input
                            type="text"
                            value={eixo2Nome}
                            onChange={(e) => setEixo2Nome(e.target.value)}
                            placeholder="Ex: Cor"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F]"
                          />
                        </div>
                        <div className="sm:col-span-2 flex gap-2 items-end">
                          <div className="flex-1">
                            <label className="block text-[10px] font-bold uppercase text-[#6E6E73] mb-1">Valores combinados</label>
                            <input
                              type="text"
                              value={eixo2Valores}
                              onChange={(e) => setEixo2Valores(e.target.value)}
                              placeholder="Preta, Branca, Azul"
                              className="w-full px-3 py-2 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEixo2Ativo(false)
                              setEixo2Valores('')
                              gerarCombinacoesGrade(eixo1Nome, eixo1Valores, false, eixo2Nome, '')
                            }}
                            className="p-2 rounded-xl bg-white border border-black/[0.08] text-[#6E6E73] hover:text-rose-600"
                            title="Remover 2º atributo"
                          >
                            <X size={15} />
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {!eixo2Ativo ? (
                        <button
                          type="button"
                          onClick={() => setEixo2Ativo(true)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D1D1F] hover:underline"
                        >
                          <Plus size={13} /> Combinar com 2º atributo (ex: Cor)
                        </button>
                      ) : <span />}
                      <button
                        type="button"
                        onClick={() => gerarCombinacoesGrade()}
                        className="px-3.5 py-2 rounded-xl bg-[#1D1D1F] text-white text-xs font-bold hover:bg-black transition-colors"
                      >
                        Gerar Variações ({variacoesGrade.length})
                      </button>
                    </div>
                  </div>

                  {variacoesGrade.length > 0 && (
                    <div className="rounded-2xl border border-black/[0.08] bg-white overflow-hidden">
                      <div className="px-3.5 py-2.5 bg-[#FAFAFA] border-b border-black/[0.06] flex justify-between items-center">
                        <span className="text-xs font-bold text-[#1D1D1F]">
                          {variacoesGrade.length} variações prontas
                        </span>
                        <span className="text-[11px] text-[#6E6E73]">
                          Edite quantidade, preço ou EAN individualmente
                        </span>
                      </div>
                      <div className="max-h-64 overflow-y-auto divide-y divide-black/[0.06]">
                        {variacoesGrade.map((item, idx) => (
                          <div key={item.key} className="p-2.5 grid grid-cols-12 gap-2 items-center text-xs">
                            <div className="col-span-4 font-bold text-[#1D1D1F] truncate" title={item.variacao_label}>
                              {item.variacao_label}
                            </div>
                            <div className="col-span-2">
                              <input
                                type="number"
                                min="0"
                                title="Estoque"
                                placeholder="Qtd"
                                value={item.estoque}
                                onChange={(e) => {
                                  const v = e.target.value
                                  setVariacoesGrade((prev) => prev.map((row, i) => (i === idx ? { ...row, estoque: v } : row)))
                                }}
                                className="w-full px-2 py-1.5 rounded-lg border border-black/[0.1] text-center font-semibold"
                              />
                            </div>
                            <div className="col-span-2">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                title="Preço Venda (R$)"
                                placeholder="R$"
                                value={item.precoVenda}
                                onChange={(e) => {
                                  const v = e.target.value
                                  setVariacoesGrade((prev) => prev.map((row, i) => (i === idx ? { ...row, precoVenda: v } : row)))
                                }}
                                className="w-full px-2 py-1.5 rounded-lg border border-black/[0.1] text-right font-semibold"
                              />
                            </div>
                            <div className="col-span-3">
                              <input
                                type="text"
                                title="Código de barras (opcional)"
                                placeholder="EAN opc."
                                value={item.codigoBarras}
                                onChange={(e) => {
                                  const v = e.target.value
                                  setVariacoesGrade((prev) => prev.map((row, i) => (i === idx ? { ...row, codigoBarras: v } : row)))
                                }}
                                className="w-full px-2 py-1.5 rounded-lg border border-black/[0.1] font-mono text-[11px]"
                              />
                            </div>
                            <div className="col-span-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() => setVariacoesGrade((prev) => prev.filter((_, i) => i !== idx))}
                                className="p-1 text-[#86868B] hover:text-rose-600"
                                title="Remover variação"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="mt-2">
                    <PrimaryButton onClick={finalizarCadastro} disabled={carregando || !formValido} icon={carregando ? null : CheckCircle}>
                      {carregando ? 'Salvando grade…' : `Finalizar Grade (${variacoesGrade.length})`}
                    </PrimaryButton>
                  </div>
                </div>

                <div className="mt-5">
                  <BackButton onClick={voltar} label="Voltar para Tipo" />
                </div>
              </motion.div>
            )}

          </AnimatePresence>
        </div>
      </motion.div>

      {/* =========================================
          MODAL DA CÂMERA DE CADASTRO
          ========================================= */}
      {cameraAtiva && (
        <div className="fixed inset-0 z-[500] bg-black">
          {!codigoLidoCamera ? (
            <LeitorCamera
              onSucesso={handleCameraSucesso}
              onFechar={() => {
                setCameraAtiva(false);
                travaCameraRef.current = false;
              }}
            />
          ) : (
            <div className="absolute inset-0 z-[600] bg-black/85 backdrop-blur-sm flex flex-col justify-center items-center p-6 animate-in zoom-in-95 duration-150">
              <div className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl text-center border border-gray-100 relative">
                <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center text-blue-600 mx-auto mb-5 shadow-inner">
                  <Barcode size={32} />
                </div>

                <h3 className="font-mono text-xs uppercase tracking-widest text-gray-400 font-bold mb-1">Código Lido</h3>
                <p className="text-3xl font-extrabold text-[#1D1D1F] mb-8 tracking-wider">{codigoLidoCamera}</p>

                <div className="flex flex-col gap-3">
                  <button 
                    onClick={confirmarCodigoLido} 
                    className="w-full py-5 font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-xl shadow-blue-500/30 transition-all flex items-center justify-center gap-2 text-lg active:scale-95"
                  >
                    <Check size={24} /> OK (Avançar)
                  </button>

                  <div className="grid grid-cols-2 gap-3 mt-2">
                    <button 
                      onClick={() => {
                        setCodigoLidoCamera(null);
                        setTimeout(() => { travaCameraRef.current = false }, 400);
                      }} 
                      className="py-4 font-bold text-gray-500 bg-gray-100 rounded-xl hover:bg-gray-200 transition-colors flex items-center justify-center gap-1.5 active:scale-95"
                    >
                      <X size={18} /> Refazer
                    </button>
                    <button 
                      onClick={() => { 
                        setCodigoLidoCamera(null); 
                        setCameraAtiva(false); 
                        travaCameraRef.current = false;
                      }} 
                      className="py-4 font-bold text-white bg-red-500 rounded-xl hover:bg-red-600 transition-colors flex items-center justify-center gap-1.5 active:scale-95"
                    >
                      <ArrowLeft size={18} /> Voltar
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

    </div>
  )
}