import { createClient } from '@supabase/supabase-js';
import { handleDashboardRoute } from './routes/dashboard';
import { handleMarketplaceRoute } from './routes/marketplace';
import { handleSystemRoute } from './routes/system';
import { handleFulfilmentRoute } from './routes/fulfilment';
import { handleSellerShippingRoute } from './routes/seller-shipping';
import { handleRoyalMailVerificationRoute } from './routes/royal-mail-verification';
import { handleFinanceRoute } from './routes/finance';
import { handleOrderPurchasingRoute } from './routes/orders-purchasing';
import { handleSupplierProductMappingRoute } from './routes/supplier-product-mapping';
import { handleReturnRoute } from './routes/returns';
import { handleInventoryRoute } from './routes/inventory';
import { handleClientProductCostRoute } from './routes/client-product-costs';
import { handleReplenishmentRoute } from './routes/replenishment';
import { handleReplenishmentSuggestionsRoute } from './routes/replenishment-suggestions';
import { handleProductImageAssetsRoute } from './routes/product-image-assets';
import { handleWholesalePricingRoute } from './routes/wholesale-pricing';
import { handleCataloguePricingRoute } from './routes/catalogue-pricing';
import { handleDropshippingRoute } from './routes/dropshipping';
import { handleReportRoute } from './routes/reports';
import { json } from './http';
import type { AuthContext, WorkerEnv } from './types';
import { permissionByRoute } from './permissions';
import { handleAccessRoute } from './routes/access';
import { resolveEffectivePermissions } from './permission-overrides';
import { enforceRateLimit } from './rate-limits';
import { readVerifiedJwtAssurance } from './platform-admin';
import { handleEbayOAuthCallback } from './routes/marketplace';
import { handleEbayAccountDeletionNotification } from './ebay-account-deletion';

const validRoles = new Set(['SUPER_ADMIN', 'OPS_MANAGER', 'WAREHOUSE_STAFF', 'FINANCE_USER', 'CLIENT_USER', 'VIEWER']);

