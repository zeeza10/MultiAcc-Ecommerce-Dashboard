-- Controlled rejection of Production supplier invoices under review.
-- Rejection is audit-trailed and does not post, pay, or alter invoice lines.
alter table public.supplier_invoices
  add column if not exists rejected_by uuid,
  add column if not exists rejected_at timestamptz,
  add column if not exists rejection_reason text;

alter table public.supplier_invoices
  drop constraint if exists supplier_invoices_status_check;

alter table public.supplier_invoices
  add constraint supplier_invoices_status_check
  check (status in ('DRAFT','UNDER_REVIEW','APPROVED','REJECTED','POSTED','VOID'));

alter table public.supplier_invoices
  drop constraint if exists supplier_invoices_rejection_metadata_valid;

alter table public.supplier_invoices
  add constraint supplier_invoices_rejection_metadata_valid check (
    (status = 'REJECTED'
      and rejected_by is not null
      and rejected_at is not null
      and rejection_reason is not null
      and length(btrim(rejection_reason)) between 1 and 2000)
    or
    (status <> 'REJECTED'
      and rejected_by is null
      and rejected_at is null
      and rejection_reason is null)
  );

create or replace function private.reject_workspace_production_supplier_invoice(
  p_organization_id uuid,
  p_supplier_invoice_id uuid,
  p_rejection_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_invoice public.supplier_invoices%rowtype;
  v_before jsonb;
  v_reason text := nullif(btrim(coalesce(p_rejection_reason,'')),'');
  v_now timestamptz := now();
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_organization_id is null
     or not private.has_org_permission(p_organization_id,'finance.manage') then
    raise exception 'You are not authorized to reject supplier invoices.' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) > 2000 then
    raise exception 'A rejection reason of 1 to 2,000 characters is required.' using errcode = '22023';
  end if;

  select * into v_invoice
  from public.supplier_invoices
  where id=p_supplier_invoice_id
    and organization_id=p_organization_id
    and data_environment='PRODUCTION'
  for update;

  if not found then
    raise exception 'Production supplier invoice was not found in this workspace.' using errcode = 'P0002';
  end if;
  if v_invoice.status='REJECTED' then
    if v_invoice.rejection_reason is distinct from v_reason then
      raise exception 'This supplier invoice has already been rejected with a different reason.' using errcode = '55000';
    end if;
    return jsonb_build_object('success',true,'supplierInvoice',to_jsonb(v_invoice),'duplicate',true);
  end if;
  if v_invoice.status <> 'UNDER_REVIEW' then
    raise exception 'Only supplier invoices under review can be rejected.' using errcode = '55000';
  end if;

  v_before := to_jsonb(v_invoice);
  update public.supplier_invoices
  set status='REJECTED',
      rejected_by=v_actor,
      rejected_at=v_now,
      rejection_reason=v_reason,
      updated_at=v_now
  where id=v_invoice.id and organization_id=p_organization_id
  returning * into v_invoice;

  insert into public.audit_logs(
    organization_id,actor_id,action,entity,entity_id,
    before_snapshot,after_snapshot,notes
  ) values (
    p_organization_id,v_actor,'REJECT','SupplierInvoice',v_invoice.id::text,
    v_before,to_jsonb(v_invoice),'Production supplier invoice rejected: ' || v_reason
  );

  return jsonb_build_object('success',true,'supplierInvoice',to_jsonb(v_invoice),'duplicate',false);
end;
$function$;

create or replace function public.reject_workspace_production_supplier_invoice(
  p_organization_id uuid,
  p_supplier_invoice_id uuid,
  p_rejection_reason text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.reject_workspace_production_supplier_invoice(
    p_organization_id,p_supplier_invoice_id,p_rejection_reason
  );
$function$;

revoke all on function private.reject_workspace_production_supplier_invoice(uuid,uuid,text) from public,anon,authenticated;
grant execute on function private.reject_workspace_production_supplier_invoice(uuid,uuid,text) to authenticated;
revoke all on function public.reject_workspace_production_supplier_invoice(uuid,uuid,text) from public,anon;
grant execute on function public.reject_workspace_production_supplier_invoice(uuid,uuid,text) to authenticated;
