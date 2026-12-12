import { useState } from 'react'
import { Check, CheckCircle2, Loader2, X, AlertCircle } from 'lucide-react'

const TYPE_LABELS = {
  criar_setor: 'Novo Setor',
  criar_marca: 'Nova Marca',
  cadastrar_produto: 'Novo Produto + Lote',
  atualizar_produto: 'Atualização Pontual',
}

export default function AgenteVolteActionCard({
  action,
  status,
  errorMessage,
  setores,
  marcas,
  onConfirm,
  onCancel,
}) {
  const [draft, setDraft] = useState(() => ({
    ...action.data,
    setor_mode: action.data?.novo_setor_nome ? '__novo__' : (action.data?.setor_id || ''),
    marca_mode: action.data?.nova_marca_nome ? '__novo__' : (action.data?.marca_id || ''),
  }))

  const isLocked = status !== 'pendente'
  const marcasDoSetor = draft.setor_mode && draft.setor_mode !== '__novo__'
    ? marcas.filter((m) => m.setor_id === draft.setor_mode)
    : marcas

  const updateField = (field, value) => {
    setDraft((prev) => ({ ...prev, [field]: value }))
  }

  const handleConfirm = () => {
    const payloadData = { ...draft }
    if (draft.setor_mode === '__novo__') {
      payloadData.setor_id = null
      payloadData.novo_setor_nome = (draft.novo_setor_nome || '').trim() || null
    } else {
      payloadData.setor_id = draft.setor_mode || null
      payloadData.novo_setor_nome = null
    }

    if (draft.marca_mode === '__novo__') {
      payloadData.marca_id = null
      payloadData.nova_marca_nome = (draft.nova_marca_nome || '').trim() || null
    } else {
      payloadData.marca_id = draft.marca_mode || null
      payloadData.nova_marca_nome = null
    }

    delete payloadData.setor_mode
    delete payloadData.marca_mode

    onConfirm({
      ...action,
      data: payloadData,
    })
  }

  const setorSelecionadoNome = draft.setor_mode === '__novo__'
    ? draft.novo_setor_nome || 'Novo setor'
    : setores.find((s) => s.id === draft.setor_mode)?.nome || 'Não definido'

  const marcaSelecionadaNome = draft.marca_mode === '__novo__'
    ? draft.nova_marca_nome || 'Nova marca'
    : marcas.find((m) => m.id === draft.marca_mode)?.nome || 'Não definida'

  return (
    <div className="mt-3 rounded-2xl border border-black/[0.08] bg-[#FBFBFD] p-4 sm:p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold tracking-wide bg-black/[0.05] text-[#1D1D1F] mb-1.5">
            {TYPE_LABELS[action.type] || action.title}
          </span>
          <h4 className="text-sm font-bold text-[#1D1D1F] leading-snug">{action.title}</h4>
          {action.summary && <p className="text-xs text-[#6E6E73] mt-0.5">{action.summary}</p>}
        </div>

        {status === 'aplicado' && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
            <CheckCircle2 size={14} /> Aplicado com sucesso
          </span>
        )}
        {status === 'cancelado' && (
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-500 shrink-0">
            Cancelado
          </span>
        )}
      </div>

      {/* CAMPOS REVISÁVEIS POR TIPO DE OPERAÇÃO */}
      <div className="space-y-3 text-xs">
        {action.type === 'criar_setor' && (
          <div>
            <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Nome do Setor</label>
            <input
              type="text"
              disabled={isLocked}
              value={draft.nome || ''}
              onChange={(e) => updateField('nome', e.target.value)}
              className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
            />
          </div>
        )}

        {action.type === 'criar_marca' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Nome da Marca</label>
              <input
                type="text"
                disabled={isLocked}
                value={draft.nome || ''}
                onChange={(e) => updateField('nome', e.target.value)}
                className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Setor Vinculado</label>
              <select
                disabled={isLocked}
                value={draft.setor_mode}
                onChange={(e) => updateField('setor_mode', e.target.value)}
                className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
              >
                <option value="">Selecione um setor...</option>
                {setores.map((s) => (
                  <option key={s.id} value={s.id}>{s.nome}</option>
                ))}
                <option value="__novo__">+ Criar novo setor</option>
              </select>
            </div>

            {draft.setor_mode === '__novo__' && (
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Nome do Novo Setor</label>
                <input
                  type="text"
                  disabled={isLocked}
                  placeholder="Ex: Perfumaria"
                  value={draft.novo_setor_nome || ''}
                  onChange={(e) => updateField('novo_setor_nome', e.target.value)}
                  className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
                />
              </div>
            )}
          </div>
        )}

        {(action.type === 'cadastrar_produto' || action.type === 'atualizar_produto') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {action.type === 'atualizar_produto' && (
              <div className="sm:col-span-2 bg-white border border-black/[0.06] rounded-xl px-3 py-2 text-[#6E6E73]">
                Produto alvo: <strong className="text-[#1D1D1F]">{draft.produto_nome_atual}</strong>
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Nome do Produto</label>
              <input
                type="text"
                disabled={isLocked}
                value={draft.nome || ''}
                onChange={(e) => updateField('nome', e.target.value)}
                className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Setor ({setorSelecionadoNome})</label>
              <select
                disabled={isLocked}
                value={draft.setor_mode}
                onChange={(e) => {
                  const val = e.target.value
                  setDraft((prev) => ({
                    ...prev,
                    setor_mode: val,
                    marca_mode: val === '__novo__' ? '__novo__' : '',
                  }))
                }}
                className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
              >
                <option value="">Selecione...</option>
                {setores.map((s) => (
                  <option key={s.id} value={s.id}>{s.nome}</option>
                ))}
                <option value="__novo__">+ Criar novo setor</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Marca ({marcaSelecionadaNome})</label>
              <select
                disabled={isLocked}
                value={draft.marca_mode}
                onChange={(e) => updateField('marca_mode', e.target.value)}
                className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
              >
                <option value="">Selecione...</option>
                {marcasDoSetor.map((m) => (
                  <option key={m.id} value={m.id}>{m.nome}</option>
                ))}
                <option value="__novo__">+ Criar nova marca</option>
              </select>
            </div>

            {draft.setor_mode === '__novo__' && (
              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Nome do Novo Setor</label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={draft.novo_setor_nome || ''}
                  onChange={(e) => updateField('novo_setor_nome', e.target.value)}
                  className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
                />
              </div>
            )}

            {draft.marca_mode === '__novo__' && (
              <div>
                <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Nome da Nova Marca</label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={draft.nova_marca_nome || ''}
                  onChange={(e) => updateField('nova_marca_nome', e.target.value)}
                  className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Preço de Venda (R$)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={isLocked}
                value={draft.preco_venda ?? ''}
                onChange={(e) => updateField('preco_venda', e.target.value)}
                className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Preço de Custo (R$)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={isLocked}
                value={draft.preco_custo ?? ''}
                onChange={(e) => updateField('preco_custo', e.target.value)}
                className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Código de Barras (Opcional)</label>
              <input
                type="text"
                disabled={isLocked}
                value={draft.codigo_barras || ''}
                onChange={(e) => updateField('codigo_barras', e.target.value)}
                className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-mono text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
              />
            </div>

            {action.type === 'cadastrar_produto' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Estoque Inicial</label>
                  <input
                    type="number"
                    min="0"
                    disabled={isLocked}
                    value={draft.quantidade_inicial ?? 0}
                    onChange={(e) => updateField('quantidade_inicial', e.target.value)}
                    className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Data de Validade (Opcional)</label>
                  <input
                    type="date"
                    disabled={isLocked}
                    value={draft.data_validade || ''}
                    onChange={(e) => updateField('data_validade', e.target.value)}
                    className="w-full h-10 rounded-xl border border-black/10 bg-white px-3 font-medium text-[#1D1D1F] outline-none focus:border-[#1D1D1F] disabled:bg-gray-50 disabled:text-gray-500"
                  />
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {errorMessage && (
        <div className="mt-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {(status === 'pendente' || status === 'aplicando') && (
        <div className="mt-4 pt-3 border-t border-black/[0.06] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={status === 'aplicando'}
            onClick={onCancel}
            className="h-9 px-3.5 rounded-xl text-xs font-semibold text-[#6E6E73] bg-white border border-black/10 hover:bg-gray-50 transition-colors flex items-center gap-1 disabled:opacity-50"
          >
            <X size={14} /> Cancelar
          </button>
          <button
            type="button"
            disabled={status === 'aplicando'}
            onClick={handleConfirm}
            className="h-9 px-4 rounded-xl text-xs font-semibold text-white bg-[#1D1D1F] hover:bg-black transition-colors flex items-center gap-1.5 shadow-sm disabled:opacity-60"
          >
            {status === 'aplicando' ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Aplicando...
              </>
            ) : (
              <>
                <Check size={14} /> Confirmar e Aplicar
              </>
            )}
          </button>
        </div>
      )}
    </div>
  )
}
