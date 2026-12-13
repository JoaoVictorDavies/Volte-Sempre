-- ============================================================================
-- Cobrança por Link no PDV e no Fiado (Volte!Sempre)
-- Multitenant + Estoque Atomico + Baixa Automatica no Fiado + Split Asaas 5%
-- ============================================================================

begin;

create table if not exists public.cobrancas_link (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(16), 'hex'),
  codigo text not null,
  origem text not null check (origem in ('pdv', 'fiado')),
  criado_por uuid references public.usuarios(id) on delete set null,
  sessao_id uuid,
  cliente_id uuid,
  cliente_nome text,
  cliente_cpf text,
  cliente_telefone text,
  descricao text,
  itens jsonb not null default '[]'::jsonb,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  desconto numeric(12,2) not null default 0 check (desconto >= 0),
  valor_base numeric(12,2) not null check (valor_base > 0),
  repassar_taxa boolean not null default false,
  taxa_percentual numeric(5,2) not null default 5.00 check (taxa_percentual >= 0),
  valor_taxa_repassada numeric(12,2) not null default 0 check (valor_taxa_repassada >= 0),
  valor_cobrado numeric(12,2) not null check (valor_cobrado > 0),
  parcelas integer not null default 1 check (parcelas >= 1 and parcelas <= 12),
  valor_juros_parcelamento numeric(12,2) not null default 0 check (valor_juros_parcelamento >= 0),
  valor_total_pago numeric(12,2) not null default 0 check (valor_total_pago >= 0),
  metodo_pagamento text check (metodo_pagamento is null or metodo_pagamento in ('PIX', 'CREDIT_CARD')),
  status text not null default 'aguardando_cliente'
    check (status in ('aguardando_cliente', 'aguardando_pagamento', 'pago', 'expirado', 'cancelado', 'estornado')),
  asaas_payment_id text,
  asaas_invoice_url text,
  pix_qr_code text,
  pix_copia_cola text,
  pix_expiracao timestamptz,
  split_volte_percentual numeric(5,2) not null default 5.00,
  split_volte_valor numeric(12,2) not null default 0,
  reserva_expira_em timestamptz,
  venda_id uuid,
  fiado_pagamento_ids uuid[] not null default '{}'::uuid[],
  pago_em timestamptz,
  cancelado_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, loja_id),
  foreign key (sessao_id, loja_id)
    references public.caixa_sessoes(id, loja_id) on delete set null,
  foreign key (cliente_id, loja_id)
    references public.clientes(id, loja_id) on delete set null,
  foreign key (venda_id, loja_id)
    references public.vendas(id, loja_id) on delete set null
);

create index if not exists idx_cobrancas_link_loja_data
  on public.cobrancas_link (loja_id, criado_em desc);

create index if not exists idx_cobrancas_link_token
  on public.cobrancas_link (token);

create index if not exists idx_cobrancas_link_asaas_payment
  on public.cobrancas_link (asaas_payment_id)
  where asaas_payment_id is not null;

create index if not exists idx_cobrancas_link_expiracao
  on public.cobrancas_link (loja_id, status, reserva_expira_em)
  where status in ('aguardando_cliente', 'aguardando_pagamento');

create table if not exists public.cobrancas_link_reservas (
  id uuid primary key default gen_random_uuid(),
  cobranca_link_id uuid not null,
  loja_id uuid not null references public.lojas(id) on delete cascade,
  produto_id uuid not null,
  lote_id uuid not null,
  quantidade integer not null check (quantidade > 0),
  preco_custo numeric(12,2) not null default 0 check (preco_custo >= 0),
  criado_em timestamptz not null default now(),
  liberado_em timestamptz,
  foreign key (cobranca_link_id, loja_id)
    references public.cobrancas_link(id, loja_id) on delete cascade,
  foreign key (produto_id, loja_id)
    references public.produtos(id, loja_id) on delete cascade,
  foreign key (lote_id, loja_id)
    references public.estoque_lotes(id, loja_id) on delete cascade
);

create index if not exists idx_cobrancas_link_reservas_abertas
  on public.cobrancas_link_reservas (cobranca_link_id)
  where liberado_em is null;

