-- The organization_id column is NOT NULL. When a preferred supplier is
-- deleted, clear only preferred_supplier_id and retain the tenant identifier.
ALTER TABLE public.product_replenishment_policies
  DROP CONSTRAINT IF EXISTS product_replenishment_policies_preferred_supplier_id_organization_id_fkey;
ALTER TABLE public.product_replenishment_policies
  ADD CONSTRAINT product_replenishment_policies_preferred_supplier_fk
  FOREIGN KEY (preferred_supplier_id, organization_id)
  REFERENCES public.suppliers(id, organization_id)
  ON DELETE SET NULL (preferred_supplier_id);
