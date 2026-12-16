export const EBAY_FULFILLMENT_WRITE_SCOPE = 'https://api.ebay.com/oauth/api_scope/sell.fulfillment';

/** Fail closed unless the seller explicitly granted the Fulfillment write scope. */
export function hasEbayFulfillmentWriteScope(scopes: unknown): boolean {
  return Array.isArray(scopes) && scopes.some(scope =>
    typeof scope === 'string' && scope.trim() === EBAY_FULFILLMENT_WRITE_SCOPE,
  );
}

export const EBAY_FULFILLMENT_READ_SCOPE = 'https://api.ebay.com/oauth/api_scope/sell.fulfillment.readonly';

/** Read-only order inspection requires the exact Fulfillment readonly scope. */
export function hasEbayFulfillmentReadScope(scopes: unknown): boolean {
  return Array.isArray(scopes) && scopes.some(scope =>
    typeof scope === 'string' && scope.trim() === EBAY_FULFILLMENT_READ_SCOPE,
  );
}
