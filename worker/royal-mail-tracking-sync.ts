import { createServiceClient, decryptEbayValue } from './ebay-security';
import { getRoyalMailOrdersPage } from './royal-mail-client';
import { getEbayOrderForTracking } from './ebay-order-lookup';
import { planRoyalMailTrackingSync } from './royal-mail-tracking-sync-planner';
import { uploadEbayShippingTracking } from './ebay-fulfillment-client';
import {
  getSellerAccessTokenForRoyalMailRead,
  getSellerAccessTokenForTracking,
} from './routes/marketplace';
import type { WorkerEnv } from './types';

type Mapping = {
  id: string;
  organization_id: string;
  seller_profile_id: string;
  marketplace_account_id: string;
  royal_mail_connection_id: string;
};
type SellerProfile = { id: string; organization_id: string; status: string; data_environment: string };
type Connection = {
  id: string; organization_id: string; seller_profile_id: string;
  credential_ciphertext: string; status: string; verified_at: string | null;
};
type Account = {
  id: string; organization_id: string; seller_profile_id: string | null;
  marketplace: string; environment: string; is_demo: boolean; auth_status: string;
};

export type RoyalMailTrackingSyncSummary = {
  mappingsChecked: number;
  ordersRead: number;
  shippedOrdersSeen: number;
  ordersMissingShippedOn: number;
  manifestedWithTrackingMissingShippedOn: number;
  exactLocalOrderMatchesMissingShippedOn: number;
  shipmentsImported: number;
  alreadyImported: number;
  ebayUploadsCreated: number;
  ebayUploadsAlreadyPresent: number;
  reauthorizationRequired: number;
  heldForReview: number;
  pagesRead: number;
  pagesTruncated: number;
  mappingErrors: number;
};

const PAGE_SIZE = 20;
const LOOKBACK_DAYS = 30;

export function isEligibleRoyalMailTrackingMapping(mapping: Mapping, profile: SellerProfile | null, connection: Connection | null, account: Account | null): boolean {
  return Boolean(
    profile && connection && account &&
    mapping.organization_id === profile.organization_id &&
    mapping.organization_id === connection.organization_id &&
    mapping.organization_id === account.organization_id &&
    mapping.seller_profile_id === profile.id &&
    mapping.seller_profile_id === connection.seller_profile_id &&
    mapping.seller_profile_id === account.seller_profile_id &&
    profile.status === 'ACTIVE' && profile.data_environment === 'PRODUCTION' &&
    connection.status === 'CONNECTED' && Boolean(connection.verified_at) &&
    ['EBAY_UK', 'EBAY_US', 'EBAY_DE'].includes(account.marketplace) &&
    account.environment === 'PRODUCTION' && account.is_demo === false &&
    account.auth_status === 'CONNECTED'
  );
}

/**
 * Imports only already-dispatched Click & Drop orders. It never creates labels,
 * applies postage, changes Royal Mail orders, or touches the 3PL shipping flow.
 * eBay upload is attempted only after exact seller + external order ID matching,
 * authoritative eBay order validation, and an explicit write-scope check.
 */
