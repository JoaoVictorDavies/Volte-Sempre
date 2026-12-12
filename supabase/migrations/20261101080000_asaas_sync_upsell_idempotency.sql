-- Volte!Sempre - Sincronização ativa Asaas, trava de idempotência e isolamento de upsell pendente.
-- Seguro para reexecução (idempotente).

begin;

-- ============================================================================
-- 1. COLUNAS DE UPSELL PENDENTE E LOCK DE IDEMPOTÊNCIA EM public.assinaturas_loja
-- ============================================================================
alter table public.assinaturas_loja
  add column if not exists asaas_pending_subscription_id text,
  add column if not exists asaas_pending_plano_codigo text,
  add column if not exists asaas_pending_metodo_pagamento text,
  add column if not exists asaas_pending_payment_id text,
  add column if not exists processando_ate timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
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
    select 1
    from pg_constraint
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
end
$$;

create index if not exists assinaturas_loja_pending_sub_idx
  on public.assinaturas_loja (asaas_pending_subscription_id)
  where asaas_pending_subscription_id is not null;

create index if not exists assinaturas_loja_customer_idx
  on public.assinaturas_loja (asaas_customer_id)
  where asaas_customer_id is not null;

-- ============================================================================
-- 2. ATUALIZA RPC obter_status_assinatura_loja COM CAMPOS DE ASSINATURA/UPSELL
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

commit;
