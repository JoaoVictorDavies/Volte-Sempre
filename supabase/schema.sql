-- ============================================================================
-- Volte!Sempre — SQL MESTRE CONSOLIDADO E IDEMPOTENTE (Supabase / PostgreSQL)
-- ============================================================================
-- Pode ser executado tanto em um projeto Supabase vazio quanto reexecutado com
-- segurança em produção para criar/atualizar tabelas, colunas, constraints,
-- índices, triggers, RPCs, políticas RLS e bucket de imagens.
--
-- Pré-requisito no painel do Supabase:
--   Authentication > Providers: habilite Google como provedor de login.
-- ============================================================================

begin;

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. TABELAS BASE E COLUNAS INCREMENTAIS
-- ============================================================================

create table if not exists public.lojas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) > 0),
  nicho text,
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table public.lojas
  add column if not exists nicho text;

create table if not exists public.usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  loja_id uuid not null references public.lojas(id) on delete cascade,
  nome text not null,
  email text,
  role text not null default 'funcionario'
    check (role in ('dono', 'funcionario')),
  permissoes jsonb not null default '{"pdv": true, "fiado": true}'::jsonb,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, loja_id)
);

alter table public.usuarios
  add column if not exists permissoes jsonb not null default '{"pdv": true, "fiado": true}'::jsonb;

update public.usuarios
set permissoes = '{"pdv": true, "fiado": true}'::jsonb
where permissoes is null
   or jsonb_typeof(permissoes) <> 'object';

update public.usuarios
set permissoes = permissoes - 'planos'
where permissoes ? 'planos';

create table if not exists public.aceites_legais (
  usuario_id uuid not null references auth.users(id) on delete cascade,
  termos_versao text not null,
  privacidade_versao text not null,
  aceito_em timestamptz not null default now(),
  primary key (usuario_id, termos_versao, privacidade_versao)
);

create table if not exists public.convites_loja (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  email text,
  nome_funcionario text,
  permissoes jsonb not null default '{"pdv": true, "fiado": true}'::jsonb,
  usuario_alvo_id uuid,
  tipo_acesso text not null default 'novo_funcionario',
  role text not null default 'funcionario'
    check (role = 'funcionario'),
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null default (now() + interval '7 days'),
  aceito_em timestamptz,
  revogado_em timestamptz,
  foreign key (criado_por, loja_id)
    references public.usuarios(id, loja_id) on delete restrict,
  unique (id, loja_id)
);

alter table public.convites_loja
  add column if not exists nome_funcionario text,
  add column if not exists permissoes jsonb not null default '{"pdv": true, "fiado": true}'::jsonb,
  add column if not exists usuario_alvo_id uuid,
  add column if not exists tipo_acesso text not null default 'novo_funcionario';

update public.convites_loja
set permissoes = '{"pdv": true, "fiado": true}'::jsonb
where permissoes is null
   or jsonb_typeof(permissoes) <> 'object';

update public.convites_loja
set permissoes = permissoes - 'planos'
where permissoes ? 'planos';

create table if not exists public.setores (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  nome text not null check (length(btrim(nome)) > 0),
  criado_em timestamptz not null default now(),
  unique (id, loja_id),
  unique (loja_id, nome)
);

create table if not exists public.marcas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  setor_id uuid,
  nome text not null check (length(btrim(nome)) > 0),
  criado_em timestamptz not null default now(),
  unique (id, loja_id),
  unique (loja_id, nome),
  foreign key (setor_id, loja_id)
    references public.setores(id, loja_id) on delete restrict
);

create table if not exists public.produtos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  marca_id uuid,
  nome text not null check (length(btrim(nome)) > 0),
  tipo text not null default 'produto',
  codigo_barras text,
  preco_custo numeric(12,2) not null default 0 check (preco_custo >= 0),
  preco_venda numeric(12,2) not null default 0 check (preco_venda >= 0),
  estoque integer not null default 0 check (estoque >= 0),
  imagem_url text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, loja_id),
  foreign key (marca_id, loja_id)
    references public.marcas(id, loja_id) on delete restrict
);

create table if not exists public.estoque_lotes (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  produto_id uuid not null,
  quantidade_inicial integer not null check (quantidade_inicial >= 0),
  quantidade_atual integer not null check (
    quantidade_atual >= 0 and quantidade_atual <= quantidade_inicial
  ),
  preco_custo numeric(12,2) not null check (preco_custo >= 0),
  status text not null default 'ativo'
    check (status in ('ativo', 'esgotado', 'inativo')),
  data_validade date,
  criado_em timestamptz not null default now(),
  unique (id, loja_id),
  foreign key (produto_id, loja_id)
    references public.produtos(id, loja_id) on delete restrict
);

alter table public.estoque_lotes
  add column if not exists data_validade date;

create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  nome text not null check (length(btrim(nome)) > 0),
  telefone text,
  cpf text,
  limite_credito numeric(12,2) not null default 0
    check (limite_credito >= 0),
  observacoes text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, loja_id)
);

create table if not exists public.caixa_sessoes (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  fechado_por uuid,
  perfil_id uuid,
  operador text not null,
  status text not null default 'aberto'
    check (status in ('aberto', 'fechado')),
  aberto_em timestamptz not null default now(),
  fechado_em timestamptz,
  unique (id, loja_id),
  check (
    (status = 'aberto' and fechado_em is null)
    or (status = 'fechado' and fechado_em is not null)
  )
);

alter table public.caixa_sessoes
  add column if not exists usuario_id uuid,
  add column if not exists fechado_por uuid,
  add column if not exists perfil_id uuid;

update public.caixa_sessoes
set usuario_id = perfil_id
where usuario_id is null
  and perfil_id is not null;

create table if not exists public.vendas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  cliente_id uuid,
  sessao_id uuid,
  usuario_id uuid not null,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  desconto numeric(12,2) not null default 0 check (desconto >= 0),
  total numeric(12,2) not null check (total >= 0),
  metodo_pagamento text not null,
  valor_recebido numeric(12,2) check (valor_recebido is null or valor_recebido >= 0),
  troco numeric(12,2) not null default 0 check (troco >= 0),
  pagamentos jsonb not null default '[]'::jsonb,
  status text not null default 'concluida'
    check (status in ('concluida', 'cancelada')),
  criado_em timestamptz not null default now(),
  unique (id, loja_id),
  foreign key (cliente_id, loja_id)
    references public.clientes(id, loja_id) on delete restrict,
  foreign key (sessao_id, loja_id)
    references public.caixa_sessoes(id, loja_id) on delete restrict,
  foreign key (usuario_id, loja_id)
    references public.usuarios(id, loja_id) on delete restrict
);

alter table public.vendas
  add column if not exists subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  add column if not exists desconto numeric(12,2) not null default 0 check (desconto >= 0),
  add column if not exists pagamentos jsonb not null default '[]'::jsonb;

update public.vendas
set subtotal = total
where subtotal = 0
  and desconto = 0
  and total > 0;

create table if not exists public.vendas_itens (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  venda_id uuid not null,
  produto_id uuid,
  nome text not null,
  quantidade integer not null check (quantidade > 0),
  preco_custo numeric(12,2) not null check (preco_custo >= 0),
  preco_venda numeric(12,2) not null check (preco_venda >= 0),
  criado_em timestamptz not null default now(),
  foreign key (venda_id, loja_id)
    references public.vendas(id, loja_id) on delete cascade,
  foreign key (produto_id, loja_id)
    references public.produtos(id, loja_id) on delete restrict
);

alter table public.vendas_itens
  add column if not exists usuario_id uuid;

