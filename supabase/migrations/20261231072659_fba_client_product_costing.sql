CREATE TABLE public.client_product_cost_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  client_3pl_id uuid NOT NULL,
  product_id uuid NOT NULL,
  data_environment text NOT NULL DEFAULT 'PRODUCTION' CHECK (data_environment IN ('DEMO','SANDBOX','PRODUCTION')),
  purchase_cost_minor bigint NOT NULL DEFAULT 0 CHECK (purchase_cost_minor >= 0),
  prep_cost_minor bigint NOT NULL DEFAULT 0 CHECK (prep_cost_minor >= 0),
  packaging_cost_minor bigint NOT NULL DEFAULT 0 CHECK (packaging_cost_minor >= 0),
  inbound_freight_cost_minor bigint NOT NULL DEFAULT 0 CHECK (inbound_freight_cost_minor >= 0),
  storage_cost_minor bigint NOT NULL DEFAULT 0 CHECK (storage_cost_minor >= 0),
  fulfilment_cost_minor bigint NOT NULL DEFAULT 0 CHECK (fulfilment_cost_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'GBP',
  effective_from date NOT NULL DEFAULT current_date,
  effective_until date,
  is_active boolean NOT NULL DEFAULT true,
  note text,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_product_cost_client_fk FOREIGN KEY (client_3pl_id,organization_id)
    REFERENCES public.clients_3pl(id,organization_id) ON DELETE CASCADE,
  CONSTRAINT client_product_cost_product_fk FOREIGN KEY (product_id,organization_id)
    REFERENCES public.products(id,organization_id) ON DELETE CASCADE,
  CONSTRAINT client_product_cost_window CHECK (effective_until IS NULL OR effective_until >= effective_from),
  CONSTRAINT client_product_cost_unique UNIQUE (organization_id,client_3pl_id,product_id,data_environment,effective_from)
);
CREATE INDEX client_product_cost_lookup_idx
  ON public.client_product_cost_profiles(organization_id,client_3pl_id,data_environment,product_id,is_active);
ALTER TABLE public.client_product_cost_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_product_cost_select ON public.client_product_cost_profiles
  FOR SELECT TO authenticated USING (
    private.has_org_permission(organization_id,'fulfilment.view')
    AND (NOT private.is_client_user(organization_id) OR client_3pl_id=private.current_user_client_id(organization_id))
  );
CREATE POLICY client_product_cost_insert ON public.client_product_cost_profiles
  FOR INSERT TO authenticated WITH CHECK (
    private.has_org_permission(organization_id,'fulfilment.manage')
    AND NOT private.is_client_user(organization_id)
  );
CREATE POLICY client_product_cost_update ON public.client_product_cost_profiles
  FOR UPDATE TO authenticated USING (
    private.has_org_permission(organization_id,'fulfilment.manage') AND NOT private.is_client_user(organization_id)
  ) WITH CHECK (
    private.has_org_permission(organization_id,'fulfilment.manage') AND NOT private.is_client_user(organization_id)
  );
CREATE POLICY client_product_cost_delete ON public.client_product_cost_profiles
  FOR DELETE TO authenticated USING (
    private.has_org_permission(organization_id,'fulfilment.manage') AND NOT private.is_client_user(organization_id)
  );
