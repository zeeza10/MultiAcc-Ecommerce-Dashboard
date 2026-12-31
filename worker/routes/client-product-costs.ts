import type { AuthContext } from '../types';
import { json } from '../http';
const fields=['purchaseCostMinor','prepCostMinor','packagingCostMinor','inboundFreightCostMinor','storageCostMinor','fulfilmentCostMinor'] as const;
const columns=['purchase_cost_minor','prep_cost_minor','packaging_cost_minor','inbound_freight_cost_minor','storage_cost_minor','fulfilment_cost_minor'];
export async function handleClientProductCostRoute(path:string,request:Request,url:URL,auth:AuthContext):Promise<Response|null>{
 if(path!=='/fulfilment/client-product-costs')return null;
 const db=auth.repositoryContext.supabase;
 const environment='PRODUCTION' as const;
 if(request.method==='GET'){
  const clientId=auth.user.role==='CLIENT_USER'?auth.repositoryContext.client3plId:url.searchParams.get('clientId');
  const productId=url.searchParams.get('productId');
  if(!clientId)return json({error:'A valid clientId and environment are required.'},400);
  let q=db.from('client_product_cost_profiles').select('id,client_3pl_id,product_id,data_environment,purchase_cost_minor,prep_cost_minor,packaging_cost_minor,inbound_freight_cost_minor,storage_cost_minor,fulfilment_cost_minor,currency,effective_from,effective_until,is_active,note').eq('organization_id',auth.organizationId).eq('client_3pl_id',clientId).eq('data_environment',environment);
  if(productId)q=q.eq('product_id',productId);
  const {data,error}=await q.order('effective_from',{ascending:false});if(error)throw error;return json({profiles:data||[]});
 }
 if(request.method==='PUT'){
  if(auth.user.role==='CLIENT_USER')return json({error:'Client users cannot change their costing profiles.'},403);
  const b=await request.json() as Record<string,unknown>,clientId=String(b.clientId||''),productId=String(b.productId||''),environment='PRODUCTION',currency=String(b.currency||'GBP').toUpperCase();
  if(!clientId||!productId||!/^[A-Z]{3}$/.test(currency))return json({error:'Valid client, product, environment and currency are required.'},400);
  const {data:product,error:productError}=await db.from('products').select('id').eq('id',productId).eq('organization_id',auth.organizationId).eq('data_environment','PRODUCTION').eq('status','ACTIVE').maybeSingle();
  if(productError)throw productError;if(!product)return json({error:'The selected product must be active in Production.'},404);
  const values=fields.map(k=>Number(b[k]??0));if(values.some(v=>!Number.isSafeInteger(v)||v<0))return json({error:'All cost components must be non-negative integer minor units.'},400);
  const row:any={organization_id:auth.organizationId,client_3pl_id:clientId,product_id:productId,data_environment:environment,currency,effective_from:b.effectiveFrom?String(b.effectiveFrom):new Date().toISOString().slice(0,10),effective_until:b.effectiveUntil?String(b.effectiveUntil):null,is_active:b.isActive!==false,note:b.note?String(b.note).slice(0,500):null,created_by:auth.user.id,updated_at:new Date().toISOString()};
  columns.forEach((c,i)=>row[c]=values[i]);
  const {data,error}=await db.from('client_product_cost_profiles').upsert(row,{onConflict:'organization_id,client_3pl_id,product_id,data_environment,effective_from'}).select('id,client_3pl_id,product_id,data_environment,purchase_cost_minor,prep_cost_minor,packaging_cost_minor,inbound_freight_cost_minor,storage_cost_minor,fulfilment_cost_minor,currency,effective_from,effective_until,is_active,note').single();
  if(error)throw error;return json({profile:data},200);
 }
 if(request.method==='DELETE'){
  if(auth.user.role==='CLIENT_USER')return json({error:'Client users cannot delete costing profiles.'},403);
  const id=url.searchParams.get('id');if(!id)return json({error:'Profile id is required.'},400);
  const {error}=await db.from('client_product_cost_profiles').delete().eq('organization_id',auth.organizationId).eq('id',id);if(error)throw error;return json({success:true});
 }
 return null;
}