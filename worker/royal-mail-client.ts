export type RoyalMailVerificationResult = { ok: true } | { ok: false; kind: 'REJECTED' | 'UNAVAILABLE' };

export type RoyalMailOrder = {
  orderIdentifier: number;
  orderReference?: string | null;
  createdOn: string;
  orderDate?: string | null;
  printedOn?: string | null;
  manifestedOn?: string | null;
  shippedOn?: string | null;
  trackingNumber?: string | null;
  packages?: Array<{ packageNumber?: number; trackingNumber?: string | null }> | null;
  raw?: Record<string, unknown>;
};

export type RoyalMailOrdersPage = {
  orders: RoyalMailOrder[];
  continuationToken?: string | null;
};

export type RoyalMailOrdersPageOptions = {
  pageSize?: number;
  startDateTime?: string;
  endDateTime?: string;
  continuationToken?: string;
};

/**
 * Verifies a Click & Drop API key without creating orders, labels, or shipments.
 * Royal Mail's Click & Drop help article shows the raw API key in Authorization.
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
    return { ok: true };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Read-only pageable order retrieval. This never creates, changes, manifests,
 * or marks a Click & Drop order as despatched.
 */
export async function getRoyalMailOrdersPage(
  apiKey: string,
  options: RoyalMailOrdersPageOptions = {},
  fetchImpl: typeof fetch = fetch,
): Promise<RoyalMailOrdersPage> {
  const pageSize = options.pageSize ?? 100;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new Error('Royal Mail pageSize must be an integer between 1 and 100.');
  }
  for (const [name, value] of [['startDateTime', options.startDateTime], ['endDateTime', options.endDateTime]] as const) {
    if (value !== undefined && (!Number.isFinite(Date.parse(value)) || !/[zZ]|[+-]\d{2}:?\d{2}$/.test(value))) {
      throw new Error(`Royal Mail ${name} must be an ISO 8601 timestamp with a timezone.`);
    }
  }
  if (options.startDateTime && options.endDateTime && Date.parse(options.startDateTime) > Date.parse(options.endDateTime)) {
    throw new Error('Royal Mail startDateTime must not be later than endDateTime.');
  }

  const url = new URL('https://api.parcel.royalmail.com/api/v1/orders');
  url.searchParams.set('pageSize', String(pageSize));
  if (options.startDateTime) url.searchParams.set('startDateTime', options.startDateTime);
  if (options.endDateTime) url.searchParams.set('endDateTime', options.endDateTime);
  if (options.continuationToken) url.searchParams.set('continuationToken', options.continuationToken);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    let response: Response;
    try {
      response = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { Authorization: apiKey, Accept: 'application/json' },
        signal: controller.signal,
      });
    } catch {
      throw new Error('Royal Mail orders could not be reached. Retry the read-only sync later.');
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error('Royal Mail rejected the saved API key or this account cannot access the orders endpoint.');
    }
    if (!response.ok) {
      throw new Error(`Royal Mail orders request failed with HTTP ${response.status}.`);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new Error('Royal Mail returned an unreadable orders response.');
    }
    if (!payload || typeof payload !== 'object' || !Array.isArray((payload as any).orders)) {
      throw new Error('Royal Mail returned an unexpected orders response shape.');
    }

    const data = payload as { orders: unknown[]; continuationToken?: unknown };
    const orders: RoyalMailOrder[] = data.orders.map((value) => {
      if (!value || typeof value !== 'object') throw new Error('Royal Mail returned an invalid order record.');
      const order = value as Record<string, unknown>;
      if (!Number.isInteger(order.orderIdentifier) || typeof order.createdOn !== 'string') {
        throw new Error('Royal Mail returned an order without its required identifier or creation date.');
      }
      const packages = Array.isArray(order.packages)
        ? order.packages.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
          .map(item => ({
            packageNumber: typeof item.packageNumber === 'number' ? item.packageNumber : undefined,
            trackingNumber: typeof item.trackingNumber === 'string' ? item.trackingNumber : null,
          }))
        : null;
      return {
        orderIdentifier: order.orderIdentifier as number,
        orderReference: typeof order.orderReference === 'string' ? order.orderReference : null,
        createdOn: order.createdOn,
        orderDate: typeof order.orderDate === 'string' ? order.orderDate : null,
        printedOn: typeof order.printedOn === 'string' ? order.printedOn : null,
        manifestedOn: typeof order.manifestedOn === 'string' ? order.manifestedOn : null,
        shippedOn: typeof order.shippedOn === 'string' ? order.shippedOn : null,
        trackingNumber: typeof order.trackingNumber === 'string' ? order.trackingNumber : null,
        packages,
        raw: order,
      };
    });
    return {
      orders,
      continuationToken: typeof data.continuationToken === 'string' && data.continuationToken.length
        ? data.continuationToken : null,
    };
  } finally {
    clearTimeout(timeout);
  }
}
