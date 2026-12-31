-- Store the VAT rate applicable to each catalogue product.
-- Existing products retain a neutral 0% rate until reviewed by the workspace.
alter table public.products
  add column if not exists vat_rate_percent numeric(5,2) not null default 0
  check (vat_rate_percent >= 0 and vat_rate_percent <= 100);

comment on column public.products.vat_rate_percent is
  'Product-specific VAT percentage; 0 means VAT-exempt or not yet configured.';