async function authenticate(request: Request, env: WorkerEnv, createSupabaseClient: typeof createClient = createClient): Promise<AuthContext | Response> {
  const authorization = request.headers.get('Authorization') || '';
  const bearerMatch = authorization.match(/^Bearer\s+([^\s]+)$/i);
  const token = bearerMatch?.[1] || '';
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY;

  if (!token) return json({ error: 'A valid Supabase bearer token is required.' }, 401);
  if (!url || !key) return json({ error: 'Supabase API configuration is missing.' }, 503);

  let client: ReturnType<typeof createClient<any>>;
  try {
    client = createSupabaseClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  } catch {
    return json({ error: 'Authentication service is temporarily unavailable.' }, 503);
  }

  let authResult: Awaited<ReturnType<typeof client.auth.getUser>>;
  try {
    authResult = await client.auth.getUser(token);
  } catch {
    return json({ error: 'Authentication service is temporarily unavailable.' }, 503);
  }
  const { data: authData, error: authError } = authResult;
  if (authError || !authData.user) {
    const status = (authError as { status?: number } | null)?.status;
    return status === 401 || status === 403
      ? json({ error: 'Your session is invalid or expired. Please sign in again.' }, 401)
      : json({ error: 'Authentication service is temporarily unavailable.' }, 503);
  }

  try {
    const { data: profile, error: profileError } = await client
      .from('profiles')
      .select('id,full_name,is_active,two_factor_enabled,created_at')
      .eq('id', authData.user.id)
      .maybeSingle();
  
    if (profileError) return json({ error: 'Your account profile could not be verified. Please retry.' }, 503);
    if (!profile || !profile.is_active) {
      return json({ error: 'Your account is inactive or its profile is unavailable.' }, 403);
    }
  
    const requestedOrganizationId = request.headers.get('X-Organization-Id')?.trim();
    let membershipQuery = client
      .from('organization_members')
      .select('organization_id,role_id,client_3pl_id,roles(code)')
      .eq('user_id', authData.user.id)
      .eq('is_active', true);
  
    if (requestedOrganizationId) {
      membershipQuery = membershipQuery.eq('organization_id', requestedOrganizationId).limit(1);
    } else {
      membershipQuery = membershipQuery.order('joined_at', { ascending: true }).limit(2);
    }
  
    const { data: memberships, error: membershipError } = await membershipQuery;
    if (membershipError) return json({ error: 'Workspace membership could not be verified. Please retry.' }, 503);
    if (!memberships?.length) return json({ error: 'You are not an active member of the requested workspace.' }, 403);
    if (!requestedOrganizationId && memberships.length > 1) {
      return json({ error: 'Select an active workspace before making API requests.' }, 409);
    }
  
    const membership = memberships[0] as any;
    const relation = membership.roles;
    const roleCode = Array.isArray(relation) ? relation[0]?.code : relation?.code;
    if (typeof roleCode !== 'string' || (!validRoles.has(roleCode) && !roleCode.startsWith('CUSTOM_'))) return json({ error: 'Your workspace role is not valid.' }, 403);
    if (roleCode === 'CLIENT_USER' && !membership.client_3pl_id) {
      return json({ error: 'Your client account is not linked to this workspace. Contact your workspace administrator.' }, 403);
    }
  
    const { data: permissionRows, error: permissionError } = await client
      .from('role_permissions')
      .select('permissions(code)')
      .eq('role_id', membership.role_id);
    if (permissionError) return json({ error: 'Workspace permissions could not be verified. Please retry.' }, 503);
  
    const rolePermissionCodes = (permissionRows || []).map((row: any) => {
      const permission = row.permissions;
      return Array.isArray(permission) ? permission[0]?.code : permission?.code;
    }).filter((code: unknown): code is string => typeof code === 'string');
  
    const { data: overrideRows, error: overrideError } = await client
      .from('organization_member_permission_overrides')
      .select('effect,permissions(code)')
      .eq('organization_id', membership.organization_id)
      .eq('user_id', authData.user.id);
    if (overrideError) return json({ error: 'Individual workspace permissions could not be verified. Please retry.' }, 503);
  
    const granted = (overrideRows || []).filter((row: any) => row.effect === 'GRANT').map((row: any) => {
      const relation = row.permissions;
      return Array.isArray(relation) ? relation[0]?.code : relation?.code;
    }).filter((code: unknown): code is string => typeof code === 'string');
    const denied = new Set<string>((overrideRows || []).filter((row: any) => row.effect === 'DENY').map((row: any) => {
      const relation = row.permissions;
      return Array.isArray(relation) ? relation[0]?.code : relation?.code;
    }).filter((code: unknown): code is string => typeof code === 'string'));
  
    const permissions = resolveEffectivePermissions(
      roleCode,
      rolePermissionCodes,
      [
        ...granted.map(code => ({ effect: 'GRANT' as const, code })),
        ...[...denied].map(code => ({ effect: 'DENY' as const, code })),
      ],
    );
  
    return {
      user: {
        id: authData.user.id,
        email: authData.user.email || '',
        name: profile.full_name || authData.user.email || 'User',
        role: roleCode,
        clientId: membership.client_3pl_id || undefined,
      },
      organizationId: membership.organization_id,
      assuranceLevel: readVerifiedJwtAssurance(token),
      permissions,
      repositoryContext: {
        supabase: client,
        organizationId: membership.organization_id,
        userId: authData.user.id,
        client3plId: membership.client_3pl_id || undefined,
        permissions,
      },
    };
  } catch {
    return json({ error: 'Workspace authorization could not be verified. Please retry.' }, 503);
  }

}



