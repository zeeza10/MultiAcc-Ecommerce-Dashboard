import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getRoyalMailOrdersPage, verifyRoyalMailApiKey } from './royal-mail-client';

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

test('read-only orders page sends bounded paging and date filters with the raw key', async () => {
  let requestedUrl = '';
  const result = await getRoyalMailOrdersPage('secret-key', {
    pageSize: 50,
    startDateTime: '2026-12-01T00:00:00Z',
    endDateTime: '2026-12-02T00:00:00Z',
    continuationToken: 'next page token',
  }, async (input, init) => {
    requestedUrl = String(input);
    assert.equal(init?.method, 'GET');
    assert.equal((init?.headers as Record<string, string>).Authorization, 'secret-key');
    return Response.json({
      orders: [{
        orderIdentifier: 12345,
        orderReference: 'EBAY-ORDER-123',
        createdOn: '2026-12-01T10:00:00Z',
        shippedOn: '2026-12-01T12:00:00Z',
        trackingNumber: 'RM123456789GB',
        packages: [{ packageNumber: 1, trackingNumber: 'RM123456789GB' }],
      }],
      continuationToken: 'next token',
    });
  });
  const url = new URL(requestedUrl);
  assert.equal(url.pathname, '/api/v1/orders');
  assert.equal(url.searchParams.get('pageSize'), '50');
  assert.equal(url.searchParams.get('startDateTime'), '2026-12-01T00:00:00Z');
  assert.equal(url.searchParams.get('endDateTime'), '2026-12-02T00:00:00Z');
  assert.equal(url.searchParams.get('continuationToken'), 'next page token');
  assert.equal(result.orders[0].trackingNumber, 'RM123456789GB');
  assert.equal(result.orders[0].shippedOn, '2026-12-01T12:00:00Z');
  assert.equal(result.continuationToken, 'next token');
});

test('initial full-history orders scan omits date filters and resumes with the saved continuation token', async () => {
  let requestedUrl = '';
  const result = await getRoyalMailOrdersPage('secret-key', {
    pageSize: 100,
    continuationToken: 'saved-cursor-token',
  }, async (input, init) => {
    requestedUrl = String(input);
    assert.equal((init?.headers as Record<string, string>).Authorization, 'secret-key');
    return Response.json({ orders: [], continuationToken: null });
  });
  const url = new URL(requestedUrl);
  assert.equal(url.searchParams.get('pageSize'), '100');
  assert.equal(url.searchParams.has('startDateTime'), false);
  assert.equal(url.searchParams.has('endDateTime'), false);
  assert.equal(url.searchParams.get('continuationToken'), 'saved-cursor-token');
  assert.equal(result.continuationToken, null);
});

test('read-only orders page validates page size and date range before calling Royal Mail', async () => {
  let called = false;
  await assert.rejects(
    getRoyalMailOrdersPage('key', { pageSize: 101 }, async () => { called = true; return Response.json({ orders: [] }); }),
    /pageSize/,
  );
  await assert.rejects(
    getRoyalMailOrdersPage('key', { startDateTime: '2026-12-03T00:00:00Z', endDateTime: '2026-12-02T00:00:00Z' }, async () => { called = true; return Response.json({ orders: [] }); }),
    /must not be later/,
  );
  assert.equal(called, false);
});

test('read-only orders page rejects invalid response shapes without exposing provider bodies', async () => {
  await assert.rejects(
    getRoyalMailOrdersPage('key', {}, async () => Response.json({ unexpected: 'private provider payload' })),
    /unexpected orders response shape/,
  );
  await assert.rejects(
    getRoyalMailOrdersPage('key', {}, async () => new Response('private provider payload', { status: 500 })),
    /HTTP 500/,
  );
});
