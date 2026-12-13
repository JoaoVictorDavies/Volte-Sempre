-- ============================================================================
-- Volte!Sempre — Modo Apresentação Comercial (@usevolte.com.br) + Sandbox IA
-- ============================================================================
-- Migration idempotente para execução segura no SQL Editor do Supabase.
-- ============================================================================

begin;

alter table public.lojas
  add column if not exists is_demo boolean not null default false,
  add column if not exists demo_segmento text;

create index if not exists lojas_is_demo_idx
  on public.lojas (id)
  where is_demo = true;

-- ============================================================================
-- 1. ATUALIZA obter_status_assinatura_loja() COM SUPORTE AO SANDBOX DEMO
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
  v_is_demo boolean := false;
begin
  if v_loja_id is null then
    raise exception 'Perfil ativo da loja não encontrado';
  end if;

  select * into v_loja from public.lojas where id = v_loja_id;
  v_is_demo := coalesce(v_loja.is_demo, false);

  select coalesce(sum(l.quantidade_atual * p.preco_venda), 0)
  into v_valor_estoque
  from public.estoque_lotes as l
  join public.produtos as p
    on p.id = l.produto_id and p.loja_id = l.loja_id
  where l.loja_id = v_loja_id
    and p.ativo = true
    and l.quantidade_atual > 0
    and l.status <> 'inativo';

  select * into v_uso
  from public.ia_uso_mensal
  where loja_id = v_loja_id and competencia = v_competencia;

  -- Ambiente Sandbox Comercial (@usevolte.com.br): acesso sempre liberado e cota dedicada de prospecção
  if v_is_demo then
    return jsonb_build_object(
      'is_demo', true,
      'demo_segmento', v_loja.demo_segmento,
      'acesso_liberado', true,
      'motivo_bloqueio', null,
      'aviso_tipo', 'modo_demonstracao',
      'plano_codigo', 'demo_comercial',
      'status', 'ativa',
      'valor_estoque_ativo', v_valor_estoque,
      'limite_estoque_plano', null,
      'competencia', v_competencia,
      'tokens_consumidos', coalesce(v_uso.tokens_consumidos, 0),
      'tokens_limite', 1500000,
      'requisicoes_mes', coalesce(v_uso.requisicoes_total, 0)
    );
  end if;

  select * into v_assinatura from public.assinaturas_loja where loja_id = v_loja_id;

  if not found then
    insert into public.assinaturas_loja (loja_id, status, janela_inicial_ate)
    values (v_loja_id, 'janela_inicial', v_loja.criado_em + interval '5 hours')
    on conflict (loja_id) do nothing;

    select * into v_assinatura from public.assinaturas_loja where loja_id = v_loja_id;
  end if;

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

  if v_assinatura.plano_codigo = 'escala' then
    v_tokens_limite := null;
    v_limite_estoque := null;
  else
    v_tokens_limite := 300000;
    v_limite_estoque := 200000.00;
  end if;

  return jsonb_build_object(
    'is_demo', false,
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

-- ============================================================================
-- 2. ATUALIZA verificar_e_registrar_uso_ia() COM COTA DEDICADA DE PROSPECÇÃO
-- ============================================================================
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
  v_is_demo boolean := false;
  v_status jsonb;
  v_assinatura public.assinaturas_loja%rowtype;
  v_competencia text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
  v_uso public.ia_uso_mensal%rowtype;
  v_tokens_limite bigint := 300000;
  v_demo_tokens_limite bigint := 1500000;
  v_max_req_min integer := 25;
  v_max_req_hora integer := 250;
  v_req_min integer := 0;
  v_req_hora integer := 0;
  v_now timestamptz := now();
  v_tokens_add bigint := greatest(coalesce(p_tokens, 0), 0);
begin
  if v_loja_id is null then
    raise exception 'Perfil ativo da loja não encontrado';
  end if;

  if not (public.sou_dono_da_loja() or public.tenho_permissao('agente_ia') or public.tenho_permissao('financeiro')) then
    raise exception 'Você não tem permissão para utilizar o Agente Volte AI';
  end if;

  select coalesce(is_demo, false)
  into v_is_demo
  from public.lojas
  where id = v_loja_id;

  if v_is_demo then
    v_tokens_limite := v_demo_tokens_limite;
    v_max_req_min := 40;
    v_max_req_hora := 400;
  else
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
  end if;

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
    if v_req_min >= v_max_req_min or v_req_hora >= v_max_req_hora then
      return jsonb_build_object(
        'permitido', false,
        'motivo', 'rate_limit',
        'mensagem', 'Trava técnica anti-abuso atingida. Aguarde alguns instantes antes de enviar novos comandos.'
      );
    end if;

    if v_is_demo and v_uso.tokens_consumidos >= v_demo_tokens_limite then
      return jsonb_build_object(
        'permitido', false,
        'motivo', 'cota_mensal_esgotada',
        'mensagem', 'A cota mensal de prospecção de IA desta conta demonstrativa foi atingida.'
      );
    end if;

    if (not v_is_demo)
       and coalesce(v_assinatura.plano_codigo, 'essencial') <> 'escala'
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
      'is_demo', v_is_demo,
      'plano_codigo', case when v_is_demo then 'demo_comercial' else v_assinatura.plano_codigo end,
      'tokens_consumidos', v_uso.tokens_consumidos,
      'tokens_limite', case
        when v_is_demo then v_demo_tokens_limite
        when v_assinatura.plano_codigo = 'escala' then null
        else v_tokens_limite
      end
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
    'is_demo', v_is_demo,
    'tokens_consumidos', v_uso.tokens_consumidos,
    'tokens_limite', case
      when v_is_demo then v_demo_tokens_limite
      when v_assinatura.plano_codigo = 'escala' then null
      else v_tokens_limite
    end
  );
end
$$;

revoke all on function public.obter_status_assinatura_loja() from public, anon;
revoke all on function public.verificar_e_registrar_uso_ia(integer, boolean) from public, anon;
grant execute on function public.obter_status_assinatura_loja() to authenticated;
grant execute on function public.verificar_e_registrar_uso_ia(integer, boolean) to authenticated;

commit;
