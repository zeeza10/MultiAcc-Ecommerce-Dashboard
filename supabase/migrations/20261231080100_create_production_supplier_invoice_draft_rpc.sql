-- Transactional creation of Production supplier invoice drafts with PO/GRN matching.
create or replace function private.create_workspace_production_supplier_invoice(
  p_organization_id uuid,
  p_invoice jsonb,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_supplier_id uuid;
  v_po_id uuid;
  v_po public.purchase_orders%rowtype;
  v_supplier public.suppliers%rowtype;
  v_po_line public.purchase_order_items%rowtype;
  v_receipt_item public.goods_receipt_items%rowtype;
  v_receipt public.goods_receipts%rowtype;
  v_line jsonb;
  v_invoice_id uuid;
  v_invoice_number text;
  v_invoice_date date;
  v_due_date date;
  v_currency char(3);
  v_tax numeric := 0;
  v_subtotal numeric := 0;
  v_total numeric := 0;
  v_qty integer;
  v_unit_price bigint;
  v_line_total numeric;
  v_available_qty integer;
  v_previously_invoiced integer;
  v_line_count integer := 0;
  v_seen_receipt_items uuid[] := '{}'::uuid[];
  v_request_hash text;
  v_existing public.supplier_invoices%rowtype;
  v_match_status text := 'MATCHED';
  v_line_match_status text;
  v_notes text;
  v_lines jsonb;
  v_invoice_json jsonb;
begin
  if v_actor is null or p_organization_id is null
     or not (
       private.has_org_permission(p_organization_id, 'purchasing.manage')
       or private.has_org_permission(p_organization_id, 'finance.manage')
     ) then
    raise exception 'You are not authorized to create supplier invoices in this workspace.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_invoice) is distinct from 'object'
     or jsonb_typeof(p_invoice->'lines') is distinct from 'array'
     or jsonb_array_length(p_invoice->'lines') < 1
     or jsonb_array_length(p_invoice->'lines') > 100 then
    raise exception 'Supplier invoice must contain between 1 and 100 lines.' using errcode = '22023';
  end if;
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 16
     or length(p_idempotency_key) > 128 then
    raise exception 'A valid supplier invoice request ID is required.' using errcode = '22023';
  end if;

  begin
    v_supplier_id := (p_invoice->>'supplierId')::uuid;
    v_po_id := (p_invoice->>'purchaseOrderId')::uuid;
    v_invoice_date := (p_invoice->>'invoiceDate')::date;
    v_due_date := nullif(p_invoice->>'dueDate','')::date;
    v_tax := coalesce((p_invoice->>'taxMinor')::numeric,0);
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Supplier invoice contains an invalid supplier, PO, date, or tax amount.' using errcode = '22023';
  end;
  v_invoice_number := nullif(btrim(coalesce(p_invoice->>'invoiceNumber','')),'');
  v_currency := upper(btrim(coalesce(p_invoice->>'currency','')))::char(3);
  v_notes := nullif(btrim(coalesce(p_invoice->>'notes','')),'');
  if v_supplier_id is null or v_po_id is null or v_invoice_date is null
     or v_invoice_number is null or length(v_invoice_number) > 120
     or length(btrim(coalesce(p_invoice->>'currency',''))) <> 3 then
    raise exception 'Supplier, Production purchase order, invoice number, invoice date and currency are required.' using errcode = '22023';
  end if;
  if v_due_date is not null and v_due_date < v_invoice_date then
    raise exception 'Invoice due date cannot be earlier than invoice date.' using errcode = '22023';
  end if;
  if v_tax < 0 or v_tax <> trunc(v_tax) or v_tax > 9223372036854775807::numeric then
    raise exception 'Invoice tax must be a non-negative minor-unit amount.' using errcode = '22023';
  end if;
  if v_notes is not null and length(v_notes) > 2000 then
    raise exception 'Invoice notes must be at most 2,000 characters.' using errcode = '22023';
  end if;

  v_request_hash := md5(jsonb_build_object('organizationId',p_organization_id,'invoice',p_invoice)::text);
  perform pg_advisory_xact_lock(hashtext(p_organization_id::text),hashtext(btrim(p_idempotency_key)));
  select * into v_existing from public.supplier_invoices
   where organization_id=p_organization_id and idempotency_key=btrim(p_idempotency_key)
   for update;
  if found then
    if v_existing.request_hash is distinct from v_request_hash then
      raise exception 'This supplier invoice request ID was already used with different contents.' using errcode = '22023';
    end if;
    if v_existing.data_environment <> 'PRODUCTION' then
      raise exception 'Supplier invoice request is not associated with Production.' using errcode = '42501';
    end if;
    v_invoice_id := v_existing.id;
  else
    perform pg_advisory_xact_lock(hashtext(p_organization_id::text),hashtext(v_supplier_id::text || ':' || upper(v_invoice_number)));
    select * into v_po from public.purchase_orders
     where id=v_po_id and organization_id=p_organization_id and data_environment='PRODUCTION'
     for update;
    if not found then
      raise exception 'Purchase order was not found in Production.' using errcode = 'P0002';
    end if;
    if v_po.supplier_id <> v_supplier_id then
      raise exception 'Supplier does not match the selected purchase order.' using errcode = '22023';
    end if;
    if v_po.status not in ('APPROVED','SENT','PARTIALLY_RECEIVED','RECEIVED') then
      raise exception 'Supplier invoices can only be recorded against an approved or received purchase order.' using errcode = '55000';
    end if;
    select * into v_supplier from public.suppliers
     where id=v_supplier_id and organization_id=p_organization_id
       and is_active=true and data_environment='PRODUCTION'
     for share;
    if not found then
      raise exception 'Supplier is not active in Production.' using errcode = 'P0002';
    end if;
    if upper(btrim(v_po.currency::text)) <> v_currency::text
       or upper(btrim(v_supplier.currency::text)) <> v_currency::text then
      raise exception 'Invoice currency must match the Production supplier and purchase order currency.' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.supplier_invoices si
      where si.organization_id=p_organization_id
        and si.supplier_id=v_supplier_id
        and upper(si.supplier_invoice_number)=upper(v_invoice_number)
        and si.data_environment='PRODUCTION'
    ) then
      raise exception 'This supplier invoice number already exists for this supplier.' using errcode = '23505';
    end if;

    for v_line in select value from jsonb_array_elements(p_invoice->'lines')
    loop
      v_line_count := v_line_count + 1;
      begin
        v_po_line.id := (v_line->>'purchaseOrderItemId')::uuid;
        v_receipt_item.id := (v_line->>'goodsReceiptItemId')::uuid;
        v_qty := (v_line->>'invoicedQty')::integer;
        v_unit_price := (v_line->>'unitPriceMinor')::bigint;
      exception when invalid_text_representation or numeric_value_out_of_range then
        raise exception 'Invoice line contains an invalid PO line, receipt line, quantity or unit price.' using errcode = '22023';
      end;
      if v_po_line.id is null or v_receipt_item.id is null or v_qty is null or v_qty < 1
         or v_unit_price is null or v_unit_price < 0 then
        raise exception 'Every invoice line requires a PO line, goods receipt line, positive quantity and non-negative unit price.' using errcode = '22023';
      end if;
      if v_receipt_item.id = any(v_seen_receipt_items) then
        raise exception 'A goods receipt line may appear only once per supplier invoice.' using errcode = '22023';
      end if;
      v_seen_receipt_items := array_append(v_seen_receipt_items,v_receipt_item.id);

      select * into v_po_line from public.purchase_order_items
       where id=v_po_line.id and organization_id=p_organization_id
         and purchase_order_id=v_po_id
       for share;
      if not found then
        raise exception 'Invoice PO line does not belong to the selected Production purchase order.' using errcode = '42501';
      end if;
      select * into v_receipt_item from public.goods_receipt_items
       where id=v_receipt_item.id and organization_id=p_organization_id
       for update;
      if not found then
        raise exception 'Goods receipt line was not found in this workspace.' using errcode = 'P0002';
      end if;
      select * into v_receipt from public.goods_receipts
       where id=v_receipt_item.goods_receipt_id and organization_id=p_organization_id
         and purchase_order_id=v_po_id and data_environment='PRODUCTION'
       for share;
      if not found or v_receipt_item.data_environment <> 'PRODUCTION'
         or v_receipt_item.product_id <> v_po_line.product_id
         or coalesce(nullif(v_line->>'productId','')::uuid,v_po_line.product_id) <> v_po_line.product_id then
        raise exception 'Goods receipt line, product and PO line must refer to the same Production purchase order.' using errcode = '42501';
      end if;

      v_available_qty := v_receipt_item.received_qty + v_receipt_item.damaged_qty;
      select coalesce(sum(sil.invoiced_qty),0)::integer into v_previously_invoiced
       from public.supplier_invoice_lines sil
       join public.supplier_invoices si on si.id=sil.supplier_invoice_id
       where sil.organization_id=p_organization_id
         and sil.goods_receipt_item_id=v_receipt_item.id
         and si.status <> 'VOID'
         and si.data_environment='PRODUCTION';
      if v_qty + v_previously_invoiced > v_available_qty then
        raise exception 'Invoice quantity exceeds the un-invoiced received quantity for SKU %.',v_po_line.sku using errcode = '22023';
      end if;
      v_line_total := v_qty::numeric * v_unit_price::numeric;
      if v_line_total > 9223372036854775807::numeric then
        raise exception 'Supplier invoice line amount exceeds supported range.' using errcode = '22003';
      end if;
      v_subtotal := v_subtotal + v_line_total;
      if v_subtotal > 9223372036854775807::numeric then
        raise exception 'Supplier invoice subtotal exceeds supported range.' using errcode = '22003';
      end if;
      v_line_match_status := case when v_unit_price = v_po_line.unit_cost_minor then 'MATCHED' else 'VARIANCE' end;
      if v_line_match_status='VARIANCE' then v_match_status := 'VARIANCE'; end if;

      -- Persist line records after the invoice header is inserted below.
    end loop;

    v_total := v_subtotal + v_tax;
    if v_total > 9223372036854775807::numeric then
      raise exception 'Supplier invoice total exceeds supported range.' using errcode = '22003';
    end if;
    insert into public.supplier_invoices(
      organization_id,supplier_id,purchase_order_id,supplier_invoice_number,
      invoice_date,due_date,currency,subtotal_minor,tax_minor,total_minor,
      status,match_status,notes,idempotency_key,request_hash,created_by,data_environment
    ) values (
      p_organization_id,v_supplier_id,v_po_id,v_invoice_number,v_invoice_date,v_due_date,
      v_currency,v_subtotal::bigint,v_tax::bigint,v_total::bigint,
      'DRAFT',v_match_status,v_notes,btrim(p_idempotency_key),v_request_hash,v_actor,'PRODUCTION'
    ) returning id into v_invoice_id;

    for v_line in select value from jsonb_array_elements(p_invoice->'lines')
    loop
      select * into v_po_line from public.purchase_order_items
       where id=(v_line->>'purchaseOrderItemId')::uuid and organization_id=p_organization_id;
      select * into v_receipt_item from public.goods_receipt_items
       where id=(v_line->>'goodsReceiptItemId')::uuid and organization_id=p_organization_id;
      v_qty := (v_line->>'invoicedQty')::integer;
      v_unit_price := (v_line->>'unitPriceMinor')::bigint;
      v_line_total := v_qty::numeric * v_unit_price::numeric;
      v_line_match_status := case when v_unit_price=v_po_line.unit_cost_minor then 'MATCHED' else 'VARIANCE' end;
      insert into public.supplier_invoice_lines(
        organization_id,supplier_invoice_id,purchase_order_item_id,goods_receipt_item_id,
        product_id,sku,description,invoiced_qty,unit_price_minor,line_total_minor,
        matched_qty,variance_minor,match_status,data_environment
      ) values (
        p_organization_id,v_invoice_id,v_po_line.id,v_receipt_item.id,
        v_po_line.product_id,v_po_line.sku,nullif(btrim(coalesce(v_line->>'description','')),''),
        v_qty,v_unit_price,v_line_total::bigint,v_qty,
        (v_unit_price-v_po_line.unit_cost_minor)::bigint * v_qty,
        v_line_match_status,'PRODUCTION'
      );
    end loop;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',sil.id,'purchaseOrderItemId',sil.purchase_order_item_id,
    'goodsReceiptItemId',sil.goods_receipt_item_id,'productId',sil.product_id,
    'sku',sil.sku,'description',sil.description,'invoicedQty',sil.invoiced_qty,
    'unitPriceMinor',sil.unit_price_minor,'lineTotalMinor',sil.line_total_minor,
    'matchedQty',sil.matched_qty,'varianceMinor',sil.variance_minor,
    'matchStatus',sil.match_status
  ) order by sil.created_at,sil.id),'[]'::jsonb)
  into v_lines
  from public.supplier_invoice_lines sil
  where sil.organization_id=p_organization_id and sil.supplier_invoice_id=v_invoice_id;

  select jsonb_build_object(
    'id',si.id,'supplierId',si.supplier_id,'purchaseOrderId',si.purchase_order_id,
    'invoiceNumber',si.supplier_invoice_number,'invoiceDate',si.invoice_date,
    'dueDate',si.due_date,'currency',btrim(si.currency::text),
    'subtotalMinor',si.subtotal_minor,'taxMinor',si.tax_minor,'totalMinor',si.total_minor,
    'status',si.status,'matchStatus',si.match_status,'notes',si.notes,
    'createdAt',si.created_at,'postedAt',si.posted_at,'lines',v_lines
  ) into v_invoice_json
  from public.supplier_invoices si
  where si.id=v_invoice_id and si.organization_id=p_organization_id;
  return jsonb_build_object('success',true,'supplierInvoice',v_invoice_json,'duplicate',(v_existing.id is not null));
end;
$function$;

create or replace function public.create_workspace_production_supplier_invoice(
  p_organization_id uuid,
  p_invoice jsonb,
  p_idempotency_key text
)
returns jsonb
language sql
security definer
set search_path = ''
as $function$
  select private.create_workspace_production_supplier_invoice(
    p_organization_id,p_invoice,p_idempotency_key
  );
$function$;

revoke all on function private.create_workspace_production_supplier_invoice(uuid,jsonb,text) from public, anon, authenticated;
revoke all on function public.create_workspace_production_supplier_invoice(uuid,jsonb,text) from public, anon;
grant execute on function public.create_workspace_production_supplier_invoice(uuid,jsonb,text) to authenticated;
