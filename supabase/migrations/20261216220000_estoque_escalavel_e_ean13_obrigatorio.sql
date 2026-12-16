-- ============================================================================
-- Refatoração Estrutural:
--   1. Código de barras EAN-13 obrigatório gerado automaticamente no backend
--   2. Visão de Estoque escalável em 3 níveis (Setor -> Marca -> Produtos paginados)
--   3. Busca inteligente rápida estilo PDV com índices pg_trgm e composto
-- 100% Idempotente e seguro para reexecução em produção.
-- ============================================================================

begin;

-- ============================================================================
-- 1. EXTENSÃO pg_trgm E ÍNDICES DE BUSCA / DRILL-DOWN
-- ============================================================================

create extension if not exists pg_trgm;

do $$
declare
  v_trgm_schema text;
begin
  select n.nspname
  into v_trgm_schema
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';

  if v_trgm_schema is not null then
    execute format(
      'create index if not exists idx_produtos_nome_trgm on public.produtos using gin (nome %I.gin_trgm_ops)',
      v_trgm_schema
    );
    execute format(
      'create index if not exists idx_produtos_variacao_label_trgm on public.produtos using gin (variacao_label %I.gin_trgm_ops)',
      v_trgm_schema
    );
  end if;
end
$$;

create index if not exists idx_produtos_loja_codigo_barras
  on public.produtos (loja_id, codigo_barras);

create index if not exists idx_produtos_loja_sku
  on public.produtos (loja_id, lower(sku))
  where sku is not null;

create index if not exists idx_produtos_loja_ativo_marca_nome
  on public.produtos (loja_id, marca_id, nome)
  where ativo = true and produto_pai_id is null;

create index if not exists idx_estoque_lotes_loja_prod_saldo
  on public.estoque_lotes (loja_id, produto_id)
  where quantidade_atual > 0;

-- ============================================================================
-- 2. GERAÇÃO AUTOMÁTICA DE EAN-13 INTERNO (PREFIXO 200..299 + DÍGITO MOD-10)
-- ============================================================================

create or replace function public.calcular_digito_ean13(p_base12 text)
returns char(1)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_clean text := btrim(coalesce(p_base12, ''));
  v_sum integer := 0;
  v_digit integer;
  v_i integer;
begin
  if v_clean !~ '^[0-9]{12}$' then
    raise exception 'Base EAN-13 inválida (esperados 12 dígitos): "%"', p_base12;
  end if;

  for v_i in 1..12 loop
    v_digit := substr(v_clean, v_i, 1)::integer;
    if (v_i % 2) = 0 then
      v_sum := v_sum + (v_digit * 3);
    else
      v_sum := v_sum + v_digit;
    end if;
  end loop;

  return (((10 - (v_sum % 10)) % 10))::text::char(1);
end
$$;