update public.vendas_itens as item
set usuario_id = venda.usuario_id
from public.vendas as venda
where item.venda_id = venda.id
  and item.loja_id = venda.loja_id
  and item.usuario_id is null
  and venda.usuario_id is not null;

create table if not exists public.fiado_contas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  cliente_id uuid not null,
  venda_id uuid,
  valor_total numeric(12,2) not null check (valor_total > 0),
  valor_pago numeric(12,2) not null default 0
    check (valor_pago >= 0 and valor_pago <= valor_total),
  status text not null default 'aberta'
    check (status in ('aberta', 'paga', 'cancelada')),
  descricao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, loja_id),
  unique (id, loja_id, cliente_id),
  foreign key (cliente_id, loja_id)
    references public.clientes(id, loja_id) on delete restrict,
  foreign key (venda_id, loja_id)
    references public.vendas(id, loja_id) on delete restrict
);

alter table public.fiado_contas
  add column if not exists usuario_id uuid;

create table if not exists public.fiado_pagamentos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  cliente_id uuid not null,
  fiado_conta_id uuid,
  valor numeric(12,2) not null check (valor > 0),
  metodo_pagamento text not null,
  observacao text,
  criado_em timestamptz not null default now(),
  foreign key (cliente_id, loja_id)
    references public.clientes(id, loja_id) on delete restrict,
  foreign key (fiado_conta_id, loja_id, cliente_id)
    references public.fiado_contas(id, loja_id, cliente_id) on delete restrict
);

alter table public.fiado_pagamentos
  add column if not exists usuario_id uuid;

create table if not exists public.fichas_contas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid,
  cliente_id uuid not null,
  venda_id uuid,
  valor_total numeric(12,2) not null check (valor_total > 0),
  valor_pago numeric(12,2) not null default 0
    check (valor_pago >= 0 and valor_pago <= valor_total),
  status text not null default 'aberta'
    check (status in ('aberta', 'paga', 'cancelada')),
  descricao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, loja_id),
  unique (id, loja_id, cliente_id),
  foreign key (cliente_id, loja_id)
    references public.clientes(id, loja_id) on delete restrict,
  foreign key (venda_id, loja_id)
    references public.vendas(id, loja_id) on delete restrict
);

alter table public.fichas_contas
  add column if not exists usuario_id uuid;

create table if not exists public.fichas_pagamentos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid,
  cliente_id uuid not null,
  fichas_conta_id uuid,
  valor numeric(12,2) not null check (valor > 0),
  metodo_pagamento text not null,
  observacao text,
  criado_em timestamptz not null default now(),
  foreign key (cliente_id, loja_id)
    references public.clientes(id, loja_id) on delete restrict,
  foreign key (fichas_conta_id, loja_id, cliente_id)
    references public.fichas_contas(id, loja_id, cliente_id) on delete restrict
);

alter table public.fichas_pagamentos
  add column if not exists usuario_id uuid;

create table if not exists public.onesignal_dispositivos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  external_id text not null,
  subscription_id text not null,
  dispositivo_nome text,
  ativo boolean not null default true,
  ultimo_ping_em timestamptz not null default now(),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (subscription_id),
  unique (id, loja_id),
  foreign key (usuario_id, loja_id)
    references public.usuarios(id, loja_id) on delete cascade,
  check (external_id = usuario_id::text),
  check (length(btrim(subscription_id)) > 0)
);

alter table public.onesignal_dispositivos
  add column if not exists dispositivo_nome text,
  add column if not exists ultimo_ping_em timestamptz not null default now();

create table if not exists public.pdv_operacoes (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  chave uuid not null,
  usuario_id uuid not null,
  tipo text not null,
  payload jsonb not null,
  resultado jsonb,
  criado_em timestamptz not null default now(),
  primary key (loja_id, chave),
  foreign key (usuario_id, loja_id)
    references public.usuarios(id, loja_id) on delete restrict
);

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
  asaas_pending_subscription_id text,
  asaas_pending_plano_codigo text,
  asaas_pending_metodo_pagamento text,
  asaas_pending_payment_id text,
  asaas_checkout_url text,
  processando_ate timestamptz,
  ultimo_evento_asaas text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table public.assinaturas_loja
  add column if not exists asaas_pending_subscription_id text,
  add column if not exists asaas_pending_plano_codigo text,
  add column if not exists asaas_pending_metodo_pagamento text,
  add column if not exists asaas_pending_payment_id text,
  add column if not exists processando_ate timestamptz;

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

insert into public.assinaturas_loja (loja_id, status, janela_inicial_ate)
select l.id, 'janela_inicial', coalesce(l.criado_em, now()) + interval '5 hours'
from public.lojas as l
where not exists (
  select 1 from public.assinaturas_loja as a where a.loja_id = l.id
);

-- ============================================================================
-- 2. CONSTRAINTS E FOREIGN KEYS IDEMPOTENTES
-- ============================================================================

