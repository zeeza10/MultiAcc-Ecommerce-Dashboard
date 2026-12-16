export type RoyalMailVerificationResult = { ok: true } | { ok: false; kind: 'REJECTED' | 'UNAVAILABLE' };

/**
 * Verifies a Click & Drop API key without creating orders, labels, or shipments.
 * Royal Mail documents the Authorization header as the raw API key (not Bearer).
 */
export async function verifyRoyalMailApiKey(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RoyalMailVerificationResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    let response: Response;
    try {
      response = await fetchImpl('https://api.parcel.royalmail.com/api/v1/version', {
        method: 'GET',
        headers: { Authorization: apiKey, Accept: 'application/json' },
        signal: controller.signal,
      });
    } catch {
      return { ok: false, kind: 'UNAVAILABLE' };
    }
    if (response.status === 401 || response.status === 403) return { ok: false, kind: 'REJECTED' };
    if (!response.ok) return { ok: false, kind: 'UNAVAILABLE' };
    // Do not expose or persist the provider response; success only confirms API access.
    return { ok: true };
  } finally {
    clearTimeout(timeout);
  }
}
