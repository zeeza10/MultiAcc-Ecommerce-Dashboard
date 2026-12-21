export type EbayFulfillmentLineItem = { lineItemId: string; quantity: number };
export type EbayTrackingUploadResult =
  | { status: 'CREATED'; fulfillmentId: string | null }
  | { status: 'ALREADY_EXISTS'; fulfillmentId: string | null }
  | { status: 'EXISTING_FULFILLMENT_CONFLICT' }
  | { status: 'FAILED'; code: 'AUTH_REQUIRED' | 'WRITE_SCOPE_REQUIRED' | 'ORDER_NOT_FOUND' | 'PROVIDER_UNAVAILABLE' | 'INVALID_RESPONSE' };

const API_ROOT = 'https://api.ebay.com/sell/fulfillment/v1';

/**
 * Uploads tracking for one physical package to an eBay order.
 * The caller must provide only the line items physically contained in this package.
 * Existing fulfillments are checked first so retries do not blindly create duplicates.
 */
export async function uploadEbayShippingTracking(
  accessToken: string,
  orderId: string,
  trackingNumber: string,
  lineItems: EbayFulfillmentLineItem[],
  shippedDate: string,
  fetchImpl: typeof fetch = fetch,
  allowReplaceExistingSamePackage = false,
): Promise<EbayTrackingUploadResult> {
  if (!accessToken || !orderId || !trackingNumber || !lineItems.length ||
      lineItems.some(item => !item.lineItemId || !Number.isInteger(item.quantity) || item.quantity < 1) ||
      !Number.isFinite(Date.parse(shippedDate))) {
    return { status: 'FAILED', code: 'INVALID_RESPONSE' };
  }

  const endpoint = `${API_ROOT}/order/${encodeURIComponent(orderId)}/shipping_fulfillment`;
  let existingResponse: Response;
  try {
    existingResponse = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
  } catch {
    return { status: 'FAILED', code: 'PROVIDER_UNAVAILABLE' };
  }
  if (existingResponse.status === 401) return { status: 'FAILED', code: 'AUTH_REQUIRED' };
  if (existingResponse.status === 403) return { status: 'FAILED', code: 'WRITE_SCOPE_REQUIRED' };
  if (existingResponse.status === 404) return { status: 'FAILED', code: 'ORDER_NOT_FOUND' };
  if (!existingResponse.ok) return { status: 'FAILED', code: 'PROVIDER_UNAVAILABLE' };

  let existingPayload: unknown;
  try { existingPayload = await existingResponse.json(); }
  catch { return { status: 'FAILED', code: 'INVALID_RESPONSE' }; }
  if (!existingPayload || typeof existingPayload !== 'object' ||
      !Array.isArray((existingPayload as Record<string, unknown>).fulfillments)) {
    return { status: 'FAILED', code: 'INVALID_RESPONSE' };
  }
  const fulfillments = (existingPayload as { fulfillments: Array<Record<string, unknown>> }).fulfillments;
  if (fulfillments.length > 1) return { status: 'EXISTING_FULFILLMENT_CONFLICT' };
  if (fulfillments.length === 1) {
    const existing = fulfillments[0];
    const existingLines = Array.isArray(existing.lineItems) ? existing.lineItems as Array<Record<string, unknown>> : [];
    const samePackage = existingLines.length === lineItems.length &&
      lineItems.every(expected => existingLines.some(actual =>
        actual.lineItemId === expected.lineItemId && Number(actual.quantity) === expected.quantity));
    if (!samePackage) return { status: 'EXISTING_FULFILLMENT_CONFLICT' };
    const existingTracking = existing.shipmentTrackingNumber ?? existing.trackingNumber;
    if (existingTracking === trackingNumber) {
      return { status: 'ALREADY_EXISTS', fulfillmentId: typeof existing.fulfillmentId === 'string' ? existing.fulfillmentId : null };
    }
    // eBay documents createShippingFulfillment as the correction path for
    // tracking on the same line-item package. Never use it to add another package.
    if (!allowReplaceExistingSamePackage) return { status: 'EXISTING_FULFILLMENT_CONFLICT' };
  } else if (allowReplaceExistingSamePackage) {
    // An already-fulfilled order must have a known package to correct; do not
    // create a new fulfillment when its existing package cannot be identified.
    return { status: 'EXISTING_FULFILLMENT_CONFLICT' };
  }

  let createResponse: Response;
  try {
    createResponse = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        lineItems,
        shippedDate: new Date(shippedDate).toISOString(),
        shippingCarrierCode: 'ROYAL_MAIL',
        trackingNumber,
      }),
    });
  } catch {
    return { status: 'FAILED', code: 'PROVIDER_UNAVAILABLE' };
  }
  if (createResponse.status === 401) return { status: 'FAILED', code: 'AUTH_REQUIRED' };
  if (createResponse.status === 403) return { status: 'FAILED', code: 'WRITE_SCOPE_REQUIRED' };
  if (createResponse.status === 404) return { status: 'FAILED', code: 'ORDER_NOT_FOUND' };
  if (createResponse.status !== 201) return { status: 'FAILED', code: 'PROVIDER_UNAVAILABLE' };

  const location = createResponse.headers.get('Location') || createResponse.headers.get('location');
  const fulfillmentId = location ? decodeURIComponent(location.split('/').filter(Boolean).pop() || '') || null : null;
  return { status: 'CREATED', fulfillmentId };
}