do $$
begin
  if not exists (
    select 1 from pg_constraint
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

  if not exists (
    select 1 from pg_constraint
    where conname = 'vendas_desconto_valido'
      and conrelid = 'public.vendas'::regclass
  ) then
    alter table public.vendas
      add constraint vendas_desconto_valido
      check (desconto <= subtotal);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'caixa_sessoes_usuario_loja_fkey'
      and conrelid = 'public.caixa_sessoes'::regclass
  ) then
    alter table public.caixa_sessoes
      add constraint caixa_sessoes_usuario_loja_fkey
      foreign key (usuario_id, loja_id)
      references public.usuarios(id, loja_id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'caixa_sessoes_fechado_por_loja_fkey'
      and conrelid = 'public.caixa_sessoes'::regclass
  ) then
    alter table public.caixa_sessoes
      add constraint caixa_sessoes_fechado_por_loja_fkey
      foreign key (fechado_por, loja_id)
      references public.usuarios(id, loja_id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'caixa_sessoes_perfil_loja_fkey'
      and conrelid = 'public.caixa_sessoes'::regclass
  ) then
    alter table public.caixa_sessoes
      add constraint caixa_sessoes_perfil_loja_fkey
      foreign key (perfil_id, loja_id)
      references public.usuarios(id, loja_id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'vendas_itens_usuario_loja_fkey'
      and conrelid = 'public.vendas_itens'::regclass
  ) then
    alter table public.vendas_itens
      add constraint vendas_itens_usuario_loja_fkey
      foreign key (usuario_id, loja_id)
      references public.usuarios(id, loja_id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'fiado_contas_usuario_loja_fkey'
      and conrelid = 'public.fiado_contas'::regclass
  ) then
    alter table public.fiado_contas
      add constraint fiado_contas_usuario_loja_fkey
      foreign key (usuario_id, loja_id)
      references public.usuarios(id, loja_id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'fiado_pagamentos_usuario_loja_fkey'
      and conrelid = 'public.fiado_pagamentos'::regclass
  ) then
    alter table public.fiado_pagamentos
      add constraint fiado_pagamentos_usuario_loja_fkey
      foreign key (usuario_id, loja_id)
      references public.usuarios(id, loja_id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'fichas_contas_usuario_loja_fkey'
      and conrelid = 'public.fichas_contas'::regclass
  ) then
    alter table public.fichas_contas
      add constraint fichas_contas_usuario_loja_fkey
      foreign key (usuario_id, loja_id)
      references public.usuarios(id, loja_id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'fichas_pagamentos_usuario_loja_fkey'
      and conrelid = 'public.fichas_pagamentos'::regclass
  ) then
    alter table public.fichas_pagamentos
      add constraint fichas_pagamentos_usuario_loja_fkey
      foreign key (usuario_id, loja_id)
      references public.usuarios(id, loja_id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'assinaturas_loja_pending_plano_valid'
      and conrelid = 'public.assinaturas_loja'::regclass
  ) then
    alter table public.assinaturas_loja
      add constraint assinaturas_loja_pending_plano_valid
      check (
        asaas_pending_plano_codigo is null
        or asaas_pending_plano_codigo in ('essencial', 'escala')
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'assinaturas_loja_pending_metodo_valid'
      and conrelid = 'public.assinaturas_loja'::regclass
  ) then
    alter table public.assinaturas_loja
      add constraint assinaturas_loja_pending_metodo_valid
      check (
        asaas_pending_metodo_pagamento is null
        or asaas_pending_metodo_pagamento in ('PIX_AUTOMATICO', 'CREDIT_CARD')
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'convites_loja_tipo_acesso_valid'
      and conrelid = 'public.convites_loja'::regclass
  ) then
    alter table public.convites_loja
      add constraint convites_loja_tipo_acesso_valid
      check (tipo_acesso in ('novo_funcionario', 'reacesso_funcionario'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'convites_loja_permissoes_validas'
      and conrelid = 'public.convites_loja'::regclass
  ) then
    alter table public.convites_loja
      add constraint convites_loja_permissoes_validas
      check (
        jsonb_typeof(permissoes) = 'object'
        and not coalesce((permissoes ->> 'planos')::boolean, false)
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'convites_loja_usuario_alvo_fkey'
      and conrelid = 'public.convites_loja'::regclass
  ) then
    alter table public.convites_loja
      add constraint convites_loja_usuario_alvo_fkey
      foreign key (usuario_alvo_id, loja_id)
      references public.usuarios(id, loja_id) on delete cascade;
  end if;
end
$$;

-- ============================================================================
-- 3. ÍNDICES
-- ============================================================================

create index if not exists aceites_legais_usuario_data_idx
  on public.aceites_legais (usuario_id, aceito_em desc);
create index if not exists usuarios_loja_role_idx
  on public.usuarios (loja_id, role, ativo);
create index if not exists convites_loja_pendentes_idx
  on public.convites_loja (loja_id, expira_em)
  where aceito_em is null and revogado_em is null;
create index if not exists convites_loja_usuario_alvo_idx
  on public.convites_loja (loja_id, usuario_alvo_id)
  where usuario_alvo_id is not null;
create index if not exists marcas_setor_idx
  on public.marcas (loja_id, setor_id);
create index if not exists produtos_marca_idx
  on public.produtos (loja_id, marca_id);
create unique index if not exists produtos_codigo_barras_por_loja
  on public.produtos (loja_id, codigo_barras)
  where codigo_barras is not null;
create index if not exists estoque_lotes_produto_idx
  on public.estoque_lotes (loja_id, produto_id, status);
create index if not exists estoque_lotes_validade_idx
  on public.estoque_lotes (loja_id, data_validade)
  where data_validade is not null and quantidade_atual > 0;
create index if not exists clientes_nome_idx
  on public.clientes (loja_id, nome);
create unique index if not exists clientes_cpf_por_loja
  on public.clientes (loja_id, cpf)
  where cpf is not null and btrim(cpf) <> '';
create index if not exists caixa_sessoes_status_idx
  on public.caixa_sessoes (loja_id, status, aberto_em desc);
create index if not exists caixa_sessoes_loja_status_aberto_idx
  on public.caixa_sessoes (loja_id, status, aberto_em desc);
create index if not exists caixa_sessoes_usuario_aberto_idx
  on public.caixa_sessoes (loja_id, usuario_id, status);
create index if not exists vendas_criado_em_idx
  on public.vendas (loja_id, criado_em desc);
create index if not exists vendas_loja_status_criado_idx
  on public.vendas (loja_id, status, criado_em desc);
create index if not exists vendas_cliente_idx
  on public.vendas (loja_id, cliente_id);
create index if not exists vendas_itens_venda_idx
  on public.vendas_itens (loja_id, venda_id);
create index if not exists vendas_itens_loja_produto_idx
  on public.vendas_itens (loja_id, produto_id);
create index if not exists vendas_itens_usuario_idx
  on public.vendas_itens (loja_id, usuario_id);
drop index if exists public.fiado_contas_venda_unica;
create index if not exists fiado_contas_cliente_status_idx
  on public.fiado_contas (loja_id, cliente_id, status);
create index if not exists fiado_contas_loja_status_idx
  on public.fiado_contas (loja_id, status, criado_em desc);
create index if not exists fiado_contas_usuario_idx
  on public.fiado_contas (loja_id, usuario_id);
create index if not exists fiado_pagamentos_conta_idx
  on public.fiado_pagamentos (loja_id, fiado_conta_id);
create index if not exists fiado_pagamentos_usuario_idx
  on public.fiado_pagamentos (loja_id, usuario_id);
create index if not exists fichas_contas_cliente_status_idx
  on public.fichas_contas (loja_id, cliente_id, status);
create index if not exists fichas_pagamentos_conta_idx
  on public.fichas_pagamentos (loja_id, fichas_conta_id);
create index if not exists onesignal_dispositivos_loja_ativo_idx
  on public.onesignal_dispositivos (loja_id, ativo);
create index if not exists onesignal_dispositivos_usuario_ativo_idx
  on public.onesignal_dispositivos (usuario_id, ativo);
create index if not exists assinaturas_faturas_loja_idx
  on public.assinaturas_faturas (loja_id, criado_em desc);
create index if not exists assinaturas_loja_pending_sub_idx
  on public.assinaturas_loja (asaas_pending_subscription_id)
  where asaas_pending_subscription_id is not null;
create index if not exists assinaturas_loja_customer_idx
  on public.assinaturas_loja (asaas_customer_id)
  where asaas_customer_id is not null;

-- ============================================================================
-- 4. TRIGGER DE SINCRONIZAÇÃO DE ESTOQUE POR LOTES
-- ============================================================================

create or replace function public.sincronizar_estoque_produto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_produto_id uuid;
  v_loja_id uuid;
  v_estoque_total integer;
begin
  v_produto_id := coalesce(new.produto_id, old.produto_id);
  v_loja_id := coalesce(new.loja_id, old.loja_id);

  if v_produto_id is null or v_loja_id is null then
    return coalesce(new, old);
  end if;

  select coalesce(sum(l.quantidade_atual), 0)::integer
  into v_estoque_total
  from public.estoque_lotes as l
  where l.loja_id = v_loja_id
    and l.produto_id = v_produto_id
    and l.status <> 'inativo';

  update public.produtos
  set estoque = greatest(v_estoque_total, 0),
      atualizado_em = now()
  where id = v_produto_id
    and loja_id = v_loja_id;

  return coalesce(new, old);
end
$$;

drop trigger if exists trg_estoque_lotes_sync_produto on public.estoque_lotes;
create trigger trg_estoque_lotes_sync_produto
  after insert or update of quantidade_atual, status or delete
  on public.estoque_lotes
  for each row
  execute function public.sincronizar_estoque_produto();

update public.produtos as p
set estoque = coalesce((
  select sum(l.quantidade_atual)::integer
  from public.estoque_lotes as l
  where l.loja_id = p.loja_id
    and l.produto_id = p.id
    and l.status <> 'inativo'
), 0)
where p.estoque is distinct from coalesce((
  select sum(l.quantidade_atual)::integer
  from public.estoque_lotes as l
  where l.loja_id = p.loja_id
    and l.produto_id = p.id
    and l.status <> 'inativo'
), 0);

-- ============================================================================
-- 5. FUNÇÕES AUXILIARES DE SEGURANÇA, TENANT E PERMISSÕES
-- ============================================================================

create or replace function public.minha_loja_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.loja_id
  from public.usuarios as u
  join public.lojas as l on l.id = u.loja_id
  where u.id = (select auth.uid())
    and u.ativo
    and l.ativa
  limit 1
$$;

create or replace function public.sou_dono_da_loja()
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
      and u.role = 'dono'
  )
