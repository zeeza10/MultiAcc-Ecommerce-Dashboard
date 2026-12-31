CREATE TABLE public.wholesale_product_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  product_id uuid NOT NULL,
  data_environment text NOT NULL DEFAULT 'PRODUCTION' CHECK (data_environment IN ('DEMO','SANDBOX','PRODUCTION')),
  minimum_quantity integer NOT NULL DEFAULT 1 CHECK (minimum_quantity > 0),
  unit_price_minor bigint NOT NULL CHECK (unit_price_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'GBP',
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  note text,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wholesale_price_customer_fk FOREIGN KEY (customer_id,organization_id)
    REFERENCES public.customers(id,organization_id) ON DELETE CASCADE,
  CONSTRAINT wholesale_price_product_fk FOREIGN KEY (product_id,organization_id)
    REFERENCES public.products(id,organization_id) ON DELETE CASCADE,
  CONSTRAINT wholesale_price_window CHECK (valid_until IS NULL OR valid_until > valid_from),
  CONSTRAINT wholesale_price_tier_unique UNIQUE (organization_id,customer_id,product_id,data_environment,minimum_quantity)
);
CREATE INDEX wholesale_product_prices_lookup_idx
  ON public.wholesale_product_prices(organization_id,customer_id,data_environment,product_id,minimum_quantity DESC);
ALTER TABLE public.wholesale_product_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY wholesale_product_prices_select ON public.wholesale_product_prices
  FOR SELECT TO authenticated USING (private.has_org_permission(organization_id,'products.view'));
CREATE POLICY wholesale_product_prices_insert ON public.wholesale_product_prices
  FOR INSERT TO authenticated WITH CHECK (private.has_org_permission(organization_id,'products.manage'));
CREATE POLICY wholesale_product_prices_update ON public.wholesale_product_prices
  FOR UPDATE TO authenticated USING (private.has_org_permission(organization_id,'products.manage'))
  WITH CHECK (private.has_org_permission(organization_id,'products.manage'));
CREATE POLICY wholesale_product_prices_delete ON public.wholesale_product_prices
  FOR DELETE TO authenticated USING (private.has_org_permission(organization_id,'products.manage'));
