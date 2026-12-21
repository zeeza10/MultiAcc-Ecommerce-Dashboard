import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uploadEbayShippingTracking } from './ebay-fulfillment-client';

const lineItems = [{ lineItemId: 'line-1', quantity: 1 }];
const shippedDate = '2026-12-16T10:00:00Z';

test('uploads Royal Mail tracking only after checking existing fulfillments', async () => {
  const calls: Array<{ method: string; url: string; body?: string }> = [];
  const result = await uploadEbayShippingTracking('seller-token', 'ORDER/123', 'RM123456789GB', lineItems, shippedDate, async (input, init) => {
    calls.push({ method: String(init?.method), url: String(input), body: typeof init?.body === 'string' ? init.body : undefined });
    if (init?.method === 'GET') return Response.json({ fulfillments: [] });
    return new Response(null, { status: 201, headers: { Location: 'https://api.ebay.com/sell/fulfillment/v1/order/x/shipping_fulfillment/FUL-1' } });
  });
  assert.equal(result.status, 'CREATED');
  assert.equal(result.fulfillmentId, 'FUL-1');
  assert.equal(calls.length, 2);
  const payload = JSON.parse(calls[1].body || '{}');
  assert.equal(payload.shippingCarrierCode, 'ROYAL_MAIL');
  assert.equal(payload.trackingNumber, 'RM123456789GB');
  assert.equal(payload.lineItems[0].lineItemId, 'line-1');
  assert.equal(calls[0].url, calls[1].url);
});

test('does not duplicate an existing matching tracking number', async () => {
  let postCalled = false;
  const result = await uploadEbayShippingTracking('token', 'ORDER-1', 'RM123456789GB', lineItems, shippedDate, async (_input, init) => {
    if (init?.method === 'POST') postCalled = true;
    return Response.json({ fulfillments: [{ fulfillmentId: 'FUL-EXISTING', shipmentTrackingNumber: 'RM123456789GB', lineItems: [{ lineItemId: 'line-1', quantity: 1 }] }] });
  });
  assert.deepEqual(result, { status: 'ALREADY_EXISTS', fulfillmentId: 'FUL-EXISTING' });
  assert.equal(postCalled, false);
});

test('does not add a second fulfillment when another tracking number already exists', async () => {
  let postCalled = false;
  const result = await uploadEbayShippingTracking('token', 'ORDER-1', 'RM-NEW', lineItems, shippedDate, async (_input, init) => {
    if (init?.method === 'POST') postCalled = true;
    return Response.json({ fulfillments: [{ shipmentTrackingNumber: 'OTHER-TRACKING', lineItems: [{ lineItemId: 'line-1', quantity: 1 }] }] });
  });
  assert.deepEqual(result, { status: 'EXISTING_FULFILLMENT_CONFLICT' });
  assert.equal(postCalled, false);
});

test('corrects tracking on the same existing package only when explicitly authorized', async () => {
  const methods: string[] = [];
  const result = await uploadEbayShippingTracking('token', 'ORDER-1', 'RM-NEW', lineItems, shippedDate, async (_input, init) => {
    methods.push(String(init?.method));
    if (init?.method === 'GET') return Response.json({
      fulfillments: [{ fulfillmentId: 'FUL-EXISTING', shipmentTrackingNumber: 'RM-OLD', lineItems: [{ lineItemId: 'line-1', quantity: 1 }] }],
    });
    return new Response(null, { status: 201, headers: { Location: 'https://api.ebay.com/sell/fulfillment/v1/order/x/shipping_fulfillment/FUL-UPDATED' } });
  }, true);
  assert.deepEqual(methods, ['GET', 'POST']);
  assert.deepEqual(result, { status: 'CREATED', fulfillmentId: 'FUL-UPDATED' });
});

test('does not correct a fulfillment when its line-item package differs', async () => {
  let postCalled = false;
  const result = await uploadEbayShippingTracking('token', 'ORDER-1', 'RM-NEW', lineItems, shippedDate, async (_input, init) => {
    if (init?.method === 'POST') postCalled = true;
    return Response.json({
      fulfillments: [{ shipmentTrackingNumber: 'RM-OLD', lineItems: [{ lineItemId: 'different-line', quantity: 1 }] }],
    });
  }, true);
  assert.deepEqual(result, { status: 'EXISTING_FULFILLMENT_CONFLICT' });
  assert.equal(postCalled, false);
});

test('reports missing eBay write scope without exposing provider body', async () => {
  const result = await uploadEbayShippingTracking('token', 'ORDER-1', 'RM-1', lineItems, shippedDate, async () => new Response('private body', { status: 403 }));
  assert.deepEqual(result, { status: 'FAILED', code: 'WRITE_SCOPE_REQUIRED' });
});

test('rejects invalid line items before calling eBay', async () => {
  let called = false;
  const result = await uploadEbayShippingTracking('token', 'ORDER-1', 'RM-1', [{ lineItemId: '', quantity: 0 }], shippedDate, async () => {
    called = true;
    return Response.json({ fulfillments: [] });
  });
  assert.deepEqual(result, { status: 'FAILED', code: 'INVALID_RESPONSE' });
  assert.equal(called, false);
});
