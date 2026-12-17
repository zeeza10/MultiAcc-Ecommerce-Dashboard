import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEligibleRoyalMailMapping, selectRotatingMappingBatch } from './royal-mail-readonly-sync';

const mapping = {
  id: 'mapping-1',
  organization_id: 'org-1',
  seller_profile_id: 'seller-1',
  marketplace_account_id: 'account-1',
  royal_mail_connection_id: 'connection-1',
};

const profile = {
  id: 'seller-1',
  organization_id: 'org-1',
  status: 'ACTIVE',
  data_environment: 'PRODUCTION',
};

const connection = {
  id: 'connection-1',
  organization_id: 'org-1',
  seller_profile_id: 'seller-1',
  credential_ciphertext: 'encrypted',
  status: 'CONNECTED',
  verified_at: '2026-12-16T00:00:00.000Z',
};

const account = {
  id: 'account-1',
  organization_id: 'org-1',
  seller_profile_id: 'seller-1',
  marketplace: 'EBAY_UK',
  environment: 'PRODUCTION',
  is_demo: false,
  auth_status: 'CONNECTED',
};

test('accepts a fully matched production EBAY_UK seller mapping', () => {
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, connection, account), true);
});

test('accepts supported regional eBay marketplaces', () => {
  for (const marketplace of ['EBAY_UK', 'EBAY_US', 'EBAY_DE']) {
    assert.equal(isEligibleRoyalMailMapping(mapping, profile, connection, { ...account, marketplace }), true);
  }
});

test('rejects unsupported marketplace identifiers', () => {
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, connection, { ...account, marketplace: 'AMAZON_UK' }), false);
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, connection, { ...account, marketplace: 'EBAY' }), false);
});

test('rejects cross-organization or cross-seller mappings', () => {
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, connection, { ...account, organization_id: 'org-2' }), false);
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, connection, { ...account, seller_profile_id: 'seller-2' }), false);
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, { ...connection, seller_profile_id: 'seller-2' }, account), false);
});

test('rejects unverified, inactive, demo, and non-production connections', () => {
  assert.equal(isEligibleRoyalMailMapping(mapping, { ...profile, status: 'INACTIVE' }, connection, account), false);
  assert.equal(isEligibleRoyalMailMapping(mapping, { ...profile, data_environment: 'SANDBOX' }, connection, account), false);
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, { ...connection, verified_at: null }, account), false);
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, { ...connection, status: 'PENDING' }, account), false);
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, connection, { ...account, is_demo: true }), false);
  assert.equal(isEligibleRoyalMailMapping(mapping, profile, connection, { ...account, environment: 'SANDBOX' }), false);
});

test('rotates through mappings in deterministic five-minute windows', () => {
  const mappings = Array.from({ length: 45 }, (_, index) => index);
  assert.deepEqual(selectRotatingMappingBatch(mappings, 0), mappings.slice(0, 20));
  assert.deepEqual(selectRotatingMappingBatch(mappings, 5 * 60 * 1000), mappings.slice(20, 40));
  assert.deepEqual(selectRotatingMappingBatch(mappings, 10 * 60 * 1000), [40, 41, 42, 43, 44, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
});

test('returns all mappings when the active set fits within the batch', () => {
  assert.deepEqual(selectRotatingMappingBatch([1, 2, 3], 1234), [1, 2, 3]);
});

test('handles invalid batch size without throwing', () => {
  assert.deepEqual(selectRotatingMappingBatch([1, 2, 3], 1234, 0), []);
});