create or replace function public.gerar_ean13_interno_loja(p_loja_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_attempt integer := 0;
  v_hex text;
  v_prefix integer;
  v_part1 integer;
  v_part2 integer;
  v_base12 text;
  v_ean text;
begin
  for v_attempt in 1..80 loop
    v_hex := md5(
      clock_timestamp()::text
      || ':' || pg_backend_pid()::text
      || ':' || random()::text
      || ':' || coalesce(p_loja_id::text, '')
      || ':' || v_attempt::text
    );
    v_prefix := 200 + ((('x' || substr(v_hex, 1, 2))::bit(8)::integer) % 100);
    v_part1 := (('x' || substr(v_hex, 3, 7))::bit(28)::integer) % 100000;
    v_part2 := (('x' || substr(v_hex, 10, 7))::bit(28)::integer) % 10000;
    v_base12 := lpad(v_prefix::text, 3, '0')
      || lpad(v_part1::text, 5, '0')
      || lpad(v_part2::text, 4, '0');
    v_ean := v_base12 || public.calcular_digito_ean13(v_base12);

    if p_loja_id is null or not exists (
      select 1
      from public.produtos
      where loja_id = p_loja_id
        and codigo_barras = v_ean
    ) then
      return v_ean;
    end if;
  end loop;

  raise exception 'Não foi possível gerar um código EAN-13 único para a loja %', p_loja_id;
end
$$;

create or replace function public.trg_produtos_garantir_ean13()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.codigo_barras := nullif(btrim(coalesce(new.codigo_barras, '')), '');

  -- Itens vendáveis (avulso/solo, kit_fixo ou variação de grade) nunca ficam sem código de barras
  if coalesce(new.eh_produto_pai, false) = false
     and lower(coalesce(new.tipo, 'solo')) <> 'grade'
     and new.codigo_barras is null
  then
    new.codigo_barras := public.gerar_ean13_interno_loja(new.loja_id);
  end if;

  return new;
end
$$;

drop trigger if exists trg_produtos_garantir_ean13 on public.produtos;
create trigger trg_produtos_garantir_ean13
  before insert or update on public.produtos
  for each row
  execute function public.trg_produtos_garantir_ean13();

-- Backfill idempotente para todos os produtos vendáveis e variações já existentes sem código de barras
do $$
declare
  v_row record;
begin
  for v_row in
    select id, loja_id
    from public.produtos
    where coalesce(eh_produto_pai, false) = false
      and lower(coalesce(tipo, 'solo')) <> 'grade'
      and nullif(btrim(coalesce(codigo_barras, '')), '') is null
    order by criado_em asc, id asc
  loop
    update public.produtos
    set codigo_barras = public.gerar_ean13_interno_loja(v_row.loja_id),
        atualizado_em = now()
    where id = v_row.id
      and nullif(btrim(coalesce(codigo_barras, '')), '') is null;
  end loop;
end
$$;

-- ============================================================================
-- 3. ATUALIZAÇÃO DAS RPCs DE CRIAÇÃO PARA RETORNAR O EAN-13 GERADO PELO BANCO
-- ============================================================================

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
  v_barcode text;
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
    returning id, codigo_barras into v_product_id, v_barcode;
  else
    v_product_id := (p_payload->>'product_id')::uuid;
    select * into v_product
    from public.produtos
    where id = v_product_id and loja_id = v_loja_id and ativo
    for update;
    if not found then raise exception 'Produto não encontrado ou inativo nesta loja'; end if;
    if coalesce(v_product.eh_produto_pai, false) then
      raise exception 'Produto com grade deve receber entrada por variação';
    end if;
    update public.produtos
    set preco_venda = v_sell_price,
        preco_custo = v_cost,
        atualizado_em = now()
    where id = v_product_id and loja_id = v_loja_id
    returning codigo_barras into v_barcode;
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

  v_result := jsonb_build_object(
    'produto_id', v_product_id,
    'codigo_barras', v_barcode
  );
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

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
    returning id, codigo_barras into v_var_id, v_var_barcode;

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

create or replace function public.cadastrar_lote_produtos(
  p_chave uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loja_id uuid := public.minha_loja_id();
  v_result jsonb;
  v_itens jsonb;
  v_item jsonb;
  v_nome text;
  v_tipo text;
  v_barcode text;
  v_sku text;
  v_marca_id uuid;
  v_qty integer;
  v_cost numeric(12,2);
  v_price numeric(12,2);
  v_expiry date;
  v_prod_id uuid;
  v_created_items jsonb := '[]'::jsonb;
begin
  v_result := public.claim_pdv_operation(p_chave, 'cadastrar_lote_produtos', p_payload);
  if v_result is not null then
    return v_result;
  end if;

  if not (
    public.sou_dono_da_loja()
    or public.tenho_permissao('cadastro_produto')
    or public.tenho_permissao('agente_ia')
  ) then
    raise exception 'Você não tem permissão para cadastrar produtos em lote';
  end if;

  if jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Payload inválido para cadastro em lote';
  end if;

  v_itens := p_payload->'itens';
  if jsonb_typeof(v_itens) <> 'array'
    or jsonb_array_length(v_itens) = 0
    or jsonb_array_length(v_itens) > 100
  then
    raise exception 'Informe entre 1 e 100 itens para cadastro em lote';
  end if;

  for v_item in
    select value from jsonb_array_elements(v_itens)
  loop
    v_nome := nullif(btrim(coalesce(v_item->>'name', v_item->>'nome', '')), '');
    if v_nome is null then
      raise exception 'Todos os produtos do lote precisam de nome';
    end if;

    v_tipo := case when coalesce(v_item->>'tipo', 'solo') = 'kit_fixo' then 'kit_fixo' else 'solo' end;
    v_barcode := nullif(btrim(coalesce(v_item->>'codigo_barras', '')), '');
    v_sku := nullif(btrim(coalesce(v_item->>'sku', '')), '');
    v_marca_id := nullif(btrim(coalesce(v_item->>'marca_id', '')), '')::uuid;
    v_qty := coalesce((v_item->>'quantity')::integer, (v_item->>'quantidade_inicial')::integer, 0);
    v_price := coalesce((v_item->>'unit_price')::numeric(12,2), (v_item->>'preco_venda')::numeric(12,2), 0);
    v_cost := coalesce((v_item->>'unit_cost')::numeric(12,2), (v_item->>'preco_custo')::numeric(12,2), round(v_price * 0.5, 2));
    v_expiry := nullif(btrim(coalesce(v_item->>'data_validade', '')), '')::date;

    if v_qty < 0 or v_price < 0 or v_cost < 0 then
      raise exception 'Quantidade e preços inválidos no produto "%"', v_nome;
    end if;

    if v_barcode is not null and exists (
      select 1 from public.produtos
      where loja_id = v_loja_id
        and ativo = true
        and codigo_barras = v_barcode
    ) then
      raise exception 'O código de barras "%" já está cadastrado nesta loja', v_barcode;
    end if;

    insert into public.produtos (
      loja_id, nome, tipo, eh_produto_pai, sku, codigo_barras,
      marca_id, preco_custo, preco_venda, estoque, imagem_url
    )
    values (
      v_loja_id,
      v_nome,
      v_tipo,
      false,
      v_sku,
      v_barcode,
      v_marca_id,
      v_cost,
      v_price,
      0,
      nullif(btrim(coalesce(v_item->>'imagem_url', '')), '')
    )
    returning id, codigo_barras into v_prod_id, v_barcode;

    insert into public.estoque_lotes (
      loja_id, produto_id, quantidade_inicial, quantidade_atual,
      preco_custo, status, data_validade
    )
    values (
      v_loja_id,
      v_prod_id,
      v_qty,
      v_qty,
      v_cost,
      case when v_qty > 0 then 'ativo' else 'esgotado' end,
      v_expiry
    );

    v_created_items := v_created_items || jsonb_build_array(
      jsonb_build_object(
        'id', v_prod_id,
        'nome', v_nome,
        'codigo_barras', v_barcode,
        'quantidade', v_qty,
        'preco_venda', v_price
      )
    );
  end loop;

  v_result := jsonb_build_object(
    'itens', v_created_items,
    'total', jsonb_array_length(v_created_items)
  );
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

-- ============================================================================
-- 4. RPCs ESCALÁVEIS DE ESTOQUE (DRILL-DOWN 3 NÍVEIS + BUSCA RÁPIDA ESTILO PDV)
-- ============================================================================

create or replace function public.listar_setores_estoque()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loja_id uuid := public.minha_loja_id();
  v_setores jsonb := '[]'::jsonb;
  v_resumo jsonb;
begin
  if v_loja_id is null or not (
    public.sou_dono_da_loja()
    or public.tenho_permissao('estoque')
    or public.tenho_permissao('cadastro_produto')
    or public.tenho_permissao('pdv')
  ) then
    raise exception 'Você não tem permissão para consultar o estoque desta loja';
  end if;

  with lot_saldos as (
    select
      el.produto_id,
      coalesce(sum(el.quantidade_atual), 0)::integer as saldo
    from public.estoque_lotes as el
    where el.loja_id = v_loja_id
      and el.quantidade_atual > 0
    group by el.produto_id
  ),
  top_prods as (
    select
      p.id,
      p.marca_id,
      p.eh_produto_pai,
      m.setor_id,
      s.nome as setor_nome,
      case
        when p.eh_produto_pai then coalesce((
          select sum(coalesce(ls.saldo, 0))::integer
          from public.produtos as ch
          left join lot_saldos as ls on ls.produto_id = ch.id
          where ch.loja_id = v_loja_id
            and ch.produto_pai_id = p.id
            and ch.ativo = true
        ), 0)
        else coalesce(ls_self.saldo, 0)
      end as unidades
    from public.produtos as p
    left join public.marcas as m
      on m.id = p.marca_id and m.loja_id = v_loja_id
    left join public.setores as s
      on s.id = m.setor_id and s.loja_id = v_loja_id
    left join lot_saldos as ls_self
      on ls_self.produto_id = p.id
    where p.loja_id = v_loja_id
      and p.ativo = true
      and (
        p.produto_pai_id is null
        or not exists (
          select 1
          from public.produtos as pai
          where pai.id = p.produto_pai_id
            and pai.loja_id = v_loja_id
            and pai.ativo = true
        )
      )
  ),
  vendaveis_criticos as (
    select
      coalesce(s.id, '00000000-0000-0000-0000-000000000000'::uuid) as setor_key,
      s.id as setor_id,
      count(*) filter (where coalesce(ls.saldo, 0) = 0)::integer as zerados,
      count(*) filter (where coalesce(ls.saldo, 0) > 0 and coalesce(ls.saldo, 0) <= 3)::integer as baixos
    from public.produtos as pv
    left join public.produtos as pai
      on pai.id = pv.produto_pai_id and pai.loja_id = v_loja_id
    left join public.marcas as m
      on m.id = coalesce(pv.marca_id, pai.marca_id) and m.loja_id = v_loja_id
    left join public.setores as s
      on s.id = m.setor_id and s.loja_id = v_loja_id
    left join lot_saldos as ls
      on ls.produto_id = pv.id
    where pv.loja_id = v_loja_id
      and pv.ativo = true
      and coalesce(pv.eh_produto_pai, false) = false
    group by s.id
  ),
  agrupado as (
    select
      tp.setor_id,
      case when tp.setor_id is null then 'GERAL / Sem Setor' else max(tp.setor_nome) end as nome,
      (tp.setor_id is null) as eh_sem_setor,
      count(*)::integer as total_produtos,
      coalesce(sum(tp.unidades), 0)::integer as total_unidades,
      count(distinct coalesce(tp.marca_id, '00000000-0000-0000-0000-000000000000'::uuid))::integer as total_marcas,
      coalesce(max(vc.zerados), 0)::integer as zerados,
      coalesce(max(vc.baixos), 0)::integer as baixos
    from top_prods as tp
    left join vendaveis_criticos as vc
      on vc.setor_key = coalesce(tp.setor_id, '00000000-0000-0000-0000-000000000000'::uuid)
    group by tp.setor_id
    having count(*) > 0
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'setor_id', a.setor_id,
          'nome', a.nome,
          'eh_sem_setor', a.eh_sem_setor,
          'total_produtos', a.total_produtos,
          'total_unidades', a.total_unidades,
          'total_marcas', a.total_marcas,
          'zerados', a.zerados,
          'baixos', a.baixos
        )
        order by a.eh_sem_setor asc, lower(a.nome) asc
      ),
      '[]'::jsonb
    ),
    jsonb_build_object(
      'total_setores', count(*)::integer,
      'total_produtos', coalesce(sum(a.total_produtos), 0)::integer,
      'total_unidades', coalesce(sum(a.total_unidades), 0)::integer,
      'zerados', coalesce(sum(a.zerados), 0)::integer,
      'baixos', coalesce(sum(a.baixos), 0)::integer
    )
  into v_setores, v_resumo
  from agrupado as a;

  return jsonb_build_object(
    'setores', v_setores,
    'resumo', coalesce(
      v_resumo,
      jsonb_build_object(
        'total_setores', 0,
        'total_produtos', 0,
        'total_unidades', 0,
        'zerados', 0,
        'baixos', 0
      )
    )
  );
