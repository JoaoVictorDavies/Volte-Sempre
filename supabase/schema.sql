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

-- ============================================================================
-- 12. SITE PRÓPRIO DAS LOJAS (V1 PILOTO)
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
  v_disponivel_site integer;
  v_margem integer := 0;
  v_restante integer;
  v_deduzir integer;
begin
  if p_loja_id is null or p_pedido_id is null then
    raise exception 'Parâmetros obrigatórios ausentes para reserva de estoque.';
  end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Nenhum item informado para reserva de estoque.';
  end if;

  select coalesce(margem_seguranca_estoque, 0)
  into v_margem
  from public.site_lojas
  where loja_id = p_loja_id;

  v_margem := greatest(coalesce(v_margem, 0), 0);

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

    select id, nome, ativo, preco_venda
    into v_prod
    from public.produtos
    where id = v_item.produto_id
      and loja_id = p_loja_id
    for update;

    if not found or coalesce(v_prod.ativo, false) = false then
      raise exception 'ESTOQUE_INSUFICIENTE: Produto indisponível no catálogo desta loja.';
    end if;

    if coalesce(v_prod.preco_venda, 0) <= 0 then
      raise exception 'ESTOQUE_INSUFICIENTE: Produto "%" está sem preço de venda válido para compra online.', v_prod.nome;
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

    v_disponivel_site := greatest(v_disponivel - v_margem, 0);

    if v_disponivel_site < v_item.quantidade then
      raise exception 'ESTOQUE_INSUFICIENTE: % possui apenas % unidade(s) disponivel(is) para venda online no momento.',
        v_prod.nome,
        v_disponivel_site;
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

alter table public.site_lojas
  add column if not exists margem_seguranca_estoque integer not null default 0
    check (margem_seguranca_estoque >= 0);

revoke all on function public.reservar_estoque_pedido_site(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.liberar_estoque_pedido_site(uuid, text, text) from public, anon, authenticated;
revoke all on function public.expirar_pedidos_site_vencidos(uuid) from public, anon, authenticated;
revoke all on function public.confirmar_pedido_site_venda(uuid) from public, anon, authenticated;

grant execute on function public.reservar_estoque_pedido_site(uuid, uuid, jsonb) to service_role;
grant execute on function public.liberar_estoque_pedido_site(uuid, text, text) to service_role;
grant execute on function public.expirar_pedidos_site_vencidos(uuid) to service_role;
grant execute on function public.confirmar_pedido_site_venda(uuid) to service_role;

-- ============================================================================
-- 16. COBRANÇA POR LINK NO PDV E NO FIADO (ASAAS SUBCONTA + SPLIT 5%)
-- ============================================================================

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

-- ============================================================================
-- 17. GRADE E VARIAÇÕES DE PRODUTOS (PRODUTO PAI + SKUS INDIVIDUAIS)
-- ============================================================================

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

-- ============================================================================
-- 18. FILAS DUPLAS DE IMPORTAÇÃO, BACKUP AUXILIAR, TAGGING SHA-256 E REVISÃO
-- ============================================================================

alter table public.produtos
  add column if not exists ncm text,
  add column if not exists pendente_revisao_importacao boolean not null default false,
  add column if not exists motivo_revisao_importacao text,
  add column if not exists importacao_arquivo_id uuid,
  add column if not exists dados_extras_importacao jsonb not null default '{}'::jsonb;

create table if not exists public.importacao_arquivos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  tipo_origem text not null check (
    tipo_origem in (
      'nota_xml',
      'nota_pdf',
      'nota_imagem',
      'sistema_csv',
      'sistema_json',
      'sistema_sql',
      'sistema_tabular'
    )
  ),
  nome_arquivo text not null,
  mime_type text,
  tamanho_bytes bigint not null default 0 check (tamanho_bytes >= 0),
  sha256_hash text not null,
  assinatura_lote text not null,
  storage_bucket text not null,
  storage_path text not null,
  backup_storage_path text,
  status text not null default 'registrado' check (
    status in (
      'registrado',
      'extraindo',
      'aguardando_revisao',
      'importando',
      'concluido',
      'erro',
      'cancelado'
    )
  ),
  total_itens integer not null default 0 check (total_itens >= 0),
  tags jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, loja_id),
  foreign key (usuario_id, loja_id)
    references public.usuarios(id, loja_id) on delete cascade
);

