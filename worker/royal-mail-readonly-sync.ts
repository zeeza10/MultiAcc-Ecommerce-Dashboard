import { createServiceClient, decryptEbayValue } from './ebay-security';
import { getRoyalMailOrdersPage } from './royal-mail-client';
import { getEbayOrderForTracking } from './ebay-order-lookup';
import { planRoyalMailTrackingSync } from './royal-mail-tracking-sync-planner';
import { getSellerAccessTokenForRoyalMailRead } from './routes/marketplace';
import type { WorkerEnv } from './types';

type Mapping = {
  id: string;
  organization_id: string;
  seller_profile_id: string;
  marketplace_account_id: string;
  royal_mail_connection_id: string;
};

type SellerProfile = { id: string; organization_id: string; status: string; data_environment: string };
type RoyalMailConnection = {
  id: string; organization_id: string; seller_profile_id: string;
  credential_ciphertext: string; status: string; verified_at: string | null;
};
type MarketplaceAccount = {
  id: string; organization_id: string; seller_profile_id: string | null;
  marketplace: string; environment: string; is_demo: boolean; auth_status: string;
};

export type RoyalMailReadOnlySyncSummary = {
  mappingsChecked: number;
  connectionsSkipped: number;
  royalMailOrdersRead: number;
  referencesMissing: number;
  localOrdersMatched: number;
  ebayOrdersChecked: number;
  readyForReview: number;
  heldForReview: number;
  pagesTruncated: number;
};

/** Select a deterministic rotating window so mappings beyond the batch limit are not starved. */
export function selectRotatingMappingBatch<T>(
  mappings: T[],
  nowMs: number,
  batchSize = 20,
  intervalMs = 5 * 60 * 1000,
): T[] {
  if (!Number.isFinite(nowMs) || !Number.isInteger(batchSize) || batchSize < 1 ||
      !Number.isFinite(intervalMs) || intervalMs < 1 || mappings.length <= batchSize) {
    return mappings.slice(0, Math.max(0, batchSize));
  }
  const slot = Math.floor(nowMs / intervalMs);
  const start = ((slot * batchSize) % mappings.length + mappings.length) % mappings.length;
  return Array.from({ length: batchSize }, (_, index) => mappings[(start + index) % mappings.length]);
}

/** Fail closed if a mapping crosses an organization or seller-profile boundary. */
export function isEligibleRoyalMailMapping(
  mapping: Mapping,
  profile: SellerProfile | null,
  connection: RoyalMailConnection | null,
  account: MarketplaceAccount | null,
): boolean {
  return Boolean(
    profile && connection && account &&
    mapping.organization_id === profile.organization_id &&
    mapping.organization_id === connection.organization_id &&
    mapping.organization_id === account.organization_id &&
    mapping.seller_profile_id === profile.id &&
    mapping.seller_profile_id === connection.seller_profile_id &&
    mapping.seller_profile_id === account.seller_profile_id &&
    profile.status === 'ACTIVE' &&
    profile.data_environment === 'PRODUCTION' &&
    connection.status === 'CONNECTED' &&
    Boolean(connection.verified_at) &&
    ['EBAY_UK', 'EBAY_US', 'EBAY_DE'].includes(account.marketplace) &&
    account.environment === 'PRODUCTION' &&
    account.is_demo === false &&
    account.auth_status === 'CONNECTED'
  );
}

/**
 * Read-only Royal Mail discovery pass.
 * It never inserts shipments/jobs, updates orders, or uploads tracking to eBay.
 * The feature flag is checked again here as defense in depth.
 */
