import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEbayOrderForTracking } from './ebay-order-lookup';

const payload = {
  orderId: 'ORDER-123',
  orderPaymentStatus: 'PAID',
  orderFulfillmentStatus: 'NOT_STARTED',
  lineItems: [
    { lineItemId: 'LINE-1', quantity: 2, lineItemFulfillmentStatus: 'NOT_STARTED' },
    { lineItemId: 'LINE-2', quantity: 1, lineItemFulfillmentStatus: 'NOT_STARTED' },
  ],
};

test('retrieves authoritative line item IDs and quantities from eBay', async () => {
  let requestUrl = '';
  const result = await getEbayOrderForTracking('seller-token', 'ORDER-123', async (input, init) => {
    requestUrl = String(input);
    assert.equal(init?.method, 'GET');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer seller-token');
    return Response.json(payload);
  });
  assert.equal(result.status, 'FOUND');
  assert.equal(requestUrl, 'https://api.ebay.com/sell/fulfillment/v1/order/ORDER-123');
  if (result.status === 'FOUND') {
    assert.equal(result.order.orderPaymentStatus, 'PAID');
    assert.deepEqual(result.order.lineItems, [
      { lineItemId: 'LINE-1', quantity: 2, lineItemFulfillmentStatus: 'NOT_STARTED' },
      { lineItemId: 'LINE-2', quantity: 1, lineItemFulfillmentStatus: 'NOT_STARTED' },
    ]);
  }
});

test('encodes order ID as one path segment', async () => {
  let requestUrl = '';
  await getEbayOrderForTracking('token', 'ORDER/123!x', async input => {
    requestUrl = String(input);
    return Response.json({ ...payload, orderId: 'ORDER/123!x' });
  });
  assert.equal(requestUrl.endsWith('/ORDER%2F123!x'), true);
});

test('maps auth, scope, and missing-order responses safely', async () => {
  for (const [status, code] of [
    [401, 'AUTH_REQUIRED'],
    [403, 'READ_SCOPE_REQUIRED'],
    [404, 'ORDER_NOT_FOUND'],
  ] as const) {
    const result = await getEbayOrderForTracking('token', 'ORDER-123', async () => new Response('private provider body', { status }));
    assert.deepEqual(result, { status: 'FAILED', code });
  }
});

test('rejects mismatched order ID, missing line items, and duplicate line IDs', async () => {
  const mismatch = await getEbayOrderForTracking('token', 'ORDER-123', async () => Response.json({ ...payload, orderId: 'OTHER' }));
  assert.deepEqual(mismatch, { status: 'FAILED', code: 'INVALID_RESPONSE' });
  const missing = await getEbayOrderForTracking('token', 'ORDER-123', async () => Response.json({ ...payload, lineItems: [] }));
  assert.deepEqual(missing, { status: 'FAILED', code: 'INVALID_RESPONSE' });
  const duplicate = await getEbayOrderForTracking('token', 'ORDER-123', async () => Response.json({
    ...payload, lineItems: [payload.lineItems[0], payload.lineItems[0]],
  }));
  assert.deepEqual(duplicate, { status: 'FAILED', code: 'INVALID_RESPONSE' });
});

test('does not leak provider error content and handles malformed JSON', async () => {
  const failed = await getEbayOrderForTracking('token', 'ORDER-123', async () => new Response('secret', { status: 503 }));
  assert.deepEqual(failed, { status: 'FAILED', code: 'PROVIDER_UNAVAILABLE' });
  const malformed = await getEbayOrderForTracking('token', 'ORDER-123', async () => new Response('{', { status: 200 }));
  assert.deepEqual(malformed, { status: 'FAILED', code: 'INVALID_RESPONSE' });
});
