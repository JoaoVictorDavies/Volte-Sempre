import { useState } from 'react'
import { Building2, Check, CheckCircle2, Clock, CreditCard, Link2, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { authorizedFetch } from '../../services/apiAuth'
import AsaasPosCriacaoCard from './AsaasPosCriacaoCard'

const STATUS_BADGES = {
  nao_configurada: {
    label: 'Não configurada',
    cls: 'bg-gray-100 text-[#6E6E73]',
  },
  em_analise: {
    label: 'Em análise no Asaas',
    cls: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  aprovada: {
    label: 'Aprovada para receber',
    cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  },
  rejeitada: {
    label: 'Pendência de aprovação',
    cls: 'bg-rose-50 text-rose-700 border border-rose-200',
  },
}

export default function SiteRecebimentosTab({
  asaasConta,
  lojaNome = '',
  ownerEmail = '',
  splitPercentual = 5,
  contexto = 'site',
  onAtualizado,
}) {
  const isLinkContext = contexto === 'cobranca_link'
  const [modo, setModo] = useState('subconta') // 'subconta' | 'wallet'
  const [enviando, setEnviando] = useState(false)
  const [atualizandoStatus, setAtualizandoStatus] = useState(false)
  const [erro, setErro] = useState('')
  const [sucesso, setSucesso] = useState('')

  const [subForm, setSubForm] = useState({
    nome_titular: asaasConta?.nome_titular || lojaNome || '',
    email_titular: asaasConta?.email_titular || ownerEmail || '',
    cpf_cnpj: asaasConta?.cpf_cnpj || '',
    telefone: asaasConta?.telefone || '',
    birth_date: '',
    company_type: 'MEI',
    income_value: '5000',
    postal_code: '',
    address: '',
    address_number: '',
    province: '',
  })

  const [walletForm, setWalletForm] = useState({
    wallet_id: asaasConta?.asaas_wallet_id || '',
    api_key: '',
    nome_titular: asaasConta?.nome_titular || lojaNome || '',
    cpf_cnpj: asaasConta?.cpf_cnpj || '',
  })

  const statusInfo = STATUS_BADGES[asaasConta?.status_aprovacao || 'nao_configurada'] || STATUS_BADGES.nao_configurada
  const cpfDigits = String(subForm.cpf_cnpj || '').replace(/\D/g, '')

  const handleCriarSubconta = async (e) => {
    e.preventDefault()
    if (enviando) return
    setErro('')
    setSucesso('')
    setEnviando(true)
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'asaas_criar_subconta',
          ...subForm,
          income_value: Number(subForm.income_value || 5000),
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível criar a subconta Asaas.')
      setSucesso('Subconta Asaas criada e vinculada! Acompanhe abaixo o status de aprovação cadastral.')
      await onAtualizado?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao criar subconta Asaas.')
    } finally {
      setEnviando(false)
    }
  }

  const handleVincularWallet = async (e) => {
    e.preventDefault()
    if (enviando) return
    setErro('')
    setSucesso('')
    setEnviando(true)
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'asaas_vincular_subconta',
          ...walletForm,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível vincular a wallet Asaas.')
      setSucesso('Wallet Asaas vinculada com sucesso aos recebimentos do site!')
      await onAtualizado?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao vincular conta Asaas.')
    } finally {
      setEnviando(false)
    }
  }

  const handleAtualizarStatus = async () => {
    if (atualizandoStatus) return
    setErro('')
    setSucesso('')
    setAtualizandoStatus(true)
    try {
      const response = await authorizedFetch('/api/site-gerenciar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'asaas_atualizar_status' }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data?.error || 'Não foi possível consultar o status no Asaas.')
      if (data?.info) setSucesso(data.info)
      else setSucesso('Status sincronizado diretamente com o Asaas!')
      await onAtualizado?.()
    } catch (error) {
      setErro(error?.message || 'Erro ao consultar status no Asaas.')
    } finally {
      setAtualizandoStatus(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Resumo da Subconta Atual */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#1D1D1F] text-[#FFD60A] flex items-center justify-center shrink-0">
              <CreditCard size={20} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#1D1D1F]">Recebimentos Online (Subconta Asaas)</h2>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusInfo.cls}`}>
                  {statusInfo.label}
                </span>
              </div>
              <p className="text-xs text-[#6E6E73] mt-1 leading-relaxed">
                {isLinkContext
                  ? <>As cobranças por link (PDV e Fiado) e vendas online via Pix e Cartão de Crédito caem diretamente na sua conta Asaas, com taxa única Volte de <strong>{splitPercentual}%</strong> (que você pode absorver ou repassar ao cliente).</>
                  : <>As vendas via Pix e Cartão de Crédito do seu site caem diretamente na sua conta Asaas, com repasse automático da taxa única Volte de <strong>{splitPercentual}%</strong>.</>}
              </p>
            </div>
          </div>

          {asaasConta?.recebimento_pronto && (
            <button
              type="button"
              disabled={atualizandoStatus}
              onClick={() => void handleAtualizarStatus()}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-black/[0.1] bg-[#F5F5F7] hover:bg-gray-200 px-4 py-2.5 text-xs font-bold text-[#1D1D1F] shrink-0 cursor-pointer"
            >
              {atualizandoStatus ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              <span>Atualizar status</span>
            </button>
          )}
        </div>

        {asaasConta?.recebimento_pronto && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="rounded-2xl bg-[#F5F5F7] p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86868B]">Titular</p>
              <p className="text-xs font-bold text-[#1D1D1F] mt-1 truncate">
                {asaasConta.nome_titular || 'Configurado'}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F5F5F7] p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#86868B]">Wallet ID</p>
              <p className="text-xs font-mono font-semibold text-[#1D1D1F] mt-1 truncate">
                {asaasConta.asaas_wallet_id || 'Vinculada'}
              </p>
            </div>
            <div className="rounded-2xl bg-[#FFFDF2] border border-[#F4D03F]/70 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9B7413]">Split Volte!Sempre</p>
              <p className="text-xs font-bold text-[#1D1D1F] mt-1 flex items-center gap-1">
                <ShieldCheck size={13} className="text-emerald-600" />
                {splitPercentual}% automático por pedido pago
              </p>
            </div>
          </div>
        )}
      </div>

      {asaasConta?.recebimento_pronto && (
        <AsaasPosCriacaoCard statusAprovacao={asaasConta.status_aprovacao} contexto={contexto} />
      )}

      {/* Transparência comercial clara antes da ativação (taxa única 5%, zero mensalidade extra) */}
      <div className="rounded-3xl border border-[#F4D03F] bg-[#FFFDF2] p-5 sm:p-6 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1D1D1F] px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#FFD60A]">
            <ShieldCheck size={12} /> {isLinkContext ? 'Condição transparente da Cobrança por Link' : 'Condição transparente do Site Próprio'}
          </span>
          <span className="text-xs font-bold text-[#1D1D1F]">Sem mensalidade adicional</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-2xl bg-white border border-black/[0.06] p-3.5">
            <p className="font-bold text-[#1D1D1F]">{isLinkContext ? 'Zero mensalidade pela função' : 'Zero mensalidade pelo site'}</p>
            <p className="text-[#6E6E73] mt-1 leading-relaxed">
              {isLinkContext
                ? 'Ativar e gerar links de cobrança no PDV e no Fiado não gera nenhuma mensalidade extra além do seu plano atual.'
                : 'Criar, manter e publicar a vitrine da loja não gera nenhuma cobrança mensal extra além do seu plano atual.'}
            </p>
          </div>
          <div className="rounded-2xl bg-white border border-black/[0.06] p-3.5">
            <p className="font-bold text-[#1D1D1F]">Taxa única de {splitPercentual}% por venda paga</p>
            <p className="text-[#6E6E73] mt-1 leading-relaxed">
              {isLinkContext
                ? `Cobra-se apenas ${splitPercentual}% sobre cada link pago — e na hora de gerar você escolhe se absorve ou repassa ao cliente.`
                : `É cobrada apenas uma taxa única de ${splitPercentual}% sobre cada pedido efetivamente pago no site (descontada direto no split).`}
            </p>
          </div>
          <div className="rounded-2xl bg-white border border-black/[0.06] p-3.5">
            <p className="font-bold text-[#1D1D1F]">A Volte paga as taxas do Asaas</p>
            <p className="text-[#6E6E73] mt-1 leading-relaxed">
              As tarifas de processamento do Asaas ficam por conta da Volte!Sempre — sem custos escondidos para a sua loja.
            </p>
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
          <CheckCircle2 size={15} /> {sucesso}
        </div>
      )}

      {/* Alternância: Criar Subconta Asaas vs Vincular Wallet Existente */}
      <div className="bg-white rounded-3xl border border-black/[0.06] p-6 shadow-2xs space-y-5">
        <div className="inline-flex rounded-2xl bg-[#F5F5F7] p-1 border border-black/[0.06]">
          <button
            type="button"
            onClick={() => setModo('subconta')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
              modo === 'subconta' ? 'bg-[#1D1D1F] text-[#FFD60A]' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            <Building2 size={14} /> Criar nova subconta Asaas
          </button>
          <button
            type="button"
            onClick={() => setModo('wallet')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
              modo === 'wallet' ? 'bg-[#1D1D1F] text-[#FFD60A]' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            <Link2 size={14} /> Já tenho Wallet ID Asaas
          </button>
        </div>

        {modo === 'subconta' ? (
          <form onSubmit={handleCriarSubconta} className="space-y-4">
            <p className="text-xs text-[#6E6E73]">
              Preencha os dados cadastrais do responsável para abrir a subconta comercial no Asaas e liberar checkout online automaticamente.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Nome ou Razão Social *</label>
                <input
                  type="text"
                  required
                  value={subForm.nome_titular}
                  onChange={(e) => setSubForm((p) => ({ ...p, nome_titular: e.target.value }))}
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">E-mail da conta Asaas *</label>
                <input
                  type="email"
                  required
                  value={subForm.email_titular}
                  onChange={(e) => setSubForm((p) => ({ ...p, email_titular: e.target.value }))}
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">CPF ou CNPJ *</label>
                <input
                  type="text"
                  required
                  value={subForm.cpf_cnpj}
                  onChange={(e) => setSubForm((p) => ({ ...p, cpf_cnpj: e.target.value }))}
                  placeholder="Somente números"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm font-mono outline-none focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Celular / WhatsApp *</label>
                <input
                  type="text"
                  required
                  value={subForm.telefone}
                  onChange={(e) => setSubForm((p) => ({ ...p, telefone: e.target.value }))}
                  placeholder="41999999999"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>

              {cpfDigits.length === 14 ? (
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Tipo societário *</label>
                  <select
                    value={subForm.company_type}
                    onChange={(e) => setSubForm((p) => ({ ...p, company_type: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                  >
                    <option value="MEI">MEI</option>
                    <option value="LIMITED">LTDA</option>
                    <option value="INDIVIDUAL">EI</option>
                    <option value="ASSOCIATION">Associação</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Data de nascimento (PF)</label>
                  <input
                    type="date"
                    value={subForm.birth_date}
                    onChange={(e) => setSubForm((p) => ({ ...p, birth_date: e.target.value }))}
                    className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Faturamento mensal estimado (R$) *</label>
                <input
                  type="number"
                  min="500"
                  required
                  value={subForm.income_value}
                  onChange={(e) => setSubForm((p) => ({ ...p, income_value: e.target.value }))}
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">CEP *</label>
                <input
                  type="text"
                  required
                  value={subForm.postal_code}
                  onChange={(e) => setSubForm((p) => ({ ...p, postal_code: e.target.value }))}
                  placeholder="80000000"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm font-mono outline-none focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Endereço (Rua/Av.) *</label>
                <input
                  type="text"
                  required
                  value={subForm.address}
                  onChange={(e) => setSubForm((p) => ({ ...p, address: e.target.value }))}
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Número *</label>
                <input
                  type="text"
                  required
                  value={subForm.address_number}
                  onChange={(e) => setSubForm((p) => ({ ...p, address_number: e.target.value }))}
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Bairro *</label>
                <input
                  type="text"
                  required
                  value={subForm.province}
                  onChange={(e) => setSubForm((p) => ({ ...p, province: e.target.value }))}
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <p className="text-[11px] text-[#6E6E73] flex items-center gap-1.5">
                <Clock size={12} /> O Asaas valida os dados cadastrais para liberar saques via Pix/TED.
              </p>
              <button
                type="submit"
                disabled={enviando}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-3 text-xs font-bold text-[#FFD60A] shrink-0 cursor-pointer disabled:opacity-50"
              >
                {enviando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                <span>{enviando ? 'Criando subconta...' : 'Criar e ativar subconta'}</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVincularWallet} className="space-y-4">
            <p className="text-xs text-[#6E6E73]">
              Caso você já possua uma conta ou subconta Asaas ativa, informe o Wallet ID para receber automaticamente os pedidos do site via split.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Wallet ID Asaas *</label>
                <input
                  type="text"
                  required
                  value={walletForm.wallet_id}
                  onChange={(e) => setWalletForm((p) => ({ ...p, wallet_id: e.target.value }))}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm font-mono outline-none focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">API Key da Subconta (opcional)</label>
                <input
                  type="password"
                  value={walletForm.api_key}
                  onChange={(e) => setWalletForm((p) => ({ ...p, api_key: e.target.value }))}
                  placeholder="Deixe vazio se não possuir"
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm font-mono outline-none focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">Nome do titular</label>
                <input
                  type="text"
                  value={walletForm.nome_titular}
                  onChange={(e) => setWalletForm((p) => ({ ...p, nome_titular: e.target.value }))}
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm outline-none focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#1D1D1F] mb-1">CPF/CNPJ do titular</label>
                <input
                  type="text"
                  value={walletForm.cpf_cnpj}
                  onChange={(e) => setWalletForm((p) => ({ ...p, cpf_cnpj: e.target.value }))}
                  className="w-full rounded-xl border border-black/[0.1] bg-[#F5F5F7] px-3 py-2 text-sm font-mono outline-none focus:bg-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={enviando}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#1D1D1F] hover:bg-black px-5 py-3 text-xs font-bold text-[#FFD60A] cursor-pointer disabled:opacity-50"
              >
                {enviando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                <span>Vincular conta Asaas</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
