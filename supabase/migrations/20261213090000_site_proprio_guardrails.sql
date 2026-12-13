-- ============================================================================
-- Volte!Sempre — Guardrails Operacionais do Site Próprio (Margem Balcão & Preço)
-- Idempotente — seguro para executar no SQL Editor do Supabase
-- ============================================================================

begin;

alter table public.site_lojas
  add column if not exists margem_seguranca_estoque integer not null default 0
    check (margem_seguranca_estoque >= 0);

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

revoke all on function public.reservar_estoque_pedido_site(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reservar_estoque_pedido_site(uuid, uuid, jsonb) to service_role;

commit;
