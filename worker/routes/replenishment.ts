import type{AuthContext}from'../types';import{json}from'../http';
const envs=new Set(['DEMO','SANDBOX','PRODUCTION']);
export async function handleReplenishmentRoute(path:string,request:Request,url:URL,auth:AuthContext):Promise<Response|null>{
 if(path!=='/inventory/replenishment-policies')return null;const db=auth.repositoryContext.supabase;
 if(request.method==='GET'){
  const environment=url.searchParams.get('environment')||'PRODUCTION',productId=url.searchParams.get('productId');
  if(!envs.has(environment))return json({error:'Valid environment is required.'},400);
  let q=db.from('product_replenishment_policies').select('id,product_id,data_environment,preferred_supplier_id,reorder_point,target_stock_level,safety_stock,lead_time_days,review_period_days,auto_purchase_order_enabled,is_active,note').eq('organization_id',auth.organizationId).eq('data_environment',environment);
  if(productId)q=q.eq('product_id',productId);
  const {data,error}=await q.order('product_id',{ascending:true});if(error)throw error;return json({policies:data||[]});
 }
 if(request.method==='PUT'){
  const b=await request.json() as Record<string,unknown>,productId=String(b.productId||''),environment=String(b.environment||'PRODUCTION'),reorder=Number(b.reorderPoint??0),target=Number(b.targetStockLevel??0),safety=Number(b.safetyStock??0),lead=Number(b.leadTimeDays??0),review=Number(b.reviewPeriodDays??7);
  if(!productId||!envs.has(environment))return json({error:'Valid productId and environment are required.'},400);
  if([reorder,target,safety,lead,review].some(v=>!Number.isSafeInteger(v)||v<0)||review===0||target<reorder)return json({error:'Stock values must be non-negative integers, review period positive, and target stock at least reorder point.'},400);
  const {data:product,error:productError}=await db.from('products').select('id,data_environment,status').eq('id',productId).eq('organization_id',auth.organizationId).maybeSingle();
  if(productError)throw productError;
  if(!product||product.status!=='ACTIVE')return json({error:'The selected product is not active in this workspace.'},404);
  if(product.data_environment!==environment)return json({error:'Product and replenishment policy must use the same data environment.'},409);
  if(b.preferredSupplierId){
   const {data:supplier,error:supplierError}=await db.from('suppliers').select('id,data_environment,is_active').eq('id',String(b.preferredSupplierId)).eq('organization_id',auth.organizationId).maybeSingle();
   if(supplierError)throw supplierError;
   if(!supplier||!supplier.is_active)return json({error:'The preferred supplier is not active in this workspace.'},404);
   if(supplier.data_environment!==environment)return json({error:'Preferred supplier and product must use the same data environment.'},409);
  }
  const {data,error}=await db.from('product_replenishment_policies').upsert({organization_id:auth.organizationId,product_id:productId,data_environment:environment,preferred_supplier_id:b.preferredSupplierId?String(b.preferredSupplierId):null,reorder_point:reorder,target_stock_level:target,safety_stock:safety,lead_time_days:lead,review_period_days:review,auto_purchase_order_enabled:b.autoPurchaseOrderEnabled===true,is_active:b.isActive!==false,note:b.note?String(b.note).slice(0,500):null,updated_at:new Date().toISOString()},{onConflict:'organization_id,product_id,data_environment'}).select('id,product_id,data_environment,preferred_supplier_id,reorder_point,target_stock_level,safety_stock,lead_time_days,review_period_days,auto_purchase_order_enabled,is_active,note').single();
  if(error)throw error;return json({policy:data},200);
 }
 if(request.method==='DELETE'){const id=url.searchParams.get('id');if(!id)return json({error:'Policy id is required.'},400);const {error}=await db.from('product_replenishment_policies').delete().eq('organization_id',auth.organizationId).eq('id',id);if(error)throw error;return json({success:true});}
 return null;
}