end
$$;

create or replace function public.listar_marcas_setor_estoque(
  p_setor_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loja_id uuid := public.minha_loja_id();
  v_marcas jsonb := '[]'::jsonb;
begin
  if v_loja_id is null or not (
    public.sou_dono_da_loja()
    or public.tenho_permissao('estoque')
    or public.tenho_permissao('cadastro_produto')
    or public.tenho_permissao('pdv')
  ) then
    raise exception 'Você não tem permissão para consultar o estoque desta loja';
  end if;

  with lot_saldos as (
    select
      el.produto_id,
      coalesce(sum(el.quantidade_atual), 0)::integer as saldo
    from public.estoque_lotes as el
    where el.loja_id = v_loja_id
      and el.quantidade_atual > 0
    group by el.produto_id
  ),
  top_prods as (
    select
      p.id,
      p.marca_id,
      case when p.marca_id is null then 'Sem marca' else m.nome end as marca_nome,
      (p.marca_id is null) as eh_sem_marca,
      case
        when p.eh_produto_pai then coalesce((
          select sum(coalesce(ls.saldo, 0))::integer
          from public.produtos as ch
          left join lot_saldos as ls on ls.produto_id = ch.id
          where ch.loja_id = v_loja_id
            and ch.produto_pai_id = p.id
            and ch.ativo = true
        ), 0)
        else coalesce(ls_self.saldo, 0)
      end as unidades
    from public.produtos as p
    left join public.marcas as m
      on m.id = p.marca_id and m.loja_id = v_loja_id
    left join lot_saldos as ls_self
      on ls_self.produto_id = p.id
    where p.loja_id = v_loja_id
      and p.ativo = true
      and (
        p.produto_pai_id is null
        or not exists (
          select 1
          from public.produtos as pai
          where pai.id = p.produto_pai_id
            and pai.loja_id = v_loja_id
            and pai.ativo = true
        )
      )
      and (
        (p_setor_id is not null and m.setor_id = p_setor_id)
        or (p_setor_id is null and (p.marca_id is null or m.setor_id is null))
      )
  ),
  agrupado as (
    select
      tp.marca_id,
      max(tp.marca_nome) as nome,
      bool_or(tp.eh_sem_marca) as eh_sem_marca,
      count(*)::integer as total_produtos,
      coalesce(sum(tp.unidades), 0)::integer as total_unidades,
      count(*) filter (where tp.unidades = 0)::integer as zerados
    from top_prods as tp
    group by tp.marca_id
    having count(*) > 0
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'marca_id', a.marca_id,
        'nome', a.nome,
        'eh_sem_marca', a.eh_sem_marca,
        'setor_id', p_setor_id,
        'total_produtos', a.total_produtos,
        'total_unidades', a.total_unidades,
        'zerados', a.zerados
      )
      order by a.eh_sem_marca asc, lower(a.nome) asc
    ),
    '[]'::jsonb
  )
  into v_marcas
  from agrupado as a;

  return jsonb_build_object('marcas', v_marcas);
