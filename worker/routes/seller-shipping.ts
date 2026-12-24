import type { AuthContext, WorkerEnv } from '../types';
import { json } from '../http';
import { createServiceClient, encryptEbayValue } from '../ebay-security';
import { getEbayOrderForTracking } from '../ebay-order-lookup';
import { uploadEbayShippingTracking } from '../ebay-fulfillment-client';
import { getSellerAccessTokenForRoyalMailRead, getSellerAccessTokenForTracking } from './marketplace';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const mask = (value: string) => value.length > 8 ? `${value.slice(0, 3)}••••${value.slice(-3)}` : '••••';

async function accessibleSellerIds(auth: AuthContext, admin: ReturnType<typeof createServiceClient>): Promise<string[]> {
  let query = admin.from('seller_shipping_profiles').select('id')
    .eq('organization_id', auth.organizationId).eq('status', 'ACTIVE');
  if (auth.user.role !== 'SUPER_ADMIN' && auth.user.role !== 'OPS_MANAGER') {
    const { data, error } = await admin.from('seller_shipping_profile_members')
      .select('seller_profile_id').eq('organization_id', auth.organizationId).eq('user_id', auth.user.id);
    if (error) throw new Error('Seller shipping access could not be verified.');
    const ids = (data || []).map(row => row.seller_profile_id);
    if (!ids.length) return [];
    query = query.in('id', ids);
  }
  const { data, error } = await query;
  if (error) throw new Error('Seller shipping access could not be verified.');
  return (data || []).map(row => row.id);
}

async function canManageSeller(auth: AuthContext, admin: ReturnType<typeof createServiceClient>, sellerProfileId: string): Promise<boolean> {
  if (auth.user.role === 'SUPER_ADMIN' || auth.user.role === 'OPS_MANAGER') return true;
  const { data, error } = await admin.from('seller_shipping_profile_members')
    .select('access_level').eq('organization_id', auth.organizationId)
    .eq('seller_profile_id', sellerProfileId).eq('user_id', auth.user.id).maybeSingle();
  if (error) throw new Error('Seller shipping permissions could not be verified.');
  return data?.access_level === 'OPERATOR' || data?.access_level === 'MANAGER';
}

