-- ============================================================================
-- Índices compostos para acelerar consultas do novo painel Financeiro
-- e carregamento do contexto real do assistente Bento.
-- ============================================================================

create index if not exists vendas_loja_status_criado_idx
  on public.vendas (loja_id, status, criado_em desc);

create index if not exists vendas_itens_loja_produto_idx
  on public.vendas_itens (loja_id, produto_id);

create index if not exists fiado_contas_loja_status_idx
  on public.fiado_contas (loja_id, status, criado_em desc);

create index if not exists caixa_sessoes_loja_status_aberto_idx
  on public.caixa_sessoes (loja_id, status, aberto_em desc);
