-- ============================================================================
-- Etapa 3: Filas Duplas de Importação, Backup Auxiliar, Tagging SHA-256
-- e Pendências Pós-Importação (100% idempotente e multitenant)
-- ============================================================================

begin;

-- 1. Colunas de rastreabilidade, NCM, backup extra e pendência em public.produtos
alter table public.produtos
  add column if not exists ncm text,
  add column if not exists pendente_revisao_importacao boolean not null default false,
  add column if not exists motivo_revisao_importacao text,
  add column if not exists importacao_arquivo_id uuid,
  add column if not exists dados_extras_importacao jsonb not null default '{}'::jsonb;

-- 2. Registro de arquivos importados com tagging estruturado (SHA-256 + backup)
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

-- 3. Orquestrador de filas (Extração <-> Revisão <-> Persistência em lotes)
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

-- 4. Fila granular por item + Repositório auxiliar de campos excedentes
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

-- 5. RLS estrito por loja e permissão administrativa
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

-- 6. Bucket privado de Backup Auxiliar de Importações
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('importacoes-backup', 'importacoes-backup', false, 52428800)
  on conflict (id) do update
    set public = false,
        file_size_limit = 52428800;

  drop policy if exists importacoes_backup_select on storage.objects;
  create policy importacoes_backup_select on storage.objects
    for select to authenticated
    using (
      bucket_id = 'importacoes-backup'
      and (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
    );

  drop policy if exists importacoes_backup_insert on storage.objects;
  create policy importacoes_backup_insert on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'importacoes-backup'
      and (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
    );

  drop policy if exists importacoes_backup_update on storage.objects;
  create policy importacoes_backup_update on storage.objects
    for update to authenticated
    using (
      bucket_id = 'importacoes-backup'
      and (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
    )
    with check (
      bucket_id = 'importacoes-backup'
      and (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
    );

  drop policy if exists importacoes_backup_delete on storage.objects;
  create policy importacoes_backup_delete on storage.objects
    for delete to authenticated
    using (
      bucket_id = 'importacoes-backup'
      and (storage.foldername(name))[1] = (select public.minha_loja_id()::text)
    );
exception
  when insufficient_privilege or undefined_table then
    null;
end
$$;

grant select, insert, update, delete on public.importacao_arquivos, public.importacao_jobs, public.importacao_itens to authenticated;

commit;
