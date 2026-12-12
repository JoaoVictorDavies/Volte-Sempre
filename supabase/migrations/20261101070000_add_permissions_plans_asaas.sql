-- Volte!Sempre - Permissões modulares de funcionários, Planos/Assinaturas,
-- controle mensal de tokens IA e preparação para recorrência Asaas.
-- Seguro para reexecução (idempotente).

begin;

-- ============================================================================
-- 1. PERMISSÕES MODULARES EM public.usuarios
-- ============================================================================
alter table public.usuarios
  add column if not exists permissoes jsonb not null default '{"pdv": true, "fiado": true}'::jsonb;

update public.usuarios
set permissoes = '{"pdv": true, "fiado": true}'::jsonb
where permissoes is null
   or jsonb_typeof(permissoes) <> 'object';

-- Garante que nenhum registro delegue o módulo exclusivo 'planos'
update public.usuarios
set permissoes = permissoes - 'planos'
where permissoes ? 'planos';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'usuarios_permissoes_validas'
      and conrelid = 'public.usuarios'::regclass
  ) then
    alter table public.usuarios
      add constraint usuarios_permissoes_validas
      check (
        jsonb_typeof(permissoes) = 'object'
        and not coalesce((permissoes ->> 'planos')::boolean, false)
      );
  end if;
end
$$;

grant update (nome, email, ativo, permissoes) on public.usuarios to authenticated;

create or replace function public.tenho_permissao(p_modulo text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.usuarios as u
    where u.id = (select auth.uid())
      and u.ativo
      and (
        u.role = 'dono'
        or (
          p_modulo is not null
          and p_modulo <> 'planos'
          and coalesce((u.permissoes ->> p_modulo)::boolean, false)
        )
      )
  )
$$;

revoke all on function public.tenho_permissao(text) from public, anon;
grant execute on function public.tenho_permissao(text) to authenticated;

-- Atualiza políticas RLS para respeitar permissões modulares delegadas pelo dono
drop policy if exists setores_owner_write on public.setores;
create policy setores_owner_write on public.setores
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('organizacao_catalogo'))
      or (select public.tenho_permissao('agente_ia'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('organizacao_catalogo'))
      or (select public.tenho_permissao('agente_ia'))
    )
  );

drop policy if exists setores_owner_insert_guard on public.setores;
create policy setores_owner_insert_guard on public.setores
  as restrictive for insert to authenticated
  with check (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('organizacao_catalogo'))
    or (select public.tenho_permissao('agente_ia'))
  );
drop policy if exists setores_owner_update_guard on public.setores;
create policy setores_owner_update_guard on public.setores
  as restrictive for update to authenticated
  using (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('organizacao_catalogo'))
    or (select public.tenho_permissao('agente_ia'))
  )
  with check (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('organizacao_catalogo'))
    or (select public.tenho_permissao('agente_ia'))
  );
drop policy if exists setores_owner_delete_guard on public.setores;
create policy setores_owner_delete_guard on public.setores
  as restrictive for delete to authenticated
  using (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('organizacao_catalogo'))
  );

drop policy if exists marcas_owner_write on public.marcas;
create policy marcas_owner_write on public.marcas
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('organizacao_catalogo'))
      or (select public.tenho_permissao('agente_ia'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('organizacao_catalogo'))
      or (select public.tenho_permissao('agente_ia'))
    )
  );

drop policy if exists marcas_owner_insert_guard on public.marcas;
create policy marcas_owner_insert_guard on public.marcas
  as restrictive for insert to authenticated
  with check (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('organizacao_catalogo'))
    or (select public.tenho_permissao('agente_ia'))
  );
drop policy if exists marcas_owner_update_guard on public.marcas;
create policy marcas_owner_update_guard on public.marcas
  as restrictive for update to authenticated
  using (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('organizacao_catalogo'))
    or (select public.tenho_permissao('agente_ia'))
  )
  with check (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('organizacao_catalogo'))
    or (select public.tenho_permissao('agente_ia'))
  );
drop policy if exists marcas_owner_delete_guard on public.marcas;
create policy marcas_owner_delete_guard on public.marcas
  as restrictive for delete to authenticated
  using (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('organizacao_catalogo'))
  );