end
$$;

create or replace function public.listar_produtos_marca_estoque(
  p_setor_id uuid default null,
  p_marca_id uuid default null,
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loja_id uuid := public.minha_loja_id();
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total integer := 0;
  v_count_fetched integer := 0;
  v_items jsonb := '[]'::jsonb;
begin
  if v_loja_id is null or not (
    public.sou_dono_da_loja()
    or public.tenho_permissao('estoque')
    or public.tenho_permissao('cadastro_produto')
    or public.tenho_permissao('pdv')
  ) then
    raise exception 'Você não tem permissão para consultar o estoque desta loja';
  end if;

  select count(*)::integer
  into v_total
  from public.produtos as p
  left join public.marcas as m
    on m.id = p.marca_id and m.loja_id = v_loja_id
  where p.loja_id = v_loja_id
    and p.ativo = true
    and (
      p.produto_pai_id is null
      or not exists (
        select 1
        from public.produtos as pai
        where pai.id = p.produto_pai_id
          and pai.loja_id = v_loja_id
          and pai.ativo = true
      )
    )
    and (
      (p_marca_id is not null and p.marca_id = p_marca_id and (
        (p_setor_id is not null and m.setor_id = p_setor_id)
        or (p_setor_id is null and m.setor_id is null)
      ))
      or (p_marca_id is null and p.marca_id is null)
    );

  with pagina_plus as (
    select
      p.*,
      m.nome as marca_nome_join,
      s.id as setor_id_join,
      s.nome as setor_nome_join
    from public.produtos as p
    left join public.marcas as m
      on m.id = p.marca_id and m.loja_id = v_loja_id
    left join public.setores as s
      on s.id = m.setor_id and s.loja_id = v_loja_id
    where p.loja_id = v_loja_id
      and p.ativo = true
      and (
        p.produto_pai_id is null
        or not exists (
          select 1
          from public.produtos as pai
          where pai.id = p.produto_pai_id
            and pai.loja_id = v_loja_id
            and pai.ativo = true
        )
      )
      and (
        (p_marca_id is not null and p.marca_id = p_marca_id and (
          (p_setor_id is not null and m.setor_id = p_setor_id)
          or (p_setor_id is null and m.setor_id is null)
        ))
        or (p_marca_id is null and p.marca_id is null)
      )
    order by lower(p.nome) asc, p.id asc
    limit (v_limit + 1)
    offset v_offset
  ),
  pagina as (
    select *, row_number() over () as rn
    from pagina_plus
  ),
  cortada as (
    select * from pagina where rn <= v_limit
  ),
  hidratada as (
    select
      c.rn,
      jsonb_build_object(
        'id', c.id,
        'loja_id', c.loja_id,
        'nome', c.nome,
        'tipo', c.tipo,
        'eh_produto_pai', c.eh_produto_pai,
        'produto_pai_id', c.produto_pai_id,
        'variacao_label', c.variacao_label,
        'atributos_grade', c.atributos_grade,
        'sku', c.sku,
        'codigo_barras', c.codigo_barras,
        'marca_id', c.marca_id,
        'marca_nome', coalesce(c.marca_nome_join, 'Sem marca'),
        'setor_id', c.setor_id_join,
        'setor_nome', coalesce(c.setor_nome_join, 'GERAL / Sem Setor'),
        'preco_custo', c.preco_custo,
        'preco_venda', c.preco_venda,
        'estoque', c.estoque,
        'imagem_url', c.imagem_url,
        'lotes', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'id', el.id,
              'quantidade_inicial', el.quantidade_inicial,
              'quantidade_atual', el.quantidade_atual,
              'preco_custo', el.preco_custo,
              'status', el.status,
              'data_validade', el.data_validade,
              'criado_em', el.criado_em
            )
            order by case when el.status = 'ativo' then 0 else 1 end asc, el.criado_em asc
          )
          from public.estoque_lotes as el
          where el.loja_id = v_loja_id
            and el.produto_id = c.id
            and el.quantidade_atual > 0
        ), '[]'::jsonb),
        'variacoes', case
          when c.eh_produto_pai then coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', v.id,
                'nome', v.nome,
                'variacao_label', v.variacao_label,
                'atributos_grade', v.atributos_grade,
                'sku', v.sku,
                'codigo_barras', v.codigo_barras,
                'preco_custo', v.preco_custo,
                'preco_venda', v.preco_venda,
                'estoque', v.estoque,
                'lotes', coalesce((
                  select jsonb_agg(
                    jsonb_build_object(
                      'id', elv.id,
                      'quantidade_inicial', elv.quantidade_inicial,
                      'quantidade_atual', elv.quantidade_atual,
                      'preco_custo', elv.preco_custo,
                      'status', elv.status,
                      'data_validade', elv.data_validade,
                      'criado_em', elv.criado_em
                    )
                    order by case when elv.status = 'ativo' then 0 else 1 end asc, elv.criado_em asc
                  )
                  from public.estoque_lotes as elv
                  where elv.loja_id = v_loja_id
                    and elv.produto_id = v.id
                    and elv.quantidade_atual > 0
                ), '[]'::jsonb)
              )
              order by lower(coalesce(v.variacao_label, v.nome)) asc, v.id asc
            )
            from public.produtos as v
            where v.loja_id = v_loja_id
              and v.produto_pai_id = c.id
              and v.ativo = true
          ), '[]'::jsonb)
          else '[]'::jsonb
        end
      ) as payload
    from cortada as c
  )
  select
    (select count(*)::integer from pagina_plus),
    coalesce((select jsonb_agg(h.payload order by h.rn asc) from hidratada as h), '[]'::jsonb)
  into v_count_fetched, v_items;

  return jsonb_build_object(
    'items', v_items,
    'total', v_total,
    'has_more', v_count_fetched > v_limit,
    'next_offset', v_offset + jsonb_array_length(v_items)
  );