export async function runScheduledRoyalMailReadOnlySync(env: WorkerEnv): Promise<RoyalMailReadOnlySyncSummary> {
  const summary: RoyalMailReadOnlySyncSummary = {
    mappingsChecked: 0, connectionsSkipped: 0, royalMailOrdersRead: 0,
    referencesMissing: 0, localOrdersMatched: 0, ebayOrdersChecked: 0,
    readyForReview: 0, heldForReview: 0, pagesTruncated: 0,
  };
  if (env.ROYAL_MAIL_READONLY_SYNC_ENABLED !== 'true') return summary;
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || !env.EBAY_TOKEN_ENCRYPTION_KEY) {
    console.warn('Royal Mail read-only sync skipped: secure server configuration is incomplete.');
    return summary;
  }

  const admin = createServiceClient(env);
  const { data: mappings, error: mappingsError } = await admin.from('seller_shipping_account_mappings')
    .select('id,organization_id,seller_profile_id,marketplace_account_id,royal_mail_connection_id')
    .eq('status', 'ACTIVE')
    .order('id', { ascending: true });
  if (mappingsError) {
    console.warn('Royal Mail read-only sync could not load active seller mappings.');
    return summary;
  }
  const activeMappings = (mappings || []) as Mapping[];
  const accountMappingCounts = new Map<string, number>();
  for (const mapping of activeMappings) {
    const key = `${mapping.organization_id}:${mapping.marketplace_account_id}`;
    accountMappingCounts.set(key, (accountMappingCounts.get(key) || 0) + 1);
  }

  // Rotate the 20-mapping window on each five-minute cron slot; stable ordering
  // prevents the first 20 records from permanently starving later sellers.
  const selectedMappings = selectRotatingMappingBatch(activeMappings, Date.now());
  for (const mapping of selectedMappings) {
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
    const connection = connectionResult.data as RoyalMailConnection | null;
    const account = accountResult.data as MarketplaceAccount | null;
    if (profileResult.error || connectionResult.error || accountResult.error ||
        !isEligibleRoyalMailMapping(mapping, profile, connection, account)) {
      summary.connectionsSkipped++;
      continue;
    }

    const accountKey = `${mapping.organization_id}:${mapping.marketplace_account_id}`;
    if ((accountMappingCounts.get(accountKey) || 0) !== 1) {
      // Multiple active Click & Drop mappings for one eBay account are ambiguous.
      summary.connectionsSkipped++;
      continue;
    }

    let apiKey = '';
    let accessToken = '';
    try {
      apiKey = await decryptEbayValue(connection!.credential_ciphertext, env);
      accessToken = await getSellerAccessTokenForRoyalMailRead(env, account);
      const end = new Date();
      const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
      const page = await getRoyalMailOrdersPage(apiKey, {
        pageSize: 100,
        startDateTime: start.toISOString(),
        endDateTime: end.toISOString(),
      });
      apiKey = '';
      summary.royalMailOrdersRead += page.orders.length;
      if (page.continuationToken) summary.pagesTruncated++;

      // Bound authoritative eBay lookups per seller to keep each 5-minute run short.
      let inspected = 0;
      for (const royalOrder of page.orders) {
        if (typeof royalOrder.orderReference !== 'string' || !royalOrder.orderReference.trim()) {
          summary.referencesMissing++;
          continue;
        }
        if (!royalOrder.shippedOn) continue;
        if (inspected >= 10) {
          summary.pagesTruncated++;
          break;
        }
        const { data: localOrders, error: orderError } = await admin.from('orders')
          .select('id,external_order_id')
          .eq('organization_id', mapping.organization_id)
          .eq('marketplace_account_id', account!.id)
          .eq('data_environment', 'PRODUCTION')
          .eq('external_order_id', royalOrder.orderReference.trim())
          .limit(2);
        if (orderError || !localOrders || localOrders.length !== 1) {
          summary.heldForReview++;
          continue;
        }
        summary.localOrdersMatched++;
        inspected++;
        const ebayOrder = await getEbayOrderForTracking(accessToken, royalOrder.orderReference.trim());
        if (ebayOrder.status !== 'FOUND') {
          summary.heldForReview++;
          continue;
        }
        summary.ebayOrdersChecked++;
        const plan = planRoyalMailTrackingSync(royalOrder, ebayOrder.order);
        if (plan.status === 'READY') summary.readyForReview++;
        else summary.heldForReview++;
      }
    } catch (error) {
      summary.connectionsSkipped++;
      const code = error instanceof Error && error.message === 'EBAY_FULFILLMENT_READ_SCOPE_REQUIRED'
        ? 'READ_SCOPE_REQUIRED' : 'READ_ONLY_SYNC_FAILED';
      console.warn('Royal Mail read-only seller scan skipped.', { code });
    } finally {
      // Minimize plaintext credential lifetime in this invocation scope.
      apiKey = '';
      accessToken = '';
    }
  }

  // Counts only: never log order references, tracking numbers, tokens, or addresses.
  console.info('Royal Mail read-only sync completed.', summary);
  return summary;
}
