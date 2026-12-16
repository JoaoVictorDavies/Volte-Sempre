-- ============================================================================
-- Resgate Crítico: Storage Buckets, Políticas RLS (Mobile/Desktop Uploads)
-- e Memória Cumulativa de Conversas do Bento (100% Idempotente)
-- ============================================================================

begin;

-- 1. Garantir coluna metadados em bento_conversas para memória cumulativa
alter table public.bento_conversas
  add column if not exists metadados jsonb not null default '{}'::jsonb;

-- 2. Buckets de Storage: liberar MIME types necessários (mobile frequentemente
-- envia application/octet-stream, text/xml, application/sql, image/heic, etc.)
-- mantendo limite seguro de 50 MB por arquivo.
do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('produtos', 'produtos', true, 52428800, null)
  on conflict (id) do update
    set public = true,
        file_size_limit = 52428800,
        allowed_mime_types = null;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('importacoes-backup', 'importacoes-backup', false, 52428800, null)
  on conflict (id) do update
    set public = false,
        file_size_limit = 52428800,
        allowed_mime_types = null;

  -- Políticas do bucket público 'produtos' (imagens de produtos, áudio e mídia temporária do Bento)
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

  -- Políticas multitenant do bucket privado 'importacoes-backup'
  -- Caminho esperado: <loja_id>/<sha>_<id>_<nome> ou import-backups/<loja_id>/...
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

-- 3. Garantir políticas RLS e grants completos para filas de importação e Bento
do $$
begin
  if to_regclass('public.importacao_arquivos') is not null then
    alter table public.importacao_arquivos enable row level security;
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
    grant select, insert, update, delete on public.importacao_arquivos to authenticated;
  end if;

  if to_regclass('public.importacao_jobs') is not null then
    alter table public.importacao_jobs enable row level security;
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
    grant select, insert, update, delete on public.importacao_jobs to authenticated;
  end if;

  if to_regclass('public.importacao_itens') is not null then
    alter table public.importacao_itens enable row level security;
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
    grant select, insert, update, delete on public.importacao_itens to authenticated;
  end if;
end
$$;

commit;