export async function handleSellerShippingRoute(
  path: string, request: Request, auth: AuthContext, env: WorkerEnv,
): Promise<Response | null> {
  if (!path.startsWith('/shipping/')) return null;
  if (auth.user.role === 'CLIENT_USER') return json({ error: 'Client users cannot manage seller shipping integrations.' }, 403);
  if (!env.SUPABASE_SECRET_KEY) return json({ error: 'Server-side shipping access is not configured.' }, 503);

  const admin = createServiceClient(env);
  const org = auth.organizationId;
  const accessibleIds = await accessibleSellerIds(auth, admin);
  const canManageDirectory = auth.user.role === 'SUPER_ADMIN' || auth.user.role === 'OPS_MANAGER';
  const safeIds = accessibleIds.length ? accessibleIds : ['00000000-0000-4000-8000-000000000000'];

  if (path === '/shipping/seller-profiles' && request.method === 'GET') {
    const { data, error } = await admin.from('seller_shipping_profiles')
      .select('id,seller_name,seller_code,status,data_environment,created_at')
      .eq('organization_id', org).eq('data_environment', 'PRODUCTION')
      .in('id', safeIds).order('seller_name');
    if (error) throw new Error('Seller shipping profiles could not be loaded.');
    return json({ profiles: data || [] });
  }

  if (path === '/shipping/seller-profiles' && request.method === 'POST') {
    if (!canManageDirectory) return json({ error: 'Seller directory management permission is required.' }, 403);
    const body = await request.json() as Record<string, unknown>;
    const sellerName = clean(body.sellerName, 120);
    const sellerCode = clean(body.sellerCode, 40).toUpperCase();
    if (sellerName.length < 2 || !/^[A-Z0-9_-]{2,40}$/.test(sellerCode)) {
      return json({ error: 'Enter a seller name and a seller code (2–40 letters, numbers, hyphens or underscores).' }, 400);
    }
    const { data, error } = await admin.from('seller_shipping_profiles').insert({
      organization_id: org, seller_name: sellerName, seller_code: sellerCode,
      data_environment: 'PRODUCTION', created_by: auth.user.id,
    }).select('id,seller_name,seller_code,status,data_environment,created_at').single();
    if (error) return json({ error: /duplicate|unique/i.test(error.message) ? 'This seller code already exists.' : 'Seller profile could not be saved.' }, 400);
    await admin.from('shipping_integration_audit').insert({
      organization_id: org, seller_profile_id: data.id, actor_id: auth.user.id,
      action: 'SELLER_PROFILE_CREATED', metadata: { sellerCode },
    });
    return json({ profile: data }, 201);
  }

  if (path === '/shipping/seller-members' && request.method === 'POST') {
    if (!canManageDirectory) return json({ error: 'Seller membership management permission is required.' }, 403);
    const body = await request.json() as Record<string, unknown>;
    const sellerProfileId = clean(body.sellerProfileId, 64);
    const userId = clean(body.userId, 64);
    const accessLevel = ['VIEWER', 'OPERATOR', 'MANAGER'].includes(String(body.accessLevel)) ? String(body.accessLevel) : 'OPERATOR';
    if (!UUID.test(sellerProfileId) || !UUID.test(userId)) return json({ error: 'A valid seller and workspace user are required.' }, 400);
    const [seller, member] = await Promise.all([
      admin.from('seller_shipping_profiles').select('id').eq('id', sellerProfileId).eq('organization_id', org).maybeSingle(),
      admin.from('organization_members').select('user_id').eq('organization_id', org).eq('user_id', userId).eq('is_active', true).maybeSingle(),
    ]);
    if (seller.error || member.error || !seller.data || !member.data) return json({ error: 'The seller or active workspace member could not be verified.' }, 404);
    const { error } = await admin.from('seller_shipping_profile_members').upsert({
      organization_id: org, seller_profile_id: sellerProfileId, user_id: userId, access_level: accessLevel,
    }, { onConflict: 'organization_id,seller_profile_id,user_id' });
    if (error) return json({ error: 'Seller membership could not be saved.' }, 400);
    return json({ success: true });
  }

  if (path === '/shipping/royal-mail-connections' && request.method === 'GET') {
    const sellerProfileId = clean(new URL(request.url).searchParams.get('sellerProfileId'), 64);
    if (sellerProfileId && (!UUID.test(sellerProfileId) || !accessibleIds.includes(sellerProfileId))) {
      return json({ error: 'Seller profile is not accessible.' }, 403);
    }
    let query = admin.from('royal_mail_connections')
      .select('id,seller_profile_id,connection_name,credential_masked,status,last_error_code,verified_at,created_at')
      .eq('organization_id', org).in('seller_profile_id', safeIds).order('created_at', { ascending: false });
    if (sellerProfileId) query = query.eq('seller_profile_id', sellerProfileId);
    const { data, error } = await query;
    if (error) throw new Error('Royal Mail connections could not be loaded.');
    return json({ connections: data || [] });
  }

  if (path === '/shipping/royal-mail-connections' && request.method === 'POST') {
    if (!env.EBAY_TOKEN_ENCRYPTION_KEY) return json({ error: 'Secure credential encryption is not configured on the Worker.' }, 503);
    const body = await request.json() as Record<string, unknown>;
    const sellerProfileId = clean(body.sellerProfileId, 64);
    const connectionName = clean(body.connectionName, 100);
    const apiKey = clean(body.apiKey, 2048);
    if (!UUID.test(sellerProfileId) || !accessibleIds.includes(sellerProfileId) || !(await canManageSeller(auth, admin, sellerProfileId)) || connectionName.length < 2 || apiKey.length < 12 || /[\u0000-\u001f\u007f]/.test(apiKey)) {
      return json({ error: 'A valid accessible seller, connection name and Royal Mail API key are required.' }, 400);
    }
    let ciphertext: string;
    try { ciphertext = await encryptEbayValue(apiKey, env); }
    catch { return json({ error: 'The credential could not be encrypted. No key was saved.' }, 503); }
    const { data, error } = await admin.from('royal_mail_connections').insert({
      organization_id: org, seller_profile_id: sellerProfileId, connection_name: connectionName,
      credential_ciphertext: ciphertext, encryption_key_version: 'ebay-key-v1',
      credential_masked: mask(apiKey), status: 'PENDING', created_by: auth.user.id,
    }).select('id,seller_profile_id,connection_name,credential_masked,status,last_error_code,verified_at,created_at').single();
    if (error) return json({ error: 'Royal Mail connection could not be saved securely.' }, 400);
    await admin.from('shipping_integration_audit').insert({
      organization_id: org, seller_profile_id: sellerProfileId, actor_id: auth.user.id,
      action: 'ROYAL_MAIL_CONNECTION_CREATED', metadata: { connectionId: data.id },
    });
    return json({ connection: data, verification: 'PENDING_PROVIDER_CREDENTIAL_CHECK' }, 201);
  }

  if (path === '/shipping/assign-ebay-account' && request.method === 'POST') {
    const body = await request.json() as Record<string, unknown>;
    const sellerProfileId = clean(body.sellerProfileId, 64);
    const accountId = clean(body.marketplaceAccountId, 64);
    if (!UUID.test(sellerProfileId) || !UUID.test(accountId) || !accessibleIds.includes(sellerProfileId) || !(await canManageSeller(auth, admin, sellerProfileId))) {
      return json({ error: 'Select an accessible seller and eBay account.' }, 400);
    }
    const { data: account, error } = await admin.from('marketplace_accounts')
      .select('id,seller_profile_id,environment,is_demo').eq('id', accountId).eq('organization_id', org).maybeSingle();
    if (error || !account || account.environment !== 'PRODUCTION' || account.is_demo) return json({ error: 'The Production eBay account could not be verified.' }, 404);
    if (account.seller_profile_id && account.seller_profile_id !== sellerProfileId) {
      return json({ error: 'This eBay account is already assigned to another seller. Reassignment requires administrator review.' }, 409);
    }
    const { error: updateError } = await admin.from('marketplace_accounts').update({ seller_profile_id: sellerProfileId })
      .eq('id', accountId).eq('organization_id', org).is('seller_profile_id', null);
    if (updateError) return json({ error: 'The eBay account could not be assigned to this seller.' }, 400);
    await admin.from('shipping_integration_audit').insert({
      organization_id: org, seller_profile_id: sellerProfileId, actor_id: auth.user.id,
      action: 'EBAY_ACCOUNT_ASSIGNED_TO_SELLER', metadata: { marketplaceAccountId: accountId },
    });
    return json({ success: true });
  }

  if (path === '/shipping/account-mappings' && request.method === 'GET') {
    const { data, error } = await admin.from('seller_shipping_account_mappings')
      .select('id,seller_profile_id,marketplace_account_id,royal_mail_connection_id,is_default,status,created_at')
      .eq('organization_id', org).eq('status', 'ACTIVE').in('seller_profile_id', safeIds);
    if (error) throw new Error('Seller shipping mappings could not be loaded.');
    return json({ mappings: data || [] });
  }

  if (path === '/shipping/account-mappings' && request.method === 'POST') {
    const body = await request.json() as Record<string, unknown>;
    const sellerProfileId = clean(body.sellerProfileId, 64);
    const accountId = clean(body.marketplaceAccountId, 64);
    const connectionId = clean(body.royalMailConnectionId, 64);
    if (![sellerProfileId, accountId, connectionId].every(value => UUID.test(value)) || !accessibleIds.includes(sellerProfileId) || !(await canManageSeller(auth, admin, sellerProfileId))) {
      return json({ error: 'Select a valid accessible seller, eBay account and Royal Mail connection.' }, 400);
    }
    const [account, connection] = await Promise.all([
      admin.from('marketplace_accounts').select('id,seller_profile_id,environment,is_demo')
        .eq('id', accountId).eq('organization_id', org).maybeSingle(),
      admin.from('royal_mail_connections').select('id,seller_profile_id,status')
        .eq('id', connectionId).eq('organization_id', org).maybeSingle(),
    ]);
    if (account.error || connection.error || !account.data || !connection.data ||
        account.data.seller_profile_id !== sellerProfileId || connection.data.seller_profile_id !== sellerProfileId ||
        account.data.environment !== 'PRODUCTION' || account.data.is_demo || connection.data.status === 'DISABLED') {
      return json({ error: 'The eBay account and Royal Mail connection must belong to the same active Production seller.' }, 400);
    }
    await admin.from('seller_shipping_account_mappings').update({ is_default: false })
      .eq('organization_id', org).eq('marketplace_account_id', accountId).eq('status', 'ACTIVE');
    const { data, error } = await admin.from('seller_shipping_account_mappings').upsert({
      organization_id: org, seller_profile_id: sellerProfileId, marketplace_account_id: accountId,
      royal_mail_connection_id: connectionId, is_default: true, status: 'ACTIVE',
    }, { onConflict: 'marketplace_account_id,royal_mail_connection_id' })
      .select('id,seller_profile_id,marketplace_account_id,royal_mail_connection_id,is_default,status').single();
    if (error) return json({ error: 'The seller shipping mapping could not be saved.' }, 400);
    await admin.from('shipping_integration_audit').insert({
      organization_id: org, seller_profile_id: sellerProfileId, actor_id: auth.user.id,
      action: 'EBAY_ROYAL_MAIL_ACCOUNT_MAPPED', metadata: { marketplaceAccountId: accountId, connectionId },
    });
    return json({ mapping: data });
  }

  if (path === '/shipping/shipments' && request.method === 'GET') {
    // The Orders Dashboard opts into active Royal Mail mappings only, so inactive
    // seller accounts never leak into the eTrust Point panel. The existing
    // Shipping screen keeps its previous broader seller-profile behavior.
    const activeRoyalMailOnly = new URL(request.url).searchParams.get('activeRoyalMailOnly') === 'true';
    let activeMappings: any[] = [];
    if (activeRoyalMailOnly) {
      const { data, error } = await admin.from('seller_shipping_account_mappings')
        .select('id,seller_profile_id,marketplace_account_id,royal_mail_connection_id')
        .eq('organization_id', org).eq('status', 'ACTIVE').in('seller_profile_id', safeIds);
      if (error) throw new Error('Active Royal Mail seller mappings could not be loaded.');
      activeMappings = data || [];
      if (!activeMappings.length) return json({ shipments: [] });
    }
    // Fetch every production shipment; a fixed 250-row limit silently hid older dispatches.
    const shipments: any[] = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data: page, error } = await admin.from('order_shipments')
        .select('id,order_id,organization_id,seller_profile_id,royal_mail_connection_id,carrier,tracking_number,status,shipped_at,delivered_at,ebay_tracking_sync_status,ebay_tracking_sync_error,ebay_order_fulfillment_status,royal_mail_order_reference,royal_mail_dispatch_status')
        .eq('organization_id', org).eq('data_environment', 'PRODUCTION')
        .in('seller_profile_id', activeRoyalMailOnly ? [...new Set(activeMappings.map(row => row.seller_profile_id))] : safeIds)
        .order('shipped_at', { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) throw new Error('Seller shipments could not be loaded.');
      shipments.push(...(page || []));
      if (!page || page.length < pageSize) break;
    }
    const orderIds = [...new Set(shipments.map(row => row.order_id))];
    const orders: any[] = [];
    for (let offset = 0; offset < orderIds.length; offset += 500) {
      const batch = orderIds.slice(offset, offset + 500);
      const { data, error: orderError } = await admin.from('orders')
        .select('id,order_number,marketplace_account_id,customer_name,external_order_id')
        .eq('organization_id', org).in('id', batch);
      if (orderError) throw new Error('Shipment order details could not be loaded.');
      orders.push(...(data || []));
    }
    const byId = new Map(orders.map(row => [row.id, row]));
    const visibleShipments = shipments.map(row => ({ ...row, order: byId.get(row.order_id) || null }));
    const scopedShipments = activeRoyalMailOnly
      ? visibleShipments.filter(row => activeMappings.some(mapping =>
          mapping.seller_profile_id === row.seller_profile_id &&
          mapping.royal_mail_connection_id === row.royal_mail_connection_id &&
          mapping.marketplace_account_id === row.order?.marketplace_account_id &&
          Boolean(row.royal_mail_order_reference) &&
          row.royal_mail_order_reference === row.order?.external_order_id
        ))
      : visibleShipments;

    // Read-only raw Royal Mail order matching. Never use orderIdentifier here:
    // only order_reference may be compared with the eBay external_order_id.
    const royalMailOrders: any[] = [];
    if (activeRoyalMailOnly) {
      const activeMappingIds = [...new Set(activeMappings.map(row => row.id))];
      const accountIds = [...new Set(activeMappings.map(row => row.marketplace_account_id))];
      const rawRows: any[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data: page, error: rawError } = await admin.from('royal_mail_orders')
          .select('id,mapping_id,marketplace_account_id,order_reference,tracking_number,shipped_on,manifested_on,created_on')
          .eq('organization_id', org)
          .in('mapping_id', activeMappingIds)
          .in('marketplace_account_id', accountIds)
          .order('created_on', { ascending: false })
          .range(offset, offset + 999);
        if (rawError) throw new Error('Raw Royal Mail orders could not be loaded.');
        rawRows.push(...(page || []));
        if (!page || page.length < 1000) break;
      }

      const refsByAccount = new Map<string, Set<string>>();
      for (const row of rawRows || []) {
        if (typeof row.order_reference !== 'string' || row.order_reference.length === 0) continue;
        if (!refsByAccount.has(row.marketplace_account_id)) refsByAccount.set(row.marketplace_account_id, new Set());
        refsByAccount.get(row.marketplace_account_id)!.add(row.order_reference);
      }

      const ebayOrdersByKey = new Map<string, any[]>();
      for (const [accountId, refSet] of refsByAccount) {
        const refs = [...refSet];
        for (let offset = 0; offset < refs.length; offset += 100) {
          const batch = refs.slice(offset, offset + 100);
          const { data: ebayRows, error: ebayError } = await admin.from('orders')
            .select('id,order_number,external_order_id,marketplace_account_id,sales_source,data_environment')
            .eq('organization_id', org)
            .eq('marketplace_account_id', accountId)
            .eq('sales_source', 'EBAY')
            .eq('data_environment', 'PRODUCTION')
            .in('external_order_id', batch);
          if (ebayError) throw new Error('eBay orders for Royal Mail matching could not be loaded.');
          for (const ebayOrder of ebayRows || []) {
            const key = accountId + '\\u0000' + ebayOrder.external_order_id;
            const matches = ebayOrdersByKey.get(key) || [];
            matches.push(ebayOrder);
            ebayOrdersByKey.set(key, matches);
          }
        }
      }

      for (const row of rawRows || []) {
        const reference = row.order_reference;
        const candidates = typeof reference === 'string' && reference.length > 0
          ? (ebayOrdersByKey.get(row.marketplace_account_id + '\\u0000' + reference) || [])
          : [];
        const uniqueExactMatch = candidates.length === 1 ? candidates[0] : null;
        const dispatchStatus = row.shipped_on ? 'DISPATCHED'
          : row.manifested_on ? 'MANIFESTED' : 'NOT_DISPATCHED';
        royalMailOrders.push({
          id: row.id,
          marketplaceAccountId: row.marketplace_account_id,
          orderReference: reference,
          trackingNumber: row.tracking_number,
          shippedOn: row.shipped_on,
          manifestedOn: row.manifested_on,
          createdOn: row.created_on,
          dispatchStatus,
          matchStatus: uniqueExactMatch ? 'MATCHED' : candidates.length > 1 ? 'AMBIGUOUS' : 'UNMATCHED',
          ebayOrder: uniqueExactMatch ? {
            id: uniqueExactMatch.id,
            orderNumber: uniqueExactMatch.order_number,
            externalOrderId: uniqueExactMatch.external_order_id,
            marketplaceAccountId: uniqueExactMatch.marketplace_account_id,
          } : null,
        });
      }
    }
    const matchedRoyalMailOrders = royalMailOrders.filter(row => row.matchStatus === 'MATCHED');
    const unmatchedRoyalMailOrders = royalMailOrders.filter(row => row.matchStatus !== 'MATCHED');
    return json({
      shipments: scopedShipments,
      royalMailOrders: activeRoyalMailOnly ? {
        matched: matchedRoyalMailOrders,
        unmatched: unmatchedRoyalMailOrders,
      } : undefined,
    });
  }

  const uploadMatch = path.match(/^\/shipping\/shipments\/([0-9a-f-]{36})\/upload-ebay$/i);
  if (uploadMatch && request.method === 'POST') {
    const shipmentId = uploadMatch[1];
    const { data: shipment, error: shipmentError } = await admin.from('order_shipments')
      .select('id,organization_id,order_id,seller_profile_id,royal_mail_connection_id,carrier,tracking_number,shipped_at,ebay_tracking_sync_status,royal_mail_order_reference,ebay_order_fulfillment_status')
      .eq('id', shipmentId).eq('organization_id', org).eq('data_environment', 'PRODUCTION')
      .in('seller_profile_id', safeIds).maybeSingle();
    if (shipmentError || !shipment) return json({ error: 'Royal Mail shipment was not found in this workspace.' }, 404);
    if (!(await canManageSeller(auth, admin, shipment.seller_profile_id))) return json({ error: 'Seller shipping management permission is required.' }, 403);
    if (shipment.carrier && shipment.carrier !== 'ROYAL_MAIL') return json({ error: 'Only Royal Mail tracking can be uploaded from this action.' }, 400);
    if (!shipment.tracking_number || !shipment.royal_mail_order_reference || !shipment.shipped_at) {
      return json({ error: 'This shipment is missing its verified Royal Mail reference, tracking number or dispatch date.' }, 409);
    }
    const { data: order, error: orderError } = await admin.from('orders')
      .select('id,external_order_id,marketplace_account_id,sales_source,data_environment')
      .eq('id', shipment.order_id).eq('organization_id', org).maybeSingle();
    if (orderError || !order || order.data_environment !== 'PRODUCTION' || order.sales_source !== 'EBAY' ||
        !order.marketplace_account_id || order.external_order_id !== shipment.royal_mail_order_reference) {
      return json({ error: 'The Royal Mail reference does not exactly match this Production eBay order.' }, 409);
    }
    const [accountResult, mappingResult] = await Promise.all([
      admin.from('marketplace_accounts')
        .select('id,organization_id,seller_profile_id,marketplace,environment,is_demo,auth_status')
        .eq('id', order.marketplace_account_id).eq('organization_id', org).maybeSingle(),
      admin.from('seller_shipping_account_mappings')
        .select('id').eq('organization_id', org).eq('seller_profile_id', shipment.seller_profile_id)
        .eq('marketplace_account_id', order.marketplace_account_id)
        .eq('royal_mail_connection_id', shipment.royal_mail_connection_id)
        .eq('status', 'ACTIVE').maybeSingle(),
    ]);
    const account = accountResult.data;
    if (accountResult.error || mappingResult.error || !account || !mappingResult.data ||
        account.seller_profile_id !== shipment.seller_profile_id || account.environment !== 'PRODUCTION' ||
        account.is_demo || account.auth_status !== 'CONNECTED') {
      return json({ error: 'The eBay account and Royal Mail seller mapping could not be verified.' }, 409);
    }
    const readToken = await getSellerAccessTokenForRoyalMailRead(env, account);
    const ebayOrder = await getEbayOrderForTracking(readToken, order.external_order_id);
    if (ebayOrder.status !== 'FOUND') return json({ error: 'The current eBay order could not be verified. No tracking was uploaded.' }, 409);
    if (ebayOrder.order.orderPaymentStatus !== 'PAID') return json({ error: 'The eBay order is not confirmed as paid.' }, 409);
    const allFulfilled = ebayOrder.order.orderFulfillmentStatus === 'FULFILLED' &&
      ebayOrder.order.lineItems.every(item => item.lineItemFulfillmentStatus === 'FULFILLED');
    const allNotStarted = ebayOrder.order.orderFulfillmentStatus === 'NOT_STARTED' &&
      ebayOrder.order.lineItems.every(item => item.lineItemFulfillmentStatus === 'NOT_STARTED');
    if (allFulfilled) {
      await admin.from('order_shipments').update({
        ebay_order_fulfillment_status: 'FULFILLED',
        ebay_tracking_sync_status: 'NOT_REQUIRED',
        ebay_tracking_sync_error: null,
      }).eq('id', shipment.id).eq('organization_id', org);
      return json({ error: 'This eBay order is already fulfilled. Tracking will not be uploaded again.' }, 409);
    }
    if (!allNotStarted || !ebayOrder.order.lineItems.length) {
      return json({ error: 'The eBay fulfillment state needs review. No tracking was uploaded.' }, 409);
    }
    let writeToken: string;
    try {
      writeToken = await getSellerAccessTokenForTracking(env, account);
    } catch (authError) {
      const needsWriteScope = authError instanceof Error && authError.message.includes('EBAY_FULFILLMENT_WRITE_SCOPE_REQUIRED');
      await admin.from('order_shipments').update({
        ebay_tracking_sync_status: 'REAUTH_REQUIRED',
        ebay_tracking_sync_error: needsWriteScope ? 'EBAY_FULFILLMENT_WRITE_SCOPE_REQUIRED' : 'EBAY_AUTHORIZATION_UNAVAILABLE',
      }).eq('id', shipment.id).eq('organization_id', org);
      return json({ error: needsWriteScope ? 'Reconnect this eBay seller with Fulfillment write permission, then retry.' : 'The eBay seller authorization is unavailable.' }, 403);
    }
    const upload = await uploadEbayShippingTracking(
      writeToken, ebayOrder.order.orderId, shipment.tracking_number,
      ebayOrder.order.lineItems.map(item => ({ lineItemId: item.lineItemId, quantity: item.quantity })),
      shipment.shipped_at,
      fetch,
      false,
    );
    if (upload.status === 'CREATED' || upload.status === 'ALREADY_EXISTS') {
      const { error: updateError } = await admin.from('order_shipments').update({
        ebay_fulfillment_id: upload.fulfillmentId,
        ebay_order_fulfillment_status: allFulfilled ? 'FULFILLED' : 'NOT_STARTED',
        ebay_tracking_sync_status: 'SUCCESS',
        ebay_tracking_sync_error: null,
        tracking_last_synced_at: new Date().toISOString(),
      }).eq('id', shipment.id).eq('organization_id', org);
      if (updateError) return json({ error: 'eBay accepted the tracking, but the local confirmation could not be saved. Refresh before retrying.' }, 503);
      await admin.from('orders').update({ carrier: 'ROYAL_MAIL', tracking_number: shipment.tracking_number })
        .eq('id', order.id).eq('organization_id', org);
      return json({ success: true, status: upload.status, shipmentId: shipment.id });
    }
    const code = upload.status === 'FAILED' ? upload.code : 'EXISTING_FULFILLMENT_CONFLICT';
    const reauth = code === 'AUTH_REQUIRED' || code === 'WRITE_SCOPE_REQUIRED';
    await admin.from('order_shipments').update({
      ebay_tracking_sync_status: reauth ? 'REAUTH_REQUIRED' : 'FAILED',
      ebay_tracking_sync_error: code,
    }).eq('id', shipment.id).eq('organization_id', org);
    return json({ error: reauth ? 'Reconnect this eBay seller with Fulfillment write permission, then retry.' : 'eBay did not accept this tracking. No existing fulfillment was overwritten.', code }, 409);
  }


  return json({ error: 'Shipping route not found.' }, 404);
}