$$;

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

create or replace function public.auth_user_is_google(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users as au
    where au.id = p_user_id
      and (
        au.raw_app_meta_data ->> 'provider' = 'google'
        or coalesce(au.raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'google'
      )
  )
$$;

-- ============================================================================
-- 6. RPCs DE ONBOARDING, ACEITE LEGAL E EQUIPE
-- ============================================================================

create or replace function public.registrar_aceite_legal(
  p_termos_versao text,
  p_privacidade_versao text
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_aceito_em timestamptz;
begin
  if v_user_id is null then
    raise exception 'Autenticacao obrigatoria';
  end if;
  if p_termos_versao <> '1.0.0' or p_privacidade_versao <> '1.0.0' then
    raise exception 'Versao dos documentos legais invalida';
  end if;

  insert into public.aceites_legais (
    usuario_id, termos_versao, privacidade_versao, aceito_em
  )
  values (v_user_id, p_termos_versao, p_privacidade_versao, now())
  on conflict (usuario_id, termos_versao, privacidade_versao) do nothing
  returning aceito_em into v_aceito_em;

  if v_aceito_em is null then
    select aceito_em into v_aceito_em
    from public.aceites_legais
    where usuario_id = v_user_id
      and termos_versao = p_termos_versao
      and privacidade_versao = p_privacidade_versao;
  end if;

  return v_aceito_em;
end
$$;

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

create or replace function public.criar_loja_sob_medida(
  p_nome text,
  p_nicho text default null,
  p_setores jsonb default '[]'::jsonb,
  p_marcas jsonb default '[]'::jsonb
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

  insert into public.lojas (nome, nicho)
  values (v_nome_loja, v_nicho)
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
    'setores_criados', v_setores_criados,
    'marcas_criadas', v_marcas_criadas
  );
end
$$;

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

create or replace function public.aceitar_convite(p_token uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_convite public.convites_loja%rowtype;
  v_email text;
  v_nome text;
begin
  if v_user_id is null then
    raise exception 'Autenticacao obrigatoria';
  end if;
  if not public.auth_user_is_google(v_user_id) then
    raise exception 'Entre com uma conta Google para aceitar o convite';
  end if;
  if exists (select 1 from public.usuarios where id = v_user_id) then
    raise exception 'Este usuario ja pertence a uma loja';
  end if;

  select *
  into v_convite
  from public.convites_loja
  where token = p_token
  for update;

  if not found
    or v_convite.aceito_em is not null
    or v_convite.revogado_em is not null
    or v_convite.expira_em <= now()
  then
    raise exception 'Convite invalido, expirado ou ja utilizado';
  end if;

  select au.email,
    coalesce(
      nullif(btrim(au.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(au.raw_user_meta_data ->> 'name'), ''),
      au.email
    )
  into v_email, v_nome
  from auth.users as au
  where au.id = v_user_id;

  if v_convite.email is not null
    and lower(v_convite.email) <> lower(coalesce(v_email, ''))
  then
    raise exception 'Este convite foi enviado para outro endereco de email';
  end if;

  insert into public.usuarios (id, loja_id, nome, email, role, permissoes)
  values (
    v_user_id,
    v_convite.loja_id,
    coalesce(v_nome, 'Funcionario'),
    v_email,
    v_convite.role,
    '{"pdv": true, "fiado": true}'::jsonb
  );

  update public.convites_loja
  set aceito_em = now()
  where id = v_convite.id;

  return v_convite.loja_id;
end
$$;

create or replace function public.sincronizar_meu_email_auth()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_real_email text;
begin
  if v_user_id is null then
    raise exception 'Autenticação obrigatória';
  end if;

  select coalesce(
    (
      select nullif(btrim(i.identity_data ->> 'email'), '')
      from auth.identities as i
      where i.user_id = v_user_id
        and i.provider = 'google'
        and nullif(btrim(i.identity_data ->> 'email'), '') is not null
      order by i.created_at desc
      limit 1
    ),
    case
      when au.email is not null and lower(au.email) not like '%@voltesempre.app'
        then nullif(btrim(au.email), '')
      else null
    end
  )
  into v_real_email
  from auth.users as au
  where au.id = v_user_id;

  if v_real_email is not null then
    update public.usuarios
    set email = lower(v_real_email),
        atualizado_em = now()
    where id = v_user_id;
  end if;

  return lower(v_real_email);
end
$$;

-- ============================================================================
-- 7. RPCs DE IDEMPOTÊNCIA, CAIXA, PDV, ESTOQUE E FIADO
-- ============================================================================

create or replace function public.claim_pdv_operation(
  p_chave uuid,
  p_tipo text,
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
  v_existing public.pdv_operacoes%rowtype;
  v_inserted integer;
begin
  if v_user_id is null or v_loja_id is null then
    raise exception 'Perfil ativo da loja não encontrado';
  end if;
  if p_chave is null or p_tipo is null or p_payload is null then
    raise exception 'Chave e dados da operação são obrigatórios';
  end if;

  insert into public.pdv_operacoes (loja_id, chave, usuario_id, tipo, payload)
  values (v_loja_id, p_chave, v_user_id, p_tipo, p_payload)
  on conflict (loja_id, chave) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 1 then
    return null;
  end if;

  select *
  into v_existing
  from public.pdv_operacoes
  where loja_id = v_loja_id and chave = p_chave
  for update;

  if v_existing.usuario_id <> v_user_id
    or v_existing.tipo <> p_tipo
    or v_existing.payload <> p_payload
  then
    raise exception 'A chave de idempotência já foi usada em outra operação';
  end if;
  if v_existing.resultado is null then
    raise exception 'Operação anterior sem resultado; tente novamente com uma nova chave';
  end if;

  return v_existing.resultado;
end
$$;

create or replace function public.complete_pdv_operation(
  p_chave uuid,
  p_resultado jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.pdv_operacoes
  set resultado = p_resultado
  where loja_id = public.minha_loja_id()
    and chave = p_chave
    and usuario_id = auth.uid()
    and resultado is null;

  if not found then
    raise exception 'Não foi possível concluir o registro idempotente';
  end if;
end
$$;

create or replace function public.abrir_caixa(p_chave uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_loja_id uuid := public.minha_loja_id();
  v_profile public.usuarios%rowtype;
  v_sessao_id uuid;
  v_result jsonb;
  v_payload jsonb := jsonb_build_object('acao', 'abrir_caixa');
begin
  v_result := public.claim_pdv_operation(p_chave, 'abrir_caixa', v_payload);
  if v_result is not null then
    return v_result;
  end if;

  if not (public.sou_dono_da_loja() or public.tenho_permissao('pdv')) then
    raise exception 'Você não tem permissão para abrir o caixa';
  end if;

  select * into v_profile
  from public.usuarios
  where id = v_user_id and loja_id = v_loja_id and ativo
  for share;
  if not found then
    raise exception 'Perfil ativo não encontrado';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_loja_id::text || ':' || v_user_id::text, 0)
  );

  select id into v_sessao_id
  from public.caixa_sessoes
  where loja_id = v_loja_id
    and usuario_id = v_user_id
    and status = 'aberto'
  order by aberto_em desc
  limit 1
  for update;

  if v_sessao_id is null then
    insert into public.caixa_sessoes (
      loja_id, usuario_id, perfil_id, operador
    )
    values (
      v_loja_id, v_user_id, v_user_id, v_profile.nome
    )
    returning id into v_sessao_id;
  end if;

  v_result := jsonb_build_object('sessao_id', v_sessao_id);
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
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

create or replace function public.criar_debito_fiado(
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
  v_cliente_id uuid := (p_payload->>'cliente_id')::uuid;
  v_total numeric(12,2) := (p_payload->>'total')::numeric(12,2);
  v_entrada numeric(12,2) := coalesce((p_payload->>'entrada')::numeric, 0);
  v_conta_id uuid;
  v_result jsonb;
  v_cliente public.clientes%rowtype;
begin
  v_result := public.claim_pdv_operation(p_chave, 'criar_debito_fiado', p_payload);
  if v_result is not null then return v_result; end if;

  if not (public.sou_dono_da_loja() or public.tenho_permissao('fiado')) then
    raise exception 'Você não tem permissão para gerenciar fichas/vendas a prazo';
  end if;

  if v_total <= 0 or v_entrada < 0 or v_entrada > v_total then
    raise exception 'Valores de débito ou entrada inválidos';
  end if;
  select * into v_cliente
  from public.clientes
  where id = v_cliente_id and loja_id = v_loja_id
  for share;
  if not found then raise exception 'Cliente não encontrado nesta loja'; end if;

  insert into public.fiado_contas (
    loja_id, usuario_id, cliente_id, valor_total, valor_pago, status, descricao
  )
  values (
    v_loja_id, v_user_id, v_cliente_id, v_total, v_entrada,
    case when v_entrada = v_total then 'paga' else 'aberta' end,
    nullif(btrim(p_payload->>'descricao'), '')
  )
  returning id into v_conta_id;

  if v_entrada > 0 then
    insert into public.fiado_pagamentos (
      loja_id, usuario_id, cliente_id, fiado_conta_id,
      valor, metodo_pagamento, observacao
    )
    values (
      v_loja_id, v_user_id, v_cliente_id, v_conta_id,
      v_entrada, coalesce(nullif(p_payload->>'metodo_entrada', ''), 'dinheiro'),
      'Entrada na hora da compra'
    );
  end if;

  v_result := jsonb_build_object('conta_id', v_conta_id);
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

create or replace function public.registrar_pagamento_fiado(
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
  v_cliente_id uuid := (p_payload->>'cliente_id')::uuid;
  v_remaining numeric(12,2) := (p_payload->>'valor')::numeric(12,2);
  v_total numeric(12,2) := v_remaining;
  v_account record;
  v_balance numeric(12,2);
  v_applied numeric(12,2);
  v_payment_ids uuid[] := array[]::uuid[];
  v_payment_id uuid;
  v_result jsonb;
  v_method text := lower(btrim(p_payload->>'metodo_pagamento'));
begin
  v_result := public.claim_pdv_operation(p_chave, 'registrar_pagamento_fiado', p_payload);
  if v_result is not null then return v_result; end if;

  if not (public.sou_dono_da_loja() or public.tenho_permissao('fiado')) then
    raise exception 'Você não tem permissão para receber pagamentos de fichas';
  end if;

  if v_remaining <= 0 or v_method is null
    or v_method not in ('dinheiro', 'pix', 'credito', 'debito')
  then
    raise exception 'Valor ou forma de pagamento inválidos';
  end if;

  perform 1 from public.clientes
  where id = v_cliente_id and loja_id = v_loja_id
  for share;
  if not found then raise exception 'Cliente não encontrado nesta loja'; end if;

  for v_account in
    select id, valor_total, valor_pago
    from public.fiado_contas
    where loja_id = v_loja_id
      and cliente_id = v_cliente_id
      and status = 'aberta'
      and valor_pago < valor_total
    order by criado_em, id
    for update
  loop
    exit when v_remaining = 0;
    v_balance := v_account.valor_total - v_account.valor_pago;
    v_applied := least(v_remaining, v_balance);

    insert into public.fiado_pagamentos (
      loja_id, usuario_id, cliente_id, fiado_conta_id,
      valor, metodo_pagamento, observacao
    )
    values (
      v_loja_id, v_user_id, v_cliente_id, v_account.id,
      v_applied, v_method, nullif(btrim(p_payload->>'observacao'), '')
    )
    returning id into v_payment_id;
    v_payment_ids := array_append(v_payment_ids, v_payment_id);

    update public.fiado_contas
    set valor_pago = valor_pago + v_applied,
        status = case
          when valor_pago + v_applied = valor_total then 'paga'
          else 'aberta'
        end,
        atualizado_em = now()
    where id = v_account.id and loja_id = v_loja_id;

    v_remaining := v_remaining - v_applied;
  end loop;

  if v_remaining > 0 then
    raise exception 'O valor informado excede o saldo devedor atual';
  end if;

  v_result := jsonb_build_object(
    'valor', v_total,
    'pagamentos', to_jsonb(v_payment_ids)
  );
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

create or replace function public.vincular_venda_fiado(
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
  v_venda_id uuid := (p_payload->>'venda_id')::uuid;
  v_cliente_id uuid := (p_payload->>'cliente_id')::uuid;
  v_venda public.vendas%rowtype;
  v_conta_id uuid;
  v_valor_fiado numeric(12,2);
  v_result jsonb;
begin
  v_result := public.claim_pdv_operation(p_chave, 'vincular_venda_fiado', p_payload);
  if v_result is not null then return v_result; end if;

  if not (public.sou_dono_da_loja() or public.tenho_permissao('fiado')) then
    raise exception 'Você não tem permissão para vincular vendas a fichas';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_loja_id::text || ':' || v_venda_id::text, 0)
  );

  select * into v_venda
  from public.vendas
  where id = v_venda_id
    and loja_id = v_loja_id
    and status = 'concluida'
    and strpos(lower(metodo_pagamento), 'ficha') > 0
  for share;
  if not found then raise exception 'Venda de ficha não encontrada nesta loja'; end if;
  if exists (
    select 1 from public.fiado_contas
    where loja_id = v_loja_id and venda_id = v_venda_id
  ) then
    raise exception 'Esta venda já foi vinculada a uma ficha';
  end if;

  select coalesce(
    sum((payment.value->>'amount')::numeric(12,2)),
    case when lower(v_venda.metodo_pagamento) = 'ficha' then v_venda.total else 0 end
  )
  into v_valor_fiado
  from jsonb_array_elements(coalesce(v_venda.pagamentos, '[]'::jsonb)) as payment(value)
  where lower(payment.value->>'method') = 'ficha';
  if v_valor_fiado <= 0 then
    raise exception 'A venda não possui um valor pago em ficha que possa ser vinculado';
  end if;

  perform 1 from public.clientes
  where id = v_cliente_id and loja_id = v_loja_id
  for share;
  if not found then raise exception 'Cliente não encontrado nesta loja'; end if;

  insert into public.fiado_contas (
    loja_id, usuario_id, cliente_id, venda_id,
    valor_total, valor_pago, status, descricao
  )
  values (
    v_loja_id, v_user_id, v_cliente_id, v_venda_id,
    v_valor_fiado, 0, 'aberta',
    nullif(btrim(p_payload->>'descricao'), '')
  )
  returning id into v_conta_id;

  v_result := jsonb_build_object('conta_id', v_conta_id);
  perform public.complete_pdv_operation(p_chave, v_result);
  return v_result;
end
$$;

-- ============================================================================
-- 8. RPCs DE ASSINATURA, ESTOQUE MÁXIMO E CONTROLE DE TOKENS IA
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
    values (v_loja_id, 'janela_inicial', coalesce(v_loja.criado_em, now()) + interval '5 hours')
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
    'asaas_subscription_id', v_assinatura.asaas_subscription_id,
    'asaas_pending_subscription_id', v_assinatura.asaas_pending_subscription_id,
    'asaas_pending_plano_codigo', v_assinatura.asaas_pending_plano_codigo,
    'asaas_pending_metodo_pagamento', v_assinatura.asaas_pending_metodo_pagamento,
    'asaas_pending_payment_id', v_assinatura.asaas_pending_payment_id,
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

-- ============================================================================
-- 9. ROW LEVEL SECURITY (RLS) E POLÍTICAS MODULARES MULTITENANT
-- ============================================================================

alter table public.lojas enable row level security;
alter table public.usuarios enable row level security;
alter table public.aceites_legais enable row level security;
alter table public.convites_loja enable row level security;
alter table public.setores enable row level security;
alter table public.marcas enable row level security;
alter table public.produtos enable row level security;
alter table public.estoque_lotes enable row level security;
alter table public.clientes enable row level security;
alter table public.caixa_sessoes enable row level security;
alter table public.vendas enable row level security;
alter table public.vendas_itens enable row level security;
alter table public.fiado_contas enable row level security;
alter table public.fiado_pagamentos enable row level security;
alter table public.fichas_contas enable row level security;
alter table public.fichas_pagamentos enable row level security;
alter table public.onesignal_dispositivos enable row level security;
alter table public.pdv_operacoes enable row level security;
alter table public.assinaturas_loja enable row level security;
alter table public.assinaturas_faturas enable row level security;
alter table public.ia_uso_mensal enable row level security;

-- aceites_legais
drop policy if exists aceites_legais_select_self on public.aceites_legais;
create policy aceites_legais_select_self on public.aceites_legais
  for select to authenticated
  using (usuario_id = (select auth.uid()));

-- lojas
drop policy if exists lojas_select_tenant on public.lojas;
create policy lojas_select_tenant on public.lojas
  for select to authenticated using (id = (select public.minha_loja_id()));
drop policy if exists lojas_insert_blocked on public.lojas;
create policy lojas_insert_blocked on public.lojas
  for insert to authenticated with check (false);
drop policy if exists lojas_update_tenant on public.lojas;
create policy lojas_update_tenant on public.lojas
  for update to authenticated
  using (id = (select public.minha_loja_id()) and (select public.sou_dono_da_loja()))
  with check (id = (select public.minha_loja_id()) and (select public.sou_dono_da_loja()));
drop policy if exists lojas_delete_blocked on public.lojas;
create policy lojas_delete_blocked on public.lojas
  for delete to authenticated using (false);

-- usuarios
drop policy if exists usuarios_select_tenant on public.usuarios;
create policy usuarios_select_tenant on public.usuarios
  for select to authenticated
  using (loja_id = (select public.minha_loja_id()));
drop policy if exists usuarios_insert_blocked on public.usuarios;
create policy usuarios_insert_blocked on public.usuarios
  for insert to authenticated with check (false);
drop policy if exists usuarios_update_owner on public.usuarios;
create policy usuarios_update_owner on public.usuarios
  for update to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (select public.sou_dono_da_loja())
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (id <> (select auth.uid()) or ativo)
    and (select public.sou_dono_da_loja())
  );
drop policy if exists usuarios_delete_employee_owner on public.usuarios;
create policy usuarios_delete_employee_owner on public.usuarios
  for delete to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and role = 'funcionario'
    and (select public.sou_dono_da_loja())
  );

-- convites_loja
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
drop policy if exists convites_loja_insert_owner on public.convites_loja;
create policy convites_loja_insert_owner on public.convites_loja
  for insert to authenticated
  with check (
    loja_id = (select public.minha_loja_id())
    and criado_por = (select auth.uid())
    and role = 'funcionario'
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
drop policy if exists convites_loja_delete_owner on public.convites_loja;
create policy convites_loja_delete_owner on public.convites_loja
  for delete to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (select public.sou_dono_da_loja())
  );

-- setores
drop policy if exists setores_tenant_all on public.setores;
drop policy if exists setores_read_tenant on public.setores;
create policy setores_read_tenant on public.setores
  for select to authenticated
  using (loja_id = (select public.minha_loja_id()));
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

-- marcas
drop policy if exists marcas_tenant_all on public.marcas;
drop policy if exists marcas_read_tenant on public.marcas;
create policy marcas_read_tenant on public.marcas
  for select to authenticated
  using (loja_id = (select public.minha_loja_id()));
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

-- produtos
drop policy if exists produtos_tenant_all on public.produtos;
drop policy if exists produtos_read_tenant on public.produtos;
create policy produtos_read_tenant on public.produtos
  for select to authenticated
  using (loja_id = (select public.minha_loja_id()));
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

-- estoque_lotes
drop policy if exists estoque_lotes_tenant_all on public.estoque_lotes;
drop policy if exists estoque_lotes_read_tenant on public.estoque_lotes;
create policy estoque_lotes_read_tenant on public.estoque_lotes
  for select to authenticated
  using (loja_id = (select public.minha_loja_id()));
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

-- clientes
drop policy if exists clientes_tenant_all on public.clientes;
create policy clientes_tenant_all on public.clientes
  for all to authenticated
  using (loja_id = (select public.minha_loja_id()))
  with check (loja_id = (select public.minha_loja_id()));

-- caixa_sessoes (escrita exclusiva por RPC)
drop policy if exists caixa_sessoes_tenant_all on public.caixa_sessoes;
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
drop policy if exists caixa_sessoes_no_direct_insert on public.caixa_sessoes;
create policy caixa_sessoes_no_direct_insert on public.caixa_sessoes
  as restrictive for insert to authenticated with check (false);
drop policy if exists caixa_sessoes_no_direct_update on public.caixa_sessoes;
create policy caixa_sessoes_no_direct_update on public.caixa_sessoes
  as restrictive for update to authenticated
  using (false) with check (false);
drop policy if exists caixa_sessoes_no_direct_delete on public.caixa_sessoes;
create policy caixa_sessoes_no_direct_delete on public.caixa_sessoes
  as restrictive for delete to authenticated using (false);

-- vendas (escrita exclusiva por RPC; leitura para dono, autor, financeiro ou venda em ficha quando possui permissão fiado)
drop policy if exists vendas_tenant_all on public.vendas;
drop policy if exists vendas_read_owner_or_self on public.vendas;
create policy vendas_read_owner_or_self on public.vendas
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      usuario_id = (select auth.uid())
      or (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('financeiro'))
      or (
        (select public.tenho_permissao('fiado'))
        and strpos(lower(metodo_pagamento), 'ficha') > 0
      )
    )
  );
drop policy if exists vendas_no_direct_insert on public.vendas;
create policy vendas_no_direct_insert on public.vendas
  as restrictive for insert to authenticated with check (false);
drop policy if exists vendas_no_direct_update on public.vendas;
create policy vendas_no_direct_update on public.vendas
  as restrictive for update to authenticated
  using (false) with check (false);
drop policy if exists vendas_no_direct_delete on public.vendas;
create policy vendas_no_direct_delete on public.vendas
  as restrictive for delete to authenticated using (false);

-- vendas_itens (escrita exclusiva por RPC)
drop policy if exists vendas_itens_tenant_all on public.vendas_itens;
drop policy if exists vendas_itens_read_owner_or_self on public.vendas_itens;
create policy vendas_itens_read_owner_or_self on public.vendas_itens
  for select to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      usuario_id = (select auth.uid())
      or (select public.sou_dono_da_loja())
      or (select public.tenho_permissao('financeiro'))
      or (
        (select public.tenho_permissao('fiado'))
        and exists (
          select 1
          from public.vendas as v
          where v.id = vendas_itens.venda_id
            and v.loja_id = vendas_itens.loja_id
            and strpos(lower(v.metodo_pagamento), 'ficha') > 0
        )
      )
    )
  );
