import type {AuthContext} from '../types';import{json}from'../http';
const mimes=new Set(['image/jpeg','image/png','image/webp','image/gif']);
export async function handleProductImageAssetsRoute(path:string,request:Request,url:URL,auth:AuthContext):Promise<Response|null>{
 if(path!=='/catalogue/product-images')return null;const db=auth.repositoryContext.supabase;
 const environment='PRODUCTION' as const;
 if(request.method==='GET'){
  const productId=url.searchParams.get('productId');
  if(!productId)return json({error:'productId and valid environment are required.'},400);
  const {data,error}=await db.from('product_image_assets').select('id,product_id,data_environment,storage_bucket,storage_object_key,original_filename,mime_type,byte_size,checksum_sha256,width_px,height_px,alt_text,display_order,is_primary,created_at').eq('organization_id',auth.organizationId).eq('product_id',productId).eq('data_environment',environment).order('display_order',{ascending:true});
  if(error)throw error;return json({images:data||[]});
 }
 if(request.method==='POST'){
  const b=await request.json() as Record<string,unknown>,productId=String(b.productId||''),environment='PRODUCTION',key=String(b.storageObjectKey||''),filename=String(b.originalFilename||''),mime=String(b.mimeType||''),size=Number(b.byteSize),order=Number(b.displayOrder??0);
  if(!productId||!key||key.length>500||key.startsWith('/')||key.includes('..')||!filename||filename.length>255||!mimes.has(mime))return json({error:'Valid product, environment, storage key, filename and supported image MIME type are required.'},400);
  const {data:product,error:productError}=await db.from('products').select('id').eq('id',productId).eq('organization_id',auth.organizationId).eq('data_environment','PRODUCTION').maybeSingle();
  if(productError)throw productError;if(!product)return json({error:'The selected product was not found in Production.'},404);
  if(!Number.isSafeInteger(size)||size<1||size>25*1024*1024||!Number.isSafeInteger(order)||order<0)return json({error:'Image size must be 1 byte–25 MB and display order non-negative.'},400);
  const {data,error}=await db.from('product_image_assets').insert({organization_id:auth.organizationId,product_id:productId,data_environment:environment,storage_bucket:'product-images',storage_object_key:key,original_filename:filename,mime_type:mime,byte_size:size,checksum_sha256:b.checksumSha256?String(b.checksumSha256):null,width_px:b.widthPx==null?null:Number(b.widthPx),height_px:b.heightPx==null?null:Number(b.heightPx),alt_text:b.altText?String(b.altText).slice(0,300):null,display_order:order,is_primary:b.isPrimary===true,created_by:auth.user.id}).select('id,product_id,data_environment,storage_bucket,storage_object_key,original_filename,mime_type,byte_size,checksum_sha256,width_px,height_px,alt_text,display_order,is_primary,created_at').single();
  if(error)throw error;return json({image:data},201);
 }
 if(request.method==='DELETE'){const id=url.searchParams.get('id');if(!id)return json({error:'Image asset id is required.'},400);const {error}=await db.from('product_image_assets').delete().eq('organization_id',auth.organizationId).eq('id',id);if(error)throw error;return json({success:true});}
 return null;
}