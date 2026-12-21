import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planRoyalMailTrackingSync } from './royal-mail-tracking-sync-planner';
import type { RoyalMailOrder } from './royal-mail-client';
import type { EbayOrderForTracking } from './ebay-order-lookup';

const royalMailOrder: RoyalMailOrder = {
  orderIdentifier: 12345,
  orderReference: 'EBAY-ORDER-1',
  createdOn: '2026-12-15T10:00:00Z',
  shippedOn: '2026-12-16T09:30:00Z',
  trackingNumber: 'RM123456789GB',
  packages: [{ packageNumber: 1, trackingNumber: 'RM123456789GB' }],
};

const ebayOrder: EbayOrderForTracking = {
  orderId: 'EBAY-ORDER-1',
  orderPaymentStatus: 'PAID',
  orderFulfillmentStatus: 'NOT_STARTED',
  lineItems: [
    { lineItemId: 'LINE-1', quantity: 2, lineItemFulfillmentStatus: 'NOT_STARTED' },
    { lineItemId: 'LINE-2', quantity: 1, lineItemFulfillmentStatus: 'NOT_STARTED' },
  ],
};

test('creates a ready plan only for an exact, paid, undispatched, single-package match', () => {
  assert.deepEqual(planRoyalMailTrackingSync(royalMailOrder, ebayOrder), {
    status: 'READY',
    orderId: 'EBAY-ORDER-1',
    trackingNumber: 'RM123456789GB',
    shippedDate: '2026-12-16T09:30:00.000Z',
    lineItems: [
      { lineItemId: 'LINE-1', quantity: 2 },
      { lineItemId: 'LINE-2', quantity: 1 },
    ],
    ebayUploadAllowed: true,
    ebayOrderFulfillmentStatus: 'NOT_STARTED',
  });
});

test('holds orders without an exact Royal Mail reference', () => {
  assert.deepEqual(
    planRoyalMailTrackingSync({ ...royalMailOrder, orderReference: null }, ebayOrder),
    { status: 'MISSING_REFERENCE' },
  );
  assert.deepEqual(
    planRoyalMailTrackingSync({ ...royalMailOrder, orderReference: 'OTHER' }, ebayOrder),
    { status: 'ORDER_REFERENCE_MISMATCH' },
  );
});

test('does not upload tracking unless eBay confirms payment', () => {
  for (const payment of ['NOT_PAID', 'PENDING', null]) {
    assert.deepEqual(
      planRoyalMailTrackingSync(royalMailOrder, { ...ebayOrder, orderPaymentStatus: payment }),
      { status: 'PAYMENT_NOT_CONFIRMED' },
    );
  }
});

test('allows already-fulfilled orders for local tracking import without eBay write', () => {
  const fulfilled = {
    ...ebayOrder,
    orderFulfillmentStatus: 'FULFILLED',
    lineItems: ebayOrder.lineItems.map(item => ({ ...item, lineItemFulfillmentStatus: 'FULFILLED' })),
  };
  assert.deepEqual(planRoyalMailTrackingSync(royalMailOrder, fulfilled), {
    status: 'READY',
    orderId: 'EBAY-ORDER-1',
    trackingNumber: 'RM123456789GB',
    shippedDate: '2026-12-16T09:30:00.000Z',
    lineItems: [
      { lineItemId: 'LINE-1', quantity: 2 },
      { lineItemId: 'LINE-2', quantity: 1 },
    ],
    ebayUploadAllowed: false,
    ebayOrderFulfillmentStatus: 'FULFILLED',
  });
});

test('imports provider tracking without a dispatch timestamp but does not invent an eBay shipped date', () => {
  const trackingWithoutDispatchTimestamp = { ...royalMailOrder, shippedOn: null, manifestedOn: null };
  assert.deepEqual(planRoyalMailTrackingSync(trackingWithoutDispatchTimestamp, ebayOrder), {
    status: 'READY', orderId: 'EBAY-ORDER-1', trackingNumber: 'RM123456789GB', shippedDate: null,
    lineItems: [{ lineItemId: 'LINE-1', quantity: 2 }, { lineItemId: 'LINE-2', quantity: 1 }],
    ebayUploadAllowed: true, ebayOrderFulfillmentStatus: 'NOT_STARTED',
  });

  const fulfilled = {
    ...ebayOrder,
    orderFulfillmentStatus: 'FULFILLED',
    lineItems: ebayOrder.lineItems.map(item => ({ ...item, lineItemFulfillmentStatus: 'FULFILLED' })),
  };
  assert.deepEqual(planRoyalMailTrackingSync(trackingWithoutDispatchTimestamp, fulfilled), {
    status: 'READY',
    orderId: 'EBAY-ORDER-1',
    trackingNumber: 'RM123456789GB',
    shippedDate: null,
    lineItems: [
      { lineItemId: 'LINE-1', quantity: 2 },
      { lineItemId: 'LINE-2', quantity: 1 },
    ],
    ebayUploadAllowed: false,
    ebayOrderFulfillmentStatus: 'FULFILLED',
  });
});

test('requires order-level and line-level fulfillment states to be consistently NOT_STARTED or FULFILLED', () => {
  for (const status of ['IN_PROGRESS', null]) {
    assert.deepEqual(
      planRoyalMailTrackingSync(royalMailOrder, { ...ebayOrder, orderFulfillmentStatus: status }),
      { status: 'FULFILLMENT_REVIEW' },
    );
    assert.deepEqual(
      planRoyalMailTrackingSync(royalMailOrder, {
        ...ebayOrder,
        lineItems: [{ ...ebayOrder.lineItems[0], lineItemFulfillmentStatus: status }],
      }),
      { status: 'FULFILLMENT_REVIEW' },
    );
  }
});

test('holds missing tracking and multi-package orders, but preserves provider tracking without shippedOn', () => {
  assert.deepEqual(
    planRoyalMailTrackingSync({ ...royalMailOrder, trackingNumber: null, packages: [] }, ebayOrder),
    { status: 'TRACKING_NOT_AVAILABLE' },
  );
  assert.deepEqual(
    planRoyalMailTrackingSync({
      ...royalMailOrder,
      packages: [
        { packageNumber: 1, trackingNumber: 'RM1' },
        { packageNumber: 2, trackingNumber: 'RM2' },
      ],
    }, ebayOrder),
    { status: 'MULTI_PACKAGE_REVIEW' },
  );
});
