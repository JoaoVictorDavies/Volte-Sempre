-- ============================================================================
-- Bento IA: Histórico Persistido, Tarefas em Segundo Plano, Mídia Temporária e Cancelamento
-- Idempotente — seguro para executar no SQL Editor do Supabase
-- ============================================================================

begin;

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
