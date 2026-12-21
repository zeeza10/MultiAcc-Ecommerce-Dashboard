import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchRoyalMailOrderToEbayOrder, resolveSinglePackageTracking } from './royal-mail-tracking-matcher';
import type { RoyalMailOrder } from './royal-mail-client';

const base: RoyalMailOrder = {
  orderIdentifier: 123,
  orderReference: 'EBAY-ORDER-1',
  createdOn: '2026-12-16T08:00:00Z',
  shippedOn: '2026-12-16T10:00:00Z',
  trackingNumber: 'RM123456789GB',
  packages: [{ packageNumber: 1, trackingNumber: 'RM123456789GB' }],
};
const lines = [{ lineItemId: 'line-1', quantity: 2 }, { lineItemId: 'line-2', quantity: 1 }];

test('matches only the exact eBay order ID within the supplied seller scope', () => {
  const result = matchRoyalMailOrderToEbayOrder(base, [
    { externalOrderId: 'OTHER', lineItems: [] },
    { externalOrderId: 'EBAY-ORDER-1', lineItems: lines },
  ]);
  assert.equal(result.status, 'MATCHED');
  if (result.status === 'MATCHED') assert.equal(result.order.externalOrderId, 'EBAY-ORDER-1');
});

test('does not fuzzy-match a missing or different Royal Mail reference', () => {
  assert.deepEqual(matchRoyalMailOrderToEbayOrder({ ...base, orderReference: null }, []), { status: 'MISSING_REFERENCE' });
  assert.deepEqual(matchRoyalMailOrderToEbayOrder({ ...base, orderReference: 'ORDER-1' }, [
    { externalOrderId: 'EBAY-ORDER-1', lineItems: lines },
  ]), { status: 'NO_MATCH' });
});

test('flags duplicate exact matches as ambiguous', () => {
  assert.deepEqual(matchRoyalMailOrderToEbayOrder(base, [
    { externalOrderId: 'EBAY-ORDER-1', lineItems: lines },
    { externalOrderId: 'EBAY-ORDER-1', lineItems: lines },
  ]), { status: 'AMBIGUOUS_MATCH' });
});

test('returns exact eBay line IDs and quantities for one dispatched package', () => {
  const result = resolveSinglePackageTracking(base, lines);
  assert.equal(result.status, 'READY');
  if (result.status === 'READY') {
    assert.equal(result.trackingNumber, 'RM123456789GB');
    assert.equal(result.lineItems.length, 2);
    assert.deepEqual(result.lineItems[0], { lineItemId: 'line-1', quantity: 2 });
  }
});

test('allows tracking without shippedOn or manifestedOn only when caller confirms fulfilled eBay state', () => {
  const trackingWithoutDispatchTimestamp = { ...base, shippedOn: null, manifestedOn: null };
  assert.deepEqual(resolveSinglePackageTracking(trackingWithoutDispatchTimestamp, lines), { status: 'NOT_DISPATCHED' });
  const result = resolveSinglePackageTracking(trackingWithoutDispatchTimestamp, lines, true);
  assert.equal(result.status, 'READY');
  if (result.status === 'READY') {
    assert.equal(result.trackingNumber, 'RM123456789GB');
    assert.equal(result.shippedDate, null);
  }
});

test('does not allocate line items across multiple packages without contents', () => {
  assert.deepEqual(resolveSinglePackageTracking({
    ...base,
    packages: [
      { packageNumber: 1, trackingNumber: 'RM-PACK-1' },
      { packageNumber: 2, trackingNumber: 'RM-PACK-2' },
    ],
  }, lines), { status: 'MULTI_PACKAGE_REVIEW' });
});

test('waits for Royal Mail dispatch and tracking number', () => {
  assert.deepEqual(resolveSinglePackageTracking({ ...base, shippedOn: null }, lines), { status: 'NOT_DISPATCHED' });
  assert.deepEqual(resolveSinglePackageTracking({ ...base, trackingNumber: null, packages: [] }, lines), { status: 'TRACKING_NOT_AVAILABLE' });
});

test('rejects incomplete or duplicate eBay line item identities', () => {
  assert.deepEqual(resolveSinglePackageTracking(base, [{ lineItemId: '', quantity: 1 }]), { status: 'INVALID_EBAY_LINE_ITEMS' });
  assert.deepEqual(resolveSinglePackageTracking(base, [
    { lineItemId: 'same', quantity: 1 }, { lineItemId: 'same', quantity: 1 },
  ]), { status: 'INVALID_EBAY_LINE_ITEMS' });
});