drop policy if exists produtos_owner_write on public.produtos;
create policy produtos_owner_write on public.produtos
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('estoque'))
      or (select public.tenho_permissao('cadastro_produto'))
      or (select public.tenho_permissao('agente_ia'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('estoque'))
      or (select public.tenho_permissao('cadastro_produto'))
      or (select public.tenho_permissao('agente_ia'))
    )
  );

drop policy if exists produtos_owner_insert_guard on public.produtos;
create policy produtos_owner_insert_guard on public.produtos
  as restrictive for insert to authenticated
  with check (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('cadastro_produto'))
    or (select public.tenho_permissao('agente_ia'))
  );
drop policy if exists produtos_owner_update_guard on public.produtos;
create policy produtos_owner_update_guard on public.produtos
  as restrictive for update to authenticated
  using (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('estoque'))
    or (select public.tenho_permissao('cadastro_produto'))
    or (select public.tenho_permissao('agente_ia'))
  )
  with check (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('estoque'))
    or (select public.tenho_permissao('cadastro_produto'))
    or (select public.tenho_permissao('agente_ia'))
  );
drop policy if exists produtos_owner_delete_guard on public.produtos;
create policy produtos_owner_delete_guard on public.produtos
  as restrictive for delete to authenticated
  using ((select public.sou_dono_da_loja()));

drop policy if exists estoque_lotes_owner_write on public.estoque_lotes;
create policy estoque_lotes_owner_write on public.estoque_lotes
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('estoque'))
      or (select public.tenho_permissao('validades'))
      or (select public.tenho_permissao('cadastro_produto'))
      or (select public.tenho_permissao('agente_ia'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('estoque'))
      or (select public.tenho_permissao('validades'))
      or (select public.tenho_permissao('cadastro_produto'))
      or (select public.tenho_permissao('agente_ia'))
    )
  );

drop policy if exists estoque_lotes_owner_insert_guard on public.estoque_lotes;
create policy estoque_lotes_owner_insert_guard on public.estoque_lotes
  as restrictive for insert to authenticated
  with check (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('cadastro_produto'))
    or (select public.tenho_permissao('agente_ia'))
  );
drop policy if exists estoque_lotes_owner_update_guard on public.estoque_lotes;
create policy estoque_lotes_owner_update_guard on public.estoque_lotes
  as restrictive for update to authenticated
  using (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('estoque'))
    or (select public.tenho_permissao('validades'))
    or (select public.tenho_permissao('cadastro_produto'))
    or (select public.tenho_permissao('agente_ia'))
  )
  with check (
    (select public.sou_dono_da_loja())
    or (select public.tenho_permissao('estoque'))
    or (select public.tenho_permissao('validades'))
    or (select public.tenho_permissao('cadastro_produto'))
    or (select public.tenho_permissao('agente_ia'))
  );
drop policy if exists estoque_lotes_owner_delete_guard on public.estoque_lotes;
create policy estoque_lotes_owner_delete_guard on public.estoque_lotes
  as restrictive for delete to authenticated
  using ((select public.sou_dono_da_loja()));

drop policy if exists caixa_sessoes_read_owner_or_self on public.caixa_sessoes;
create policy caixa_sessoes_read_owner_or_self on public.caixa_sessoes
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      usuario_id = (select auth.uid())
      or (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('financeiro'))
    )
  );

drop policy if exists vendas_read_owner_or_self on public.vendas;
create policy vendas_read_owner_or_self on public.vendas
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      usuario_id = (select auth.uid())
      or (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('financeiro'))
    )
  );

drop policy if exists vendas_itens_read_owner_or_self on public.vendas_itens;
create policy vendas_itens_read_owner_or_self on public.vendas_itens
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      usuario_id = (select auth.uid())
      or (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('financeiro'))
    )
  );

drop policy if exists convites_loja_select_owner on public.convites_loja;
create policy convites_loja_select_owner on public.convites_loja
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('equipe'))
    )
  );

drop policy if exists convites_loja_update_owner on public.convites_loja;
create policy convites_loja_update_owner on public.convites_loja
  for update to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('equipe'))
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('equipe'))
    )
  );

