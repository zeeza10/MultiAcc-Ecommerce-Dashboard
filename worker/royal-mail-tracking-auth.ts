export const EBAY_FULFILLMENT_WRITE_SCOPE = 'https://api.ebay.com/oauth/api_scope/sell.fulfillment';

/** Fail closed unless the seller explicitly granted the Fulfillment write scope. */
export function hasEbayFulfillmentWriteScope(scopes: unknown): boolean {
  return Array.isArray(scopes) && scopes.some(scope =>
    typeof scope === 'string' && scope.trim() === EBAY_FULFILLMENT_WRITE_SCOPE,
  );
}
