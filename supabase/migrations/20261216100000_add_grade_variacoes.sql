-- ============================================================================
-- Grade e Variações de Produtos (Produto Pai + Variações/SKUs)
-- 100% Retrocompatível com produtos simples existentes (solo / kit_fixo)
-- ============================================================================

begin;

alter table public.lojas
  add column if not exists usa_grade_variacoes boolean not null default false;

alter table public.produtos
  add column if not exists produto_pai_id uuid,
  add column if not exists eh_produto_pai boolean not null default false,
  add column if not exists atributos_grade jsonb not null default '{}'::jsonb,
  add column if not exists variacao_label text,
  add column if not exists sku text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'produtos_produto_pai_loja_fkey'
      and conrelid = 'public.produtos'::regclass
  ) then
    alter table public.produtos
      add constraint produtos_produto_pai_loja_fkey
      foreign key (produto_pai_id, loja_id)
      references public.produtos(id, loja_id) on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'produtos_hierarquia_grade_check'
      and conrelid = 'public.produtos'::regclass
  ) then
    alter table public.produtos
      add constraint produtos_hierarquia_grade_check
      check (not (eh_produto_pai = true and produto_pai_id is not null));
  end if;
end
$$;

create index if not exists idx_produtos_pai_loja
  on public.produtos (loja_id, produto_pai_id)
  where produto_pai_id is not null;

create index if not exists idx_produtos_eh_pai_loja
  on public.produtos (loja_id, eh_produto_pai)
  where eh_produto_pai = true;

-- ============================================================================
-- Trigger automático de consolidação de saldo e faixa de preço no Produto Pai
-- ============================================================================

create or replace function public.sync_produto_pai_estoque()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pai_id uuid;
  v_loja_id uuid;
  v_total_estoque integer := 0;
  v_min_venda numeric(12,2);
  v_min_custo numeric(12,2);
begin
  if pg_trigger_depth() > 3 then
    return coalesce(new, old);
  end if;

  v_pai_id := coalesce(new.produto_pai_id, old.produto_pai_id);
  v_loja_id := coalesce(new.loja_id, old.loja_id);

  if v_pai_id is null or v_loja_id is null then
    return coalesce(new, old);
  end if;

  select
    coalesce(sum(p.estoque) filter (where p.ativo = true), 0)::integer,
    min(p.preco_venda) filter (where p.ativo = true and p.preco_venda > 0),
    min(p.preco_custo) filter (where p.ativo = true and p.preco_custo >= 0)
  into v_total_estoque, v_min_venda, v_min_custo
  from public.produtos as p
  where p.loja_id = v_loja_id
    and p.produto_pai_id = v_pai_id;

  update public.produtos
  set estoque = greatest(coalesce(v_total_estoque, 0), 0),
      preco_venda = coalesce(v_min_venda, preco_venda),
      preco_custo = coalesce(v_min_custo, preco_custo),
      atualizado_em = now()
  where id = v_pai_id
    and loja_id = v_loja_id
    and eh_produto_pai = true;

  return coalesce(new, old);
end
$$;

drop trigger if exists trg_produtos_sync_pai on public.produtos;
create trigger trg_produtos_sync_pai
  after insert or update of estoque, ativo, preco_venda, preco_custo or delete
  on public.produtos
  for each row
  execute function public.sync_produto_pai_estoque();

-- ============================================================================
-- Atualização de criar_loja_sob_medida com suporte a flag usa_grade_variacoes
-- ============================================================================

