import type { EbayOrderForTracking } from './ebay-order-lookup';
import type { RoyalMailOrder } from './royal-mail-client';
import { resolveSinglePackageTracking } from './royal-mail-tracking-matcher';
import type { EbayFulfillmentLineItem } from './ebay-fulfillment-client';

export type RoyalMailTrackingSyncPlan =
  | { status: 'READY'; orderId: string; trackingNumber: string; shippedDate: string; lineItems: EbayFulfillmentLineItem[] }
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

  // Require both order-level and every line-level state to be explicitly
  // undispatched. Unknown, partial, or fulfilled orders are held for review.
  if (ebayOrder.orderFulfillmentStatus !== 'NOT_STARTED'
    || !ebayOrder.lineItems.length
    || ebayOrder.lineItems.some(item => item.lineItemFulfillmentStatus !== 'NOT_STARTED')) {
    return { status: 'FULFILLMENT_REVIEW' };
  }

  const resolution = resolveSinglePackageTracking(royalMailOrder, ebayOrder.lineItems);
  if (resolution.status !== 'READY') return resolution;

  return {
    status: 'READY',
    orderId: ebayOrder.orderId,
    trackingNumber: resolution.trackingNumber,
    shippedDate: resolution.shippedDate,
    lineItems: resolution.lineItems,
  };
}