export async function runScheduledRoyalMailTrackingSync(env: WorkerEnv): Promise<RoyalMailTrackingSyncSummary> {
  const summary: RoyalMailTrackingSyncSummary = {
    mappingsChecked: 0, ordersRead: 0, shippedOrdersSeen: 0,
    ordersMissingShippedOn: 0, manifestedWithTrackingMissingShippedOn: 0,
    exactLocalOrderMatchesMissingShippedOn: 0, shipmentsImported: 0,
    alreadyImported: 0, ebayUploadsCreated: 0, ebayUploadsAlreadyPresent: 0,
    reauthorizationRequired: 0, heldForReview: 0, pagesRead: 0, pagesTruncated: 0,
    mappingErrors: 0,
  };
  if (env.ROYAL_MAIL_TRACKING_SYNC_ENABLED !== 'true') return summary;
  // Production sync is restricted to an explicit comma-separated allowlist of eBay seller accounts.
  const allowedAccountIds = new Set((env.ROYAL_MAIL_TRACKING_SYNC_ACCOUNT_IDS || '')
    .split(',').map((id) => id.trim()).filter(Boolean));
  if (!allowedAccountIds.size) return summary;
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || !env.EBAY_TOKEN_ENCRYPTION_KEY) return summary;

  const admin = createServiceClient(env);
  const { data: mappings, error } = await admin.from('seller_shipping_account_mappings')
    .select('id,organization_id,seller_profile_id,marketplace_account_id,royal_mail_connection_id')
    .eq('status', 'ACTIVE')
    .in('marketplace_account_id', Array.from(allowedAccountIds))
    .order('id', { ascending: true });
  if (error) {
    console.warn('Royal Mail tracking sync could not load mappings.');
    return summary;
  }

  const active = (mappings || []) as Mapping[];
  const accountCounts = new Map<string, number>();
  for (const mapping of active) {
    const key = mapping.organization_id + ':' + mapping.marketplace_account_id;
    accountCounts.set(key, (accountCounts.get(key) || 0) + 1);
  }

  // Keep each invocation bounded; deterministic rotation prevents starvation.
  const batchSize = 20;
  const start = active.length > batchSize
    ? (Math.floor(Date.now() / (5 * 60 * 1000)) * batchSize) % active.length
    : 0;
  const selected = active.length <= batchSize ? active : Array.from(
    { length: batchSize }, (_, i) => active[(start + i) % active.length],
  );

  for (const mapping of selected) {
    summary.mappingsChecked++;
    const [profileResult, connectionResult, accountResult] = await Promise.all([
      admin.from('seller_shipping_profiles').select('id,organization_id,status,data_environment')
        .eq('id', mapping.seller_profile_id).eq('organization_id', mapping.organization_id).maybeSingle(),
      admin.from('royal_mail_connections').select('id,organization_id,seller_profile_id,credential_ciphertext,status,verified_at')
        .eq('id', mapping.royal_mail_connection_id).eq('organization_id', mapping.organization_id)
        .eq('seller_profile_id', mapping.seller_profile_id).maybeSingle(),
      admin.from('marketplace_accounts').select('id,organization_id,seller_profile_id,marketplace,environment,is_demo,auth_status')
        .eq('id', mapping.marketplace_account_id).eq('organization_id', mapping.organization_id)
        .eq('seller_profile_id', mapping.seller_profile_id).maybeSingle(),
    ]);
    const profile = profileResult.data as SellerProfile | null;
    const connection = connectionResult.data as Connection | null;
    const account = accountResult.data as Account | null;
    if (profileResult.error || connectionResult.error || accountResult.error ||
        !isEligibleRoyalMailTrackingMapping(mapping, profile, connection, account) ||
        accountCounts.get(mapping.organization_id + ':' + mapping.marketplace_account_id) !== 1) {
      summary.mappingErrors++;
      continue;
    }

    let apiKey = '';
    let readToken = '';
    let writeToken = '';
    let writeAuthUnavailable: 'REAUTH_REQUIRED' | 'FAILED' | null = null;
    try {
      apiKey = await decryptEbayValue(connection!.credential_ciphertext, env);
      readToken = await getSellerAccessTokenForRoyalMailRead(env, account!);
      try {
        writeToken = await getSellerAccessTokenForTracking(env, account!);
      } catch (authError) {
        writeAuthUnavailable = authError instanceof Error && authError.message.includes('EBAY_FULFILLMENT_WRITE_SCOPE_REQUIRED')
          ? 'REAUTH_REQUIRED' : 'FAILED';
      }
      const { data: savedCursor, error: cursorReadError } = await admin.from('royal_mail_sync_cursors')
        .select('window_start_at,window_end_at,continuation_token,last_completed_at')
        .eq('mapping_id', mapping.id).eq('organization_id', mapping.organization_id).maybeSingle();
      if (cursorReadError) throw new Error('ROYAL_MAIL_CURSOR_READ_FAILED');
      const end = savedCursor?.continuation_token && savedCursor.window_end_at
        ? new Date(savedCursor.window_end_at)
        : new Date();
      const startDate = savedCursor?.continuation_token && savedCursor.window_start_at
        ? new Date(savedCursor.window_start_at)
        : new Date((savedCursor?.last_completed_at ? Date.parse(savedCursor.last_completed_at) : end.getTime()) - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
      let continuationToken = savedCursor?.continuation_token || undefined;
      const mappingMetricsBefore = { ...summary };
      // Continue through several bounded pages in one cron invocation so a
      // shared Click & Drop account does not make a mapped seller wait hours
      // behind orders belonging to other sales channels/sellers.
      const MAX_PAGES_PER_MAPPING_PER_RUN = 5;
      for (let pageNumber = 0; pageNumber < MAX_PAGES_PER_MAPPING_PER_RUN; pageNumber++) {
        const page = await getRoyalMailOrdersPage(apiKey, {
          pageSize: PAGE_SIZE,
          startDateTime: startDate.toISOString(),
          endDateTime: end.toISOString(),
          continuationToken,
        });
        summary.pagesRead++;
        summary.ordersRead += page.orders.length;
        for (const royalOrder of page.orders) {
          const reference = typeof royalOrder.orderReference === 'string' ? royalOrder.orderReference.trim() : '';
          const tracking = (royalOrder.packages?.length === 1
            ? royalOrder.packages[0]?.trackingNumber
            : royalOrder.packages?.length ? null : royalOrder.trackingNumber) || '';

          // Click & Drop can provide tracking while omitting shippedOn and
          // manifestedOn. Continue only with an exact order reference + tracking;
          // the planner then permits timestamp-free import only for orders that
          // eBay authoritatively confirms are fully fulfilled.
          const missingShippedOn = !royalOrder.shippedOn;
          if (missingShippedOn) {
            summary.ordersMissingShippedOn++;
            if (tracking.trim() && reference) {
              summary.manifestedWithTrackingMissingShippedOn++;
            } else {
              continue;
            }
          } else {
            summary.shippedOrdersSeen++;
          }
          if (!reference || !tracking.trim()) {
            summary.heldForReview++;
            continue;
          }

          // Exact match only. Do not prepend, normalize, or synthesize an eBay order ID.
          const { data: localOrders, error: localError } = await admin.from('orders')
            .select('id,external_order_id,order_number,tracking_number')
            .eq('organization_id', mapping.organization_id)
            .eq('marketplace_account_id', account!.id)
            .eq('sales_source', 'EBAY')
            .eq('data_environment', 'PRODUCTION')
            .eq('external_order_id', reference)
            .limit(2);
          if (localError || !localOrders || localOrders.length !== 1 ||
              localOrders[0].external_order_id !== reference) {
            summary.heldForReview++;
            continue;
          }
          if (missingShippedOn) summary.exactLocalOrderMatchesMissingShippedOn++;
          if (localOrders[0].tracking_number && localOrders[0].tracking_number !== tracking.trim()) {
            summary.heldForReview++;
            continue;
          }

          const ebayLookup = await getEbayOrderForTracking(readToken, reference);
          if (ebayLookup.status !== 'FOUND') {
            summary.heldForReview++;
            continue;
          }
          const plan = planRoyalMailTrackingSync(royalOrder, ebayLookup.order);
          if (plan.status !== 'READY') {
            summary.heldForReview++;
            continue;
          }

          // Reuse an existing Royal Mail shipment row if this exact Click & Drop
          // order was already imported. Never overwrite a different tracking number.
          const { data: prior, error: priorError } = await admin.from('order_shipments')
            .select('id,tracking_number,royal_mail_order_identifier')
            .eq('organization_id', mapping.organization_id)
            .eq('royal_mail_connection_id', connection!.id)
            .eq('royal_mail_order_identifier', royalOrder.orderIdentifier)
            .maybeSingle();
          if (priorError) {
            summary.heldForReview++;
            continue;
          }
          let shipmentId = prior?.id as string | undefined;
          if (prior && prior.tracking_number !== plan.trackingNumber) {
            summary.heldForReview++;
            continue;
          }
          if (!prior) {
            // Reuse a matching shipment created manually before automatic import.
            const { data: sameOrderShipments, error: sameOrderError } = await admin.from('order_shipments')
              .select('id,tracking_number,royal_mail_order_identifier')
              .eq('organization_id', mapping.organization_id)
              .eq('order_id', localOrders[0].id)
              .limit(10);
            if (sameOrderError) {
              summary.heldForReview++;
              continue;
            }
            const sameTracking = (sameOrderShipments || []).filter((row: any) => row.tracking_number === plan.trackingNumber);
            const conflicting = (sameOrderShipments || []).some((row: any) =>
              row.tracking_number && row.tracking_number !== plan.trackingNumber);
            if (sameTracking.length > 1 || (!sameTracking.length && conflicting)) {
              summary.heldForReview++;
              continue;
            }
            if (sameTracking.length === 1) {
              shipmentId = sameTracking[0].id;
              const { error: linkError } = await admin.from('order_shipments').update({
                royal_mail_order_identifier: royalOrder.orderIdentifier,
                royal_mail_order_reference: reference,
                royal_mail_connection_id: connection!.id,
                seller_profile_id: mapping.seller_profile_id,
                ebay_tracking_sync_status: 'PENDING',
              }).eq('id', shipmentId).eq('organization_id', mapping.organization_id);
              if (linkError) {
                summary.heldForReview++;
                continue;
              }
              summary.alreadyImported++;
            }
          }
          if (!shipmentId) {
            const { data: inserted, error: insertError } = await admin.from('order_shipments').insert({
              organization_id: mapping.organization_id,
              order_id: localOrders[0].id,
              seller_profile_id: mapping.seller_profile_id,
              royal_mail_connection_id: connection!.id,
              royal_mail_order_identifier: royalOrder.orderIdentifier,
              royal_mail_order_reference: reference,
              carrier: 'ROYAL_MAIL',
              tracking_number: plan.trackingNumber,
              status: 'SHIPPED',
              shipped_at: plan.shippedDate,
              data_environment: 'PRODUCTION',
              ebay_tracking_sync_status: 'PENDING',
              ebay_order_fulfillment_status: plan.ebayOrderFulfillmentStatus,
            }).select('id').single();
            if (insertError || !inserted) {
              // A concurrent scheduled invocation may have inserted this order.
              const { data: raced } = await admin.from('order_shipments')
                .select('id,tracking_number').eq('organization_id', mapping.organization_id)
                .eq('royal_mail_connection_id', connection!.id)
                .eq('royal_mail_order_identifier', royalOrder.orderIdentifier).maybeSingle();
              if (!raced || raced.tracking_number !== plan.trackingNumber) {
                summary.heldForReview++;
                continue;
              }
              shipmentId = raced.id;
              summary.alreadyImported++;
            } else {
              shipmentId = inserted.id;
              summary.shipmentsImported++;
            }
          } else if (prior) {
            summary.alreadyImported++;
          }

          const { error: fulfillmentStateError } = await admin.from('order_shipments').update({
            ebay_order_fulfillment_status: plan.ebayOrderFulfillmentStatus,
          }).eq('id', shipmentId).eq('organization_id', mapping.organization_id);
          if (fulfillmentStateError) {
            summary.heldForReview++;
            continue;
          }

          // Keep the eBay order's tracking fields in step with the imported
          // Royal Mail shipment, even when write authorization still needs renewal.
          await admin.from('orders').update({
            carrier: 'ROYAL_MAIL', tracking_number: plan.trackingNumber,
          }).eq('id', localOrders[0].id).eq('organization_id', mapping.organization_id);

          // If eBay already marks this order fully fulfilled, Click & Drop's
          // tracking is still imported locally, but we must not create a second
          // fulfillment record on eBay. Preserve the seller's existing state.
          if (!plan.ebayUploadAllowed) {
            await admin.from('order_shipments').update({
              ebay_tracking_sync_status: 'NOT_REQUIRED',
              ebay_tracking_sync_error: null,
            }).eq('id', shipmentId).eq('organization_id', mapping.organization_id);
            continue;
          }
          // eBay writes require a real Royal Mail dispatch timestamp. A
          // manifest-only record is imported locally only for already-fulfilled
          // eBay orders, so it must never reach this upload path.
          if (!plan.shippedDate) {
            summary.heldForReview++;
            continue;
          }

          // A single seller-scoped token is reused for this mapping's bounded page.
          // If write scope is absent, the Royal Mail shipment is still imported,
          // but the eBay upload is held and visibly marked for reauthorization.
          if (!writeToken) {
            const requiresReauth = writeAuthUnavailable === 'REAUTH_REQUIRED';
            await admin.from('order_shipments').update({
              ebay_tracking_sync_status: requiresReauth ? 'REAUTH_REQUIRED' : 'FAILED',
              ebay_tracking_sync_error: requiresReauth ? 'EBAY_FULFILLMENT_WRITE_SCOPE_REQUIRED' : 'EBAY_AUTHORIZATION_UNAVAILABLE',
            }).eq('id', shipmentId).eq('organization_id', mapping.organization_id);
            if (requiresReauth) summary.reauthorizationRequired++;
            else summary.heldForReview++;
            continue;
          }

          const upload = await uploadEbayShippingTracking(
            writeToken, plan.orderId, plan.trackingNumber, plan.lineItems, plan.shippedDate,
          );
          if (upload.status === 'CREATED' || upload.status === 'ALREADY_EXISTS') {
            await admin.from('order_shipments').update({
              ebay_fulfillment_id: upload.fulfillmentId,
              ebay_tracking_sync_status: 'SUCCESS',
              ebay_tracking_sync_error: null,
              tracking_last_synced_at: new Date().toISOString(),
            }).eq('id', shipmentId).eq('organization_id', mapping.organization_id);
            await admin.from('orders').update({
              carrier: 'ROYAL_MAIL', tracking_number: plan.trackingNumber,
            }).eq('id', localOrders[0].id).eq('organization_id', mapping.organization_id);
            if (upload.status === 'CREATED') summary.ebayUploadsCreated++;
            else summary.ebayUploadsAlreadyPresent++;
          } else {
            const failureCode = upload.status === 'FAILED' ? upload.code : 'EXISTING_FULFILLMENT_CONFLICT';
            const requiresAuth = failureCode === 'AUTH_REQUIRED' || failureCode === 'WRITE_SCOPE_REQUIRED';
            await admin.from('order_shipments').update({
              ebay_tracking_sync_status: requiresAuth ? 'REAUTH_REQUIRED' : 'FAILED',
              ebay_tracking_sync_error: failureCode,
            }).eq('id', shipmentId).eq('organization_id', mapping.organization_id);
            if (requiresAuth) summary.reauthorizationRequired++;
            else summary.heldForReview++;
          }
        }
        continuationToken = page.continuationToken || undefined;
        const { error: cursorWriteError } = await admin.from('royal_mail_sync_cursors').upsert({
          mapping_id: mapping.id,
          organization_id: mapping.organization_id,
          window_start_at: startDate.toISOString(),
          window_end_at: end.toISOString(),
          continuation_token: continuationToken || null,
          last_completed_at: continuationToken ? (savedCursor?.last_completed_at || null) : end.toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'mapping_id' });
        if (cursorWriteError) throw new Error('ROYAL_MAIL_CURSOR_WRITE_FAILED');
        if (!continuationToken) break;
      }
      console.info('Royal Mail seller tracking sync metrics.', {
        marketplaceAccountId: mapping.marketplace_account_id,
        mappingId: mapping.id,
        ordersRead: summary.ordersRead - mappingMetricsBefore.ordersRead,
        shippedOrdersSeen: summary.shippedOrdersSeen - mappingMetricsBefore.shippedOrdersSeen,
        ordersMissingShippedOn: summary.ordersMissingShippedOn - mappingMetricsBefore.ordersMissingShippedOn,
        manifestedWithTrackingMissingShippedOn: summary.manifestedWithTrackingMissingShippedOn - mappingMetricsBefore.manifestedWithTrackingMissingShippedOn,
        exactLocalOrderMatchesMissingShippedOn: summary.exactLocalOrderMatchesMissingShippedOn - mappingMetricsBefore.exactLocalOrderMatchesMissingShippedOn,
        imported: summary.shipmentsImported - mappingMetricsBefore.shipmentsImported,
        alreadyImported: summary.alreadyImported - mappingMetricsBefore.alreadyImported,
        heldForReview: summary.heldForReview - mappingMetricsBefore.heldForReview,
        reauthorizationRequired: summary.reauthorizationRequired - mappingMetricsBefore.reauthorizationRequired,
        ebayUploadsCreated: summary.ebayUploadsCreated - mappingMetricsBefore.ebayUploadsCreated,
        ebayUploadsAlreadyPresent: summary.ebayUploadsAlreadyPresent - mappingMetricsBefore.ebayUploadsAlreadyPresent,
        pagesRead: summary.pagesRead - mappingMetricsBefore.pagesRead,
        mappingErrors: summary.mappingErrors - mappingMetricsBefore.mappingErrors,
      });
    } catch (syncError) {
      summary.mappingErrors++;
      const safeCode = syncError instanceof Error && syncError.message.includes('EBAY_FULFILLMENT_WRITE_SCOPE_REQUIRED')
        ? 'WRITE_SCOPE_REQUIRED' : 'ROYAL_MAIL_SYNC_FAILED';
      console.warn('Royal Mail seller sync failed safely.', {
        marketplaceAccountId: mapping.marketplace_account_id,
        mappingId: mapping.id,
        mappingErrors: 1,
        code: safeCode,
      });
    } finally {
      apiKey = '';
      readToken = '';
      writeToken = '';
    }
  }

  console.info('Royal Mail tracking sync completed.', summary);
  return summary;
}
