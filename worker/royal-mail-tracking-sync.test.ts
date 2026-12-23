import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getRoyalMailDispatchStatus, getRoyalMailShippedDate, isEligibleRoyalMailTrackingMapping } from './royal-mail-tracking-sync';

const mapping = {
  id: 'map-1', organization_id: 'org-1', seller_profile_id: 'seller-1',
  marketplace_account_id: 'account-1', royal_mail_connection_id: 'connection-1',
};
const profile = { id: 'seller-1', organization_id: 'org-1', status: 'ACTIVE', data_environment: 'PRODUCTION' };
const connection = {
  id: 'connection-1', organization_id: 'org-1', seller_profile_id: 'seller-1',
  credential_ciphertext: 'ciphertext', status: 'CONNECTED', verified_at: '2026-12-20T00:00:00.000Z',
};
const account = {
  id: 'account-1', organization_id: 'org-1', seller_profile_id: 'seller-1',
  marketplace: 'EBAY_UK', environment: 'PRODUCTION', is_demo: false,
};

test('allows a fully verified production seller mapping', () => {
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, connection, account), true);
});

test('does not block Royal Mail import when eBay OAuth needs reconnection', () => {
  const expiredAccount = { ...account, auth_status: 'EXPIRED' };
  const disconnectedAccount = { ...account, auth_status: 'DISCONNECTED' };
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, connection, expiredAccount), true);
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, connection, disconnectedAccount), true);
});

test('rejects cross-organization and cross-seller mappings', () => {
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, connection, { ...account, organization_id: 'org-2' }), false);
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, connection, { ...account, seller_profile_id: 'seller-2' }), false);
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, { ...connection, seller_profile_id: 'seller-2' }, account), false);
});

test('rejects unverified, inactive, demo and non-production records', () => {
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, { ...profile, status: 'INACTIVE' }, connection, account), false);
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, { ...profile, data_environment: 'SANDBOX' }, connection, account), false);
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, { ...connection, verified_at: null }, account), false);
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, { ...connection, status: 'DISABLED' }, account), false);
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, connection, { ...account, is_demo: true }), false);
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, connection, { ...account, environment: 'SANDBOX' }), false);
  assert.equal(isEligibleRoyalMailTrackingMapping(mapping, profile, connection, { ...account, marketplace: 'AMAZON_UK' }), false);
});

test('derives Royal Mail dispatch status from the most advanced valid timestamp', () => {
  assert.equal(getRoyalMailDispatchStatus({ shippedOn: null, manifestedOn: null }), 'NOT_DISPATCHED');
  assert.equal(getRoyalMailDispatchStatus({ shippedOn: null, manifestedOn: '2026-12-20T10:00:00Z' }), 'MANIFESTED');
  assert.equal(getRoyalMailDispatchStatus({ shippedOn: '2026-12-20T11:00:00Z', manifestedOn: '2026-12-20T10:00:00Z' }), 'DISPATCHED');
  assert.equal(getRoyalMailDispatchStatus({ shippedOn: 'not-a-date', manifestedOn: '2026-12-20T10:00:00Z' }), 'MANIFESTED');
});

test('manifestation is not treated as a shipment date for eBay upload', () => {
  assert.equal(getRoyalMailShippedDate({ shippedOn: null }), null);
  assert.equal(getRoyalMailShippedDate({ shippedOn: 'not-a-date' }), null);
  assert.equal(getRoyalMailShippedDate({ shippedOn: '2026-12-20T11:00:00Z' }), '2026-12-20T11:00:00.000Z');
});
