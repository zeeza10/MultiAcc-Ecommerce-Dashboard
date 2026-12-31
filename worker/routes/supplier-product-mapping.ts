import type {AuthContext} from '../types'; import {json} from '../http';
const envs=new Set(['DEMO','SANDBOX','PRODUCTION']);
export async function handleSupplierProductMappingRoute(path:string,request:Request,url:URL,auth:AuthContext):Promise<Response|null>{
 if(path!=='/purchasing/supplier-products')return null;const db=auth.repositoryContext.supabase;
 if(request.method==='GET'){
  const productId=url.searchParams.get('productId'),supplierId=url.searchParams.get('supplierId'),environment=url.searchParams.get('environment')||'PRODUCTION';
  if(!envs.has(environment))return json({error:'Valid environment is required.'},400);
  let q=db.from('supplier_product_mappings').select('id,supplier_id,product_id,data_environment,supplier_sku,supplier_product_name,last_cost_minor,currency,minimum_order_quantity,lead_time_days,is_preferred,is_active,note').eq('organization_id',auth.organizationId).eq('data_environment',environment);
  if(productId)q=q.eq('product_id',productId);if(supplierId)q=q.eq('supplier_id',supplierId);
  const {data,error}=await q.order('is_preferred',{ascending:false});if(error)throw error;return json({mappings:data||[]});
 }
 if(request.method==='PUT'){
  const b=await request.json() as Record<string,unknown>,supplierId=String(b.supplierId||''),productId=String(b.productId||''),environment=String(b.environment||'PRODUCTION'),moq=Number(b.minimumOrderQuantity??1),lead=Number(b.leadTimeDays??0),cost=b.lastCostMinor==null?null:Number(b.lastCostMinor),currency=String(b.currency||'GBP').toUpperCase();
  if(!supplierId||!productId||!envs.has(environment)||!/^[A-Z]{3}$/.test(currency))return json({error:'Valid supplier, product, environment and currency are required.'},400);
  if(!Number.isSafeInteger(moq)||moq<1||!Number.isSafeInteger(lead)||lead<0||(cost!==null&&(!Number.isSafeInteger(cost)||cost<0)))return json({error:'MOQ, lead time and last cost are invalid.'},400);
  const [supplierResult,productResult]=await Promise.all([
   db.from('suppliers').select('id,data_environment,is_active').eq('id',supplierId).eq('organization_id',auth.organizationId).maybeSingle(),
   db.from('products').select('id,data_environment,status').eq('id',productId).eq('organization_id',auth.organizationId).maybeSingle(),
  ]);
  if(supplierResult.error)throw supplierResult.error;if(productResult.error)throw productResult.error;
  if(!supplierResult.data||!supplierResult.data.is_active)return json({error:'The selected supplier is not active in this workspace.'},404);
  if(!productResult.data||productResult.data.status!=='ACTIVE')return json({error:'The selected product is not active in this workspace.'},404);
  if(supplierResult.data.data_environment!==environment||productResult.data.data_environment!==environment)return json({error:'Supplier and product must belong to the selected data environment.'},409);
  if(b.isPreferred===true){
   const {error:clearError}=await db.from('supplier_product_mappings').update({is_preferred:false,updated_at:new Date().toISOString()})
    .eq('organization_id',auth.organizationId).eq('product_id',productId).eq('data_environment',environment)
    .eq('is_preferred',true).eq('is_active',true).neq('supplier_id',supplierId);
   if(clearError)throw clearError;
  }
  const {data,error}=await db.from('supplier_product_mappings').upsert({organization_id:auth.organizationId,supplier_id:supplierId,product_id:productId,data_environment:environment,supplier_sku:b.supplierSku?String(b.supplierSku).slice(0,120):null,supplier_product_name:b.supplierProductName?String(b.supplierProductName).slice(0,200):null,last_cost_minor:cost,currency,minimum_order_quantity:moq,lead_time_days:lead,is_preferred:b.isPreferred===true,is_active:b.isActive!==false,note:b.note?String(b.note).slice(0,500):null,updated_at:new Date().toISOString()},{onConflict:'organization_id,supplier_id,product_id,data_environment'}).select('id,supplier_id,product_id,data_environment,supplier_sku,supplier_product_name,last_cost_minor,currency,minimum_order_quantity,lead_time_days,is_preferred,is_active,note').single();
  if(error)throw error;return json({mapping:data},200);
 }
 if(request.method==='DELETE'){const id=url.searchParams.get('id');if(!id)return json({error:'Mapping id is required.'},400);const {error}=await db.from('supplier_product_mappings').delete().eq('organization_id',auth.organizationId).eq('id',id);if(error)throw error;return json({success:true});}
 return null;
}