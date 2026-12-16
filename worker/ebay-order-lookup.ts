export type EbayOrderLineItem = {
  lineItemId: string;
  quantity: number;
  lineItemFulfillmentStatus: string | null;
};

export type EbayOrderForTracking = {
  orderId: string;
  orderPaymentStatus: string | null;
  orderFulfillmentStatus: string | null;
  lineItems: EbayOrderLineItem[];
};

export type EbayOrderLookupResult =
  | { status: 'FOUND'; order: EbayOrderForTracking }
  | { status: 'FAILED'; code: 'AUTH_REQUIRED' | 'READ_SCOPE_REQUIRED' | 'ORDER_NOT_FOUND' | 'PROVIDER_UNAVAILABLE' | 'INVALID_RESPONSE' };

/**
 * Retrieves the authoritative eBay order before tracking upload.
 * The caller must use the OAuth token belonging to the same mapped seller
 * account that owns this order. This is read-only and never creates a shipment.
 */
export async function getEbayOrderForTracking(
  accessToken: string,
  orderId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<EbayOrderLookupResult> {
  if (!accessToken || !orderId || /[\u0000-\u001f\u007f]/.test(orderId)) {
    return { status: 'FAILED', code: 'INVALID_RESPONSE' };
  }

  let response: Response;
  try {
    response = await fetchImpl(
      `https://api.ebay.com/sell/fulfillment/v1/order/${encodeURIComponent(orderId)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      },
    );
  } catch {
    return { status: 'FAILED', code: 'PROVIDER_UNAVAILABLE' };
  }

  if (response.status === 401) return { status: 'FAILED', code: 'AUTH_REQUIRED' };
  if (response.status === 403) return { status: 'FAILED', code: 'READ_SCOPE_REQUIRED' };
  if (response.status === 404) return { status: 'FAILED', code: 'ORDER_NOT_FOUND' };
  if (!response.ok) return { status: 'FAILED', code: 'PROVIDER_UNAVAILABLE' };

  let payload: unknown;
  try { payload = await response.json(); }
  catch { return { status: 'FAILED', code: 'INVALID_RESPONSE' }; }

  if (!payload || typeof payload !== 'object') {
    return { status: 'FAILED', code: 'INVALID_RESPONSE' };
  }

  const record = payload as Record<string, unknown>;
  if (record.orderId !== orderId || !Array.isArray(record.lineItems) || record.lineItems.length === 0) {
    return { status: 'FAILED', code: 'INVALID_RESPONSE' };
  }

  const seen = new Set<string>();
  const lineItems: EbayOrderLineItem[] = [];
  for (const value of record.lineItems) {
    if (!value || typeof value !== 'object') return { status: 'FAILED', code: 'INVALID_RESPONSE' };
    const item = value as Record<string, unknown>;
    if (typeof item.lineItemId !== 'string' || !item.lineItemId.trim()
      || !Number.isSafeInteger(item.quantity) || Number(item.quantity) < 1
      || seen.has(item.lineItemId)) {
      return { status: 'FAILED', code: 'INVALID_RESPONSE' };
    }
    seen.add(item.lineItemId);
    lineItems.push({
      lineItemId: item.lineItemId,
      quantity: Number(item.quantity),
      lineItemFulfillmentStatus: typeof item.lineItemFulfillmentStatus === 'string'
        ? item.lineItemFulfillmentStatus : null,
    });
  }

  return {
    status: 'FOUND',
    order: {
      orderId,
      orderPaymentStatus: typeof record.orderPaymentStatus === 'string' ? record.orderPaymentStatus : null,
      orderFulfillmentStatus: typeof record.orderFulfillmentStatus === 'string' ? record.orderFulfillmentStatus : null,
      lineItems,
    },
  };
}
