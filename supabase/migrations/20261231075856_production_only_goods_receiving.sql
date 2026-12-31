create or replace function private.receive_workspace_production_purchase_order(
  p_organization_id uuid,
  p_purchase_order_id uuid,
  p_items jsonb,
  p_discrepancy_note text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_environment text;
begin
  select po.data_environment::text
    into v_environment
  from public.purchase_orders po
  where po.id = p_purchase_order_id
    and po.organization_id = p_organization_id
  for update;

  if not found then
    raise exception 'Purchase Order was not found in this workspace.' using errcode = 'P0002';
  end if;

  if v_environment <> 'PRODUCTION' then
    raise exception 'Goods receiving is restricted to Production purchase orders.' using errcode = '42501';
  end if;

  return private.receive_workspace_purchase_order(
    p_organization_id,
    p_purchase_order_id,
    p_items,
    p_discrepancy_note,
    p_idempotency_key
  );
end;
$function$;

create or replace function public.receive_workspace_production_purchase_order(
  p_organization_id uuid,
  p_purchase_order_id uuid,
  p_items jsonb,
  p_discrepancy_note text,
  p_idempotency_key text
)
returns jsonb
language sql
security definer
set search_path = ''
as $function$
  select private.receive_workspace_production_purchase_order(
    p_organization_id,
    p_purchase_order_id,
    p_items,
    p_discrepancy_note,
    p_idempotency_key
  );
$function$;

revoke all on function private.receive_workspace_production_purchase_order(uuid, uuid, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.receive_workspace_production_purchase_order(uuid, uuid, jsonb, text, text) from public, anon;
grant execute on function public.receive_workspace_production_purchase_order(uuid, uuid, jsonb, text, text) to authenticated;