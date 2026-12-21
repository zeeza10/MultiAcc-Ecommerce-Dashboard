import type { EbayOrderForTracking } from './ebay-order-lookup';
import type { RoyalMailOrder } from './royal-mail-client';
import { resolveSinglePackageTracking } from './royal-mail-tracking-matcher';
import type { EbayFulfillmentLineItem } from './ebay-fulfillment-client';

export type RoyalMailTrackingSyncPlan =
  | { status: 'READY'; orderId: string; trackingNumber: string; shippedDate: string | null; lineItems: EbayFulfillmentLineItem[]; ebayUploadAllowed: boolean; ebayOrderFulfillmentStatus: 'FULFILLED' | 'NOT_STARTED' }
  | { status: 'MISSING_REFERENCE' | 'ORDER_REFERENCE_MISMATCH' | 'PAYMENT_NOT_CONFIRMED' | 'FULFILLMENT_REVIEW' | 'NOT_DISPATCHED' | 'TRACKING_NOT_AVAILABLE' | 'MULTI_PACKAGE_REVIEW' | 'INVALID_EBAY_LINE_ITEMS' };

/**
 * Produces a fail-closed plan for one already-mapped seller's Royal Mail order.
 * The caller must scope the Royal Mail connection and eBay order to the same
 * organization + seller mapping before calling this function.
 *
 * Click & Drop's orderReference is required to equal the eBay orderId exactly.
 * This relationship must be confirmed against the seller's real Click & Drop
 * data before enabling automatic uploads for that connection.
 */
export function planRoyalMailTrackingSync(
  royalMailOrder: RoyalMailOrder,
  ebayOrder: EbayOrderForTracking,
): RoyalMailTrackingSyncPlan {
  const reference = typeof royalMailOrder.orderReference === 'string'
    ? royalMailOrder.orderReference.trim()
    : '';
  if (!reference) return { status: 'MISSING_REFERENCE' };
  if (reference !== ebayOrder.orderId) return { status: 'ORDER_REFERENCE_MISMATCH' };

  if (ebayOrder.orderPaymentStatus !== 'PAID') {
    return { status: 'PAYMENT_NOT_CONFIRMED' };
  }

  // Click & Drop is commonly dispatched after the seller has already marked
  // the eBay order shipped. In that case eBay reports FULFILLED even when the
  // local order has no tracking. Import Royal Mail tracking locally, but do not
  // attempt a second eBay fulfillment write. Unknown/partial states stay held.
  if (!ebayOrder.lineItems.length) return { status: 'FULFILLMENT_REVIEW' };
  const allNotStarted = ebayOrder.orderFulfillmentStatus === 'NOT_STARTED'
    && ebayOrder.lineItems.every(item => item.lineItemFulfillmentStatus === 'NOT_STARTED');
  const allFulfilled = ebayOrder.orderFulfillmentStatus === 'FULFILLED'
    && ebayOrder.lineItems.every(item => item.lineItemFulfillmentStatus === 'FULFILLED');
  if (!allNotStarted && !allFulfilled) return { status: 'FULFILLMENT_REVIEW' };

  const resolution = resolveSinglePackageTracking(royalMailOrder, ebayOrder.lineItems, allFulfilled);
  if (resolution.status !== 'READY') return resolution;

  return {
    status: 'READY',
    orderId: ebayOrder.orderId,
    trackingNumber: resolution.trackingNumber,
    shippedDate: resolution.shippedDate,
    lineItems: resolution.lineItems,
    ebayUploadAllowed: allNotStarted,
    ebayOrderFulfillmentStatus: allFulfilled ? 'FULFILLED' : 'NOT_STARTED',
  };
}
