alter table public.products
  add column if not exists packaging_cost_minor bigint not null default 0 check (packaging_cost_minor >= 0),
  add column if not exists additional_cost_minor bigint not null default 0 check (additional_cost_minor >= 0);

comment on column public.products.cost_price_minor is 'Base supplier purchase cost in minor currency units.';
comment on column public.products.packaging_cost_minor is 'Per-unit packaging cost in minor currency units.';
comment on column public.products.additional_cost_minor is 'Per-unit additional landed cost in minor currency units.';