drop policy if exists vendas_itens_no_direct_insert on public.vendas_itens;
create policy vendas_itens_no_direct_insert on public.vendas_itens
  as restrictive for insert to authenticated with check (false);
drop policy if exists vendas_itens_no_direct_update on public.vendas_itens;
create policy vendas_itens_no_direct_update on public.vendas_itens
  as restrictive for update to authenticated
  using (false) with check (false);
drop policy if exists vendas_itens_no_direct_delete on public.vendas_itens;
create policy vendas_itens_no_direct_delete on public.vendas_itens
  as restrictive for delete to authenticated using (false);

-- fiado_contas e fiado_pagamentos (escrita exclusiva por RPC)
drop policy if exists fiado_contas_tenant_all on public.fiado_contas;
drop policy if exists fiado_contas_read_tenant on public.fiado_contas;
create policy fiado_contas_read_tenant on public.fiado_contas
  for select to authenticated
  using (loja_id = (select public.minha_loja_id()));
drop policy if exists fiado_contas_no_direct_insert on public.fiado_contas;
create policy fiado_contas_no_direct_insert on public.fiado_contas
  as restrictive for insert to authenticated with check (false);
drop policy if exists fiado_contas_no_direct_update on public.fiado_contas;
create policy fiado_contas_no_direct_update on public.fiado_contas
  as restrictive for update to authenticated
  using (false) with check (false);
