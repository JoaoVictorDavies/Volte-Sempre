import { useState } from 'react'
import { Check, CheckCircle2, Loader2, X, AlertCircle, Plus, Trash2 } from 'lucide-react'

const TYPE_LABELS = {
  criar_setor: 'Novo Setor',
  criar_marca: 'Nova Marca',
  cadastrar_produto: 'Novo Produto + Lote',
  cadastrar_produto_grade: 'Novo Produto com Grade',
  cadastrar_lote_produtos: 'Cadastro em Lote',
  atualizar_produto: 'Atualização Pontual',
  atualizar_grade_produtos: 'Atualizar Variações da Grade',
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

        {action.type === 'cadastrar_produto_grade' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">Nome do Produto Pai</label>
                <input
                  type="text"
                  disabled={isLocked}
                  value={draft.nome_pai || ''}
                  onChange={(e) => updateField('nome_pai', e.target.value)}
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
            </div>

            <div className="rounded-xl border border-black/[0.08] bg-white overflow-hidden">
              <div className="px-3 py-2 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between gap-2">
                <span className="font-bold text-[#1D1D1F]">
                  Variações da grade ({(draft.variacoes || []).length})
                </span>
                {!isLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      const listaAtual = Array.isArray(draft.variacoes) ? draft.variacoes : []
                      const basePreco = draft.preco_venda ?? listaAtual[0]?.preco_venda ?? 0
                      const baseCusto = draft.preco_custo ?? listaAtual[0]?.preco_custo ?? 0
                      updateField('variacoes', [
                        ...listaAtual,
                        {
                          variacao_label: `Var ${listaAtual.length + 1}`,
                          atributos_grade: { Variação: `Var ${listaAtual.length + 1}` },
                          quantidade_inicial: 0,
                          preco_venda: basePreco,
                          preco_custo: baseCusto,
                          codigo_barras: '',
                        },
                      ])
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1D1D1F] text-white text-[11px] font-semibold hover:bg-black"
                  >
                    <Plus size={12} /> Adicionar variação
                  </button>
                )}
              </div>

              <div className="max-h-56 overflow-y-auto divide-y divide-black/[0.06]">
                {(draft.variacoes || []).map((v, idx) => (
                  <div key={idx} className="p-2 grid grid-cols-12 gap-1.5 items-center">
                    <div className="col-span-4">
                      <input
                        type="text"
                        disabled={isLocked}
                        value={v.variacao_label || ''}
                        onChange={(e) => {
                          const val = e.target.value
                          setDraft((prev) => ({
                            ...prev,
                            variacoes: (prev.variacoes || []).map((row, i) =>
                              i === idx ? { ...row, variacao_label: val } : row,
                            ),
                          }))
                        }}
                        placeholder="Tamanho / Cor"
                        className="w-full px-2 py-1.5 rounded-lg border border-black/10 bg-white font-semibold text-[#1D1D1F] disabled:bg-gray-50"
                      />
                    </div>
                    <div className="col-span-2">
                      <input
                        type="number"
                        min="0"
                        disabled={isLocked}
                        title="Estoque inicial"
                        value={v.quantidade_inicial ?? 0}
                        onChange={(e) => {
                          const val = e.target.value
                          setDraft((prev) => ({
                            ...prev,
                            variacoes: (prev.variacoes || []).map((row, i) =>
                              i === idx ? { ...row, quantidade_inicial: val } : row,
                            ),
                          }))
                        }}
                        className="w-full px-1.5 py-1.5 rounded-lg border border-black/10 bg-white text-center font-semibold disabled:bg-gray-50"
                      />
                    </div>
                    <div className="col-span-3">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={isLocked}
                        title="Preço de venda (R$)"
                        value={v.preco_venda ?? ''}
                        onChange={(e) => {
                          const val = e.target.value
                          setDraft((prev) => ({
                            ...prev,
                            variacoes: (prev.variacoes || []).map((row, i) =>
                              i === idx ? { ...row, preco_venda: val } : row,
                            ),
                          }))
                        }}
                        className="w-full px-2 py-1.5 rounded-lg border border-black/10 bg-white text-right font-semibold disabled:bg-gray-50"
                      />
                    </div>
                    <div className="col-span-2">
                      <input
                        type="text"
                        disabled={isLocked}
                        title="Código de barras (opcional)"
                        placeholder="EAN"
                        value={v.codigo_barras || ''}
                        onChange={(e) => {
                          const val = e.target.value
                          setDraft((prev) => ({
                            ...prev,
                            variacoes: (prev.variacoes || []).map((row, i) =>
                              i === idx ? { ...row, codigo_barras: val } : row,
                            ),
                          }))
                        }}
                        className="w-full px-1.5 py-1.5 rounded-lg border border-black/10 bg-white font-mono text-[10px] disabled:bg-gray-50"
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      {!isLocked && (draft.variacoes || []).length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              variacoes: (prev.variacoes || []).filter((_, i) => i !== idx),
                            }))
                          }
                          className="p-1 text-[#86868B] hover:text-rose-600"
                          title="Remover variação"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {action.type === 'atualizar_grade_produtos' && (
          <div className="space-y-3">
            <div className="bg-white border border-black/[0.06] rounded-xl px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[#6E6E73]">
                Grade alvo: <strong className="text-[#1D1D1F]">{draft.nome_pai}</strong>
              </span>
              {draft.gerar_codigos_barras && (
                <span className="inline-flex items-center rounded-full bg-[#FFF3BF] border border-[#F4D03F] px-2 py-0.5 text-[10px] font-bold text-[#17140A]">
                  EAN-13 gerados para etiquetas
                </span>
              )}
            </div>

            <div className="rounded-xl border border-black/[0.08] bg-white overflow-hidden">
              <div className="px-3 py-2 bg-[#F5F5F7] border-b border-black/[0.06] grid grid-cols-12 gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6E6E73]">
                <span className="col-span-3">Variação</span>
                <span className="col-span-5">Código de Barras (EAN)</span>
                <span className="col-span-2 text-right">Venda</span>
                <span className="col-span-2 text-right">Custo</span>
              </div>
              <div className="max-h-60 overflow-y-auto divide-y divide-black/[0.06]">
                {(draft.variacoes || []).map((v, idx) => (
                  <div key={v.produto_id || idx} className="p-2 grid grid-cols-12 gap-1.5 items-center">
                    <div className="col-span-3 font-bold text-[#1D1D1F] truncate" title={v.variacao_label}>
                      {v.variacao_label}
                    </div>
                    <div className="col-span-5">
                      <input
                        type="text"
                        disabled={isLocked}
                        value={v.codigo_barras || ''}
                        onChange={(e) => {
                          const val = e.target.value
                          setDraft((prev) => ({
                            ...prev,
                            variacoes: (prev.variacoes || []).map((row, i) =>
                              i === idx ? { ...row, codigo_barras: val } : row,
                            ),
                          }))
                        }}
                        placeholder="EAN-13"
                        className="w-full px-2 py-1.5 rounded-lg border border-black/10 bg-white font-mono text-[11px] font-semibold text-[#1D1D1F] disabled:bg-gray-50"
                      />
                    </div>
                    <div className="col-span-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={isLocked}
                        value={v.preco_venda ?? ''}
                        onChange={(e) => {
                          const val = e.target.value
                          setDraft((prev) => ({
                            ...prev,
                            variacoes: (prev.variacoes || []).map((row, i) =>
                              i === idx ? { ...row, preco_venda: val } : row,
                            ),
                          }))
                        }}
                        className="w-full px-1.5 py-1.5 rounded-lg border border-black/10 bg-white text-right font-semibold disabled:bg-gray-50"
                      />
                    </div>
                    <div className="col-span-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={isLocked}
                        value={v.preco_custo ?? ''}
                        onChange={(e) => {
                          const val = e.target.value
                          setDraft((prev) => ({
                            ...prev,
                            variacoes: (prev.variacoes || []).map((row, i) =>
                              i === idx ? { ...row, preco_custo: val } : row,
                            ),
                          }))
                        }}
                        className="w-full px-1.5 py-1.5 rounded-lg border border-black/10 bg-white text-right font-medium disabled:bg-gray-50"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {action.type === 'cadastrar_lote_produtos' && (
          <div className="rounded-xl border border-black/[0.08] bg-white overflow-hidden">
            <div className="px-3 py-2 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between">
              <span className="font-bold text-[#1D1D1F]">
                Itens no lote ({(draft.itens || []).length})
              </span>
              <span className="text-[11px] text-[#6E6E73]">Revise antes de confirmar</span>
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-black/[0.06]">
              {(draft.itens || []).map((item, idx) => (
                <div key={idx} className="p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      disabled={isLocked}
                      value={item.nome || ''}
                      onChange={(e) => {
                        const val = e.target.value
                        setDraft((prev) => ({
                          ...prev,
                          itens: (prev.itens || []).map((row, i) => (i === idx ? { ...row, nome: val } : row)),
                        }))
                      }}
                      className="flex-1 h-8 px-2.5 rounded-lg border border-black/10 bg-white font-semibold text-[#1D1D1F] disabled:bg-gray-50"
                    />
                    {!isLocked && (draft.itens || []).length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            itens: (prev.itens || []).filter((_, i) => i !== idx),
                          }))
                        }
                        className="p-1.5 text-[#86868B] hover:text-rose-600"
                        title="Remover item"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] text-[#6E6E73] mb-0.5">Qtd</label>
                      <input
                        type="number"
                        min="0"
                        disabled={isLocked}
                        value={item.quantidade_inicial ?? 0}
                        onChange={(e) => {
                          const val = e.target.value
                          setDraft((prev) => ({
                            ...prev,
                            itens: (prev.itens || []).map((row, i) =>
                              i === idx ? { ...row, quantidade_inicial: val } : row,
                            ),
                          }))
                        }}
                        className="w-full h-8 px-2 rounded-lg border border-black/10 bg-white font-semibold disabled:bg-gray-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#6E6E73] mb-0.5">Venda (R$)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={isLocked}
                        value={item.preco_venda ?? ''}
                        onChange={(e) => {
                          const val = e.target.value
                          setDraft((prev) => ({
                            ...prev,
                            itens: (prev.itens || []).map((row, i) =>
                              i === idx ? { ...row, preco_venda: val } : row,
                            ),
                          }))
                        }}
                        className="w-full h-8 px-2 rounded-lg border border-black/10 bg-white font-semibold disabled:bg-gray-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#6E6E73] mb-0.5">Marca / Setor</label>
                      <div className="h-8 px-2 rounded-lg bg-[#F5F5F7] text-[11px] text-[#6E6E73] flex items-center truncate">
                        {item.marca_nome || item.nova_marca_nome || '—'}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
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