end
$$;

create or replace function public.buscar_estoque_produtos(
  p_termo text,
  p_limit integer default 40
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loja_id uuid := public.minha_loja_id();
  v_termo text := nullif(btrim(coalesce(p_termo, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 60);
  v_items jsonb := '[]'::jsonb;
begin
  if v_loja_id is null or not (
    public.sou_dono_da_loja()
    or public.tenho_permissao('estoque')
    or public.tenho_permissao('cadastro_produto')
    or public.tenho_permissao('pdv')
  ) then
    raise exception 'Você não tem permissão para buscar no estoque desta loja';
  end if;

  if v_termo is null then
    return jsonb_build_object('items', '[]'::jsonb, 'total', 0);
  end if;

  with matches as (
    select
      p.id as matched_id,
      coalesce(
        case
          when p.produto_pai_id is not null and exists (
            select 1
            from public.produtos as pai
            where pai.id = p.produto_pai_id
              and pai.loja_id = v_loja_id
              and pai.ativo = true
          ) then p.produto_pai_id
          else null
        end,
        p.id
      ) as target_id,
      case
        when p.produto_pai_id is not null and exists (
          select 1
          from public.produtos as pai
          where pai.id = p.produto_pai_id
            and pai.loja_id = v_loja_id
            and pai.ativo = true
        ) then true
        else false
      end as is_child_match,
      coalesce(nullif(btrim(p.variacao_label), ''), p.nome) as child_label,
      case
        when p.codigo_barras = v_termo then 1
        when lower(coalesce(p.sku, '')) = lower(v_termo) then 2
        when coalesce(p.codigo_barras, '') ilike v_termo || '%'
          or coalesce(p.sku, '') ilike v_termo || '%' then 3
        else 4
      end as prioridade
    from public.produtos as p
    where p.loja_id = v_loja_id
      and p.ativo = true
      and (
        p.codigo_barras = v_termo
        or lower(coalesce(p.sku, '')) = lower(v_termo)
        or coalesce(p.codigo_barras, '') ilike v_termo || '%'
        or coalesce(p.sku, '') ilike v_termo || '%'
        or p.nome ilike '%' || v_termo || '%'
        or coalesce(p.variacao_label, '') ilike '%' || v_termo || '%'
      )
  ),
  grouped_targets as (
    select
      m.target_id,
      min(m.prioridade) as prioridade,
      coalesce(
        array_agg(distinct m.matched_id) filter (where m.is_child_match),
        array[]::uuid[]
      ) as matched_variacao_ids,
      coalesce(
        array_agg(distinct m.child_label) filter (where m.is_child_match),
        array[]::text[]
      ) as matched_variacao_labels
    from matches as m
    group by m.target_id
  ),
  ordenado as (
    select
      p.*,
      gt.prioridade,
      gt.matched_variacao_ids,
      gt.matched_variacao_labels,
      m.nome as marca_nome_join,
      s.id as setor_id_join,
      s.nome as setor_nome_join,
      row_number() over (order by gt.prioridade asc, lower(p.nome) asc, p.id asc) as rn
    from grouped_targets as gt
    join public.produtos as p
      on p.id = gt.target_id
     and p.loja_id = v_loja_id
     and p.ativo = true
    left join public.marcas as m
      on m.id = p.marca_id and m.loja_id = v_loja_id
    left join public.setores as s
      on s.id = m.setor_id and s.loja_id = v_loja_id
    order by gt.prioridade asc, lower(p.nome) asc, p.id asc
    limit v_limit
  ),
  hidratada as (
    select
      o.rn,
      jsonb_build_object(
        'id', o.id,
        'loja_id', o.loja_id,
        'nome', o.nome,
        'tipo', o.tipo,
        'eh_produto_pai', o.eh_produto_pai,
        'produto_pai_id', o.produto_pai_id,
        'variacao_label', o.variacao_label,
        'atributos_grade', o.atributos_grade,
        'sku', o.sku,
        'codigo_barras', o.codigo_barras,
        'marca_id', o.marca_id,
        'marca_nome', coalesce(o.marca_nome_join, 'Sem marca'),
        'setor_id', o.setor_id_join,
        'setor_nome', coalesce(o.setor_nome_join, 'GERAL / Sem Setor'),
        'preco_custo', o.preco_custo,
        'preco_venda', o.preco_venda,
        'estoque', o.estoque,
        'imagem_url', o.imagem_url,
        'matched_variacao_ids', to_jsonb(o.matched_variacao_ids),
        'matched_variacao_labels', to_jsonb(o.matched_variacao_labels),
        'lotes', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'id', el.id,
              'quantidade_inicial', el.quantidade_inicial,
              'quantidade_atual', el.quantidade_atual,
              'preco_custo', el.preco_custo,
              'status', el.status,
              'data_validade', el.data_validade,
              'criado_em', el.criado_em
            )
            order by case when el.status = 'ativo' then 0 else 1 end asc, el.criado_em asc
          )
          from public.estoque_lotes as el
          where el.loja_id = v_loja_id
            and el.produto_id = o.id
            and el.quantidade_atual > 0
        ), '[]'::jsonb),
        'variacoes', case
          when o.eh_produto_pai then coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', v.id,
                'nome', v.nome,
                'variacao_label', v.variacao_label,
                'atributos_grade', v.atributos_grade,
                'sku', v.sku,
                'codigo_barras', v.codigo_barras,
                'preco_custo', v.preco_custo,
                'preco_venda', v.preco_venda,
                'estoque', v.estoque,
                'lotes', coalesce((
                  select jsonb_agg(
                    jsonb_build_object(
                      'id', elv.id,
                      'quantidade_inicial', elv.quantidade_inicial,
                      'quantidade_atual', elv.quantidade_atual,
                      'preco_custo', elv.preco_custo,
                      'status', elv.status,
                      'data_validade', elv.data_validade,
                      'criado_em', elv.criado_em
                    )
                    order by case when elv.status = 'ativo' then 0 else 1 end asc, elv.criado_em asc
                  )
                  from public.estoque_lotes as elv
                  where elv.loja_id = v_loja_id
                    and elv.produto_id = v.id
                    and elv.quantidade_atual > 0
                ), '[]'::jsonb)
              )
              order by lower(coalesce(v.variacao_label, v.nome)) asc, v.id asc
            )
            from public.produtos as v
            where v.loja_id = v_loja_id
              and v.produto_pai_id = o.id
              and v.ativo = true
          ), '[]'::jsonb)
          else '[]'::jsonb
        end
      ) as payload
    from ordenado as o
  )
  select coalesce(jsonb_agg(h.payload order by h.rn asc), '[]'::jsonb)
  into v_items
  from hidratada as h;

  return jsonb_build_object(
    'items', v_items,
    'total', jsonb_array_length(v_items)
  );
