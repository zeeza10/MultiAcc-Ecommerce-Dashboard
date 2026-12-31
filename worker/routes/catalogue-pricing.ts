import type { AuthContext } from '../types';
import { json } from '../http';

export async function handleCataloguePricingRoute(path: string, request: Request, url: URL, auth: AuthContext): Promise<Response | null> {
  if (path !== '/catalogue/seller-prices') return null;
  const db = auth.repositoryContext.supabase;
  if (request.method === 'GET') {
    const accountId = url.searchParams.get('accountId');
    const productId = url.searchParams.get('productId');
    const environment = 'PRODUCTION' as const;
    if (!accountId || !productId || false) return json({ error: 'accountId, productId and a valid environment are required.' }, 400);
    const { data: account, error: accountError } = await db.from('marketplace_accounts').select('id,environment,is_demo').eq('id', accountId).eq('organization_id', auth.organizationId).maybeSingle();
    if (accountError) throw accountError;
    if (!account || account.is_demo || account.environment !== 'PRODUCTION') return json({ error: 'Seller account must be a Production account.' }, 409);
    const { data, error } = await db.from('marketplace_product_prices')
      .select('id,marketplace_account_id,product_id,data_environment,selling_price_minor,currency,vat_rate_percent,valid_from,valid_until,is_active,note')
      .eq('organization_id', auth.organizationId).eq('marketplace_account_id', accountId)
      .eq('product_id', productId).eq('data_environment', environment).maybeSingle();
    if (error) throw error;
    return json({ price: data || null });
  }
  if (request.method === 'PUT') {
    const body = await request.json() as Record<string, unknown>;
    const accountId = String(body.accountId || '');
    const productId = String(body.productId || '');
    const environment = 'PRODUCTION' as const;
    const price = Number(body.sellingPriceMinor);
    const currency = String(body.currency || 'GBP').toUpperCase();
    const vat = body.vatRatePercent == null ? null : Number(body.vatRatePercent);
    if (!accountId || !productId || false) return json({ error: 'A valid accountId, productId and environment are required.' }, 400);
    const { data: account, error: accountError } = await db.from('marketplace_accounts').select('id,environment,is_demo').eq('id', accountId).eq('organization_id', auth.organizationId).maybeSingle();
    if (accountError) throw accountError;
    if (!account || account.is_demo || account.environment !== 'PRODUCTION') return json({ error: 'Seller account must be a Production account.' }, 409);
    if (!Number.isSafeInteger(price) || price < 0) return json({ error: 'sellingPriceMinor must be a non-negative integer.' }, 400);
    if (!/^[A-Z]{3}$/.test(currency)) return json({ error: 'currency must be a three-letter ISO currency code.' }, 400);
    if (vat !== null && (!Number.isFinite(vat) || vat < 0 || vat > 100)) return json({ error: 'vatRatePercent must be between 0 and 100.' }, 400);
    const { data, error } = await db.from('marketplace_product_prices').upsert({
      organization_id: auth.organizationId, marketplace_account_id: accountId, product_id: productId,
      data_environment: environment, selling_price_minor: price, currency, vat_rate_percent: vat,
      valid_from: body.validFrom ? String(body.validFrom) : new Date().toISOString(),
      valid_until: body.validUntil ? String(body.validUntil) : null,
      is_active: body.isActive !== false, note: body.note ? String(body.note).slice(0,500) : null,
      created_by: auth.user.id, updated_at: new Date().toISOString(),
    }, { onConflict: 'organization_id,marketplace_account_id,product_id,data_environment' })
      .select('id,marketplace_account_id,product_id,data_environment,selling_price_minor,currency,vat_rate_percent,valid_from,valid_until,is_active,note').single();
    if (error) throw error;
    return json({ price: data }, 200);
  }
  if (request.method === 'DELETE') {
    const id = url.searchParams.get('id');
    if (!id) return json({ error: 'A price record id is required.' }, 400);
    const { error } = await db.from('marketplace_product_prices').delete().eq('organization_id', auth.organizationId).eq('id', id);
    if (error) throw error;
    return json({ success: true });
  }
  return null;
}
