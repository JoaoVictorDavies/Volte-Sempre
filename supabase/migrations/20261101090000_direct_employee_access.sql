-- Volte!Sempre - Acesso direto de funcionários sem Gmail obrigatório,
-- convites de uso único com nome e permissões modulares, reemissão de acesso
-- pelo proprietário e vinculação opcional posterior de conta Google.
-- Seguro para reexecução (idempotente).

begin;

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

do $$
begin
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

create index if not exists convites_loja_usuario_alvo_idx
  on public.convites_loja (loja_id, usuario_alvo_id)
  where usuario_alvo_id is not null;

-- Sincroniza o e-mail real de public.usuarios caso o funcionário vincule uma conta Google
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

revoke all on function public.sincronizar_meu_email_auth() from public, anon;
grant execute on function public.sincronizar_meu_email_auth() to authenticated;

commit;
