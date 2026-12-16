-- Evaluate organization permissions once per statement instead of once per row.
-- The returned organization IDs preserve the exact membership, role permission,
-- explicit GRANT/DENY override, and SUPER_ADMIN semantics of has_org_permission().
-- Only SELECT policies on the dashboard's high-traffic tables are changed.
-- Existing restrictive client tenant isolation policies remain in force.

create or replace function private.current_user_organizations_with_permission(perm text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select m.organization_id
  from public.organization_members as m
  join public.roles as r
    on r.id = m.role_id
  where m.user_id = (select auth.uid())
    and m.is_active
    and (
      r.code = 'SUPER_ADMIN'
      or (
        not exists (
          select 1
          from public.organization_member_permission_overrides as denied
          join public.permissions as denied_permission
            on denied_permission.id = denied.permission_id
          where denied.organization_id = m.organization_id
            and denied.user_id = m.user_id
            and denied.effect = 'DENY'
            and denied_permission.code = perm
        )
        and (
          exists (
            select 1
            from public.role_permissions as rp
            join public.permissions as role_permission
              on role_permission.id = rp.permission_id
            where rp.role_id = m.role_id
              and role_permission.code = perm
          )
          or exists (
            select 1
            from public.organization_member_permission_overrides as granted
            join public.permissions as granted_permission
              on granted_permission.id = granted.permission_id
            where granted.organization_id = m.organization_id
              and granted.user_id = m.user_id
              and granted.effect = 'GRANT'
              and granted_permission.code = perm
          )
        )
      )
    );
$function$;

revoke all on function private.current_user_organizations_with_permission(text) from public;
grant execute on function private.current_user_organizations_with_permission(text) to authenticated;

comment on function private.current_user_organizations_with_permission(text) is
  'Returns organizations where auth.uid() has the requested permission; intended for statement-level RLS initplans.';

drop policy if exists orders_permission_select on public.orders;
create policy orders_permission_select
on public.orders
for select
to authenticated
using (
  organization_id in (
    select private.current_user_organizations_with_permission('orders.view')
  )
);

drop policy if exists marketplace_exceptions_permission_select on public.marketplace_exceptions;
create policy marketplace_exceptions_permission_select
on public.marketplace_exceptions
for select
to authenticated
using (
  organization_id in (
    select private.current_user_organizations_with_permission('marketplace.view')
  )
);

drop policy if exists marketplace_accounts_permission_select on public.marketplace_accounts;
create policy marketplace_accounts_permission_select
on public.marketplace_accounts
for select
to authenticated
using (
  organization_id in (
    select private.current_user_organizations_with_permission('marketplace.view')
  )
);
