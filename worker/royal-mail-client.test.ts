import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyRoyalMailApiKey } from './royal-mail-client';

test('Royal Mail verification sends the raw API key to the version endpoint', async () => {
  let requested = false;
  const result = await verifyRoyalMailApiKey('test-api-key-value', async (input, init) => {
    requested = true;
    assert.equal(input, 'https://api.parcel.royalmail.com/api/v1/version');
    assert.equal((init?.headers as Record<string, string>).Authorization, 'test-api-key-value');
    assert.equal((init?.headers as Record<string, string>).Accept, 'application/json');
    return new Response('{}', { status: 200 });
  });
  assert.equal(requested, true);
  assert.deepEqual(result, { ok: true });
});

test('Royal Mail verification rejects invalid credentials', async () => {
  const result = await verifyRoyalMailApiKey('bad-key', async () => new Response('{}', { status: 401 }));
  assert.deepEqual(result, { ok: false, kind: 'REJECTED' });
});

test('Royal Mail verification treats provider failures as temporary', async () => {
  const result = await verifyRoyalMailApiKey('valid-key', async () => new Response('{}', { status: 503 }));
  assert.deepEqual(result, { ok: false, kind: 'UNAVAILABLE' });
});

test('Royal Mail verification does not leak network exceptions', async () => {
  const result = await verifyRoyalMailApiKey('valid-key', async () => { throw new Error('secret-bearing network error'); });
  assert.deepEqual(result, { ok: false, kind: 'UNAVAILABLE' });
});