drop policy if exists fiado_contas_no_direct_delete on public.fiado_contas;
create policy fiado_contas_no_direct_delete on public.fiado_contas
  as restrictive for delete to authenticated using (false);

drop policy if exists fiado_pagamentos_tenant_all on public.fiado_pagamentos;
drop policy if exists fiado_pagamentos_read_tenant on public.fiado_pagamentos;
create policy fiado_pagamentos_read_tenant on public.fiado_pagamentos
  for select to authenticated
  using (loja_id = (select public.minha_loja_id()));
drop policy if exists fiado_pagamentos_no_direct_insert on public.fiado_pagamentos;
create policy fiado_pagamentos_no_direct_insert on public.fiado_pagamentos
  as restrictive for insert to authenticated with check (false);
drop policy if exists fiado_pagamentos_no_direct_update on public.fiado_pagamentos;
create policy fiado_pagamentos_no_direct_update on public.fiado_pagamentos
  as restrictive for update to authenticated
  using (false) with check (false);
drop policy if exists fiado_pagamentos_no_direct_delete on public.fiado_pagamentos;
create policy fiado_pagamentos_no_direct_delete on public.fiado_pagamentos
  as restrictive for delete to authenticated using (false);

-- fichas_contas e fichas_pagamentos (tabelas legadas mantidas multitenant)
drop policy if exists fichas_contas_tenant_all on public.fichas_contas;
create policy fichas_contas_tenant_all on public.fichas_contas
  for all to authenticated
  using (loja_id = (select public.minha_loja_id()))
  with check (loja_id = (select public.minha_loja_id()));
