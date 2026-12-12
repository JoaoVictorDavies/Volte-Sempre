-- ============================================================================
-- Onboarding sob medida por nicho: salva o segmento da loja e cria loja,
-- assinatura inicial, setores e marcas padrão de forma atômica e idempotente.
-- ============================================================================

alter table public.lojas
  add column if not exists nicho text;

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

revoke all on function public.criar_loja_sob_medida(text, text, jsonb, jsonb) from public, anon;
grant execute on function public.criar_loja_sob_medida(text, text, jsonb, jsonb) to authenticated;
