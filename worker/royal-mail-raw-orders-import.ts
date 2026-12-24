import { createServiceClient, decryptEbayValue } from './ebay-security';
import { getRoyalMailOrdersPage } from './royal-mail-client';
import type { RoyalMailOrder } from './royal-mail-client';
import type { WorkerEnv } from './types';

type Mapping = {
  id: string; organization_id: string; seller_profile_id: string;
  marketplace_account_id: string; royal_mail_connection_id: string;
};
type Connection = {
  id: string; organization_id: string; seller_profile_id: string;
  credential_ciphertext: string; status: string; verified_at: string | null;
};
type Profile = { id: string; organization_id: string; status: string; data_environment: string };
type Account = {
  id: string; organization_id: string; seller_profile_id: string | null;
  marketplace: string; environment: string; is_demo: boolean;
};

const PAGE_SIZE = 100;
const MAX_PAGES_PER_RUN = 5;

function validDate(value: string | null | undefined): string | null {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString() : null;
}

function toRawOrderRow(mapping: Mapping, connection: Connection, order: RoyalMailOrder) {
  const createdOn = validDate(order.createdOn);
  if (!createdOn) throw new Error('ROYAL_MAIL_ORDER_CREATED_DATE_INVALID');
  const packageTracking = order.packages?.length === 1
    ? order.packages[0]?.trackingNumber
    : order.packages?.length ? null : order.trackingNumber;
  return {
    organization_id: mapping.organization_id,
    mapping_id: mapping.id,
    royal_mail_connection_id: connection.id,
    marketplace_account_id: mapping.marketplace_account_id,
    royal_mail_order_identifier: order.orderIdentifier,
    order_reference: typeof order.orderReference === 'string' && order.orderReference.length > 0 ? order.orderReference : null,
    created_on: createdOn,
    order_date: validDate(order.orderDate),
    printed_on: validDate(order.printedOn),
    manifested_on: validDate(order.manifestedOn),
    shipped_on: validDate(order.shippedOn),
    tracking_number: typeof packageTracking === 'string' && packageTracking.trim()
      ? packageTracking.trim() : null,
    packages: order.packages || null,
    raw_order: order.raw || order,
    last_seen_at: new Date().toISOString(),
  };
}

/**
 * Diagnostic/import phase only: reads Royal Mail pages and persists the raw
 * provider orders. It deliberately performs no eBay lookup, order matching,
 * shipment creation, eBay fulfillment upload, or 3PL operation.
 */
