import type { RoyalMailOrder } from './royal-mail-client';
import type { EbayFulfillmentLineItem } from './ebay-fulfillment-client';

export type EbayOrderMatch = {
  externalOrderId: string;
  lineItems: unknown[];
};

export type RoyalMailOrderMatchResult =
  | { status: 'MATCHED'; order: EbayOrderMatch }
  | { status: 'MISSING_REFERENCE' | 'NO_MATCH' | 'AMBIGUOUS_MATCH' };

/**
 * Match only on the exact Click & Drop orderReference == eBay orderId.
 * The caller must first scope candidate orders to the mapped seller account
 * and organization. Buyer/address/SKU fuzzy matching is deliberately forbidden.
 */
export function matchRoyalMailOrderToEbayOrder(
  royalMailOrder: RoyalMailOrder,
  sellerOrders: EbayOrderMatch[],
): RoyalMailOrderMatchResult {
  const reference = typeof royalMailOrder.orderReference === 'string'
    ? royalMailOrder.orderReference.trim()
    : '';
  if (!reference) return { status: 'MISSING_REFERENCE' };

  const matches = sellerOrders.filter(order =>
    typeof order.externalOrderId === 'string' && order.externalOrderId === reference,
  );
  if (matches.length === 0) return { status: 'NO_MATCH' };
  if (matches.length !== 1) return { status: 'AMBIGUOUS_MATCH' };
  return { status: 'MATCHED', order: matches[0] };
}

export type RoyalMailPackageResolution =
  | { status: 'READY'; trackingNumber: string; shippedDate: string | null; lineItems: EbayFulfillmentLineItem[] }
  | { status: 'NOT_DISPATCHED' | 'TRACKING_NOT_AVAILABLE' | 'MULTI_PACKAGE_REVIEW' | 'INVALID_EBAY_LINE_ITEMS' };

/**
 * eBay fulfillment line items are allocated only when Click & Drop reports
 * one physical package. Multiple packages require explicit package contents;
 * this function never guesses which eBay lines belong in each parcel.
 */
export function resolveSinglePackageTracking(
  royalMailOrder: RoyalMailOrder,
  ebayLineItems: unknown[],
  allowTrackingWithoutShippedOnForFulfilledOrder = false,
): RoyalMailPackageResolution {
  const shippedOn = typeof royalMailOrder.shippedOn === 'string' && Number.isFinite(Date.parse(royalMailOrder.shippedOn))
    ? royalMailOrder.shippedOn
    : null;
  // A tracking number may be present even when Click & Drop omits both
  // shippedOn and manifestedOn. Only an authoritative, fully fulfilled eBay
  // order may use this fallback; unfulfilled orders still require shippedOn.
  if (!shippedOn && !allowTrackingWithoutShippedOnForFulfilledOrder) {
    return { status: 'NOT_DISPATCHED' };
  }

  const packages = royalMailOrder.packages || [];
  if (packages.length > 1) return { status: 'MULTI_PACKAGE_REVIEW' };

  const trackingNumber = (packages.length === 1 ? packages[0]?.trackingNumber : null)
    || royalMailOrder.trackingNumber || '';
  if (!trackingNumber.trim()) return { status: 'TRACKING_NOT_AVAILABLE' };

  if (!Array.isArray(ebayLineItems) || ebayLineItems.length === 0) {
    return { status: 'INVALID_EBAY_LINE_ITEMS' };
  }

  const lineItems: EbayFulfillmentLineItem[] = [];
  const seen = new Set<string>();
  for (const value of ebayLineItems) {
    if (!value || typeof value !== 'object') return { status: 'INVALID_EBAY_LINE_ITEMS' };
    const item = value as Record<string, unknown>;
    if (typeof item.lineItemId !== 'string' || !item.lineItemId.trim()
      || !Number.isSafeInteger(item.quantity) || Number(item.quantity) < 1
      || seen.has(item.lineItemId)) {
      return { status: 'INVALID_EBAY_LINE_ITEMS' };
    }
    seen.add(item.lineItemId);
    lineItems.push({ lineItemId: item.lineItemId, quantity: Number(item.quantity) });
  }

  return {
    status: 'READY',
    trackingNumber: trackingNumber.trim(),
    // A manifest date is not a dispatch date. Keep shippedDate null when
    // eBay's authoritative state is already fully fulfilled and Click & Drop
    // supplies tracking + a manifest timestamp but omits shippedOn.
    shippedDate: shippedOn ? new Date(shippedOn).toISOString() : null,
    lineItems,
  };
}
