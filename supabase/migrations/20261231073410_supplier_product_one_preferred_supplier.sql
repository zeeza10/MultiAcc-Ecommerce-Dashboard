-- A product can have at most one active preferred supplier per tenant and environment.
-- Production preflight on 2026-12-31 found no duplicate preferred mappings.
CREATE UNIQUE INDEX IF NOT EXISTS supplier_product_one_active_preferred_idx
  ON public.supplier_product_mappings(organization_id, product_id, data_environment)
  WHERE is_preferred = true AND is_active = true;
