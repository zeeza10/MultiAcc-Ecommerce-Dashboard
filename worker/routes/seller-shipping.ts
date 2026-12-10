import type { AuthContext, WorkerEnv } from '../types';
import { json } from '../http';
import { createServiceClient, encryptEbayValue } from '../ebay-security';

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
    const memberIds = (data || []).map(row => row.seller_profile_id);
    if (!memberIds.length) return [];
    query = query.in('id', memberIds);
  }
  const { data, error } = await query;
  if (error) throw new Error('Seller shipping access could not be verified.');
  return (data || []).map(row => row.id);
}

export async function handleSellerShippingRoute(
  path: string, request: Request, auth: AuthContext, env: WorkerEnv,
): Promise<Response | null> {
  if (!path.startsWith('/shipping/')) return null;
  if (auth.user.role === 'CLIENT_USER') return json({ error: 'Client users cannot manage seller shipping integrations.' }, 403);

  const admin = createServiceClient(env);
  const org = auth.organizationId;

  if (path === '/shipping/seller-profiles' && request.method === 'GET') {
    const { data, error } = await admin.from('seller_shipping_profiles')
      .select('id,seller_name,seller_code,status,data_environment,created_at')
      .eq('organization_id', org).eq('data_environment', 'PRODUCTION')
      .order('seller_name');
    if (error) throw new Error('Seller shipping profiles could not be loaded.');
    return json({ profiles: data || [] });
  }

  if (path === '/shipping/seller-profiles' && request.method === 'POST') {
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

  if (path === '/shipping/seller-members' && request.method === 'POST') {\n    if (!canManageSellerDirectory) return json({ error: 'Seller membership management permission is required.' }, 403);\n    const body = await request.json() as Record<string, unknown>;\n    const sellerProfileId = clean(body.sellerProfileId, 64);\n    const userId = clean(body.userId, 64);\n    const accessLevel = ['VIEWER','OPERATOR','MANAGER'].includes(String(body.accessLevel)) ? String(body.accessLevel) : 'OPERATOR';\n    if (!UUID.test(sellerProfileId) || !UUID.test(userId)) return json({ error: 'A valid seller and workspace user are required.' }, 400);\n    const [seller, member] = await Promise.all([\n      admin.from('seller_shipping_profiles').select('id').eq('id', sellerProfileId).eq('organization_id', org).maybeSingle(),\n      admin.from('organization_members').select('user_id').eq('organization_id', org).eq('user_id', userId).eq('is_active', true).maybeSingle(),\n    ]);\n    if (!seller.data || !member.data || seller.error || member.error) return json({ error: 'The seller or active workspace member could not be verified.' }, 404);\n    const { error } = await admin.from('seller_shipping_profile_members').upsert({ organization_id: org, seller_profile_id: sellerProfileId, user_id: userId, access_level: accessLevel }, { onConflict: 'organization_id,seller_profile_id,user_id' });\n    if (error) return json({ error: 'Seller membership could not be saved.' }, 400);\n    return json({ success: true });\n  }\n\n  if (path === '/shipping/royal-mail-connections' && request.method === 'GET') {
    const sellerProfileId = clean(new URL(request.url).searchParams.get('sellerProfileId'), 64);
    let query = admin.from('royal_mail_connections')
      .select('id,seller_profile_id,connection_name,credential_masked,status,last_error_code,verified_at,created_at')
      .eq('organization_id', org).order('created_at', { ascending: false });
    if (sellerProfileId) {
      if (!UUID.test(sellerProfileId)) return json({ error: 'Invalid seller profile.' }, 400);
      query = query.eq('seller_profile_id', sellerProfileId);
    }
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
    if (!UUID.test(sellerProfileId) || !accessibleIds.includes(sellerProfileId) || connectionName.length < 2 || apiKey.length < 12 || /[\u0000-\u001f\u007f]/.test(apiKey)) {
      return json({ error: 'A valid seller, connection name and Royal Mail API key are required.' }, 400);
    }
    const { data: seller, error: sellerError } = await admin.from('seller_shipping_profiles')
      .select('id').eq('id', sellerProfileId).eq('organization_id', org)
      .eq('data_environment', 'PRODUCTION').eq('status', 'ACTIVE').maybeSingle();
    if (sellerError || !seller) return json({ error: 'The selected seller is not available in this workspace.' }, 404);
    let ciphertext: string;
    try { ciphertext = await encryptEbayValue(apiKey, env); }
    catch { return json({ error: 'The credential could not be encrypted. No key was saved.' }, 503); }
    const { data, error } = await admin.from('royal_mail_connections').insert({
      organization_id: org, seller_profile_id: sellerProfileId,
      connection_name: connectionName, credential_ciphertext: ciphertext,
      encryption_key_version: 'ebay-key-v1', credential_masked: mask(apiKey),
      status: 'PENDING', created_by: auth.user.id,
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
    if (!UUID.test(sellerProfileId) || !UUID.test(accountId) || !accessibleIds.includes(sellerProfileId)) return json({ error: 'Select an accessible seller and eBay account.' }, 400);
    const [seller, account] = await Promise.all([
      admin.from('seller_shipping_profiles').select('id').eq('id', sellerProfileId).eq('organization_id', org).eq('data_environment', 'PRODUCTION').maybeSingle(),
      admin.from('marketplace_accounts').select('id,seller_profile_id,environment,is_demo').eq('id', accountId).eq('organization_id', org).maybeSingle(),
    ]);
    if (seller.error || account.error || !seller.data || !account.data || account.data.environment !== 'PRODUCTION' || account.data.is_demo) {
      return json({ error: 'The seller or Production eBay account could not be verified.' }, 404);
    }
    if (account.data.seller_profile_id && account.data.seller_profile_id !== sellerProfileId) {
      return json({ error: 'This eBay account is already assigned to another seller. Reassignment requires an administrator review.' }, 409);
    }
    const { error } = await admin.from('marketplace_accounts').update({ seller_profile_id: sellerProfileId })
      .eq('id', accountId).eq('organization_id', org).is('seller_profile_id', null);
    if (error) return json({ error: 'The eBay account could not be assigned to this seller.' }, 400);
    await admin.from('shipping_integration_audit').insert({
      organization_id: org, seller_profile_id: sellerProfileId, actor_id: auth.user.id,
      action: 'EBAY_ACCOUNT_ASSIGNED_TO_SELLER', metadata: { marketplaceAccountId: accountId },
    });
    return json({ success: true });
  }

  if (path === '/shipping/account-mappings' && request.method === 'GET') {
    const { data, error } = await admin.from('seller_shipping_account_mappings')
      .select('id,seller_profile_id,marketplace_account_id,royal_mail_connection_id,is_default,status,created_at')
      .eq('organization_id', org).eq('status', 'ACTIVE')\n      .in('seller_profile_id', accessibleIds.length ? accessibleIds : ['00000000-0000-4000-8000-000000000000']);
    if (error) throw new Error('Seller shipping mappings could not be loaded.');
    return json({ mappings: data || [] });
  }

  if (path === '/shipping/account-mappings' && request.method === 'POST') {
    const body = await request.json() as Record<string, unknown>;
    const sellerProfileId = clean(body.sellerProfileId, 64);
    const accountId = clean(body.marketplaceAccountId, 64);
    const connectionId = clean(body.royalMailConnectionId, 64);
    if (![sellerProfileId, accountId, connectionId].every(value => UUID.test(value)) || !accessibleIds.includes(sellerProfileId)) {
      return json({ error: 'Select a valid seller, eBay account and Royal Mail connection.' }, 400);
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
      organization_id: org, seller_profile_id: sellerProfileId,
      marketplace_account_id: accountId, royal_mail_connection_id: connectionId,
      is_default: true, status: 'ACTIVE',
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
    const { data: shipments, error } = await admin.from('order_shipments')
      .select('id,order_id,organization_id,seller_profile_id,royal_mail_connection_id,carrier,tracking_number,status,shipped_at,delivered_at,ebay_tracking_sync_status,ebay_tracking_sync_error')
      .eq('organization_id', org).eq('data_environment', 'PRODUCTION')
      .order('created_at', { ascending: false }).limit(250);
    if (error) throw new Error('Seller shipments could not be loaded.');
    const orderIds = [...new Set((shipments || []).map(row => row.order_id))];
    const { data: orders, error: orderError } = orderIds.length
      ? await admin.from('orders').select('id,order_number,marketplace_account_id,customer_name').eq('organization_id', org).in('id', orderIds)
      : { data: [], error: null };
    if (orderError) throw new Error('Shipment order details could not be loaded.');
    const byId = new Map((orders || []).map(row => [row.id, row]));
    return json({ shipments: (shipments || []).map(row => ({ ...row, order: byId.get(row.order_id) || null })) });
  }

  if (path === '/shipping/manual-tracking' && request.method === 'POST') {
    const body = await request.json() as Record<string, unknown>;
    const orderId = clean(body.orderId, 64);
    const trackingNumber = clean(body.trackingNumber, 100);
    const sellerProfileId = clean(body.sellerProfileId, 64);
    const connectionId = clean(body.royalMailConnectionId, 64);
    if (![orderId, sellerProfileId, connectionId].every(value => UUID.test(value)) || !accessibleIds.includes(sellerProfileId) ||
        trackingNumber.length < 5 || /[\u0000-\u001f\u007f]/.test(trackingNumber)) {
      return json({ error: 'Enter a valid order, seller, Royal Mail connection and tracking number.' }, 400);
    }
    const { data: order, error: orderError } = await admin.from('orders')
      .select('id,marketplace_account_id,data_environment').eq('id', orderId)
      .eq('organization_id', org).maybeSingle();
    if (orderError || !order || order.data_environment !== 'PRODUCTION' || !order.marketplace_account_id) {
      return json({ error: 'The selected Production eBay order could not be verified.' }, 404);
    }
    const [account, mapping] = await Promise.all([
      admin.from('marketplace_accounts').select('id,seller_profile_id,environment,is_demo')
        .eq('id', order.marketplace_account_id).eq('organization_id', org).maybeSingle(),
      admin.from('seller_shipping_account_mappings')
        .select('id').eq('organization_id', org).eq('seller_profile_id', sellerProfileId)
        .eq('marketplace_account_id', order.marketplace_account_id)
        .eq('royal_mail_connection_id', connectionId).eq('status', 'ACTIVE').eq('is_default', true).maybeSingle(),
    ]);
    if (account.error || mapping.error || !account.data || !mapping.data ||
        account.data.seller_profile_id !== sellerProfileId || account.data.environment !== 'PRODUCTION' || account.data.is_demo) {
      return json({ error: 'The order, seller and default Royal Mail mapping do not match.' }, 400);
    }
    const { data: connection } = await admin.from('royal_mail_connections')
      .select('id,status').eq('id', connectionId).eq('organization_id', org).maybeSingle();
    if (!connection || connection.status === 'DISABLED') return json({ error: 'The Royal Mail connection is unavailable.' }, 400);
    const { data: shipment, error: shipmentError } = await admin.from('order_shipments').insert({
      organization_id: org, order_id: orderId, seller_profile_id: sellerProfileId,
      royal_mail_connection_id: connectionId, carrier: 'ROYAL_MAIL',
      tracking_number: trackingNumber, status: 'SHIPPED', shipped_at: new Date().toISOString(),
      data_environment: 'PRODUCTION', ebay_tracking_sync_status: 'NOT_CONFIGURED',
    }).select('id,order_id,tracking_number,status,shipped_at,ebay_tracking_sync_status').single();
    if (shipmentError) return json({ error: 'Tracking details could not be saved.' }, 400);
    await admin.from('orders').update({ carrier: 'ROYAL_MAIL', tracking_number: trackingNumber })
      .eq('id', orderId).eq('organization_id', org);
    await admin.from('shipment_tracking_events').insert({
      organization_id: org, shipment_id: shipment.id,
      event_code: 'MANUAL_TRACKING_ENTERED', event_description: 'Tracking number entered manually by seller.',
      event_time: new Date().toISOString(), idempotency_key: `manual:${shipment.id}`,
    });
    await admin.from('shipping_integration_audit').insert({
      organization_id: org, seller_profile_id: sellerProfileId, actor_id: auth.user.id,
      action: 'MANUAL_TRACKING_SAVED', metadata: { shipmentId: shipment.id, orderId },
    });
    return json({ shipment, ebaySync: { status: 'NOT_CONFIGURED', reason: 'eBay fulfillment write authorization and provider sync worker are not enabled yet.' } }, 201);
  }

  return json({ error: 'Shipping route not found.' }, 404);
}