-- ============================================================================
-- RPCs Transacionais (exclusivas service_role)
-- ============================================================================

create or replace function public.reservar_estoque_cobranca_link(
  p_loja_id uuid,
  p_link_id uuid,
  p_itens jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item record;
  v_prod record;
  v_lote record;
  v_restante integer;
  v_deduzir integer;
  v_total_reservado integer := 0;
begin
  if p_loja_id is null or p_link_id is null or p_itens is null or jsonb_typeof(p_itens) <> 'array' then
    raise exception 'Parâmetros inválidos para reserva do link de pagamento.';
  end if;

  for v_item in
    select
      (elem ->> 'produto_id')::uuid as produto_id,
      sum(greatest(coalesce((elem ->> 'quantidade')::integer, 0), 0))::integer as quantidade
    from jsonb_array_elements(p_itens) as elem
    group by (elem ->> 'produto_id')::uuid
    order by (elem ->> 'produto_id')::uuid asc
  loop
    if v_item.produto_id is null or v_item.quantidade <= 0 then
      raise exception 'Item inválido no link de pagamento.';
    end if;

    select id, nome, ativo
    into v_prod
    from public.produtos
    where id = v_item.produto_id
      and loja_id = p_loja_id
    for update;

    if not found or coalesce(v_prod.ativo, false) = false then
      raise exception 'Produto indisponível no catálogo desta loja.';
    end if;

    v_restante := v_item.quantidade;

    for v_lote in
      select id, quantidade_atual, preco_custo
      from public.estoque_lotes
      where loja_id = p_loja_id
        and produto_id = v_item.produto_id
        and status = 'ativo'
        and quantidade_atual > 0
      order by data_validade asc nulls last, criado_em asc, id asc
      for update
    loop
      exit when v_restante <= 0;
      v_deduzir := least(v_lote.quantidade_atual, v_restante);

      update public.estoque_lotes
      set quantidade_atual = quantidade_atual - v_deduzir,
          status = case when (quantidade_atual - v_deduzir) <= 0 then 'esgotado' else 'ativo' end
      where id = v_lote.id
        and loja_id = p_loja_id;

      insert into public.cobrancas_link_reservas (
        cobranca_link_id,
        loja_id,
        produto_id,
        lote_id,
        quantidade,
        preco_custo
      ) values (
        p_link_id,
        p_loja_id,
        v_item.produto_id,
        v_lote.id,
        v_deduzir,
        coalesce(v_lote.preco_custo, 0)
      );

      v_restante := v_restante - v_deduzir;
      v_total_reservado := v_total_reservado + v_deduzir;
    end loop;
  end loop;

  return jsonb_build_object('ok', true, 'reservado', v_total_reservado);
end
$$;

create or replace function public.liberar_estoque_cobranca_link(
  p_link_id uuid,
  p_novo_status text default 'cancelado'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link record;
  v_res record;
  v_devolvidos integer := 0;
begin
  if p_link_id is null then
    return jsonb_build_object('ok', false, 'reason', 'missing_id');
  end if;

  select *
  into v_link
  from public.cobrancas_link
  where id = p_link_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_link.status = 'pago' and coalesce(p_novo_status, '') <> 'estornado' then
    return jsonb_build_object('ok', true, 'already_paid', true, 'devolvidos', 0);
  end if;

  if v_link.status <> 'pago' then
    for v_res in
      select id, lote_id, quantidade
      from public.cobrancas_link_reservas
      where cobranca_link_id = p_link_id
        and liberado_em is null
      for update
    loop
      update public.estoque_lotes
      set quantidade_atual = least(quantidade_inicial, quantidade_atual + v_res.quantidade),
          status = 'ativo'
      where id = v_res.lote_id
        and loja_id = v_link.loja_id;

      update public.cobrancas_link_reservas
      set liberado_em = now()
      where id = v_res.id;

      v_devolvidos := v_devolvidos + v_res.quantidade;
    end loop;
  end if;

  update public.cobrancas_link
  set status = case
        when p_novo_status in ('expirado', 'cancelado', 'estornado') then p_novo_status
        else status
      end,
      cancelado_em = coalesce(cancelado_em, now()),
      atualizado_em = now()
  where id = p_link_id;

  return jsonb_build_object('ok', true, 'devolvidos', v_devolvidos);
end
$$;

create or replace function public.expirar_cobrancas_link_vencidas(
  p_loja_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_total integer := 0;
begin
  for v_row in
    select id
    from public.cobrancas_link
    where status in ('aguardando_cliente', 'aguardando_pagamento')
      and reserva_expira_em is not null
      and reserva_expira_em < now()
      and (p_loja_id is null or loja_id = p_loja_id)
    limit 50
  loop
    perform public.liberar_estoque_cobranca_link(v_row.id, 'expirado');
    v_total := v_total + 1;
  end loop;

  return v_total;
end
$$;

create or replace function public.confirmar_cobranca_link_pagamento(
  p_link_id uuid,
  p_metodo text default null,
  p_valor_pago numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link record;
  v_user_id uuid;
  v_sessao_id uuid := null;
  v_metodo_interno text;
  v_valor_pago_final numeric(12,2);
  v_venda_id uuid := null;
  v_item jsonb;
  v_prod_id uuid;
  v_item_nome text;
  v_item_qtd integer;
  v_item_preco numeric(12,2);
  v_restante integer;
  v_res record;
  v_take integer;
  v_lote record;
  v_custo_padrao numeric(12,2);
  v_remaining numeric(12,2);
  v_account record;
  v_balance numeric(12,2);
  v_applied numeric(12,2);
  v_payment_ids uuid[] := array[]::uuid[];
  v_payment_id uuid;
begin
  select *
  into v_link
  from public.cobrancas_link
  where id = p_link_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_link.status = 'pago' and (
    (v_link.origem = 'pdv' and v_link.venda_id is not null)
    or (v_link.origem = 'fiado' and coalesce(array_length(v_link.fiado_pagamento_ids, 1), 0) > 0)
  ) then
    return jsonb_build_object(
      'ok', true,
      'already_confirmed', true,
      'origem', v_link.origem,
      'venda_id', v_link.venda_id,
      'fiado_pagamento_ids', to_jsonb(v_link.fiado_pagamento_ids)
    );
  end if;

  -- Determina usuario operador valido da loja
  if v_link.criado_por is not null then
    select id into v_user_id
    from public.usuarios
    where id = v_link.criado_por
      and loja_id = v_link.loja_id
    limit 1;
  end if;

  if v_user_id is null then
    select id into v_user_id
    from public.usuarios
    where loja_id = v_link.loja_id
      and role = 'dono'
      and ativo = true
    order by criado_em asc
    limit 1;
  end if;

  if v_user_id is null then
    select id into v_user_id
    from public.usuarios
    where loja_id = v_link.loja_id
      and ativo = true
    order by criado_em asc
    limit 1;
  end if;

  v_metodo_interno := case
    when upper(coalesce(nullif(btrim(p_metodo), ''), v_link.metodo_pagamento, 'PIX')) = 'CREDIT_CARD'
      then 'credito'
    else 'pix'
  end;

  v_valor_pago_final := coalesce(
    case when p_valor_pago is not null and p_valor_pago > 0 then round(p_valor_pago::numeric, 2) else null end,
    case when coalesce(v_link.valor_total_pago, 0) > 0 then v_link.valor_total_pago else null end,
    v_link.valor_cobrado
  );

  -- ========================================================================
  -- ORIGEM: PDV (grava venda, itens e consolida baixa de estoque)
  -- ========================================================================
  if v_link.origem = 'pdv' then
    if v_link.venda_id is not null then
      v_venda_id := v_link.venda_id;
    elsif v_user_id is not null then
      if v_link.sessao_id is not null then
        select id into v_sessao_id
        from public.caixa_sessoes
        where id = v_link.sessao_id
          and loja_id = v_link.loja_id
          and status = 'aberto'
        limit 1;
      end if;

      insert into public.vendas (
        loja_id,
        sessao_id,
        usuario_id,
        subtotal,
        desconto,
        total,
        metodo_pagamento,
        valor_recebido,
        troco,
        pagamentos,
        status
      ) values (
        v_link.loja_id,
        v_sessao_id,
        v_user_id,
        round(greatest(v_link.subtotal, v_link.valor_base), 2),
        round(greatest(v_link.desconto, 0), 2),
        round(greatest(v_link.valor_base, 0), 2),
        v_metodo_interno,
        round(greatest(v_link.valor_base, 0), 2),
        0,
        jsonb_build_array(
          jsonb_build_object(
            'method', v_metodo_interno,
            'amount', round(greatest(v_link.valor_base, 0), 2),
            'origem', 'cobranca_link',
            'cobranca_link_id', v_link.id,
            'codigo', v_link.codigo,
            'repassar_taxa', v_link.repassar_taxa,
            'valor_pago_cliente', v_valor_pago_final
          )
        ),
        'concluida'
      )
      returning id into v_venda_id;

      for v_item in
        select value from jsonb_array_elements(coalesce(v_link.itens, '[]'::jsonb))
      loop
        v_prod_id := nullif(v_item ->> 'produto_id', '')::uuid;
        v_item_nome := coalesce(nullif(btrim(v_item ->> 'nome'), ''), 'Produto PDV');
        v_item_qtd := greatest(coalesce((v_item ->> 'quantidade')::integer, 1), 1);
        v_item_preco := round(greatest(coalesce((v_item ->> 'preco_unitario')::numeric, 0), 0), 2);
        v_restante := v_item_qtd;

        -- 1. Consome reservas ativas (FIFO preservado)
        if v_prod_id is not null then
          for v_res in
            select id, quantidade, preco_custo
            from public.cobrancas_link_reservas
            where cobranca_link_id = v_link.id
              and loja_id = v_link.loja_id
              and produto_id = v_prod_id
              and liberado_em is null
              and quantidade > 0
            order by criado_em asc, id asc
            for update
          loop
            exit when v_restante <= 0;
            v_take := least(v_restante, v_res.quantidade);

            insert into public.vendas_itens (
              loja_id, usuario_id, venda_id, produto_id, nome,
              quantidade, preco_custo, preco_venda
            ) values (
              v_link.loja_id, v_user_id, v_venda_id, v_prod_id, v_item_nome,
              v_take, coalesce(v_res.preco_custo, 0), v_item_preco
            );

            v_restante := v_restante - v_take;
          end loop;
        end if;

        -- 2. Se faltou reserva (estoque zerado na emissao ou link pago apos expiracao), tenta baixar lotes ativos agora
        if v_restante > 0 and v_prod_id is not null then
          for v_lote in
            select id, quantidade_atual, preco_custo
            from public.estoque_lotes
            where loja_id = v_link.loja_id
              and produto_id = v_prod_id
              and status = 'ativo'
              and quantidade_atual > 0
            order by data_validade asc nulls last, criado_em asc, id asc
            for update
          loop
            exit when v_restante <= 0;
            v_take := least(v_restante, v_lote.quantidade_atual);

            update public.estoque_lotes
            set quantidade_atual = quantidade_atual - v_take,
                status = case when (quantidade_atual - v_take) <= 0 then 'esgotado' else 'ativo' end
            where id = v_lote.id and loja_id = v_link.loja_id;

            insert into public.vendas_itens (
              loja_id, usuario_id, venda_id, produto_id, nome,
              quantidade, preco_custo, preco_venda
            ) values (
              v_link.loja_id, v_user_id, v_venda_id, v_prod_id, v_item_nome,
              v_take, coalesce(v_lote.preco_custo, 0), v_item_preco
            );

            v_restante := v_restante - v_take;
          end loop;
        end if;

        -- 3. Restante em venda sem estoque (regra do PDV)
        if v_restante > 0 then
          v_custo_padrao := 0;
          if v_prod_id is not null then
            select coalesce(preco_custo, 0) into v_custo_padrao
            from public.produtos
            where id = v_prod_id and loja_id = v_link.loja_id;
          end if;

          insert into public.vendas_itens (
            loja_id, usuario_id, venda_id, produto_id, nome,
            quantidade, preco_custo, preco_venda
          ) values (
            v_link.loja_id, v_user_id, v_venda_id, v_prod_id, v_item_nome,
            v_restante, coalesce(v_custo_padrao, 0), v_item_preco
          );
        end if;
      end loop;
    end if;

  -- ========================================================================
  -- ORIGEM: FIADO (abate divida em fiado_contas e registra fiado_pagamentos)
  -- ========================================================================
  elsif v_link.origem = 'fiado' then
    if coalesce(array_length(v_link.fiado_pagamento_ids, 1), 0) > 0 then
      v_payment_ids := v_link.fiado_pagamento_ids;
    elsif v_link.cliente_id is not null and v_user_id is not null then
      v_remaining := round(greatest(v_link.valor_base, 0), 2);

      for v_account in
        select id, valor_total, valor_pago
        from public.fiado_contas
        where loja_id = v_link.loja_id
          and cliente_id = v_link.cliente_id
          and status = 'aberta'
          and valor_pago < valor_total
        order by criado_em asc, id asc
        for update
      loop
        exit when v_remaining <= 0;
        v_balance := v_account.valor_total - v_account.valor_pago;
        v_applied := least(v_remaining, v_balance);

        if v_applied > 0 then
          insert into public.fiado_pagamentos (
            loja_id,
            usuario_id,
            cliente_id,
            fiado_conta_id,
            valor,
            metodo_pagamento,
            observacao
          ) values (
            v_link.loja_id,
            v_user_id,
            v_link.cliente_id,
            v_account.id,
            v_applied,
            v_metodo_interno,
            'Pago via Link de Pagamento (' || v_link.codigo || ')'
          )
          returning id into v_payment_id;

          v_payment_ids := array_append(v_payment_ids, v_payment_id);

          update public.fiado_contas
          set valor_pago = valor_pago + v_applied,
              status = case
                when valor_pago + v_applied >= valor_total then 'paga'
                else 'aberta'
              end,
              atualizado_em = now()
          where id = v_account.id
            and loja_id = v_link.loja_id;

          v_remaining := v_remaining - v_applied;
        end if;
      end loop;
    end if;
  end if;

  update public.cobrancas_link
  set status = 'pago',
      metodo_pagamento = coalesce(
        case when upper(coalesce(p_metodo, '')) in ('PIX', 'CREDIT_CARD') then upper(p_metodo) else null end,
        metodo_pagamento,
        'PIX'
      ),
      valor_total_pago = v_valor_pago_final,
      venda_id = coalesce(v_venda_id, venda_id),
      fiado_pagamento_ids = case
        when coalesce(array_length(v_payment_ids, 1), 0) > 0 then v_payment_ids
        else fiado_pagamento_ids
      end,
      pago_em = coalesce(pago_em, now()),
      atualizado_em = now()
  where id = v_link.id;

  return jsonb_build_object(
    'ok', true,
    'already_confirmed', false,
    'origem', v_link.origem,
    'venda_id', v_venda_id,
    'fiado_pagamento_ids', to_jsonb(v_payment_ids)
  );
end
$$;

-- ============================================================================
-- RLS & Permissoes
-- ============================================================================

alter table public.cobrancas_link enable row level security;
alter table public.cobrancas_link_reservas enable row level security;

drop policy if exists cobrancas_link_tenant_select on public.cobrancas_link;
create policy cobrancas_link_tenant_select on public.cobrancas_link
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('pdv'))
      or (select public.tenho_permissao('fiado'))
    )
  );

revoke all on
  public.cobrancas_link,
  public.cobrancas_link_reservas
from public, anon;

revoke all on
  public.cobrancas_link_reservas
from authenticated;

grant select on public.cobrancas_link to authenticated;

revoke all on function public.reservar_estoque_cobranca_link(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.liberar_estoque_cobranca_link(uuid, text) from public, anon, authenticated;
revoke all on function public.expirar_cobrancas_link_vencidas(uuid) from public, anon, authenticated;
revoke all on function public.confirmar_cobranca_link_pagamento(uuid, text, numeric) from public, anon, authenticated;

grant execute on function public.reservar_estoque_cobranca_link(uuid, uuid, jsonb) to service_role;
grant execute on function public.liberar_estoque_cobranca_link(uuid, text) to service_role;
grant execute on function public.expirar_cobrancas_link_vencidas(uuid) to service_role;
grant execute on function public.confirmar_cobranca_link_pagamento(uuid, text, numeric) to service_role;

commit;