export async function handleApiRequest(request: Request, env: WorkerEnv, createSupabaseClient: typeof createClient = createClient): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/api/health' || url.pathname === '/api/v1/health') {
    // Keep public health checks deliberately minimal; never disclose runtime or infrastructure details.
    return json({ status: 'ok' });
  }
  if (!url.pathname.startsWith('/api/v1/')) return json({ error: 'API route not found.' }, 404);

  if (url.pathname === '/api/v1/ebay/account-deletion-notification' && env.API_IP_RATE_LIMITER) {
    const connectingIp = request.headers.get('CF-Connecting-IP') || 'unknown';
    const limited = await enforceRateLimit(env.API_IP_RATE_LIMITER, `ebay-deletion-webhook:${connectingIp}`, 'eBay deletion webhook');
    if (limited) return limited;
  }
  const deletionNotificationResponse = await handleEbayAccountDeletionNotification(request, env);
  if (deletionNotificationResponse) return deletionNotificationResponse;

  const path = url.pathname.slice('/api/v1'.length).replace(/\/$/, '') || '/';
  if (path === '/ebay/oauth/callback' && request.method === 'GET') {
    return handleEbayOAuthCallback(request, env);
  }
  // Apply an IP-based edge limit before Supabase token verification to reduce
  // unauthenticated abuse and avoid spending database/auth resources first.
  if (env.API_IP_RATE_LIMITER) {
    const connectingIp = request.headers.get('CF-Connecting-IP') || 'unknown';
    const limited = await enforceRateLimit(env.API_IP_RATE_LIMITER, `ip:${connectingIp}`, 'API request');
    if (limited) return limited;
  }
  const auth = await authenticate(request, env, createSupabaseClient);
  if (auth instanceof Response) return auth;

  const generalLimiter = request.method === 'GET'
    ? env.API_READ_RATE_LIMITER
    : env.API_WRITE_RATE_LIMITER;
  if (generalLimiter) {
    const limited = await enforceRateLimit(generalLimiter, auth.user.id, 'API request');
    if (limited) return limited;
  }
  if (request.method === 'POST' && path === '/access/invitations' && env.INVITATION_RATE_LIMITER) {
    const limited = await enforceRateLimit(env.INVITATION_RATE_LIMITER, auth.user.id, 'Invitation request');
    if (limited) return limited;
  }

  if (request.method === 'GET' && (path === '/auth/me' || path === '/me')) {
    return json({ user: { ...auth.user, isActive: true }, organizationId: auth.organizationId });
  }

  const requiredPermission = permissionByRoute(request.method, path);
  if (requiredPermission === undefined) {
    return json({ error: 'This API module has not yet been migrated to the Cloudflare Worker.' }, 501);
  }
  if (requiredPermission && !auth.permissions.has('*') && !auth.permissions.has(requiredPermission)) {
    return json({ error: 'You do not have permission to perform this action in the selected workspace.' }, 403);
  }

  try {
    const accessResponse = await handleAccessRoute(path, request, auth, env);
    if (accessResponse) return accessResponse;
    const dashboardResponse = await handleDashboardRoute(path, request, url, auth);
    if (dashboardResponse) return dashboardResponse;
    const marketplaceResponse = await handleMarketplaceRoute(path, request, auth, env);
    if (marketplaceResponse) return marketplaceResponse;
    const systemResponse = await handleSystemRoute(path, request, auth, env);
    if (systemResponse) return systemResponse;

    const supplierProductMappingResponse = await handleSupplierProductMappingRoute(path, request, url, auth);
    if (supplierProductMappingResponse) return supplierProductMappingResponse;

    const orderPurchasingResponse = await handleOrderPurchasingRoute(path, request, url, auth);
    if (orderPurchasingResponse) return orderPurchasingResponse;
    const returnResponse = await handleReturnRoute(path, request, url, auth);
    if (returnResponse) return returnResponse;

    const royalMailVerificationResponse = await handleRoyalMailVerificationRoute(path, request, auth, env);
    if (royalMailVerificationResponse) return royalMailVerificationResponse;
    const sellerShippingResponse = await handleSellerShippingRoute(path, request, auth, env);
    if (sellerShippingResponse) return sellerShippingResponse;
    const fulfilmentResponse = await handleFulfilmentRoute(path, request, url, auth);
    if (fulfilmentResponse) return fulfilmentResponse;
    const financeResponse = await handleFinanceRoute(path, request, url, auth);
    if (financeResponse) return financeResponse;

    const cataloguePricingResponse = await handleCataloguePricingRoute(path, request, url, auth);
    if (cataloguePricingResponse) return cataloguePricingResponse;

    const wholesalePricingResponse = await handleWholesalePricingRoute(path, request, url, auth);
    if (wholesalePricingResponse) return wholesalePricingResponse;

    const productImageAssetsResponse = await handleProductImageAssetsRoute(path, request, url, auth);
    if (productImageAssetsResponse) return productImageAssetsResponse;

    const replenishmentSuggestionsResponse = await handleReplenishmentSuggestionsRoute(path, request, url, auth);
    if (replenishmentSuggestionsResponse) return replenishmentSuggestionsResponse;

    const replenishmentResponse = await handleReplenishmentRoute(path, request, url, auth);
    if (replenishmentResponse) return replenishmentResponse;

    const clientProductCostResponse = await handleClientProductCostRoute(path, request, url, auth);
    if (clientProductCostResponse) return clientProductCostResponse;

    const inventoryResponse = await handleInventoryRoute(path, request, url, auth);
    if (inventoryResponse) return inventoryResponse;
    const dropshippingResponse = await handleDropshippingRoute(path, request, url, auth);
    if (dropshippingResponse) return dropshippingResponse;
    const reportResponse = await handleReportRoute(path, request, url, auth);
    if (reportResponse) return reportResponse;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const expected = /required|must |invalid|unsupported|between|too long|not found|inactive|authorized|amount|select|decision|stock|adjustment/i.test(message);
    return json({ error: expected ? message : 'The workspace database request could not be completed.' }, expected ? 400 : 500);
  }

  return json({ error: 'API route not found.' }, 404);
}
