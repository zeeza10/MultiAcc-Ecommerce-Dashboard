-- Controlled Production supplier invoice review and approval transitions.
create or replace function private.transition_workspace_production_supplier_invoice(p_organization_id uuid,p_supplier_invoice_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_invoice public.supplier_invoices%rowtype;
  v_before jsonb;
  v_now timestamptz := now();
  v_permission text;
begin
  if v_actor is null then raise exception 'Authentication required.' using errcode = '42501'; end if;
  if p_action not in ('SUBMIT_FOR_REVIEW','APPROVE') then raise exception 'Unsupported supplier invoice action.' using errcode = '22023'; end if;
  v_permission := case when p_action = 'APPROVE' then 'finance.manage' else 'purchasing.manage' end;
  if p_organization_id is null or not private.has_org_permission(p_organization_id,v_permission) then
    raise exception 'You are not authorized to perform this supplier invoice action.' using errcode = '42501';
  end if;
  select r.code into v_role from public.organization_members m join public.roles r on r.id=m.role_id
   where m.organization_id=p_organization_id and m.user_id=v_actor and m.is_active=true limit 1;
  if v_role is null or v_role='CLIENT_USER' then raise exception 'Active non-client workspace membership is required.' using errcode = '42501'; end if;
  select * into v_invoice from public.supplier_invoices
   where id=p_supplier_invoice_id and organization_id=p_organization_id and data_environment='PRODUCTION' for update;
  if not found then raise exception 'Production supplier invoice was not found in this workspace.' using errcode = 'P0002'; end if;

  if p_action='SUBMIT_FOR_REVIEW' then
    if v_invoice.status='UNDER_REVIEW' then return jsonb_build_object('success',true,'supplierInvoice',to_jsonb(v_invoice),'duplicate',true); end if;
    if v_invoice.status<>'DRAFT' then raise exception 'Only draft supplier invoices can be submitted for review.' using errcode = '55000'; end if;
    if not exists(select 1 from public.supplier_invoice_lines l where l.organization_id=p_organization_id and l.supplier_invoice_id=v_invoice.id and l.data_environment='PRODUCTION') then
      raise exception 'A supplier invoice must contain at least one Production line before review.' using errcode = '55000';
    end if;
    v_before:=to_jsonb(v_invoice);
    update public.supplier_invoices set status='UNDER_REVIEW',updated_at=v_now where id=v_invoice.id and organization_id=p_organization_id returning * into v_invoice;
    insert into public.audit_logs(organization_id,actor_id,action,entity,entity_id,before_snapshot,after_snapshot,notes)
    values(p_organization_id,v_actor,'SUBMIT_FOR_REVIEW','SupplierInvoice',v_invoice.id::text,v_before,to_jsonb(v_invoice),'Production supplier invoice submitted for review.');
  else
    if v_invoice.status='APPROVED' then return jsonb_build_object('success',true,'supplierInvoice',to_jsonb(v_invoice),'duplicate',true); end if;
    if v_invoice.status<>'UNDER_REVIEW' then raise exception 'Only supplier invoices under review can be approved.' using errcode = '55000'; end if;
    if v_invoice.match_status<>'MATCHED'
       or not exists(select 1 from public.supplier_invoice_lines l where l.organization_id=p_organization_id and l.supplier_invoice_id=v_invoice.id and l.data_environment='PRODUCTION')
       or exists(select 1 from public.supplier_invoice_lines l where l.organization_id=p_organization_id and l.supplier_invoice_id=v_invoice.id and l.data_environment='PRODUCTION' and (l.match_status<>'MATCHED' or l.variance_minor<>0)) then
      raise exception 'Supplier invoice cannot be approved until every line is matched and all price variances are resolved.' using errcode = '55000';
    end if;
    v_before:=to_jsonb(v_invoice);
    update public.supplier_invoices set status='APPROVED',approved_by=v_actor,updated_at=v_now where id=v_invoice.id and organization_id=p_organization_id returning * into v_invoice;
    insert into public.audit_logs(organization_id,actor_id,action,entity,entity_id,before_snapshot,after_snapshot,notes)
    values(p_organization_id,v_actor,'APPROVE','SupplierInvoice',v_invoice.id::text,v_before,to_jsonb(v_invoice),'Production supplier invoice approved after matching checks.');
  end if;
  return jsonb_build_object('success',true,'supplierInvoice',to_jsonb(v_invoice),'duplicate',false);
end;
$function$;

create or replace function public.transition_workspace_production_supplier_invoice(p_organization_id uuid,p_supplier_invoice_id uuid,p_action text)
returns jsonb language sql security invoker set search_path = ''
as $function$
  select private.transition_workspace_production_supplier_invoice(p_organization_id,p_supplier_invoice_id,p_action);
$function$;
revoke all on function private.transition_workspace_production_supplier_invoice(uuid,uuid,text) from public,anon,authenticated;
grant execute on function private.transition_workspace_production_supplier_invoice(uuid,uuid,text) to authenticated;
revoke all on function public.transition_workspace_production_supplier_invoice(uuid,uuid,text) from public,anon;
grant execute on function public.transition_workspace_production_supplier_invoice(uuid,uuid,text) to authenticated;
