CREATE TABLE public.product_image_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  data_environment text NOT NULL DEFAULT 'PRODUCTION' CHECK (data_environment IN ('DEMO','SANDBOX','PRODUCTION')),
  storage_bucket text NOT NULL DEFAULT 'product-images',
  storage_object_key text NOT NULL,
  original_filename text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','image/gif')),
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  checksum_sha256 text,
  width_px integer CHECK (width_px IS NULL OR width_px > 0),
  height_px integer CHECK (height_px IS NULL OR height_px > 0),
  alt_text text,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  is_primary boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_image_product_fk FOREIGN KEY (product_id,organization_id)
    REFERENCES public.products(id,organization_id) ON DELETE CASCADE,
  CONSTRAINT product_image_object_unique UNIQUE (storage_bucket,storage_object_key)
);
CREATE UNIQUE INDEX product_image_one_primary_idx
  ON public.product_image_assets(organization_id,product_id,data_environment) WHERE is_primary;
CREATE INDEX product_image_gallery_idx
  ON public.product_image_assets(organization_id,product_id,data_environment,display_order);
ALTER TABLE public.product_image_assets ENABLE ROW LEVEL SECURITY;
CREATE POLICY product_image_assets_select ON public.product_image_assets
  FOR SELECT TO authenticated USING (private.has_org_permission(organization_id,'products.view'));
CREATE POLICY product_image_assets_insert ON public.product_image_assets
  FOR INSERT TO authenticated WITH CHECK (private.has_org_permission(organization_id,'products.manage'));
CREATE POLICY product_image_assets_update ON public.product_image_assets
  FOR UPDATE TO authenticated USING (private.has_org_permission(organization_id,'products.manage'))
  WITH CHECK (private.has_org_permission(organization_id,'products.manage'));
CREATE POLICY product_image_assets_delete ON public.product_image_assets
  FOR DELETE TO authenticated USING (private.has_org_permission(organization_id,'products.manage'));