drop policy if exists fichas_pagamentos_tenant_all on public.fichas_pagamentos;
create policy fichas_pagamentos_tenant_all on public.fichas_pagamentos
  for all to authenticated
  using (loja_id = (select public.minha_loja_id()))
  with check (loja_id = (select public.minha_loja_id()));

-- onesignal_dispositivos
drop policy if exists onesignal_dispositivos_select_owner_or_self on public.onesignal_dispositivos;
drop policy if exists onesignal_dispositivos_select_tenant on public.onesignal_dispositivos;
create policy onesignal_dispositivos_select_tenant on public.onesignal_dispositivos
  for select to authenticated
  using (loja_id = (select public.minha_loja_id()));
drop policy if exists onesignal_dispositivos_insert_self on public.onesignal_dispositivos;
create policy onesignal_dispositivos_insert_self on public.onesignal_dispositivos
  for insert to authenticated
  with check (
    loja_id = (select public.minha_loja_id())
    and usuario_id = (select auth.uid())
    and external_id = (select auth.uid())::text
  );
drop policy if exists onesignal_dispositivos_update_owner_or_self on public.onesignal_dispositivos;
create policy onesignal_dispositivos_update_owner_or_self on public.onesignal_dispositivos
  for update to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      usuario_id = (select auth.uid())
      or (select public.sou_dono_da_loja())
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and external_id = usuario_id::text
    and (
      usuario_id = (select auth.uid())
      or (select public.sou_dono_da_loja())
    )
  );
drop policy if exists onesignal_dispositivos_delete_owner_or_self on public.onesignal_dispositivos;
create policy onesignal_dispositivos_delete_owner_or_self on public.onesignal_dispositivos
  for delete to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      usuario_id = (select auth.uid())
      or (select public.sou_dono_da_loja())
    )
  );

-- assinaturas_loja, assinaturas_faturas e ia_uso_mensal (exclusivo do proprietário para leitura; escrita apenas backend/RPC)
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

-- ============================================================================
-- 10. STORAGE BUCKET 'produtos' E POLÍTICAS DE ARQUIVOS
-- ============================================================================

do $$
begin
  insert into storage.buckets (id, name, public)
  values ('produtos', 'produtos', true)
  on conflict (id) do update set public = true;

  drop policy if exists produtos_bucket_public_read on storage.objects;
  create policy produtos_bucket_public_read on storage.objects
    for select to public
    using (bucket_id = 'produtos');

  drop policy if exists produtos_bucket_auth_insert on storage.objects;
  create policy produtos_bucket_auth_insert on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'produtos'
      and (select public.minha_loja_id()) is not null
    );

  drop policy if exists produtos_bucket_auth_update on storage.objects;
  create policy produtos_bucket_auth_update on storage.objects
    for update to authenticated
    using (
      bucket_id = 'produtos'
      and (select public.minha_loja_id()) is not null
    )
    with check (
      bucket_id = 'produtos'
      and (select public.minha_loja_id()) is not null
    );

  drop policy if exists produtos_bucket_auth_delete on storage.objects;
  create policy produtos_bucket_auth_delete on storage.objects
    for delete to authenticated
    using (
      bucket_id = 'produtos'
      and (select public.minha_loja_id()) is not null
    );
exception
  when insufficient_privilege or undefined_table then
    null;
end
$$;

-- ============================================================================
-- 11. GRANTS E REVOKES FINAIS DE TABELAS E FUNÇÕES
-- ============================================================================

grant usage on schema public to authenticated;

revoke all on all tables in schema public from anon;

grant select, insert, update, delete on
  public.lojas,
  public.convites_loja,
  public.setores,
  public.marcas,
  public.produtos,
  public.estoque_lotes,
  public.clientes,
  public.fichas_contas,
  public.fichas_pagamentos,
  public.onesignal_dispositivos
to authenticated;

