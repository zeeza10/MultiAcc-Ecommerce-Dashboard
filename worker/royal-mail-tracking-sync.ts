import { createServiceClient, decryptEbayValue } from './ebay-security';
import { getRoyalMailOrdersPage } from './royal-mail-client';
import type { RoyalMailOrder } from './royal-mail-client';
import { getEbayOrderForTracking } from './ebay-order-lookup';
import { planRoyalMailTrackingSync } from './royal-mail-tracking-sync-planner';
import {
  getSellerAccessTokenForRoyalMailRead,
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
  marketplace: string; environment: string; is_demo: boolean;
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

const PAGE_SIZE = 100;
// After the initial account-wide scan, continue from the last successful sync
// with a one-day overlap.
const INCREMENTAL_OVERLAP_DAYS = 1;

export type RoyalMailDispatchStatus = 'NOT_DISPATCHED' | 'MANIFESTED' | 'DISPATCHED';

/** Prefer the most advanced provider timestamp; a manifest is not a dispatch. */
export function getRoyalMailDispatchStatus(order: Pick<RoyalMailOrder, 'shippedOn' | 'manifestedOn'>): RoyalMailDispatchStatus {
  const hasValidTimestamp = (value: string | null | undefined) =>
    typeof value === 'string' && Number.isFinite(Date.parse(value));
  if (hasValidTimestamp(order.shippedOn)) return 'DISPATCHED';
  if (hasValidTimestamp(order.manifestedOn)) return 'MANIFESTED';
  return 'NOT_DISPATCHED';
}

export function getRoyalMailShippedDate(order: Pick<RoyalMailOrder, 'shippedOn'>): string | null {
  return typeof order.shippedOn === 'string' && Number.isFinite(Date.parse(order.shippedOn))
    ? new Date(order.shippedOn).toISOString()
    : null;
}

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
    account.environment === 'PRODUCTION' && account.is_demo === false
  );
}

