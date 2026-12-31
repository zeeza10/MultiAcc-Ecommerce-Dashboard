alter table public.products
  add column if not exists primary_image_url text,
  add column if not exists additional_image_urls text[] not null default '{}',
  add column if not exists packaging_defaults jsonb not null default '{}'::jsonb;

comment on column public.products.primary_image_url is 'Canonical primary product image URL.';
comment on column public.products.additional_image_urls is 'Additional canonical product image URLs.';
comment on column public.products.packaging_defaults is 'Default packaging configuration for listing and fulfilment preparation.';
