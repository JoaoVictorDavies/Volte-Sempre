-- ============================================================================
-- Volte!Sempre — v1 Piloto: Site Próprio das Lojas (Catálogo, VIPs, Entrega, Asaas Split & Pedidos)
-- Idempotente — seguro para executar no SQL Editor do Supabase
-- ============================================================================

begin;

-- ============================================================================
-- 1. TABELAS DO MÓDULO SITE PRÓPRIO
-- ============================================================================

create table if not exists public.site_lojas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null unique references public.lojas(id) on delete cascade,
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and length(slug) between 3 and 60),
  nome_exibicao text not null check (length(btrim(nome_exibicao)) > 0),
  bio text,
  banner_url text,
  logo_url text,
  whatsapp text,
  instagram text,
  retirada_ativa boolean not null default true,
  endereco_retirada text,
  instrucoes_retirada text,
  publicado boolean not null default true,
  cor_destaque text not null default '#FFD60A',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.site_produtos_config (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  produto_id uuid not null,
  publicado_site boolean not null default true,
  destaque_vip boolean not null default false,
  descricao_site text,
  ordem integer not null default 0,
  atualizado_em timestamptz not null default now(),
  primary key (loja_id, produto_id),
  foreign key (produto_id, loja_id)
    references public.produtos(id, loja_id) on delete cascade
);

create table if not exists public.site_produtos_midias (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  produto_id uuid not null,
  tipo text not null check (tipo in ('imagem', 'video')),
  url text not null check (length(btrim(url)) > 0),
  storage_path text,
  ordem integer not null default 0,
  criado_em timestamptz not null default now(),
  foreign key (produto_id, loja_id)
    references public.produtos(id, loja_id) on delete cascade
);

