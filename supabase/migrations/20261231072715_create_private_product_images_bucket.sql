INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('product-images','product-images',false,26214400,ARRAY['image/jpeg','image/png','image/webp','image/gif'])
ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS product_images_select ON storage.objects;
CREATE POLICY product_images_select ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id='product-images'
  AND private.has_org_permission((storage.foldername(name))[1]::uuid,'products.view')
);

DROP POLICY IF EXISTS product_images_insert ON storage.objects;
CREATE POLICY product_images_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id='product-images'
  AND private.has_org_permission((storage.foldername(name))[1]::uuid,'products.manage')
);

DROP POLICY IF EXISTS product_images_update ON storage.objects;
CREATE POLICY product_images_update ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id='product-images'
  AND private.has_org_permission((storage.foldername(name))[1]::uuid,'products.manage')
)
WITH CHECK (
  bucket_id='product-images'
  AND private.has_org_permission((storage.foldername(name))[1]::uuid,'products.manage')
);

DROP POLICY IF EXISTS product_images_delete ON storage.objects;
CREATE POLICY product_images_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id='product-images'
  AND private.has_org_permission((storage.foldername(name))[1]::uuid,'products.manage')
);
