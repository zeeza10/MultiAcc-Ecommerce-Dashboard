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
  v_default_location_environment text;
  v_item jsonb;
  v_location_text text;
  v_location_environment text;
  v_result jsonb;
  v_receipt_id uuid;
begin
  select po.data_environment::text into v_environment
  from public.purchase_orders po
  where po.id = p_purchase_order_id and po.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'Purchase Order was not found in this workspace.' using errcode = 'P0002';
  end if;
  if v_environment <> 'PRODUCTION' then
    raise exception 'Goods receiving is restricted to Production purchase orders.' using errcode = '42501';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) item
    where coalesce(nullif(item->>'receivedQty','')::integer,0)
        + coalesce(nullif(item->>'damagedQty','')::integer,0) > 0
      and nullif(item->>'locationId','') is null
  ) then
    select l.data_environment::text into v_default_location_environment
    from public.warehouse_locations l
    where l.organization_id = p_organization_id and l.is_active = true
    order by l.location_code limit 1;
    if v_default_location_environment is distinct from 'PRODUCTION' then
      raise exception 'The default active warehouse location is not in Production. Select an active Production location for each receipt line.' using errcode = '55000';
    end if;
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_location_text := nullif(v_item->>'locationId','');
    if v_location_text is not null then
      if v_location_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Receipt location ID is invalid.' using errcode = '22023';
      end if;
      select l.data_environment::text into v_location_environment
      from public.warehouse_locations l
      where l.id = v_location_text::uuid
        and l.organization_id = p_organization_id and l.is_active = true;
      if v_location_environment is distinct from 'PRODUCTION' then
        raise exception 'Every receipt location must be active and belong to Production.' using errcode = '42501';
      end if;
    end if;
  end loop;

  v_result := private.receive_workspace_purchase_order(
    p_organization_id, p_purchase_order_id, p_items, p_discrepancy_note, p_idempotency_key
  );
  v_receipt_id := nullif(v_result->'receipt'->>'id','')::uuid;
  if v_receipt_id is not null then
    update public.journal_entries je
      set data_environment = 'PRODUCTION'::public.data_environment
    where je.organization_id = p_organization_id
      and je.source_type = 'GOODS_RECEIPT'
      and je.source_id = v_receipt_id
      and je.data_environment <> 'PRODUCTION'::public.data_environment;
    update public.journal_entry_lines jel
      set data_environment = 'PRODUCTION'::public.data_environment
    where jel.organization_id = p_organization_id
      and jel.journal_entry_id in (
        select je.id from public.journal_entries je
        where je.organization_id = p_organization_id
          and je.source_type = 'GOODS_RECEIPT'
          and je.source_id = v_receipt_id
          and je.data_environment = 'PRODUCTION'::public.data_environment
      )
      and jel.data_environment <> 'PRODUCTION'::public.data_environment;
  end if;
  return v_result;
end;
$function$;