create index if not exists idx_importacao_arquivos_loja_hash
  on public.importacao_arquivos (loja_id, sha256_hash);

create index if not exists idx_importacao_arquivos_loja_criado
  on public.importacao_arquivos (loja_id, criado_em desc);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'produtos_importacao_arquivo_loja_fkey'
      and conrelid = 'public.produtos'::regclass
  ) then
    alter table public.produtos
      add constraint produtos_importacao_arquivo_loja_fkey
      foreign key (importacao_arquivo_id, loja_id)
      references public.importacao_arquivos(id, loja_id) on delete set null;
  end if;
end
$$;

create index if not exists idx_produtos_pendente_revisao_loja
  on public.produtos (loja_id, pendente_revisao_importacao)
  where pendente_revisao_importacao = true and ativo = true;

create table if not exists public.importacao_jobs (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  usuario_id uuid not null,
  arquivo_id uuid,
  tipo text not null check (tipo in ('nota', 'sistema')),
  fase text not null default 'extracao' check (
    fase in ('extracao', 'revisao', 'persistencia', 'concluida', 'erro', 'cancelada')
  ),
  titulo text not null,
  dispositivo_id text not null default 'web-device',
  onesignal_subscription_id text,
  total_etapas integer not null default 1 check (total_etapas >= 0),
  etapas_concluidas integer not null default 0 check (etapas_concluidas >= 0),
  total_itens integer not null default 0 check (total_itens >= 0),
  itens_processados integer not null default 0 check (itens_processados >= 0),
  itens_sucesso integer not null default 0 check (itens_sucesso >= 0),
  itens_erro integer not null default 0 check (itens_erro >= 0),
  itens_pendentes_revisao integer not null default 0 check (itens_pendentes_revisao >= 0),
  tentativas integer not null default 0 check (tentativas >= 0),
  proxima_tentativa_em timestamptz,
  mapa_colunas jsonb not null default '{}'::jsonb,
  diagnostico jsonb not null default '{}'::jsonb,
  metadados jsonb not null default '{}'::jsonb,
  erro_mensagem text,
  iniciado_em timestamptz,
  concluido_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, loja_id),
  foreign key (usuario_id, loja_id)
    references public.usuarios(id, loja_id) on delete cascade,
  foreign key (arquivo_id, loja_id)
    references public.importacao_arquivos(id, loja_id) on delete set null
);

create index if not exists idx_importacao_jobs_loja_fase
  on public.importacao_jobs (loja_id, fase, atualizado_em desc);

create table if not exists public.importacao_itens (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null,
  loja_id uuid not null references public.lojas(id) on delete cascade,
  ordem integer not null default 0,
  chunk_index integer not null default 0,
  status_persistencia text not null default 'pendente' check (
    status_persistencia in ('pendente', 'processando', 'concluido', 'erro', 'ignorado')
  ),
  modo_acao text not null default 'criar' check (
    modo_acao in ('criar', 'atualizar_estoque', 'ignorar')
  ),
  produto_existente_id uuid,
  fator_conversao numeric(12,4) not null default 1 check (fator_conversao > 0),
  dados_normalizados jsonb not null default '{}'::jsonb,
  dados_extras_backup jsonb not null default '{}'::jsonb,
  pendente_revisao boolean not null default false,
  motivo_revisao text,
  erro_mensagem text,
  produto_criado_id uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  foreign key (job_id, loja_id)
    references public.importacao_jobs(id, loja_id) on delete cascade
);

create index if not exists idx_importacao_itens_job_status
  on public.importacao_itens (job_id, status_persistencia, ordem);

alter table public.importacao_arquivos enable row level security;
alter table public.importacao_jobs enable row level security;
alter table public.importacao_itens enable row level security;