-- Atualiza RPC criar_convite para respeitar permissão 'equipe'
create or replace function public.criar_convite(p_email text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_loja_id uuid;
  v_token uuid;
begin
  if v_user_id is null or not (public.sou_dono_da_loja() or public.tenho_permissao('equipe')) then
    raise exception 'Você não tem permissão para criar convites de equipe';
  end if;

  v_loja_id := public.minha_loja_id();
  insert into public.convites_loja (loja_id, email, criado_por)
  values (
    v_loja_id,
    nullif(lower(btrim(p_email)), ''),
    v_user_id
  )
  returning token into v_token;

  return v_token;
end
$$;

-- Atualiza RPC registrar_entrada_estoque para aceitar dono ou permissão cadastro_produto / agente_ia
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
    update public.produtos
    set preco_venda = v_sell_price,
        preco_custo = v_cost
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
-- 2. PLANOS, ASSINATURAS, FATURAS ASAAS E CONTROLE MENSAL DE TOKENS IA
-- ============================================================================
create table if not exists public.assinaturas_loja (
  loja_id uuid primary key references public.lojas(id) on delete cascade,
  plano_codigo text check (plano_codigo is null or plano_codigo in ('essencial', 'escala')),
  status text not null default 'janela_inicial'
    check (status in ('janela_inicial', 'ativa', 'inadimplente', 'cancelada', 'suspensa')),
  metodo_pagamento text
    check (metodo_pagamento is null or metodo_pagamento in ('PIX_AUTOMATICO', 'CREDIT_CARD')),
  valor_mensal numeric(12,2) check (valor_mensal is null or valor_mensal >= 0),
  janela_inicial_ate timestamptz not null default (now() + interval '5 hours'),
  ciclo_atual_inicio timestamptz,
  ciclo_atual_fim timestamptz,
  inadimplente_desde timestamptz,
  excedente_estoque_desde timestamptz,
  asaas_customer_id text,
  asaas_subscription_id text unique,
  asaas_checkout_url text,
  ultimo_evento_asaas text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.assinaturas_faturas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  asaas_payment_id text not null unique,
  asaas_subscription_id text,
  plano_codigo text not null check (plano_codigo in ('essencial', 'escala')),
  metodo_pagamento text not null check (metodo_pagamento in ('PIX_AUTOMATICO', 'CREDIT_CARD')),
  valor numeric(12,2) not null check (valor >= 0),
  status text not null,
  vencimento date,
  pago_em timestamptz,
  invoice_url text,
  payload_resumo jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists assinaturas_faturas_loja_idx
  on public.assinaturas_faturas (loja_id, criado_em desc);

create table if not exists public.ia_uso_mensal (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  competencia text not null,
  tokens_consumidos bigint not null default 0 check (tokens_consumidos >= 0),
  requisicoes_total integer not null default 0 check (requisicoes_total >= 0),
  janela_minuto_inicio timestamptz,
  requisicoes_minuto integer not null default 0 check (requisicoes_minuto >= 0),
  janela_hora_inicio timestamptz,
  requisicoes_hora integer not null default 0 check (requisicoes_hora >= 0),
  atualizado_em timestamptz not null default now(),
  primary key (loja_id, competencia)
);

-- Inicializa registro de assinatura para lojas já existentes (5h iniciais para configuração)
insert into public.assinaturas_loja (loja_id, status, janela_inicial_ate)
select l.id, 'janela_inicial', now() + interval '5 hours'
from public.lojas as l
where not exists (
  select 1 from public.assinaturas_loja as a where a.loja_id = l.id
);

alter table public.assinaturas_loja enable row level security;
alter table public.assinaturas_faturas enable row level security;
alter table public.ia_uso_mensal enable row level security;

drop policy if exists assinaturas_loja_owner_select on public.assinaturas_loja;
create policy assinaturas_loja_owner_select on public.assinaturas_loja
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (select public.sou_dono_da_loja())
  );

drop policy if exists assinaturas_faturas_owner_select on public.assinaturas_faturas;
create policy assinaturas_faturas_owner_select on public.assinaturas_faturas
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (select public.sou_dono_da_loja())
  );

drop policy if exists ia_uso_mensal_owner_select on public.ia_uso_mensal;
create policy ia_uso_mensal_owner_select on public.ia_uso_mensal
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (select public.sou_dono_da_loja())
  );

revoke all on public.assinaturas_loja, public.assinaturas_faturas, public.ia_uso_mensal
  from public, anon, authenticated;