/**
 * Imports every exact-reference Click & Drop order for an eligible mapped seller,
 * including orders without tracking or a dispatch timestamp. It never creates labels,
 * applies postage, changes Royal Mail orders, or touches the 3PL shipping flow.
 * eBay is read-only here. Seller-triggered upload is a separate authenticated action.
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
      admin.from('marketplace_accounts').select('id,organization_id,seller_profile_id,marketplace,environment,is_demo')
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
    try {
      apiKey = await decryptEbayValue(connection!.credential_ciphertext, env);
      // Royal Mail ingestion must not depend on eBay OAuth being available.
      // eBay read access is attempted lazily per matched order; failure leaves
      // the shipment locally visible with UNKNOWN fulfilment and no upload permission.
      const { data: savedCursor, error: cursorReadError } = await admin.from('royal_mail_sync_cursors')
        .select('window_start_at,window_end_at,continuation_token,last_completed_at')
        .eq('mapping_id', mapping.id).eq('organization_id', mapping.organization_id).maybeSingle();
      if (cursorReadError) throw new Error('ROYAL_MAIL_CURSOR_READ_FAILED');
      // A null last_completed_at means the initial account-wide history scan has
      // not finished. Royal Mail's GET /orders supports optional date filters;
      // omitting them avoids silently narrowing the first import to a recent
      // window and lets its continuation token walk the complete account history.
      const initialHistoryScan = !savedCursor?.last_completed_at;
      const end = savedCursor?.continuation_token && savedCursor.window_end_at
        ? new Date(savedCursor.window_end_at)
        : new Date();
      const startDate = initialHistoryScan
        ? new Date('2000-01-01T00:00:00.000Z')
        : new Date(Date.parse(savedCursor!.last_completed_at!) - INCREMENTAL_OVERLAP_DAYS * 24 * 60 * 60 * 1000);
      if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(end.getTime()) || startDate >= end) {
        throw new Error('ROYAL_MAIL_SYNC_WINDOW_INVALID');
      }
      let continuationToken = savedCursor?.continuation_token || undefined;
      const mappingMetricsBefore = { ...summary };
      // Continue through several bounded pages in one cron invocation so a
      // shared Click & Drop account does not make a mapped seller wait hours
      // behind orders belonging to other sales channels/sellers.
      const MAX_PAGES_PER_MAPPING_PER_RUN = 5;
      for (let pageNumber = 0; pageNumber < MAX_PAGES_PER_MAPPING_PER_RUN; pageNumber++) {
        const page = await getRoyalMailOrdersPage(apiKey, {
          pageSize: PAGE_SIZE,
          // Keep the same unfiltered query while walking the initial history
          // token chain. Apply date filters only after the first scan completes.
          ...(initialHistoryScan ? {} : {
            startDateTime: startDate.toISOString(),
            endDateTime: end.toISOString(),
          }),
          continuationToken,
        });
        summary.pagesRead++;
        summary.ordersRead += page.orders.length;
        const pageDiagnostics = {
          marketplaceAccountId: mapping.marketplace_account_id,
          pageNumber: pageNumber + 1,
          pageOrderCount: page.orders.length,
          continuationAvailable: Boolean(page.continuationToken),
          initialHistoryScan,
          requestedStartDateTime: initialHistoryScan ? null : startDate.toISOString(),
          requestedEndDateTime: end.toISOString(),
          ordersWithReference: page.orders.filter(order => Boolean(order.orderReference?.trim())).length,
          ordersWithTracking: page.orders.filter(order => Boolean(
            order.packages?.length === 1 ? order.packages[0]?.trackingNumber : order.packages?.length ? null : order.trackingNumber
          )).length,
          ordersWithShippedOn: page.orders.filter(order => Boolean(order.shippedOn)).length,
          oldestCreatedOn: page.orders.map(order => order.createdOn).filter(Boolean).sort()[0] || null,
          newestCreatedOn: page.orders.map(order => order.createdOn).filter(Boolean).sort().slice(-1)[0] || null,
        };
        console.info('Royal Mail API orders page received.', pageDiagnostics);
        for (const royalOrder of page.orders) {
          const reference = typeof royalOrder.orderReference === 'string' ? royalOrder.orderReference.trim() : '';
          const tracking = (royalOrder.packages?.length === 1
            ? royalOrder.packages[0]?.trackingNumber
            : royalOrder.packages?.length ? null : royalOrder.trackingNumber) || '';

          // Import every exact-reference order, including orders that have not
          // yet been dispatched or do not have a tracking number. Dispatch state
          // is stored separately from eBay fulfillment state.
          const missingShippedOn = !royalOrder.shippedOn;
          if (missingShippedOn) summary.ordersMissingShippedOn++;
          else summary.shippedOrdersSeen++;
          if (missingShippedOn && tracking.trim() && reference) {
            summary.manifestedWithTrackingMissingShippedOn++;
          }
          if (!reference) {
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
          if (tracking.trim() && localOrders[0].tracking_number && localOrders[0].tracking_number !== tracking.trim()) {
            summary.heldForReview++;
            continue;
          }

          // An exact-reference Royal Mail order must remain visible even when
          // the eBay read API cannot currently confirm payment/fulfilment state.
          // Exact seller-scoped local order matching above is still mandatory.
          // If eBay state is not verified, it remains NULL; the manual upload
          // endpoint must revalidate eBay before allowing any write.
          let plan: {
            status: 'READY' | 'REVIEW';
            orderId?: string;
            trackingNumber?: string;
            shippedDate?: string | null;
            lineItems?: any[];
            ebayUploadAllowed?: boolean;
            ebayOrderFulfillmentStatus?: 'FULFILLED' | 'NOT_STARTED' | null;
          };
          let observedEbayFulfillmentStatus: 'FULFILLED' | 'NOT_STARTED' | null = null;
          try {
            if (!readToken) readToken = await getSellerAccessTokenForRoyalMailRead(env, account!);
            const ebayLookup = await getEbayOrderForTracking(readToken, reference);
            if (ebayLookup.status === 'FOUND') {
              const hasLineItems = ebayLookup.order.lineItems.length > 0;
              const allFulfilled = hasLineItems &&
                ebayLookup.order.orderFulfillmentStatus === 'FULFILLED' &&
                ebayLookup.order.lineItems.every(item => item.lineItemFulfillmentStatus === 'FULFILLED');
              const allNotStarted = hasLineItems &&
                ebayLookup.order.orderFulfillmentStatus === 'NOT_STARTED' &&
                ebayLookup.order.lineItems.every(item => item.lineItemFulfillmentStatus === 'NOT_STARTED');
              observedEbayFulfillmentStatus = allFulfilled ? 'FULFILLED' : allNotStarted ? 'NOT_STARTED' : null;
              const candidate = planRoyalMailTrackingSync(royalOrder, ebayLookup.order);
              plan = candidate.status === 'READY' ? candidate : { status: 'REVIEW' };
            } else {
              plan = { status: 'REVIEW' };
            }
          } catch {
            plan = { status: 'REVIEW' };
          }
          if (plan.status !== 'READY') {
            // Royal Mail remains the source of truth for its own order record.
            // A temporary eBay read failure must not hide an exact-reference
            // Royal Mail order; NULL means eBay state was not verified.
            const shippedDate = getRoyalMailShippedDate(royalOrder);
            plan = {
              status: 'READY',
              orderId: reference,
              ...(tracking.trim() ? { trackingNumber: tracking.trim() } : {}),
              shippedDate,
              lineItems: [],
              ebayUploadAllowed: false,
              ebayOrderFulfillmentStatus: observedEbayFulfillmentStatus,
            };
            summary.heldForReview++;
          }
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
          if (prior && prior.tracking_number && plan.trackingNumber && prior.tracking_number !== plan.trackingNumber) {
            summary.heldForReview++;
            continue;
          }
          if (!prior && plan.trackingNumber) {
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
              tracking_number: plan.trackingNumber || null,
              status: plan.shippedDate ? 'SHIPPED' : 'PENDING',
              shipped_at: plan.shippedDate,
              royal_mail_dispatch_status: getRoyalMailDispatchStatus(royalOrder),
              data_environment: 'PRODUCTION',
              ebay_tracking_sync_status: plan.trackingNumber ? 'PENDING' : 'NOT_REQUESTED',
              ebay_order_fulfillment_status: plan.ebayOrderFulfillmentStatus || null,
            }).select('id').single();
            if (insertError || !inserted) {
              // A concurrent scheduled invocation may have inserted this order.
              const { data: raced } = await admin.from('order_shipments')
                .select('id,tracking_number').eq('organization_id', mapping.organization_id)
                .eq('royal_mail_connection_id', connection!.id)
                .eq('royal_mail_order_identifier', royalOrder.orderIdentifier).maybeSingle();
              if (!raced || (raced.tracking_number || null) !== (plan.trackingNumber || null)) {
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
            ...(plan.trackingNumber ? { tracking_number: plan.trackingNumber, ebay_tracking_sync_status: 'PENDING' } : {}),
            ...(plan.ebayOrderFulfillmentStatus ? { ebay_order_fulfillment_status: plan.ebayOrderFulfillmentStatus } : {}),
            royal_mail_dispatch_status: royalOrder.manifestedOn ? 'MANIFESTED' : royalOrder.shippedOn ? 'DISPATCHED' : 'NOT_DISPATCHED',
            ...(plan.shippedDate ? { shipped_at: plan.shippedDate, status: 'SHIPPED' } : {}),
          }).eq('id', shipmentId).eq('organization_id', mapping.organization_id);
          if (fulfillmentStateError) {
            summary.heldForReview++;
            continue;
          }

          // Keep the eBay order's tracking fields in step with the imported
          // Royal Mail shipment, even when write authorization still needs renewal.
          if (plan.trackingNumber) {
            await admin.from('orders').update({
              carrier: 'ROYAL_MAIL', tracking_number: plan.trackingNumber,
            }).eq('id', localOrders[0].id).eq('organization_id', mapping.organization_id);
          }

          // Import is read-only with respect to eBay. Upload is an explicit
          // user action from the shipment row; the scheduled worker never writes
          // a fulfillment to eBay.
          await admin.from('order_shipments').update({
            ebay_tracking_sync_status: (plan.trackingNumber || prior?.tracking_number) ? 'PENDING' : 'NOT_REQUESTED',
            ebay_tracking_sync_error: null,
          }).eq('id', shipmentId).eq('organization_id', mapping.organization_id);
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
    }
  }

  console.info('Royal Mail tracking sync completed.', summary);
  return summary;
}