drop function if exists public.criar_loja_sob_medida(text, text, jsonb, jsonb);
create or replace function public.criar_loja_sob_medida(
  p_nome text,
  p_nicho text default null,
  p_setores jsonb default '[]'::jsonb,
  p_marcas jsonb default '[]'::jsonb,
  p_usa_grade boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_loja_id uuid;
  v_nome_loja text;
  v_nicho text;
  v_nome_usuario text;
  v_email text;
  v_setor_nome text;
  v_setor_id uuid;
  v_primeiro_setor_id uuid;
  v_marca_item jsonb;
  v_marca_nome text;
  v_marca_setor_nome text;
  v_setores_criados integer := 0;
  v_marcas_criadas integer := 0;
begin
  if v_user_id is null then
    raise exception 'Autenticação obrigatória';
  end if;
  if not public.auth_user_is_google(v_user_id) then
    raise exception 'Entre com uma conta Google para criar uma loja';
  end if;

  v_nome_loja := nullif(btrim(p_nome), '');
  if v_nome_loja is null then
    raise exception 'O nome da loja é obrigatório';
  end if;
  if length(v_nome_loja) > 120 then
    v_nome_loja := left(v_nome_loja, 120);
  end if;

  v_nicho := nullif(left(btrim(coalesce(p_nicho, '')), 120), '');

  if exists (select 1 from public.usuarios where id = v_user_id) then
    raise exception 'Este usuário já pertence a uma loja';
  end if;

  select
    coalesce(
      nullif(btrim(au.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(au.raw_user_meta_data ->> 'name'), ''),
      au.email
    ),
    au.email
  into v_nome_usuario, v_email
  from auth.users as au
  where au.id = v_user_id;

  insert into public.lojas (nome, nicho, usa_grade_variacoes)
  values (v_nome_loja, v_nicho, coalesce(p_usa_grade, false))
  returning id into v_loja_id;

  insert into public.usuarios (id, loja_id, nome, email, role, permissoes)
  values (
    v_user_id,
    v_loja_id,
    coalesce(v_nome_usuario, 'Proprietário'),
    v_email,
    'dono',
    '{"pdv": true, "fiado": true}'::jsonb
  );

  insert into public.assinaturas_loja (loja_id, status, janela_inicial_ate)
  values (v_loja_id, 'janela_inicial', now() + interval '5 hours')
  on conflict (loja_id) do nothing;

  if jsonb_typeof(p_setores) = 'array' then
    for v_setor_nome in
      select nullif(btrim(val), '')
      from jsonb_array_elements_text(p_setores) as t(val)
      limit 25
    loop
      continue when v_setor_nome is null;

      select id into v_setor_id
      from public.setores
      where loja_id = v_loja_id
        and lower(btrim(nome)) = lower(v_setor_nome)
      limit 1;

      if v_setor_id is null then
        insert into public.setores (loja_id, nome)
        values (v_loja_id, v_setor_nome)
        on conflict (loja_id, nome) do nothing
        returning id into v_setor_id;

        if found then
          v_setores_criados := v_setores_criados + 1;
        end if;
      end if;

      if v_primeiro_setor_id is null and v_setor_id is not null then
        v_primeiro_setor_id := v_setor_id;
      end if;
    end loop;
  end if;

  if v_primeiro_setor_id is null then
    select id into v_primeiro_setor_id
    from public.setores
    where loja_id = v_loja_id
    order by criado_em, id
    limit 1;
  end if;

  if jsonb_typeof(p_marcas) = 'array' then
    for v_marca_item in
      select value
      from jsonb_array_elements(p_marcas)
      limit 30
    loop
      continue when jsonb_typeof(v_marca_item) <> 'object';

      v_marca_nome := nullif(btrim(v_marca_item ->> 'nome'), '');
      v_marca_setor_nome := nullif(btrim(v_marca_item ->> 'setor'), '');
      continue when v_marca_nome is null;

      if exists (
        select 1
        from public.marcas
        where loja_id = v_loja_id
          and lower(btrim(nome)) = lower(v_marca_nome)
      ) then
        continue;
      end if;

      v_setor_id := null;
      if v_marca_setor_nome is not null then
        select id into v_setor_id
        from public.setores
        where loja_id = v_loja_id
          and lower(btrim(nome)) = lower(v_marca_setor_nome)
        limit 1;
      end if;

      if v_setor_id is null then
        v_setor_id := v_primeiro_setor_id;
      end if;

      insert into public.marcas (loja_id, setor_id, nome)
      values (v_loja_id, v_setor_id, v_marca_nome)
      on conflict (loja_id, nome) do nothing;

      if found then
        v_marcas_criadas := v_marcas_criadas + 1;
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'loja_id', v_loja_id,
    'nicho', v_nicho,
    'usa_grade', coalesce(p_usa_grade, false),
    'setores_criados', v_setores_criados,
    'marcas_criadas', v_marcas_criadas
  );
end
$$;

-- ============================================================================
-- Blindagem em registrar_venda e registrar_entrada_estoque contra Produto Pai
-- ============================================================================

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
  v_is_parent boolean;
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
  v_zero_stock_items integer := 0;
begin
  v_result := public.claim_pdv_operation(p_chave, 'registrar_venda', p_payload);
  if v_result is not null then
    return v_result;
  end if;

  if not (public.sou_dono_da_loja() or public.tenho_permissao('pdv')) then
    raise exception 'Você não tem permissão para registrar vendas no PDV';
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
      select nome, preco_venda, preco_custo, ativo, coalesce(eh_produto_pai, false)
      into v_product_name, v_unit_price, v_unit_cost, v_product_active, v_is_parent
      from public.produtos
      where id = v_product_id and loja_id = v_loja_id
      for share;
      if not found or not v_product_active then
        raise exception 'Produto não encontrado ou inativo nesta loja';
      end if;
      if v_is_parent then
        raise exception 'Selecione uma variação específica (tamanho/cor) de "%" antes de concluir a venda', v_product_name;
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
      v_zero_stock_items := v_zero_stock_items + 1;
      insert into public.vendas_itens (
        loja_id, usuario_id, venda_id, produto_id, nome,
        quantidade, preco_custo, preco_venda
      )
      values (
        v_loja_id, v_user_id, v_sale_id, v_product_id,
        v_resolved_item->>'name', v_remaining,
        coalesce((v_resolved_item->>'unit_cost')::numeric, 0),
        (v_resolved_item->>'unit_price')::numeric
      );
    end if;
  end loop;

  v_result := jsonb_build_object(
    'venda_id', v_sale_id,
    'itens_sem_estoque', v_zero_stock_items
  );
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

create or replace function public.registrar_entrada_estoque(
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
  v_product_id uuid;
  v_product public.produtos%rowtype;
  v_quantity integer := (p_payload->>'quantity')::integer;
  v_cost numeric(12,2) := (p_payload->>'unit_cost')::numeric(12,2);
  v_sell_price numeric(12,2) := (p_payload->>'unit_price')::numeric(12,2);
  v_expiry_date date := nullif(btrim(p_payload->>'data_validade'), '')::date;
  v_result jsonb;
begin
  v_result := public.claim_pdv_operation(
    p_chave, 'registrar_entrada_estoque', p_payload
  );
  if v_result is not null then return v_result; end if;

  if not (
    public.sou_dono_da_loja()
    or public.tenho_permissao('cadastro_produto')
    or public.tenho_permissao('agente_ia')
  ) then
    raise exception 'Você não tem permissão para cadastrar produtos ou lotes de estoque';
  end if;

  if v_quantity is null or v_quantity < 0
    or v_cost is null or v_cost < 0
    or v_sell_price is null or v_sell_price < 0
  then
    raise exception 'Quantidade e preços inválidos';
  end if;

  if nullif(p_payload->>'product_id', '') is null then
    if nullif(btrim(p_payload->>'name'), '') is null then
      raise exception 'O nome do produto é obrigatório';
    end if;
    insert into public.produtos (
      loja_id, nome, tipo, codigo_barras, marca_id,
      preco_custo, preco_venda, estoque, imagem_url
    )
    values (
      v_loja_id,
      btrim(p_payload->>'name'),
      coalesce(nullif(p_payload->>'tipo', ''), 'solo'),
      nullif(btrim(p_payload->>'codigo_barras'), ''),
      nullif(p_payload->>'marca_id', '')::uuid,
      v_cost,
      v_sell_price,
      0,
      nullif(btrim(p_payload->>'imagem_url'), '')
    )
    returning id into v_product_id;
  else
    v_product_id := (p_payload->>'product_id')::uuid;
    select * into v_product
    from public.produtos
    where id = v_product_id and loja_id = v_loja_id and ativo
    for update;
    if not found then raise exception 'Produto não encontrado ou inativo nesta loja'; end if;
    if coalesce(v_product.eh_produto_pai, false) then
      raise exception 'Adicione estoque diretamente na variação desejada deste produto';
    end if;
    update public.produtos
    set preco_venda = v_sell_price,
        preco_custo = v_cost,
        atualizado_em = now()
    where id = v_product_id and loja_id = v_loja_id;
  end if;

  insert into public.estoque_lotes (
    loja_id, produto_id, quantidade_inicial, quantidade_atual,
    preco_custo, status, data_validade
  )
  values (
    v_loja_id, v_product_id, v_quantity, v_quantity,
    v_cost, case when v_quantity > 0 then 'ativo' else 'esgotado' end,
    v_expiry_date
  );

  v_result := jsonb_build_object('produto_id', v_product_id);
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

-- ============================================================================
-- RPC Atômica e Idempotente: Cadastrar Produto Pai + Grade de Variações
-- ============================================================================

create or replace function public.cadastrar_produto_grade(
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
  v_result jsonb;
  v_pai_id uuid;
  v_pai_nome text;
  v_marca_id uuid;
  v_imagem_url text;
  v_atributos_pai jsonb;
  v_variacoes jsonb;
  v_var jsonb;
  v_var_id uuid;
  v_var_label text;
  v_var_nome text;
  v_var_sku text;
  v_var_barcode text;
  v_var_price numeric(12,2);
  v_var_cost numeric(12,2);
  v_var_qty integer;
  v_var_expiry date;
  v_var_attrs jsonb;
  v_first_price numeric(12,2) := 0;
  v_first_cost numeric(12,2) := 0;
  v_created_vars jsonb := '[]'::jsonb;
  v_pai_row public.produtos%rowtype;
begin
  v_result := public.claim_pdv_operation(p_chave, 'cadastrar_produto_grade', p_payload);
  if v_result is not null then
    return v_result;
  end if;

  if not (
    public.sou_dono_da_loja()
    or public.tenho_permissao('cadastro_produto')
    or public.tenho_permissao('agente_ia')
  ) then
    raise exception 'Você não tem permissão para cadastrar produtos com grade/variações';
  end if;

  if jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Payload inválido para cadastro de grade';
  end if;

  v_variacoes := p_payload->'variacoes';
  if jsonb_typeof(v_variacoes) <> 'array'
    or jsonb_array_length(v_variacoes) = 0
    or jsonb_array_length(v_variacoes) > 60
  then
    raise exception 'Informe entre 1 e 60 variações para a grade';
  end if;

  v_pai_id := nullif(btrim(coalesce(p_payload->>'produto_pai_id', '')), '')::uuid;
  v_marca_id := nullif(btrim(coalesce(p_payload->>'marca_id', '')), '')::uuid;
  v_imagem_url := nullif(btrim(coalesce(p_payload->>'imagem_url', '')), '');
  v_atributos_pai := case
    when jsonb_typeof(p_payload->'atributos_grade') = 'object' then p_payload->'atributos_grade'
    else '{}'::jsonb
  end;

  if v_pai_id is not null then
    select * into v_pai_row
    from public.produtos
    where id = v_pai_id
      and loja_id = v_loja_id
      and eh_produto_pai = true
      and ativo = true
    for update;

    if not found then
      raise exception 'Produto pai não encontrado ou inativo nesta loja';
    end if;

    v_pai_nome := coalesce(nullif(btrim(coalesce(p_payload->>'name', '')), ''), v_pai_row.nome);
    v_marca_id := coalesce(v_marca_id, v_pai_row.marca_id);
    v_imagem_url := coalesce(v_imagem_url, v_pai_row.imagem_url);
  else
    v_pai_nome := nullif(btrim(coalesce(p_payload->>'name', '')), '');
    if v_pai_nome is null then
      raise exception 'O nome do produto pai é obrigatório';
    end if;

    v_first_price := greatest(coalesce((v_variacoes->0->>'unit_price')::numeric(12,2), (p_payload->>'unit_price')::numeric(12,2), 0), 0);
    v_first_cost := greatest(coalesce((v_variacoes->0->>'unit_cost')::numeric(12,2), (p_payload->>'unit_cost')::numeric(12,2), 0), 0);

    insert into public.produtos (
      loja_id, nome, tipo, eh_produto_pai, produto_pai_id,
      atributos_grade, codigo_barras, marca_id,
      preco_custo, preco_venda, estoque, imagem_url
    )
    values (
      v_loja_id,
      v_pai_nome,
      'grade',
      true,
      null,
      v_atributos_pai,
      null,
      v_marca_id,
      v_first_cost,
      v_first_price,
      0,
      v_imagem_url
    )
    returning id into v_pai_id;
  end if;

  for v_var in
    select value from jsonb_array_elements(v_variacoes)
  loop
    v_var_label := nullif(btrim(coalesce(v_var->>'variacao_label', '')), '');
    if v_var_label is null then
      raise exception 'Todas as variações precisam de identificação (ex: P, M, 38, 220V)';
    end if;

    v_var_qty := coalesce((v_var->>'quantity')::integer, 0);
    v_var_price := coalesce((v_var->>'unit_price')::numeric(12,2), (p_payload->>'unit_price')::numeric(12,2), 0);
    v_var_cost := coalesce((v_var->>'unit_cost')::numeric(12,2), (p_payload->>'unit_cost')::numeric(12,2), 0);
    v_var_barcode := nullif(btrim(coalesce(v_var->>'codigo_barras', '')), '');
    v_var_sku := nullif(btrim(coalesce(v_var->>'sku', '')), '');
    v_var_expiry := nullif(btrim(coalesce(v_var->>'data_validade', '')), '')::date;
    v_var_attrs := case
      when jsonb_typeof(v_var->'atributos_grade') = 'object' then v_var->'atributos_grade'
      else jsonb_build_object('Variação', v_var_label)
    end;

    if v_var_qty < 0 or v_var_price < 0 or v_var_cost < 0 then
      raise exception 'Quantidade e preços inválidos na variação "%"', v_var_label;
    end if;

    if exists (
      select 1 from public.produtos
      where loja_id = v_loja_id
        and produto_pai_id = v_pai_id
        and ativo = true
        and lower(btrim(coalesce(variacao_label, ''))) = lower(v_var_label)
    ) then
      raise exception 'A variação "%" já existe neste produto', v_var_label;
    end if;

    if v_var_barcode is not null and exists (
      select 1 from public.produtos
      where loja_id = v_loja_id
        and ativo = true
        and codigo_barras = v_var_barcode
    ) then
      raise exception 'O código de barras "%" já está cadastrado em outro produto desta loja', v_var_barcode;
    end if;

    v_var_nome := coalesce(
      nullif(btrim(coalesce(v_var->>'nome', '')), ''),
      v_pai_nome || ' - ' || v_var_label
    );

    insert into public.produtos (
      loja_id, produto_pai_id, eh_produto_pai, nome, tipo,
      variacao_label, atributos_grade, sku, codigo_barras,
      marca_id, preco_custo, preco_venda, estoque, imagem_url
    )
    values (
      v_loja_id,
      v_pai_id,
      false,
      v_var_nome,
      'variacao',
      v_var_label,
      v_var_attrs,
      v_var_sku,
      v_var_barcode,
      v_marca_id,
      v_var_cost,
      v_var_price,
      0,
      coalesce(nullif(btrim(coalesce(v_var->>'imagem_url', '')), ''), v_imagem_url)
    )
    returning id into v_var_id;

    insert into public.estoque_lotes (
      loja_id, produto_id, quantidade_inicial, quantidade_atual,
      preco_custo, status, data_validade
    )
    values (
      v_loja_id,
      v_var_id,
      v_var_qty,
      v_var_qty,
      v_var_cost,
      case when v_var_qty > 0 then 'ativo' else 'esgotado' end,
      v_var_expiry
    );

    v_created_vars := v_created_vars || jsonb_build_array(
      jsonb_build_object(
        'id', v_var_id,
        'nome', v_var_nome,
        'variacao_label', v_var_label,
        'codigo_barras', v_var_barcode,
        'quantidade', v_var_qty,
        'preco_venda', v_var_price
      )
    );
  end loop;

  update public.lojas
  set usa_grade_variacoes = true
  where id = v_loja_id
    and usa_grade_variacoes = false;

  v_result := jsonb_build_object(
    'produto_pai_id', v_pai_id,
    'nome', v_pai_nome,
    'variacoes', v_created_vars
  );
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

revoke all on function public.sync_produto_pai_estoque() from public, anon, authenticated;
revoke all on function public.criar_loja_sob_medida(text, text, jsonb, jsonb, boolean) from public, anon;
revoke all on function public.cadastrar_produto_grade(uuid, jsonb) from public, anon;

grant execute on function public.criar_loja_sob_medida(text, text, jsonb, jsonb, boolean) to authenticated;
grant execute on function public.cadastrar_produto_grade(uuid, jsonb) to authenticated;

commit;