end
$$;

-- ============================================================================
-- 5. PERMISSÕES E REVOGAÇÃO DE ACESSO ANÔNIMO
-- ============================================================================

revoke all on function public.calcular_digito_ean13(text) from public, anon;
revoke all on function public.gerar_ean13_interno_loja(uuid) from public, anon, authenticated;
revoke all on function public.trg_produtos_garantir_ean13() from public, anon, authenticated;
revoke all on function public.registrar_entrada_estoque(uuid, jsonb) from public, anon;
revoke all on function public.cadastrar_produto_grade(uuid, jsonb) from public, anon;
revoke all on function public.cadastrar_lote_produtos(uuid, jsonb) from public, anon;
revoke all on function public.listar_setores_estoque() from public, anon;
revoke all on function public.listar_marcas_setor_estoque(uuid) from public, anon;
revoke all on function public.listar_produtos_marca_estoque(uuid, uuid, integer, integer) from public, anon;
revoke all on function public.buscar_estoque_produtos(text, integer) from public, anon;

grant execute on function public.calcular_digito_ean13(text) to authenticated;
grant execute on function public.registrar_entrada_estoque(uuid, jsonb) to authenticated;
grant execute on function public.cadastrar_produto_grade(uuid, jsonb) to authenticated;
grant execute on function public.cadastrar_lote_produtos(uuid, jsonb) to authenticated;
grant execute on function public.listar_setores_estoque() to authenticated;
grant execute on function public.listar_marcas_setor_estoque(uuid) to authenticated;
grant execute on function public.listar_produtos_marca_estoque(uuid, uuid, integer, integer) to authenticated;
grant execute on function public.buscar_estoque_produtos(text, integer) to authenticated;

commit;
