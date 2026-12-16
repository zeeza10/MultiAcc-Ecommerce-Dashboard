import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EBAY_FULFILLMENT_READ_SCOPE, EBAY_FULFILLMENT_WRITE_SCOPE, hasEbayFulfillmentReadScope, hasEbayFulfillmentWriteScope } from './royal-mail-tracking-auth';

test('accepts the exact eBay fulfillment write scope', () => {
  assert.equal(hasEbayFulfillmentWriteScope([EBAY_FULFILLMENT_WRITE_SCOPE]), true);
});

test('accepts write scope among other seller scopes', () => {
  assert.equal(hasEbayFulfillmentWriteScope(['sell.fulfillment.readonly', EBAY_FULFILLMENT_WRITE_SCOPE]), true);
});

test('does not mistake readonly scope for write permission', () => {
  assert.equal(hasEbayFulfillmentWriteScope(['https://api.ebay.com/oauth/api_scope/sell.fulfillment.readonly']), false);
});

test('fails closed for missing or malformed scope data', () => {
  assert.equal(hasEbayFulfillmentWriteScope(null), false);
  assert.equal(hasEbayFulfillmentWriteScope(undefined), false);
  assert.equal(hasEbayFulfillmentWriteScope('sell.fulfillment'), false);
  assert.equal(hasEbayFulfillmentWriteScope([]), false);
});

test('accepts the exact eBay fulfillment readonly scope for inspection', () => {
  assert.equal(hasEbayFulfillmentReadScope([EBAY_FULFILLMENT_READ_SCOPE]), true);
});

test('does not treat readonly scope as write permission', () => {
  assert.equal(hasEbayFulfillmentWriteScope([EBAY_FULFILLMENT_READ_SCOPE]), false);
});
