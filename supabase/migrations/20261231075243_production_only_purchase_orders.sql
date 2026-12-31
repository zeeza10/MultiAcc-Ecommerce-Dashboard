-- Purchasing is currently production-only. Validate every referenced record and
-- explicitly move the PO created by the legacy idempotent routine into PRODUCTION
-- within the same transaction (the legacy table default is SANDBOX).
create or replace function private.create_workspace_production_purchase_order(
  p_organization_id uuid,
  p_order jsonb,
  p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_supplier_id uuid;
  v_product_id uuid;
  v_line jsonb;
  v_existing_environment public.data_environment;
  v_result jsonb;
  v_po_id uuid;
begin
  if auth.uid() is null
     or p_organization_id is null
     or not private.has_org_permission(p_organization_id, 'purchasing.manage') then
    raise exception 'You are not authorized to create production purchase orders.' using errcode = '42501';
  end if;

  if coalesce(jsonb_typeof(p_order), '') <> 'object'
     or coalesce(jsonb_typeof(p_order->'lines'), '') <> 'array'
     or jsonb_array_length(p_order->'lines') < 1 then
    raise exception 'A production purchase order must contain product lines.' using errcode = '22023';
  end if;

  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 16
     or length(p_idempotency_key) > 128 then
    raise exception 'A valid purchase order request ID is required.' using errcode = '22023';
  end if;

  begin
    v_supplier_id := (p_order->>'supplierId')::uuid;
  exception when invalid_text_representation then
    raise exception 'Select a valid production supplier.' using errcode = '22023';
  end;

  if not exists (
    select 1 from public.suppliers s
    where s.id = v_supplier_id
      and s.organization_id = p_organization_id
      and s.data_environment = 'PRODUCTION'::public.data_environment
      and s.is_active = true
  ) then
    raise exception 'The selected supplier must be active in Production.' using errcode = 'P0002';
  end if;

  -- Do not reuse an idempotency key previously consumed by a sandbox/demo PO.
  select po.data_environment into v_existing_environment
  from public.purchase_orders po
  where po.organization_id = p_organization_id
    and po.idempotency_key = btrim(p_idempotency_key)
  limit 1;
  if found and v_existing_environment <> 'PRODUCTION'::public.data_environment then
    raise exception 'This request ID is already associated with a non-production purchase order.' using errcode = '22023';
  end if;

  for v_line in select value from jsonb_array_elements(p_order->'lines')
  loop
    begin
      v_product_id := (v_line->>'productId')::uuid;
    exception when invalid_text_representation then
      raise exception 'Every purchase order line must identify a valid production product.' using errcode = '22023';
    end;
    if not exists (
      select 1 from public.products p
      where p.id = v_product_id
        and p.organization_id = p_organization_id
        and p.data_environment = 'PRODUCTION'::public.data_environment
        and p.status = 'ACTIVE'
    ) then
      raise exception 'Every purchase order product must be active in Production.' using errcode = 'P0002';
    end if;
  end loop;

  v_result := private.create_workspace_purchase_order(
    p_organization_id, p_order, p_idempotency_key
  );
  v_po_id := nullif(v_result->'purchaseOrder'->>'id', '')::uuid;
  if v_po_id is null then
    raise exception 'The purchase order could not be created.' using errcode = 'P0001';
  end if;

  update public.purchase_orders
  set data_environment = 'PRODUCTION'::public.data_environment
  where id = v_po_id
    and organization_id = p_organization_id;

  return v_result;
end;
$function$;

create or replace function public.create_workspace_production_purchase_order(
  p_organization_id uuid,
  p_order jsonb,
  p_idempotency_key text
) returns jsonb
language sql
set search_path = 'public', 'private', 'pg_temp'
as $function$
  select private.create_workspace_production_purchase_order(
    p_organization_id, p_order, p_idempotency_key
  );
$function$;

revoke all on function private.create_workspace_production_purchase_order(uuid, jsonb, text) from public;
grant execute on function private.create_workspace_production_purchase_order(uuid, jsonb, text) to authenticated;
revoke all on function public.create_workspace_production_purchase_order(uuid, jsonb, text) from public;
grant execute on function public.create_workspace_production_purchase_order(uuid, jsonb, text) to authenticated;
