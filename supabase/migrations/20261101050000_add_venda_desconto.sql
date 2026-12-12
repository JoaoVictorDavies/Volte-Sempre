begin;

alter table public.vendas
  add column if not exists subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  add column if not exists desconto numeric(12,2) not null default 0 check (desconto >= 0);

update public.vendas
set subtotal = total
where subtotal = 0
  and desconto = 0
  and total > 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'vendas_desconto_valido'
      and conrelid = 'public.vendas'::regclass
  ) then
    alter table public.vendas
      add constraint vendas_desconto_valido
      check (desconto <= subtotal);
  end if;
end
$$;

create or replace function public.fechar_caixa(
  p_chave uuid,
  p_sessao_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_loja_id uuid := public.minha_loja_id();
  v_sessao public.caixa_sessoes%rowtype;
  v_result jsonb;
  v_payload jsonb := jsonb_build_object('sessao_id', p_sessao_id);
  v_dinheiro numeric(12,2);
  v_pix numeric(12,2);
  v_cartao numeric(12,2);
  v_misto numeric(12,2);
  v_total numeric(12,2);
  v_troco numeric(12,2);
  v_desconto numeric(12,2);
  v_count bigint;
begin
  v_result := public.claim_pdv_operation(p_chave, 'fechar_caixa', v_payload);
  if v_result is not null then
    return v_result;
  end if;

  select * into v_sessao
  from public.caixa_sessoes
  where id = p_sessao_id and loja_id = v_loja_id
  for update;
  if not found then
    raise exception 'Sessão de caixa não encontrada nesta loja';
  end if;
  if v_sessao.status <> 'aberto' then
    raise exception 'Esta sessão já foi encerrada';
  end if;
  if v_sessao.usuario_id <> v_user_id and not public.sou_dono_da_loja() then
    raise exception 'Você não pode encerrar o caixa de outro operador';
  end if;

  select
    coalesce(sum(total) filter (where metodo_pagamento = 'dinheiro'), 0),
    coalesce(sum(total) filter (where metodo_pagamento = 'pix'), 0),
    coalesce(sum(total) filter (where metodo_pagamento in ('credito', 'debito')), 0),
    coalesce(sum(total) filter (where strpos(metodo_pagamento, ',') > 0), 0),
    coalesce(sum(total), 0),
    coalesce(sum(troco), 0),
    coalesce(sum(desconto), 0),
    count(*)
  into v_dinheiro, v_pix, v_cartao, v_misto, v_total, v_troco, v_desconto, v_count
  from public.vendas
  where loja_id = v_loja_id
    and sessao_id = p_sessao_id
    and status = 'concluida';

  update public.caixa_sessoes
  set status = 'fechado',
      fechado_em = now(),
      fechado_por = v_user_id
  where id = p_sessao_id
    and loja_id = v_loja_id
    and status = 'aberto';

  if not found then
    raise exception 'A sessão já foi encerrada';
  end if;

  v_result := jsonb_build_object(
    'sessao_id', p_sessao_id,
    'fechado_em', now(),
    'dinheiro', v_dinheiro,
    'pix', v_pix,
    'cartao', v_cartao,
    'misto', v_misto,
    'geral', v_total,
    'qtd_vendas', v_count,
    'ticket_medio', case when v_count > 0 then v_total / v_count else 0 end,
    'troco_total', v_troco,
    'desconto_total', v_desconto
  );
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

create or replace function public.registrar_venda(
  p_chave uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_loja_id uuid := public.minha_loja_id();
  v_sessao_id uuid;
  v_sessao public.caixa_sessoes%rowtype;
  v_result jsonb;
  v_item jsonb;
  v_resolved jsonb := '[]'::jsonb;
  v_resolved_item jsonb;
  v_product_id uuid;
  v_product_name text;
  v_unit_price numeric(12,2);
  v_unit_cost numeric(12,2);
  v_product_active boolean;
  v_requested_price numeric(12,2);
  v_quantity integer;
  v_calculated_subtotal numeric(12,2) := 0;
  v_requested_subtotal numeric(12,2);
  v_discount numeric(12,2) := 0;
  v_expected_total numeric(12,2);
  v_total numeric(12,2);
  v_received numeric(12,2) := 0;
  v_non_cash numeric(12,2) := 0;
  v_change numeric(12,2);
  v_payment jsonb;
  v_method text;
  v_methods text[] := array[]::text[];
  v_method_text text;
  v_sale_id uuid;
  v_lot record;
  v_remaining integer;
  v_take integer;
begin
  v_result := public.claim_pdv_operation(p_chave, 'registrar_venda', p_payload);
  if v_result is not null then
    return v_result;
  end if;

  if jsonb_typeof(p_payload) <> 'object'
    or jsonb_typeof(p_payload->'items') <> 'array'
    or jsonb_typeof(p_payload->'payments') <> 'array'
  then
    raise exception 'Itens e pagamentos válidos são obrigatórios';
  end if;
  if jsonb_array_length(p_payload->'items') = 0
    or jsonb_array_length(p_payload->'items') > 100
  then
    raise exception 'Itens e pagamentos válidos são obrigatórios';
  end if;

  v_sessao_id := (p_payload->>'sessao_id')::uuid;
  select * into v_sessao
  from public.caixa_sessoes
  where id = v_sessao_id
    and loja_id = v_loja_id
    and usuario_id = v_user_id
    and status = 'aberto'
  for update;
  if not found then
    raise exception 'Não existe caixa aberto para este operador nesta loja';
  end if;

  for v_item in select value from jsonb_array_elements(p_payload->'items')
  loop
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity is null or v_quantity < 1 then
      raise exception 'Quantidade de item inválida';
    end if;

    if coalesce((v_item->>'is_new')::boolean, false) then
      v_product_name := nullif(btrim(v_item->>'name'), '');
      v_unit_price := (v_item->>'unit_price')::numeric(12,2);
      v_unit_cost := coalesce(
        nullif(v_item->>'unit_cost', '')::numeric(12,2),
        round(v_unit_price * 0.5, 2)
      );
      if v_product_name is null or v_unit_price is null
        or v_unit_price < 0 or v_unit_cost < 0
      then
        raise exception 'Dados do produto novo são inválidos';
      end if;

      insert into public.produtos (
        loja_id, nome, tipo, codigo_barras, preco_venda, preco_custo, estoque
      )
      values (
        v_loja_id,
        v_product_name,
        coalesce(nullif(v_item->>'tipo', ''), 'solo'),
        nullif(btrim(v_item->>'codigo_barras'), ''),
        v_unit_price,
        v_unit_cost,
        0
      )
      returning id into v_product_id;
      v_resolved_item := jsonb_build_object(
        'id', v_product_id,
        'name', v_product_name,
        'quantity', v_quantity,
        'unit_price', v_unit_price,
        'unit_cost', v_unit_cost,
        'is_new', true
      );
    else
      v_product_id := (v_item->>'id')::uuid;
      select nome, preco_venda, preco_custo, ativo
      into v_product_name, v_unit_price, v_unit_cost, v_product_active
      from public.produtos
      where id = v_product_id and loja_id = v_loja_id
      for share;
      if not found or not v_product_active then
        raise exception 'Produto não encontrado ou inativo nesta loja';
      end if;
      v_requested_price := (v_item->>'unit_price')::numeric(12,2);
      if v_requested_price is null or v_requested_price <> v_unit_price then
        raise exception 'O preço do produto mudou; atualize o carrinho antes de vender';
      end if;
      v_resolved_item := jsonb_build_object(
        'id', v_product_id,
        'name', v_product_name,
        'quantity', v_quantity,
        'unit_price', v_unit_price,
        'unit_cost', v_unit_cost,
        'is_new', false
      );
    end if;

    v_calculated_subtotal := v_calculated_subtotal + (v_unit_price * v_quantity);
    v_resolved := v_resolved || jsonb_build_array(v_resolved_item);
  end loop;

  if (p_payload ? 'subtotal') and nullif(btrim(p_payload->>'subtotal'), '') is not null then
    v_requested_subtotal := (p_payload->>'subtotal')::numeric(12,2);
    if v_requested_subtotal is null or v_requested_subtotal <> v_calculated_subtotal then
      raise exception 'O subtotal do carrinho mudou; confira os valores antes de confirmar';
    end if;
  end if;

  v_discount := coalesce(
    nullif(btrim(p_payload->>'discount'), '')::numeric(12,2),
    nullif(btrim(p_payload->>'desconto'), '')::numeric(12,2),
    0
  );
  if v_discount is null or v_discount < 0 then
    raise exception 'O desconto não pode ser negativo';
  end if;
  if v_discount > v_calculated_subtotal then
    raise exception 'O desconto não pode ser maior que o subtotal da venda';
  end if;

  v_expected_total := v_calculated_subtotal - v_discount;
  v_total := (p_payload->>'total')::numeric(12,2);
  if v_total is null or v_total < 0 or v_total <> v_expected_total then
    raise exception 'O total do carrinho mudou; confira os valores antes de confirmar';
  end if;

  if v_total > 0 and jsonb_array_length(p_payload->'payments') = 0 then
    raise exception 'Itens e pagamentos válidos são obrigatórios';
  end if;

  for v_payment in select value from jsonb_array_elements(p_payload->'payments')
  loop
    v_method := lower(btrim(v_payment->>'method'));
    v_unit_price := (v_payment->>'amount')::numeric(12,2);
    if v_method is null
      or v_method not in ('dinheiro', 'pix', 'credito', 'debito', 'ficha')
      or v_unit_price is null
      or v_unit_price <= 0
    then
      raise exception 'Forma ou valor de pagamento inválido';
    end if;
    v_received := v_received + v_unit_price;
    if v_method <> 'dinheiro' then
      v_non_cash := v_non_cash + v_unit_price;
    end if;
    if not (v_method = any(v_methods)) then
      v_methods := array_append(v_methods, v_method);
    end if;
  end loop;

  if v_received < v_total or v_non_cash > v_total then
    raise exception 'Os valores de pagamento não cobrem corretamente o total';
  end if;
  v_change := greatest(v_received - v_total, 0);
  v_method_text := case
    when array_length(v_methods, 1) is null then 'desconto'
    else array_to_string(v_methods, ', ')
  end;

  insert into public.vendas (
    loja_id, sessao_id, usuario_id, subtotal, desconto, total,
    metodo_pagamento, valor_recebido, troco, pagamentos
  )
  values (
    v_loja_id, v_sessao_id, v_user_id, v_calculated_subtotal, v_discount, v_total,
    v_method_text, v_received, v_change, p_payload->'payments'
  )
  returning id into v_sale_id;

  for v_resolved_item in
    select value from jsonb_array_elements(v_resolved)
  loop
    v_product_id := (v_resolved_item->>'id')::uuid;
    v_quantity := (v_resolved_item->>'quantity')::integer;
    v_remaining := v_quantity;

    if coalesce((v_resolved_item->>'is_new')::boolean, false) then
      insert into public.vendas_itens (
        loja_id, usuario_id, venda_id, produto_id, nome,
        quantidade, preco_custo, preco_venda
      )
      values (
        v_loja_id, v_user_id, v_sale_id, v_product_id,
        v_resolved_item->>'name', v_quantity,
        (v_resolved_item->>'unit_cost')::numeric,
        (v_resolved_item->>'unit_price')::numeric
      );
      continue;
    end if;

    for v_lot in
      select id, quantidade_atual, preco_custo
      from public.estoque_lotes
      where loja_id = v_loja_id
        and produto_id = v_product_id
        and status = 'ativo'
        and quantidade_atual > 0
      order by criado_em, id
      for update
    loop
      exit when v_remaining = 0;
      v_take := least(v_remaining, v_lot.quantidade_atual);

      update public.estoque_lotes
      set quantidade_atual = quantidade_atual - v_take,
          status = case when quantidade_atual - v_take = 0 then 'esgotado' else 'ativo' end
      where id = v_lot.id and loja_id = v_loja_id;

      insert into public.vendas_itens (
        loja_id, usuario_id, venda_id, produto_id, nome,
        quantidade, preco_custo, preco_venda
      )
      values (
        v_loja_id, v_user_id, v_sale_id, v_product_id,
        v_resolved_item->>'name', v_take, v_lot.preco_custo,
        (v_resolved_item->>'unit_price')::numeric
      );
      v_remaining := v_remaining - v_take;
    end loop;

    if v_remaining > 0 then
      raise exception 'Estoque insuficiente para o produto %', v_resolved_item->>'name';
    end if;
  end loop;

  v_result := jsonb_build_object('venda_id', v_sale_id);
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

revoke all on function public.fechar_caixa(uuid, uuid) from public, anon;
revoke all on function public.registrar_venda(uuid, jsonb) from public, anon;
grant execute on function public.fechar_caixa(uuid, uuid) to authenticated;
grant execute on function public.registrar_venda(uuid, jsonb) to authenticated;

commit;