create table if not exists public.site_promocoes (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  nome text not null check (length(btrim(nome)) > 0),
  selo_vip text not null default 'VIP',
  descricao text,
  tipo text not null
    check (tipo in ('desconto_percentual', 'desconto_fixo', 'frete_gratis', 'preco_promocional')),
  aplicacao text not null check (aplicacao in ('automatica', 'cupom')),
  codigo_cupom text,
  valor_beneficio numeric(12,2) not null default 0 check (valor_beneficio >= 0),
  valor_minimo_pedido numeric(12,2) not null default 0 check (valor_minimo_pedido >= 0),
  produtos_ids uuid[] not null default '{}'::uuid[],
  limite_usos integer check (limite_usos is null or limite_usos > 0),
  usos_atuais integer not null default 0 check (usos_atuais >= 0),
  inicio_em timestamptz,
  fim_em timestamptz,
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.site_areas_entrega (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  cidade text not null check (length(btrim(cidade)) > 0),
  bairros_regiao text,
  taxa_entrega numeric(12,2) not null default 0 check (taxa_entrega >= 0),
  valor_minimo_pedido numeric(12,2) not null default 0 check (valor_minimo_pedido >= 0),
  prazo_estimado text,
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.site_asaas_contas (
  loja_id uuid primary key references public.lojas(id) on delete cascade,
  tipo_integracao text not null default 'subconta'
    check (tipo_integracao in ('subconta', 'wallet_existente')),
  asaas_account_id text,
  asaas_wallet_id text,
  asaas_api_key text,
  status_aprovacao text not null default 'nao_configurada'
    check (status_aprovacao in ('nao_configurada', 'em_analise', 'aprovada', 'rejeitada')),
  nome_titular text,
  email_titular text,
  cpf_cnpj text,
  telefone text,
  webhook_configurado boolean not null default false,
  detalhes_status jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.site_pedidos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  codigo_pedido text not null unique,
  token_acesso uuid not null default gen_random_uuid(),
  cliente_nome text not null check (length(btrim(cliente_nome)) > 0),
  cliente_cpf_cnpj text not null,
  cliente_telefone text not null,
  cliente_email text,
  modalidade_entrega text not null check (modalidade_entrega in ('retirada', 'entrega')),
  area_entrega_id uuid references public.site_areas_entrega(id) on delete set null,
  endereco_entrega jsonb,
  itens jsonb not null default '[]'::jsonb,
  subtotal numeric(12,2) not null check (subtotal >= 0),
  desconto_vip numeric(12,2) not null default 0 check (desconto_vip >= 0),
  taxa_entrega numeric(12,2) not null default 0 check (taxa_entrega >= 0),
  total numeric(12,2) not null check (total >= 0),
  promocao_id uuid references public.site_promocoes(id) on delete set null,
  promocao_nome text,
  cupom_codigo text,
  metodo_pagamento text not null check (metodo_pagamento in ('PIX', 'CREDIT_CARD', 'BOLETO')),
  status_pagamento text not null default 'pendente'
    check (status_pagamento in ('pendente', 'pago', 'expirado', 'cancelado', 'estornado')),
  status_pedido text not null default 'aguardando_pagamento'
    check (status_pedido in (
      'aguardando_pagamento',
      'pago',
      'em_separacao',
      'pronto_para_retirada',
      'saiu_para_entrega',
      'entregue',
      'cancelado'
    )),
  asaas_payment_id text,
  asaas_invoice_url text,
  asaas_bank_slip_url text,
  pix_qr_code text,
  pix_copia_cola text,
  pix_expiracao timestamptz,
  split_volte_percentual numeric(5,2) not null default 0 check (split_volte_percentual >= 0),
  split_volte_valor numeric(12,2) not null default 0 check (split_volte_valor >= 0),
  reserva_expira_em timestamptz not null default (now() + interval '45 minutes'),
  venda_id uuid,
  pago_em timestamptz,
  cancelado_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.site_pedido_reservas (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.site_pedidos(id) on delete cascade,
  loja_id uuid not null references public.lojas(id) on delete cascade,
  produto_id uuid not null,
  lote_id uuid not null,
  quantidade integer not null check (quantidade > 0),
  criado_em timestamptz not null default now(),
  liberado_em timestamptz,
  foreign key (produto_id, loja_id)
    references public.produtos(id, loja_id) on delete cascade,
  foreign key (lote_id, loja_id)
    references public.estoque_lotes(id, loja_id) on delete cascade
);

-- ============================================================================
-- 2. ÍNDICES
-- ============================================================================

create index if not exists site_lojas_slug_idx
  on public.site_lojas (slug);

create index if not exists site_produtos_midias_prod_idx
  on public.site_produtos_midias (loja_id, produto_id, ordem asc, criado_em asc);

create unique index if not exists site_promocoes_cupom_loja_uidx
  on public.site_promocoes (loja_id, upper(codigo_cupom))
  where codigo_cupom is not null and btrim(codigo_cupom) <> '';

create index if not exists site_promocoes_loja_ativa_idx
  on public.site_promocoes (loja_id, ativa);

create index if not exists site_areas_entrega_loja_ativa_idx
  on public.site_areas_entrega (loja_id, ativa);

create index if not exists site_pedidos_loja_criado_idx
  on public.site_pedidos (loja_id, criado_em desc);

create index if not exists site_pedidos_asaas_payment_idx
  on public.site_pedidos (asaas_payment_id)
  where asaas_payment_id is not null;

create index if not exists site_pedidos_pendente_expira_idx
  on public.site_pedidos (status_pagamento, reserva_expira_em);

create index if not exists site_pedido_reservas_ativas_idx
  on public.site_pedido_reservas (pedido_id)
  where liberado_em is null;

-- ============================================================================
-- 3. RPCS ATÔMICAS DE RESERVA, DEVOLUÇÃO E CONSOLIDAÇÃO DE ESTOQUE/VENDA
-- ============================================================================

create or replace function public.reservar_estoque_pedido_site(
  p_loja_id uuid,
  p_pedido_id uuid,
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
  v_disponivel integer;
  v_restante integer;
  v_deduzir integer;
begin
  if p_loja_id is null or p_pedido_id is null then
    raise exception 'Parâmetros obrigatórios ausentes para reserva de estoque.';
  end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Nenhum item informado para reserva de estoque.';
  end if;

  -- Ordenação determinística por produto_id evita deadlocks em checkouts concorrentes
  for v_item in
    select
      (elem ->> 'produto_id')::uuid as produto_id,
      sum(greatest(coalesce((elem ->> 'quantidade')::integer, 0), 0))::integer as quantidade
    from jsonb_array_elements(p_itens) as elem
    group by (elem ->> 'produto_id')::uuid
    order by (elem ->> 'produto_id')::uuid asc
  loop
    if v_item.produto_id is null or v_item.quantidade <= 0 then
      raise exception 'Item inválido no carrinho para reserva.';
    end if;

    select id, nome, ativo
    into v_prod
    from public.produtos
    where id = v_item.produto_id
      and loja_id = p_loja_id
    for update;

    if not found or coalesce(v_prod.ativo, false) = false then
      raise exception 'ESTOQUE_INSUFICIENTE: Produto indisponível no catálogo desta loja.';
    end if;

    v_disponivel := 0;
    for v_lote in
      select id, quantidade_atual
      from public.estoque_lotes
      where loja_id = p_loja_id
        and produto_id = v_item.produto_id
        and status = 'ativo'
        and quantidade_atual > 0
      order by data_validade asc nulls last, criado_em asc, id asc
      for update
    loop
      v_disponivel := v_disponivel + v_lote.quantidade_atual;
    end loop;

    if v_disponivel < v_item.quantidade then
      raise exception 'ESTOQUE_INSUFICIENTE: % possui apenas % unidade(s) disponivel(is) no momento.',
        v_prod.nome,
        v_disponivel;
    end if;

    v_restante := v_item.quantidade;

    for v_lote in
      select id, quantidade_atual
      from public.estoque_lotes
      where loja_id = p_loja_id
        and produto_id = v_item.produto_id
        and status = 'ativo'
        and quantidade_atual > 0
      order by data_validade asc nulls last, criado_em asc, id asc
    loop
      exit when v_restante <= 0;
      v_deduzir := least(v_lote.quantidade_atual, v_restante);

      update public.estoque_lotes
      set quantidade_atual = quantidade_atual - v_deduzir,
          status = case when (quantidade_atual - v_deduzir) <= 0 then 'esgotado' else 'ativo' end
      where id = v_lote.id
        and loja_id = p_loja_id;

      insert into public.site_pedido_reservas (
        pedido_id,
        loja_id,
        produto_id,
        lote_id,
        quantidade
      ) values (
        p_pedido_id,
        p_loja_id,
        v_item.produto_id,
        v_lote.id,
        v_deduzir
      );

      v_restante := v_restante - v_deduzir;
    end loop;
  end loop;

  return jsonb_build_object('ok', true);
end
$$;

create or replace function public.liberar_estoque_pedido_site(
  p_pedido_id uuid,
  p_novo_status_pagamento text default 'cancelado',
  p_novo_status_pedido text default 'cancelado'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido record;
  v_res record;
  v_devolvidos integer := 0;
begin
  if p_pedido_id is null then
    return jsonb_build_object('ok', false, 'reason', 'missing_id');
  end if;

  select *
  into v_pedido
  from public.site_pedidos
  where id = p_pedido_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  for v_res in
    select id, lote_id, quantidade
    from public.site_pedido_reservas
    where pedido_id = p_pedido_id
      and liberado_em is null
    for update
  loop
    update public.estoque_lotes
    set quantidade_atual = least(quantidade_inicial, quantidade_atual + v_res.quantidade),
        status = 'ativo'
    where id = v_res.lote_id
      and loja_id = v_pedido.loja_id;

    update public.site_pedido_reservas
    set liberado_em = now()
    where id = v_res.id;

    v_devolvidos := v_devolvidos + v_res.quantidade;
  end loop;

  update public.site_pedidos
  set status_pagamento = case
        when p_novo_status_pagamento in ('pendente', 'pago', 'expirado', 'cancelado', 'estornado')
          then p_novo_status_pagamento
        else status_pagamento
      end,
      status_pedido = case
        when p_novo_status_pedido in (
          'aguardando_pagamento', 'pago', 'em_separacao',
          'pronto_para_retirada', 'saiu_para_entrega', 'entregue', 'cancelado'
        )
          then p_novo_status_pedido
        else status_pedido
      end,
      cancelado_em = coalesce(cancelado_em, now()),
      atualizado_em = now()
  where id = p_pedido_id;

  return jsonb_build_object('ok', true, 'devolvidos', v_devolvidos);
end
$$;

create or replace function public.expirar_pedidos_site_vencidos(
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
    from public.site_pedidos
    where status_pagamento = 'pendente'
      and reserva_expira_em < now()
      and (p_loja_id is null or loja_id = p_loja_id)
    limit 50
  loop
    perform public.liberar_estoque_pedido_site(v_row.id, 'expirado', 'cancelado');
    v_total := v_total + 1;
  end loop;

  return v_total;
end
$$;

create or replace function public.confirmar_pedido_site_venda(
  p_pedido_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido record;
  v_dono_id uuid;
  v_venda_id uuid;
  v_metodo text;
  v_item jsonb;
  v_prod_id uuid;
  v_custo numeric(12,2);
begin
  select *
  into v_pedido
  from public.site_pedidos
  where id = p_pedido_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_pedido.venda_id is not null then
    update public.site_pedidos
    set status_pagamento = 'pago',
        status_pedido = case
          when status_pedido = 'aguardando_pagamento' then 'pago'
          else status_pedido
        end,
        pago_em = coalesce(pago_em, now()),
        atualizado_em = now()
    where id = v_pedido.id;

    return jsonb_build_object(
      'ok', true,
      'already_confirmed', true,
      'venda_id', v_pedido.venda_id
    );
  end if;

  select u.id
  into v_dono_id
  from public.usuarios as u
  where u.loja_id = v_pedido.loja_id
    and u.role = 'dono'
    and u.ativo = true
  order by u.criado_em asc
  limit 1;

  if v_dono_id is null then
    select u.id
    into v_dono_id
    from public.usuarios as u
    where u.loja_id = v_pedido.loja_id
      and u.ativo = true
    order by u.criado_em asc
    limit 1;
  end if;

  v_metodo := case v_pedido.metodo_pagamento
    when 'PIX' then 'pix'
    when 'CREDIT_CARD' then 'credito'
    when 'BOLETO' then 'boleto'
    else 'pix'
  end;

  if v_dono_id is not null then
    insert into public.vendas (
      loja_id,
      usuario_id,
      sessao_id,
      subtotal,
      desconto,
      total,
      metodo_pagamento,
      pagamentos,
      status
    ) values (
      v_pedido.loja_id,
      v_dono_id,
      null,
      round(greatest(v_pedido.subtotal + v_pedido.taxa_entrega, 0), 2),
      round(greatest(v_pedido.desconto_vip, 0), 2),
      round(greatest(v_pedido.total, 0), 2),
      v_metodo,
      jsonb_build_array(
        jsonb_build_object(
          'method', v_metodo,
          'amount', round(greatest(v_pedido.total, 0), 2),
          'origem', 'site_proprio',
          'pedido_codigo', v_pedido.codigo_pedido
        )
      ),
      'concluida'
    )
    returning id into v_venda_id;

    for v_item in
      select * from jsonb_array_elements(v_pedido.itens)
    loop
      v_prod_id := nullif(v_item ->> 'produto_id', '')::uuid;
      v_custo := 0;
      if v_prod_id is not null then
        select coalesce(preco_custo, 0)
        into v_custo
        from public.produtos
        where id = v_prod_id
          and loja_id = v_pedido.loja_id;
      end if;

      insert into public.vendas_itens (
        loja_id,
        usuario_id,
        venda_id,
        produto_id,
        nome,
        quantidade,
        preco_custo,
        preco_venda
      ) values (
        v_pedido.loja_id,
        v_dono_id,
        v_venda_id,
        v_prod_id,
        coalesce(nullif(btrim(v_item ->> 'nome'), ''), 'Produto Site'),
        greatest(coalesce((v_item ->> 'quantidade')::integer, 1), 1),
        coalesce(v_custo, 0),
        round(greatest(coalesce((v_item ->> 'preco_unitario_final')::numeric, (v_item ->> 'preco_unitario')::numeric, 0), 0), 2)
      );
    end loop;
  end if;

  if v_pedido.promocao_id is not null then
    update public.site_promocoes
    set usos_atuais = usos_atuais + 1,
        atualizado_em = now()
    where id = v_pedido.promocao_id
      and loja_id = v_pedido.loja_id;
  end if;

  update public.site_pedidos
  set venda_id = v_venda_id,
      status_pagamento = 'pago',
      status_pedido = case
        when status_pedido = 'aguardando_pagamento' then 'pago'
        else status_pedido
      end,
      pago_em = coalesce(pago_em, now()),
      atualizado_em = now()
  where id = v_pedido.id;

  return jsonb_build_object(
    'ok', true,
    'already_confirmed', false,
    'venda_id', v_venda_id
  );
end
$$;

-- ============================================================================
-- 4. RLS, ISOLAMENTO E GRANTS (ZERO EXPOSIÇÃO PÚBLICA / INTERNA INDEVIDA)
-- ============================================================================

alter table public.site_lojas enable row level security;
alter table public.site_produtos_config enable row level security;
alter table public.site_produtos_midias enable row level security;
alter table public.site_promocoes enable row level security;
alter table public.site_areas_entrega enable row level security;
alter table public.site_asaas_contas enable row level security;
alter table public.site_pedidos enable row level security;
alter table public.site_pedido_reservas enable row level security;

drop policy if exists site_lojas_tenant_access on public.site_lojas;
create policy site_lojas_tenant_access on public.site_lojas
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  );

drop policy if exists site_produtos_config_tenant_access on public.site_produtos_config;
create policy site_produtos_config_tenant_access on public.site_produtos_config
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  );

drop policy if exists site_produtos_midias_tenant_access on public.site_produtos_midias;
create policy site_produtos_midias_tenant_access on public.site_produtos_midias
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  );

drop policy if exists site_promocoes_tenant_access on public.site_promocoes;
create policy site_promocoes_tenant_access on public.site_promocoes
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  );

drop policy if exists site_areas_entrega_tenant_access on public.site_areas_entrega;
create policy site_areas_entrega_tenant_access on public.site_areas_entrega
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  );

drop policy if exists site_pedidos_tenant_access on public.site_pedidos;
create policy site_pedidos_tenant_access on public.site_pedidos
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('site_proprio'))
    )
  );

