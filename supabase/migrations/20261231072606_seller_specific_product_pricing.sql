-- Seller-specific prices are independent of the master product price.
CREATE TABLE public.marketplace_product_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  marketplace_account_id uuid NOT NULL,
  product_id uuid NOT NULL,
  data_environment text NOT NULL DEFAULT 'PRODUCTION' CHECK (data_environment IN ('DEMO','SANDBOX','PRODUCTION')),
  selling_price_minor bigint NOT NULL CHECK (selling_price_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'GBP',
  vat_rate_percent numeric(5,2) CHECK (vat_rate_percent IS NULL OR (vat_rate_percent >= 0 AND vat_rate_percent <= 100)),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  note text,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_product_prices_account_fk FOREIGN KEY (marketplace_account_id,organization_id)
    REFERENCES public.marketplace_accounts(id,organization_id) ON DELETE CASCADE,
  CONSTRAINT marketplace_product_prices_product_fk FOREIGN KEY (product_id,organization_id)
    REFERENCES public.products(id,organization_id) ON DELETE CASCADE,
  CONSTRAINT marketplace_product_prices_window CHECK (valid_until IS NULL OR valid_until > valid_from),
  CONSTRAINT marketplace_product_prices_unique UNIQUE (organization_id,marketplace_account_id,product_id,data_environment)
);
CREATE INDEX marketplace_product_prices_lookup_idx
  ON public.marketplace_product_prices(organization_id,marketplace_account_id,data_environment,is_active,product_id);
ALTER TABLE public.marketplace_product_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY marketplace_product_prices_select ON public.marketplace_product_prices
  FOR SELECT TO authenticated USING (private.has_org_permission(organization_id,'products.view'));
CREATE POLICY marketplace_product_prices_insert ON public.marketplace_product_prices
  FOR INSERT TO authenticated WITH CHECK (private.has_org_permission(organization_id,'products.manage'));
CREATE POLICY marketplace_product_prices_update ON public.marketplace_product_prices
  FOR UPDATE TO authenticated USING (private.has_org_permission(organization_id,'products.manage'))
  WITH CHECK (private.has_org_permission(organization_id,'products.manage'));
CREATE POLICY marketplace_product_prices_delete ON public.marketplace_product_prices
  FOR DELETE TO authenticated USING (private.has_org_permission(organization_id,'products.manage'));
