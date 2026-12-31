-- Production-only supplier invoice register foundation.
-- Posting and payment RPCs are introduced in subsequent migrations after matching rules.

create table if not exists public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  supplier_id uuid not null references public.suppliers(id),
  purchase_order_id uuid not null references public.purchase_orders(id),
  supplier_invoice_number text not null,
  invoice_date date not null,
  due_date date,
  currency char(3) not null,
  subtotal_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  total_minor bigint not null default 0,
  status text not null default 'DRAFT'
    check (status in ('DRAFT','UNDER_REVIEW','APPROVED','POSTED','VOID')),
  match_status text not null default 'UNMATCHED'
    check (match_status in ('UNMATCHED','PARTIALLY_MATCHED','MATCHED','VARIANCE')),
  notes text,
  idempotency_key text not null,
  request_hash text not null,
  created_by uuid not null,
  approved_by uuid,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  data_environment public.data_environment not null default 'PRODUCTION',
  constraint supplier_invoices_production_only check (data_environment = 'PRODUCTION'),
  constraint supplier_invoices_amounts_nonnegative check (
    subtotal_minor >= 0 and tax_minor >= 0 and total_minor >= 0
    and total_minor = subtotal_minor + tax_minor
  ),
  constraint supplier_invoices_due_date_valid check (due_date is null or due_date >= invoice_date),
  constraint supplier_invoices_number_valid check (
    length(btrim(supplier_invoice_number)) between 1 and 120
  ),
  constraint supplier_invoices_org_supplier_number_key
    unique (organization_id, supplier_id, supplier_invoice_number),
  constraint supplier_invoices_org_idempotency_key
    unique (organization_id, idempotency_key)
);

create index if not exists supplier_invoices_org_status_date_idx
  on public.supplier_invoices (organization_id, status, invoice_date desc);

create index if not exists supplier_invoices_org_po_idx
  on public.supplier_invoices (organization_id, purchase_order_id);

create table if not exists public.supplier_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  supplier_invoice_id uuid not null references public.supplier_invoices(id) on delete restrict,
  purchase_order_item_id uuid not null references public.purchase_order_items(id),
  goods_receipt_item_id uuid references public.goods_receipt_items(id),
  product_id uuid not null references public.products(id),
  sku text not null,
  description text,
  invoiced_qty integer not null,
  unit_price_minor bigint not null,
  line_total_minor bigint not null,
  matched_qty integer not null default 0,
  variance_minor bigint not null default 0,
  match_status text not null default 'UNMATCHED'
    check (match_status in ('UNMATCHED','PARTIALLY_MATCHED','MATCHED','VARIANCE')),
  created_at timestamptz not null default now(),
  data_environment public.data_environment not null default 'PRODUCTION',
  constraint supplier_invoice_lines_production_only check (data_environment = 'PRODUCTION'),
  constraint supplier_invoice_lines_qty_valid check (
    invoiced_qty > 0 and matched_qty >= 0 and matched_qty <= invoiced_qty
  ),
  constraint supplier_invoice_lines_amounts_valid check (
    unit_price_minor >= 0 and line_total_minor >= 0
    and line_total_minor = invoiced_qty::bigint * unit_price_minor
  )
);

create index if not exists supplier_invoice_lines_org_invoice_idx
  on public.supplier_invoice_lines (organization_id, supplier_invoice_id);

create index if not exists supplier_invoice_lines_org_po_item_idx
  on public.supplier_invoice_lines (organization_id, purchase_order_item_id);

create index if not exists supplier_invoice_lines_org_receipt_item_idx
  on public.supplier_invoice_lines (organization_id, goods_receipt_item_id)
  where goods_receipt_item_id is not null;

alter table public.supplier_invoices enable row level security;
alter table public.supplier_invoice_lines enable row level security;

drop policy if exists supplier_invoices_production_read on public.supplier_invoices;
create policy supplier_invoices_production_read on public.supplier_invoices
  for select to authenticated
  using (
    data_environment = 'PRODUCTION'
    and (
      private.has_org_permission(organization_id, 'purchasing.manage')
      or private.has_org_permission(organization_id, 'finance.manage')
    )
  );

drop policy if exists supplier_invoice_lines_production_read on public.supplier_invoice_lines;
create policy supplier_invoice_lines_production_read on public.supplier_invoice_lines
  for select to authenticated
  using (
    data_environment = 'PRODUCTION'
    and (
      private.has_org_permission(organization_id, 'purchasing.manage')
      or private.has_org_permission(organization_id, 'finance.manage')
    )
  );

revoke all on table public.supplier_invoices, public.supplier_invoice_lines from public, anon, authenticated;
grant select on table public.supplier_invoices, public.supplier_invoice_lines to authenticated;

comment on table public.supplier_invoices is
  'Production-only supplier invoice register. Writes must use validated transactional RPCs.';
comment on table public.supplier_invoice_lines is
  'Production-only supplier invoice lines with PO and goods-receipt matching references.';