revoke all on
  public.site_lojas,
  public.site_produtos_config,
  public.site_produtos_midias,
  public.site_promocoes,
  public.site_areas_entrega,
  public.site_asaas_contas,
  public.site_pedidos,
  public.site_pedido_reservas
from public, anon;

revoke all on
  public.site_asaas_contas,
  public.site_pedido_reservas
from authenticated;

grant select, insert, update, delete on
  public.site_lojas,
  public.site_produtos_config,
  public.site_produtos_midias,
  public.site_promocoes,
  public.site_areas_entrega
to authenticated;

grant select on public.site_pedidos to authenticated;

revoke all on function public.reservar_estoque_pedido_site(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.liberar_estoque_pedido_site(uuid, text, text) from public, anon, authenticated;
revoke all on function public.expirar_pedidos_site_vencidos(uuid) from public, anon, authenticated;
revoke all on function public.confirmar_pedido_site_venda(uuid) from public, anon, authenticated;

grant execute on function public.reservar_estoque_pedido_site(uuid, uuid, jsonb) to service_role;
grant execute on function public.liberar_estoque_pedido_site(uuid, text, text) to service_role;
grant execute on function public.expirar_pedidos_site_vencidos(uuid) to service_role;
grant execute on function public.confirmar_pedido_site_venda(uuid) to service_role;

commit;