grant select on public.assinaturas_loja, public.assinaturas_faturas, public.ia_uso_mensal
  to authenticated;

create or replace function public.criar_loja(p_nome text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_loja_id uuid;
  v_nome_usuario text;
  v_email text;
begin
  if v_user_id is null then
    raise exception 'Autenticacao obrigatoria';
  end if;
  if not public.auth_user_is_google(v_user_id) then
    raise exception 'Entre com uma conta Google para criar uma loja';
  end if;
  if p_nome is null or length(btrim(p_nome)) = 0 then
    raise exception 'O nome da loja e obrigatorio';
  end if;
  if exists (select 1 from public.usuarios where id = v_user_id) then
    raise exception 'Este usuario ja pertence a uma loja';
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

  insert into public.lojas (nome)
  values (btrim(p_nome))
  returning id into v_loja_id;

  insert into public.usuarios (id, loja_id, nome, email, role, permissoes)
  values (
    v_user_id, v_loja_id, coalesce(v_nome_usuario, 'Dono'), v_email, 'dono',
    '{"pdv": true, "fiado": true}'::jsonb
  );

  insert into public.assinaturas_loja (loja_id, status, janela_inicial_ate)
  values (v_loja_id, 'janela_inicial', now() + interval '5 hours')
  on conflict (loja_id) do nothing;

  return v_loja_id;
end
$$;

-- ============================================================================
-- 3. RPC DE STATUS DE ASSINATURA, TOLERÂNCIA, LIMITE DE ESTOQUE E TOKENS IA
-- ============================================================================
create or replace function public.obter_status_assinatura_loja()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loja_id uuid := public.minha_loja_id();
  v_is_owner boolean := public.sou_dono_da_loja();
  v_loja public.lojas%rowtype;
  v_assinatura public.assinaturas_loja%rowtype;
  v_valor_estoque numeric(14,2) := 0;
  v_competencia text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
  v_uso public.ia_uso_mensal%rowtype;
  v_acesso_liberado boolean := true;
  v_motivo_bloqueio text := null;
  v_aviso_tipo text := null;
  v_minutos_restantes_janela integer := 0;
  v_dias_restantes_carencia integer := 0;
  v_dias_restantes_upgrade integer := 0;
  v_tokens_limite bigint := 300000;
  v_limite_estoque numeric(14,2) := 200000.00;
begin
  if v_loja_id is null then
    raise exception 'Perfil ativo da loja não encontrado';
  end if;

  select * into v_loja from public.lojas where id = v_loja_id;
  select * into v_assinatura from public.assinaturas_loja where loja_id = v_loja_id;

  if not found then
    insert into public.assinaturas_loja (loja_id, status, janela_inicial_ate)
    values (v_loja_id, 'janela_inicial', v_loja.criado_em + interval '5 hours')
    on conflict (loja_id) do nothing;

    select * into v_assinatura from public.assinaturas_loja where loja_id = v_loja_id;
  end if;

  select coalesce(sum(l.quantidade_atual * p.preco_venda), 0)
  into v_valor_estoque
  from public.estoque_lotes as l
  join public.produtos as p
    on p.id = l.produto_id and p.loja_id = l.loja_id
  where l.loja_id = v_loja_id
    and p.ativo = true
    and l.quantidade_atual > 0
    and l.status <> 'inativo';

  if v_assinatura.plano_codigo = 'essencial'
     and v_assinatura.status in ('ativa', 'inadimplente')
     and v_valor_estoque > 200000.00
  then
    if v_assinatura.excedente_estoque_desde is null then
      update public.assinaturas_loja
      set excedente_estoque_desde = now(),
          atualizado_em = now()
      where loja_id = v_loja_id
      returning * into v_assinatura;
    end if;
  elsif v_assinatura.excedente_estoque_desde is not null then
    update public.assinaturas_loja
    set excedente_estoque_desde = null,
        atualizado_em = now()
    where loja_id = v_loja_id
    returning * into v_assinatura;
  end if;

  if v_assinatura.status = 'janela_inicial' then
    if now() <= v_assinatura.janela_inicial_ate then
      v_acesso_liberado := true;
      v_aviso_tipo := 'janela_inicial';
      v_minutos_restantes_janela := greatest(
        0,
        ceil(extract(epoch from (v_assinatura.janela_inicial_ate - now())) / 60.0)::integer
      );
    else
      v_acesso_liberado := false;
      v_motivo_bloqueio := 'janela_inicial_expirada';
    end if;
  elsif v_assinatura.status = 'ativa' then
    if v_assinatura.plano_codigo = 'essencial' and v_assinatura.excedente_estoque_desde is not null then
      if now() > (v_assinatura.excedente_estoque_desde + interval '7 days') then
        v_acesso_liberado := false;
        v_motivo_bloqueio := 'limite_estoque_excedido';
      else
        v_acesso_liberado := true;
        v_aviso_tipo := 'upgrade_estoque';
        v_dias_restantes_upgrade := greatest(
          1,
          ceil(extract(epoch from ((v_assinatura.excedente_estoque_desde + interval '7 days') - now())) / 86400.0)::integer
        );
      end if;
    else
      v_acesso_liberado := true;
    end if;
  elsif v_assinatura.status = 'inadimplente' then
    if v_assinatura.inadimplente_desde is not null
       and now() <= (v_assinatura.inadimplente_desde + interval '3 days')
    then
      v_acesso_liberado := true;
      v_aviso_tipo := 'carencia_inadimplencia';
      v_dias_restantes_carencia := greatest(
        1,
        ceil(extract(epoch from ((v_assinatura.inadimplente_desde + interval '3 days') - now())) / 86400.0)::integer
      );
    else
      v_acesso_liberado := false;
      v_motivo_bloqueio := 'inadimplencia_bloqueada';
    end if;
  else
    v_acesso_liberado := false;
    v_motivo_bloqueio := 'assinatura_inativa';
  end if;

  if not v_is_owner then
    return jsonb_build_object(
      'acesso_liberado', v_acesso_liberado,
      'motivo_bloqueio', v_motivo_bloqueio
    );
  end if;

  select * into v_uso
  from public.ia_uso_mensal
  where loja_id = v_loja_id and competencia = v_competencia;

  if v_assinatura.plano_codigo = 'escala' then
    v_tokens_limite := null;
    v_limite_estoque := null;
  else
    v_tokens_limite := 300000;
    v_limite_estoque := 200000.00;
  end if;

  return jsonb_build_object(
    'acesso_liberado', v_acesso_liberado,
    'motivo_bloqueio', v_motivo_bloqueio,
    'aviso_tipo', v_aviso_tipo,
    'plano_codigo', v_assinatura.plano_codigo,
    'status', v_assinatura.status,
    'metodo_pagamento', v_assinatura.metodo_pagamento,
    'valor_mensal', v_assinatura.valor_mensal,
    'janela_inicial_ate', v_assinatura.janela_inicial_ate,
    'minutos_restantes_janela', v_minutos_restantes_janela,
    'inadimplente_desde', v_assinatura.inadimplente_desde,
    'dias_restantes_carencia', v_dias_restantes_carencia,
    'excedente_estoque_desde', v_assinatura.excedente_estoque_desde,
    'dias_restantes_upgrade', v_dias_restantes_upgrade,
    'ciclo_atual_inicio', v_assinatura.ciclo_atual_inicio,
    'ciclo_atual_fim', v_assinatura.ciclo_atual_fim,
    'asaas_checkout_url', v_assinatura.asaas_checkout_url,
    'valor_estoque_ativo', v_valor_estoque,
    'limite_estoque_plano', v_limite_estoque,
    'competencia', v_competencia,
    'tokens_consumidos', coalesce(v_uso.tokens_consumidos, 0),
    'tokens_limite', v_tokens_limite,
    'requisicoes_mes', coalesce(v_uso.requisicoes_total, 0)
  );
end
$$;

create or replace function public.verificar_e_registrar_uso_ia(
  p_tokens integer default 0,
  p_somente_verificar boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loja_id uuid := public.minha_loja_id();
  v_status jsonb;
  v_assinatura public.assinaturas_loja%rowtype;
  v_competencia text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
  v_uso public.ia_uso_mensal%rowtype;
  v_tokens_limite bigint := 300000;
  v_req_min integer := 0;
  v_req_hora integer := 0;
  v_now timestamptz := now();
  v_tokens_add bigint := greatest(coalesce(p_tokens, 0), 0);
begin
  if v_loja_id is null then
    raise exception 'Perfil ativo da loja não encontrado';
  end if;

  if not (public.sou_dono_da_loja() or public.tenho_permissao('agente_ia')) then
    raise exception 'Você não tem permissão para utilizar o Agente Volte AI';
  end if;

  v_status := public.obter_status_assinatura_loja();
  if not coalesce((v_status ->> 'acesso_liberado')::boolean, false) then
    return jsonb_build_object(
      'permitido', false,
      'motivo', 'assinatura_bloqueada',
      'mensagem', 'O acesso operacional da loja está pausado. Regularize o plano na aba Planos e Assinaturas.'
    );
  end if;

  select * into v_assinatura
  from public.assinaturas_loja
  where loja_id = v_loja_id;

  insert into public.ia_uso_mensal (
    loja_id, competencia, janela_minuto_inicio, janela_hora_inicio
  )
  values (v_loja_id, v_competencia, v_now, v_now)
  on conflict (loja_id, competencia) do nothing;

  select * into v_uso
  from public.ia_uso_mensal
  where loja_id = v_loja_id and competencia = v_competencia
  for update;

  if v_uso.janela_minuto_inicio is null or v_now > (v_uso.janela_minuto_inicio + interval '1 minute') then
    v_req_min := 0;
  else
    v_req_min := v_uso.requisicoes_minuto;
  end if;

  if v_uso.janela_hora_inicio is null or v_now > (v_uso.janela_hora_inicio + interval '1 hour') then
    v_req_hora := 0;
  else
    v_req_hora := v_uso.requisicoes_hora;
  end if;

  if p_somente_verificar then
    if v_req_min >= 25 or v_req_hora >= 250 then
      return jsonb_build_object(
        'permitido', false,
        'motivo', 'rate_limit',
        'mensagem', 'Trava técnica anti-abuso atingida. Aguarde alguns instantes antes de enviar novos comandos.'
      );
    end if;

    if coalesce(v_assinatura.plano_codigo, 'essencial') <> 'escala'
       and v_uso.tokens_consumidos >= v_tokens_limite
    then
      return jsonb_build_object(
        'permitido', false,
        'motivo', 'cota_mensal_esgotada',
        'mensagem', 'A cota mensal de tokens do Agente Volte AI no Plano Essencial foi atingida. O saldo reseta no próximo ciclo mensal ou você pode migrar para o Plano Escala (uso ilimitado).'
      );
    end if;

    return jsonb_build_object(
      'permitido', true,
      'plano_codigo', v_assinatura.plano_codigo,
      'tokens_consumidos', v_uso.tokens_consumidos,
      'tokens_limite', case when v_assinatura.plano_codigo = 'escala' then null else v_tokens_limite end
    );
  end if;

  update public.ia_uso_mensal
  set tokens_consumidos = tokens_consumidos + v_tokens_add,
      requisicoes_total = requisicoes_total + 1,
      janela_minuto_inicio = case
        when janela_minuto_inicio is null or v_now > (janela_minuto_inicio + interval '1 minute') then v_now
        else janela_minuto_inicio
      end,
      requisicoes_minuto = case
        when janela_minuto_inicio is null or v_now > (janela_minuto_inicio + interval '1 minute') then 1
        else requisicoes_minuto + 1
      end,
      janela_hora_inicio = case
        when janela_hora_inicio is null or v_now > (janela_hora_inicio + interval '1 hour') then v_now
        else janela_hora_inicio
      end,
      requisicoes_hora = case
        when janela_hora_inicio is null or v_now > (janela_hora_inicio + interval '1 hour') then 1
        else requisicoes_hora + 1
      end,
      atualizado_em = v_now
  where loja_id = v_loja_id and competencia = v_competencia
  returning * into v_uso;

  return jsonb_build_object(
    'permitido', true,
    'tokens_consumidos', v_uso.tokens_consumidos,
    'tokens_limite', case when v_assinatura.plano_codigo = 'escala' then null else v_tokens_limite end
  );
end
$$;

revoke all on function public.obter_status_assinatura_loja() from public, anon;
revoke all on function public.verificar_e_registrar_uso_ia(integer, boolean) from public, anon;
grant execute on function public.obter_status_assinatura_loja() to authenticated;
grant execute on function public.verificar_e_registrar_uso_ia(integer, boolean) to authenticated;

commit;