drop policy if exists importacao_arquivos_tenant_all on public.importacao_arquivos;
create policy importacao_arquivos_tenant_all on public.importacao_arquivos
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      public.sou_dono_da_loja()
      or public.tenho_permissao('cadastro_produto')
      or public.tenho_permissao('agente_ia')
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      public.sou_dono_da_loja()
      or public.tenho_permissao('cadastro_produto')
      or public.tenho_permissao('agente_ia')
    )
  );

drop policy if exists importacao_jobs_tenant_all on public.importacao_jobs;
create policy importacao_jobs_tenant_all on public.importacao_jobs
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      public.sou_dono_da_loja()
      or public.tenho_permissao('cadastro_produto')
      or public.tenho_permissao('agente_ia')
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      public.sou_dono_da_loja()
      or public.tenho_permissao('cadastro_produto')
      or public.tenho_permissao('agente_ia')
    )
  );

drop policy if exists importacao_itens_tenant_all on public.importacao_itens;
create policy importacao_itens_tenant_all on public.importacao_itens
  for all to authenticated
  using (
    loja_id = (select public.minha_loja_id())
    and (
      public.sou_dono_da_loja()
      or public.tenho_permissao('cadastro_produto')
      or public.tenho_permissao('agente_ia')
    )
  )
  with check (
    loja_id = (select public.minha_loja_id())
    and (
      public.sou_dono_da_loja()
      or public.tenho_permissao('cadastro_produto')
      or public.tenho_permissao('agente_ia')
    )
  );

do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('importacoes-backup', 'importacoes-backup', false, 52428800, null)
  on conflict (id) do update
    set public = false,
        file_size_limit = 52428800,
        allowed_mime_types = null;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('produtos', 'produtos', true, 52428800, null)
  on conflict (id) do update
    set public = true,
        file_size_limit = 52428800,
        allowed_mime_types = null;

  drop policy if exists importacoes_backup_select on storage.objects;
  create policy importacoes_backup_select on storage.objects
    for select to authenticated
    using (
      bucket_id = 'importacoes-backup'
      and (
        (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
        or (
          (storage.foldername(name))[1] = 'import-backups'
          and (storage.foldername(name))[2] = (select public.minha_loja_id()::text)
        )
      )
    );

  drop policy if exists importacoes_backup_insert on storage.objects;
  create policy importacoes_backup_insert on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'importacoes-backup'
      and (
        (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
        or (
          (storage.foldername(name))[1] = 'import-backups'
          and (storage.foldername(name))[2] = (select public.minha_loja_id()::text)
        )
      )
    );

  drop policy if exists importacoes_backup_update on storage.objects;
  create policy importacoes_backup_update on storage.objects
    for update to authenticated
    using (
      bucket_id = 'importacoes-backup'
      and (
        (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
        or (
          (storage.foldername(name))[1] = 'import-backups'
          and (storage.foldername(name))[2] = (select public.minha_loja_id()::text)
        )
      )
    )
    with check (
      bucket_id = 'importacoes-backup'
      and (
        (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
        or (
          (storage.foldername(name))[1] = 'import-backups'
          and (storage.foldername(name))[2] = (select public.minha_loja_id()::text)
        )
      )
    );

  drop policy if exists importacoes_backup_delete on storage.objects;
  create policy importacoes_backup_delete on storage.objects
    for delete to authenticated
    using (
      bucket_id = 'importacoes-backup'
      and (
        (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
        or (
          (storage.foldername(name))[1] = 'import-backups'
          and (storage.foldername(name))[2] = (select public.minha_loja_id()::text)
        )
      )
    );
exception
  when insufficient_privilege or undefined_table then
    null;
end
$$;

grant select, insert, update, delete on public.importacao_arquivos, public.importacao_jobs, public.importacao_itens to authenticated;

-- ============================================================================
-- 19. ESTOQUE ESCALÁVEL (DRILL-DOWN + BUSCA) E EAN-13 OBRIGATÓRIO NO BACKEND
-- ============================================================================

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