grant select on
  public.caixa_sessoes,
  public.vendas,
  public.vendas_itens,
  public.fiado_contas,
  public.fiado_pagamentos,
  public.aceites_legais,
  public.assinaturas_loja,
  public.assinaturas_faturas,
  public.ia_uso_mensal
to authenticated;

revoke all on public.pdv_operacoes from public, anon, authenticated;

revoke insert, update, delete on
  public.caixa_sessoes,
  public.vendas,
  public.vendas_itens,
  public.fiado_contas,
  public.fiado_pagamentos,
  public.aceites_legais,
  public.assinaturas_loja,
  public.assinaturas_faturas,
  public.ia_uso_mensal
from authenticated;

grant select, insert, delete on public.usuarios to authenticated;
revoke update on public.usuarios from authenticated;
grant update (nome, email, ativo, permissoes) on public.usuarios to authenticated;

revoke all on function public.minha_loja_id() from public, anon;
revoke all on function public.sou_dono_da_loja() from public, anon;
revoke all on function public.tenho_permissao(text) from public, anon;
revoke all on function public.auth_user_is_google(uuid) from public, anon, authenticated;
revoke all on function public.sincronizar_estoque_produto() from public, anon, authenticated;
revoke all on function public.claim_pdv_operation(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.complete_pdv_operation(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.registrar_aceite_legal(text, text) from public, anon;
revoke all on function public.criar_loja(text) from public, anon;
revoke all on function public.criar_loja_sob_medida(text, text, jsonb, jsonb) from public, anon;
revoke all on function public.criar_convite(text) from public, anon;
revoke all on function public.aceitar_convite(uuid) from public, anon;
revoke all on function public.sincronizar_meu_email_auth() from public, anon;
revoke all on function public.abrir_caixa(uuid) from public, anon;
revoke all on function public.fechar_caixa(uuid, uuid) from public, anon;
revoke all on function public.registrar_venda(uuid, jsonb) from public, anon;
revoke all on function public.registrar_entrada_estoque(uuid, jsonb) from public, anon;
revoke all on function public.criar_debito_fiado(uuid, jsonb) from public, anon;
revoke all on function public.registrar_pagamento_fiado(uuid, jsonb) from public, anon;
revoke all on function public.vincular_venda_fiado(uuid, jsonb) from public, anon;
revoke all on function public.obter_status_assinatura_loja() from public, anon;
revoke all on function public.verificar_e_registrar_uso_ia(integer, boolean) from public, anon;

grant execute on function public.minha_loja_id() to authenticated;
grant execute on function public.sou_dono_da_loja() to authenticated;
grant execute on function public.tenho_permissao(text) to authenticated;
grant execute on function public.registrar_aceite_legal(text, text) to authenticated;
grant execute on function public.criar_loja(text) to authenticated;
grant execute on function public.criar_loja_sob_medida(text, text, jsonb, jsonb) to authenticated;
grant execute on function public.criar_convite(text) to authenticated;
grant execute on function public.aceitar_convite(uuid) to authenticated;
grant execute on function public.sincronizar_meu_email_auth() to authenticated;
grant execute on function public.abrir_caixa(uuid) to authenticated;
grant execute on function public.fechar_caixa(uuid, uuid) to authenticated;
grant execute on function public.registrar_venda(uuid, jsonb) to authenticated;
grant execute on function public.registrar_entrada_estoque(uuid, jsonb) to authenticated;
grant execute on function public.criar_debito_fiado(uuid, jsonb) to authenticated;
grant execute on function public.registrar_pagamento_fiado(uuid, jsonb) to authenticated;
grant execute on function public.vincular_venda_fiado(uuid, jsonb) to authenticated;
grant execute on function public.obter_status_assinatura_loja() to authenticated;
grant execute on function public.verificar_e_registrar_uso_ia(integer, boolean) to authenticated;

-- ============================================================================
-- 11. BENTO IA — CONVERSAS PERSISTIDAS, TAREFAS EM SEGUNDO PLANO E TRIAGEM DE MÍDIA
-- ============================================================================

create table if not exists public.bento_conversas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  contexto text not null check (contexto in ('agente', 'catalogo', 'financeiro')),
  titulo text,
  metadados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (loja_id, usuario_id, contexto),
  unique (id, loja_id),
  foreign key (usuario_id, loja_id)
    references public.usuarios(id, loja_id) on delete cascade
);

create table if not exists public.bento_mensagens (
  id uuid primary key default gen_random_uuid(),
  conversa_id uuid not null,
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  tarefa_id uuid,
  role text not null check (role in ('user', 'assistant', 'system')),
  conteudo text not null,
  proposed_action jsonb,
  action_status text check (action_status in ('pending', 'confirmed', 'cancelled')),
  status text not null default 'concluida'
    check (status in ('concluida', 'interrompida', 'erro')),
  criado_em timestamptz not null default now(),
  foreign key (conversa_id, loja_id)
    references public.bento_conversas(id, loja_id) on delete cascade,
  foreign key (usuario_id, loja_id)
    references public.usuarios(id, loja_id) on delete cascade
);

create table if not exists public.bento_tarefas (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  conversa_id uuid,
  tipo text not null check (tipo in ('agente', 'catalogo', 'financeiro', 'foto', 'nota')),
  status text not null default 'pendente'
    check (status in ('pendente', 'processando', 'aguardando_retentativa', 'concluida', 'cancelada', 'erro', 'imagem_invalida')),
  dispositivo_id text not null,
  onesignal_subscription_id text,
  payload jsonb not null default '{}'::jsonb,
  resultado jsonb,
  erro_mensagem text,
  storage_bucket text,
  storage_path text,
  tentativas integer not null default 0 check (tentativas >= 0),
  max_tentativas integer not null default 4 check (max_tentativas >= 1),
  proxima_tentativa_em timestamptz,
  notificado_em timestamptz,
  iniciado_em timestamptz,
  concluido_em timestamptz,
  cancelado_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  foreign key (usuario_id, loja_id)
    references public.usuarios(id, loja_id) on delete cascade,
  foreign key (conversa_id, loja_id)
    references public.bento_conversas(id, loja_id) on delete set null
);

create index if not exists bento_mensagens_conversa_criado_idx
  on public.bento_mensagens (conversa_id, criado_em asc);

create index if not exists bento_tarefas_usuario_tipo_idx
  on public.bento_tarefas (loja_id, usuario_id, tipo, criado_em desc);

create index if not exists bento_tarefas_status_retry_idx
  on public.bento_tarefas (status, proxima_tentativa_em);

alter table public.bento_conversas enable row level security;
alter table public.bento_mensagens enable row level security;
alter table public.bento_tarefas enable row level security;

drop policy if exists bento_conversas_self_tenant on public.bento_conversas;
create policy bento_conversas_self_tenant on public.bento_conversas
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and usuario_id = (select auth.uid())
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and usuario_id = (select auth.uid())
  );

drop policy if exists bento_mensagens_self_tenant on public.bento_mensagens;
create policy bento_mensagens_self_tenant on public.bento_mensagens
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and usuario_id = (select auth.uid())
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and usuario_id = (select auth.uid())
  );

drop policy if exists bento_tarefas_self_tenant on public.bento_tarefas;
create policy bento_tarefas_self_tenant on public.bento_tarefas
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and usuario_id = (select auth.uid())
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and usuario_id = (select auth.uid())
  );

grant select, insert, update, delete on
  public.bento_conversas,
  public.bento_mensagens,
  public.bento_tarefas
to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.bento_tarefas;
exception
  when duplicate_object or undefined_object or insufficient_privilege then
    null;
end
$$;

commit;
