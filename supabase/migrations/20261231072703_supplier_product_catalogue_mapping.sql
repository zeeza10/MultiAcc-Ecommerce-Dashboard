CREATE TABLE public.supplier_product_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL,
  product_id uuid NOT NULL,
  data_environment text NOT NULL DEFAULT 'PRODUCTION' CHECK (data_environment IN ('DEMO','SANDBOX','PRODUCTION')),
  supplier_sku text,
  supplier_product_name text,
  last_cost_minor bigint CHECK (last_cost_minor IS NULL OR last_cost_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'GBP',
  minimum_order_quantity integer NOT NULL DEFAULT 1 CHECK (minimum_order_quantity > 0),
  lead_time_days integer NOT NULL DEFAULT 0 CHECK (lead_time_days >= 0),
  is_preferred boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT supplier_product_supplier_fk FOREIGN KEY (supplier_id,organization_id)
    REFERENCES public.suppliers(id,organization_id) ON DELETE CASCADE,
  CONSTRAINT supplier_product_product_fk FOREIGN KEY (product_id,organization_id)
    REFERENCES public.products(id,organization_id) ON DELETE CASCADE,
  CONSTRAINT supplier_product_unique UNIQUE (organization_id,supplier_id,product_id,data_environment)
);
CREATE INDEX supplier_product_product_lookup_idx
  ON public.supplier_product_mappings(organization_id,product_id,data_environment,is_preferred);
CREATE INDEX supplier_product_supplier_lookup_idx
  ON public.supplier_product_mappings(organization_id,supplier_id,data_environment);
ALTER TABLE public.supplier_product_mappings ENABLE ROW LEVEL SECURITY;
CREATE POLICY supplier_product_mapping_select ON public.supplier_product_mappings
  FOR SELECT TO authenticated USING (private.has_org_permission(organization_id,'purchasing.view'));
CREATE POLICY supplier_product_mapping_insert ON public.supplier_product_mappings
  FOR INSERT TO authenticated WITH CHECK (private.has_org_permission(organization_id,'purchasing.manage'));
CREATE POLICY supplier_product_mapping_update ON public.supplier_product_mappings
  FOR UPDATE TO authenticated USING (private.has_org_permission(organization_id,'purchasing.manage'))
  WITH CHECK (private.has_org_permission(organization_id,'purchasing.manage'));
CREATE POLICY supplier_product_mapping_delete ON public.supplier_product_mappings
  FOR DELETE TO authenticated USING (private.has_org_permission(organization_id,'purchasing.manage'));
