CREATE TABLE public.product_replenishment_policies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 product_id uuid NOT NULL, data_environment text NOT NULL DEFAULT 'PRODUCTION' CHECK(data_environment IN('DEMO','SANDBOX','PRODUCTION')),
 preferred_supplier_id uuid,
 reorder_point integer NOT NULL DEFAULT 0 CHECK(reorder_point>=0),
 target_stock_level integer NOT NULL DEFAULT 0 CHECK(target_stock_level>=0),
 safety_stock integer NOT NULL DEFAULT 0 CHECK(safety_stock>=0),
 lead_time_days integer NOT NULL DEFAULT 0 CHECK(lead_time_days>=0),
 review_period_days integer NOT NULL DEFAULT 7 CHECK(review_period_days>0),
 auto_purchase_order_enabled boolean NOT NULL DEFAULT false,
 is_active boolean NOT NULL DEFAULT true, note text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(product_id,organization_id) REFERENCES public.products(id,organization_id) ON DELETE CASCADE,
 FOREIGN KEY(preferred_supplier_id,organization_id) REFERENCES public.suppliers(id,organization_id) ON DELETE SET NULL,
 CHECK(target_stock_level>=reorder_point),
 UNIQUE(organization_id,product_id,data_environment)
);
CREATE INDEX product_replenishment_active_idx ON public.product_replenishment_policies(organization_id,data_environment,product_id) WHERE is_active;
ALTER TABLE public.product_replenishment_policies ENABLE ROW LEVEL SECURITY;
CREATE POLICY product_replenishment_select ON public.product_replenishment_policies FOR SELECT TO authenticated USING(private.has_org_permission(organization_id,'inventory.view'));
CREATE POLICY product_replenishment_insert ON public.product_replenishment_policies FOR INSERT TO authenticated WITH CHECK(private.has_org_permission(organization_id,'inventory.manage'));
CREATE POLICY product_replenishment_update ON public.product_replenishment_policies FOR UPDATE TO authenticated USING(private.has_org_permission(organization_id,'inventory.manage')) WITH CHECK(private.has_org_permission(organization_id,'inventory.manage'));
CREATE POLICY product_replenishment_delete ON public.product_replenishment_policies FOR DELETE TO authenticated USING(private.has_org_permission(organization_id,'inventory.manage'));