export async function runScheduledRoyalMailRawOrdersImport(env: WorkerEnv): Promise<void> {
  if (env.ROYAL_MAIL_TRACKING_SYNC_ENABLED !== 'true') return;
  const allowedAccountIds = new Set((env.ROYAL_MAIL_TRACKING_SYNC_ACCOUNT_IDS || '')
    .split(',').map(value => value.trim()).filter(Boolean));
  if (!allowedAccountIds.size || !env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY ||
      !env.EBAY_TOKEN_ENCRYPTION_KEY) return;

  const admin = createServiceClient(env);
  const { data: mappings, error: mappingsError } = await admin
    .from('seller_shipping_account_mappings')
    .select('id,organization_id,seller_profile_id,marketplace_account_id,royal_mail_connection_id')
    .eq('status', 'ACTIVE')
    .in('marketplace_account_id', Array.from(allowedAccountIds))
    .order('id', { ascending: true });
  if (mappingsError) {
    console.warn('Royal Mail raw import could not load active mappings.');
    return;
  }

  for (const mapping of (mappings || []) as Mapping[]) {
    try {
      const [profileResult, connectionResult, accountResult] = await Promise.all([
        admin.from('seller_shipping_profiles')
          .select('id,organization_id,status,data_environment')
          .eq('id', mapping.seller_profile_id).eq('organization_id', mapping.organization_id).maybeSingle(),
        admin.from('royal_mail_connections')
          .select('id,organization_id,seller_profile_id,credential_ciphertext,status,verified_at')
          .eq('id', mapping.royal_mail_connection_id).eq('organization_id', mapping.organization_id)
          .eq('seller_profile_id', mapping.seller_profile_id).maybeSingle(),
        admin.from('marketplace_accounts')
          .select('id,organization_id,seller_profile_id,marketplace,environment,is_demo')
          .eq('id', mapping.marketplace_account_id).eq('organization_id', mapping.organization_id)
          .eq('seller_profile_id', mapping.seller_profile_id).maybeSingle(),
      ]);
      const profile = profileResult.data as Profile | null;
      const connection = connectionResult.data as Connection | null;
      const account = accountResult.data as Account | null;
      if (profileResult.error || connectionResult.error || accountResult.error ||
          !profile || !connection || !account ||
          profile.organization_id !== mapping.organization_id ||
          connection.organization_id !== mapping.organization_id ||
          account.organization_id !== mapping.organization_id ||
          profile.id !== mapping.seller_profile_id ||
          connection.seller_profile_id !== mapping.seller_profile_id ||
          account.seller_profile_id !== mapping.seller_profile_id ||
          profile.status !== 'ACTIVE' || profile.data_environment !== 'PRODUCTION' ||
          connection.status !== 'CONNECTED' || !connection.verified_at ||
          !['EBAY_UK', 'EBAY_US', 'EBAY_DE'].includes(account.marketplace) ||
          account.environment !== 'PRODUCTION' || account.is_demo !== false) {
        console.warn('Royal Mail raw import skipped an ineligible mapping.', { mappingId: mapping.id });
        continue;
      }

      const apiKey = await decryptEbayValue(connection.credential_ciphertext, env);
      const { data: cursor, error: cursorError } = await admin.from('royal_mail_raw_order_sync_cursors')
        .select('window_end_at,continuation_token,last_completed_at')
        .eq('mapping_id', mapping.id).eq('organization_id', mapping.organization_id).maybeSingle();
      if (cursorError) throw new Error('ROYAL_MAIL_CURSOR_READ_FAILED');

      const initialHistoryScan = !cursor?.last_completed_at;
      const end = cursor?.continuation_token && cursor.window_end_at
        ? new Date(cursor.window_end_at) : new Date();
      const start = initialHistoryScan ? new Date('2000-01-01T00:00:00.000Z')
        : new Date(Date.parse(cursor!.last_completed_at!) - 24 * 60 * 60 * 1000);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) {
        throw new Error('ROYAL_MAIL_SYNC_WINDOW_INVALID');
      }

      let continuationToken = cursor?.continuation_token || undefined;
      let pagesRead = 0;
      let ordersReceived = 0;
      let rowsStored = 0;
      for (let pageIndex = 0; pageIndex < MAX_PAGES_PER_RUN; pageIndex++) {
        const page = await getRoyalMailOrdersPage(apiKey, {
          pageSize: PAGE_SIZE,
          ...(initialHistoryScan ? {} : {
            startDateTime: start.toISOString(),
            endDateTime: end.toISOString(),
          }),
          continuationToken,
        });
        pagesRead++;
        ordersReceived += page.orders.length;
        const rows = page.orders.map(order => toRawOrderRow(mapping, connection!, order));
        if (rows.length) {
          const { error: storeError } = await admin.from('royal_mail_orders').upsert(rows, {
            onConflict: 'mapping_id,royal_mail_order_identifier',
            ignoreDuplicates: false,
          });
          if (storeError) throw new Error('ROYAL_MAIL_RAW_ORDER_PERSIST_FAILED');
          rowsStored += rows.length;
        }

        continuationToken = page.continuationToken || undefined;
        const { error: cursorWriteError } = await admin.from('royal_mail_raw_order_sync_cursors').upsert({
          mapping_id: mapping.id,
          organization_id: mapping.organization_id,
          window_start_at: start.toISOString(),
          window_end_at: end.toISOString(),
          continuation_token: continuationToken || null,
          last_completed_at: continuationToken ? (cursor?.last_completed_at || null) : end.toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'mapping_id' });
        if (cursorWriteError) throw new Error('ROYAL_MAIL_CURSOR_WRITE_FAILED');
        if (!continuationToken) break;
      }

      console.info('Royal Mail raw orders imported without eBay matching.', {
        mappingId: mapping.id,
        marketplaceAccountId: mapping.marketplace_account_id,
        initialHistoryScan,
        pagesRead,
        ordersReceived,
        rowsStored,
        continuationAvailable: Boolean(continuationToken),
      });
    } catch (error) {
      console.warn('Royal Mail raw orders import failed safely.', {
        mappingId: mapping.id,
        code: error instanceof Error ? error.message : 'ROYAL_MAIL_RAW_IMPORT_FAILED',
      });
    }
  }
}
