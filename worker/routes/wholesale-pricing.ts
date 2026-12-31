import type { AuthContext } from '../types';
import { json } from '../http';
const envs = new Set(['DEMO','SANDBOX','PRODUCTION']);
export async function handleWholesalePricingRoute(path:string,request:Request,url:URL,auth:AuthContext):Promise<Response|null>{
 if(path!=='/wholesale/product-prices') return null;
 const db=auth.repositoryContext.supabase;
 if(request.method==='GET'){
  const customerId=url.searchParams.get('customerId'),productId=url.searchParams.get('productId'),environment=url.searchParams.get('environment')||'PRODUCTION';
  if(!customerId||!productId||!envs.has(environment)) return json({error:'customerId, productId and valid environment are required.'},400);
  const {data,error}=await db.from('wholesale_product_prices').select('id,customer_id,product_id,data_environment,minimum_quantity,unit_price_minor,currency,valid_from,valid_until,is_active,note').eq('organization_id',auth.organizationId).eq('customer_id',customerId).eq('product_id',productId).eq('data_environment',environment).order('minimum_quantity',{ascending:true});
  if(error) throw error; return json({prices:data||[]});
 }
 if(request.method==='PUT'){
  const b=await request.json() as Record<string,unknown>,customerId=String(b.customerId||''),productId=String(b.productId||''),environment=String(b.environment||'PRODUCTION'),qty=Number(b.minimumQuantity),price=Number(b.unitPriceMinor),currency=String(b.currency||'GBP').toUpperCase();
  if(!customerId||!productId||!envs.has(environment)) return json({error:'Valid customerId, productId and environment are required.'},400);
  if(!Number.isSafeInteger(qty)||qty<1||!Number.isSafeInteger(price)||price<0) return json({error:'Minimum quantity must be positive and unit price non-negative.'},400);
  if(!/^[A-Z]{3}$/.test(currency)) return json({error:'currency must be a three-letter ISO currency code.'},400);
  const {data,error}=await db.from('wholesale_product_prices').upsert({organization_id:auth.organizationId,customer_id:customerId,product_id:productId,data_environment:environment,minimum_quantity:qty,unit_price_minor:price,currency,valid_from:b.validFrom?String(b.validFrom):new Date().toISOString(),valid_until:b.validUntil?String(b.validUntil):null,is_active:b.isActive!==false,note:b.note?String(b.note).slice(0,500):null,created_by:auth.user.id,updated_at:new Date().toISOString()},{onConflict:'organization_id,customer_id,product_id,data_environment,minimum_quantity'}).select('id,customer_id,product_id,data_environment,minimum_quantity,unit_price_minor,currency,valid_from,valid_until,is_active,note').single();
  if(error) throw error; return json({price:data},200);
 }
 if(request.method==='DELETE'){
  const id=url.searchParams.get('id');if(!id)return json({error:'Price record id is required.'},400);
  const {error}=await db.from('wholesale_product_prices').delete().eq('organization_id',auth.organizationId).eq('id',id);if(error)throw error;return json({success:true});
 }
 return null;
}