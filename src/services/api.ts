import {
  MarketplaceAccount,
  Product,
  Order,
  StockBalance,
  StockLedgerEntry,
  StockAdjustment,
  ExceptionItem,
  Supplier,
  PurchaseOrder,
  ReturnOrder,
  Client3PL,
  RateCard,
  Invoice,
  Payment,
  Expense,
  FinancialLedgerEntry,
  AuditLogEntry,
  NotificationItem,
  SystemConfig,
  EbayPayout,
  FinancialReconciliation,
  WarehousePackagingJob,
  WarehouseShippingJob,
  DropshippingCalculation,
} from '../types';


import { supabase } from '../lib/supabase';
import { notifyApiLoading } from './loadingEvents';
import { fetchWithSessionRecovery } from './authenticatedFetch';


async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  notifyApiLoading(1);
  try {
    const headers = new Headers(options.headers || {});
    const organizationId = window.localStorage.getItem('oriafuture_active_organization_id');
    if (organizationId) headers.set('X-Organization-Id', organizationId);
    if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
      headers.set('Content-Type', 'application/json');
    }

    const response = await fetchWithSessionRecovery(
      fetch,
      supabase.auth,
      `/api/v1${endpoint}`,
      { ...options, headers },
    );
    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json') ? await response.json() : null;
    if (!response.ok) {
      throw new Error(payload?.error || `API request failed (${response.status}).`);
    }
    if (!contentType.includes('application/json')) {
      throw new Error('The authenticated API service is unavailable. Demo/local fallback is disabled.');
    }
    return payload as T;
  } finally {
    notifyApiLoading(-1);
  }
}

async function requestBlob(endpoint: string): Promise<Blob> {
  notifyApiLoading(1);
  try {
    const headers = new Headers();
    const organizationId = window.localStorage.getItem('oriafuture_active_organization_id');
    if (organizationId) headers.set('X-Organization-Id', organizationId);
    const response = await fetchWithSessionRecovery(
      fetch,
      supabase.auth,
      `/api/v1${endpoint}`,
      { headers },
    );
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.error || `Report export failed (${response.status}).`);
    }
    if (!(response.headers.get('content-type') || '').includes('text/csv')) {
      throw new Error('The report export did not return a CSV file.');
    }
    return response.blob();
  } finally {
    notifyApiLoading(-1);
  }
}

export const api = {
  // Auth

  // Dashboard
  getOrderKPIs: (period = '30D', accountId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION', dateRange?: { startDate: string; endDate: string }) => {
    const q = new URLSearchParams({ period, environment });
    if (accountId && accountId !== 'ALL') q.set('accountId', accountId);
    if (dateRange?.startDate && dateRange?.endDate) {
      q.set('startDate', dateRange.startDate);
      q.set('endDate', dateRange.endDate);
    }
    return request<{ orderKpis: { totalOrders: number; periodOrders: number; pendingOrders: number; revenueMinor: number; currency: string | null } }>(`/dashboard/order-kpis?${q.toString()}`);
  },
  getKPIs: (period = '30D', accountId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') => {
    let url = `/dashboard/kpis?period=${encodeURIComponent(period)}&environment=${environment}`;
    if (accountId && accountId !== 'ALL') url += `&accountId=${encodeURIComponent(accountId)}`;
    return request<{ kpis: any; userRole: string }>(url);
  },
  getCharts: (accountId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION', dateRange?: { startDate: string; endDate: string }) => {
    const q = new URLSearchParams({ environment });
    if (accountId && accountId !== 'ALL') q.set('accountId', accountId);
    if (dateRange?.startDate && dateRange?.endDate) {
      q.set('startDate', dateRange.startDate);
      q.set('endDate', dateRange.endDate);
    }
    return request<any>(`/dashboard/charts?${q.toString()}`);
  },

  // Orders
  getOrderCount: (accountId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') => request<{ count: number }>(`/orders/count?environment=${environment}${accountId && accountId !== 'ALL' ? `&accountId=${encodeURIComponent(accountId)}` : ''}`),
  getOrders: (params: { status?: string; accountId?: string; search?: string; environment?: 'DEMO' | 'SANDBOX' | 'PRODUCTION'; limit?: number; offset?: number } = {}) => {
    const q = new URLSearchParams();
    if (params.status && params.status !== 'ALL') q.set('status', params.status);
    if (params.accountId && params.accountId !== 'ALL') q.set('accountId', params.accountId);
    if (params.search) q.set('search', params.search);
    if (params.environment) q.set('environment', params.environment);
    if (params.limit !== undefined) q.set('limit', String(params.limit));
    if (params.offset !== undefined) q.set('offset', String(params.offset));
    return request<{ orders: Order[] }>(`/orders?${q.toString()}`);
  },
  getOrder: (id: string) => request<{ order: Order; histories: any[] }>(`/orders/${id}`),
  createOrder: (payload: any, accountId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') =>
    request<{ order: Order }>(`/orders?environment=${environment}${accountId && accountId !== 'ALL' ? `&accountId=${encodeURIComponent(accountId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  transitionOrder: (id: string, targetStatus: string, options: { carrier?: string; trackingNumber?: string; note?: string } = {}) =>
    request<{ order: Order }>(`/orders/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify({ targetStatus, ...options }),
    }),

  // Products
  getProducts: (accountId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') => request<{ products: (Product & { stockOnHand: number; stockReserved: number; stockAvailable: number; stockIncoming: number; stockDamaged: number })[] }>(`/products?environment=${environment}${accountId && accountId !== 'ALL' ? `&accountId=${encodeURIComponent(accountId)}` : ''}`),
  createProduct: (payload: any, accountId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') =>
    request<{ product: Product }>(`/products?environment=${environment}${accountId && accountId !== 'ALL' ? `&accountId=${encodeURIComponent(accountId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Catalogue commercial, supplier, FBA and replenishment workflows
  getSellerProductPrice: (accountId: string, productId: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') =>
    request<{ price: Record<string, any> | null }>(`/catalogue/seller-prices?accountId=${encodeURIComponent(accountId)}&productId=${encodeURIComponent(productId)}&environment=${environment}`),
  saveSellerProductPrice: (payload: Record<string, unknown>) =>
    request<{ price: Record<string, any> }>('/catalogue/seller-prices', { method: 'PUT', body: JSON.stringify(payload) }),
  deleteSellerProductPrice: (id: string) =>
    request<{ success: boolean }>(`/catalogue/seller-prices?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getWholesaleProductPrices: (customerId: string, productId: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') =>
    request<{ prices: Array<Record<string, any>> }>(`/wholesale/product-prices?customerId=${encodeURIComponent(customerId)}&productId=${encodeURIComponent(productId)}&environment=${environment}`),
  saveWholesaleProductPrice: (payload: Record<string, unknown>) =>
    request<{ price: Record<string, any> }>('/wholesale/product-prices', { method: 'PUT', body: JSON.stringify(payload) }),
  deleteWholesaleProductPrice: (id: string) =>
    request<{ success: boolean }>(`/wholesale/product-prices?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getClientProductCosts: (clientId: string, productId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') => {
    const q = new URLSearchParams({ environment }); q.set('clientId', clientId); if (productId) q.set('productId', productId);
    return request<{ profiles: Array<Record<string, any>> }>(`/fulfilment/client-product-costs?${q.toString()}`);
  },
  saveClientProductCosts: (payload: Record<string, unknown>) =>
    request<{ profile: Record<string, any> }>('/fulfilment/client-product-costs', { method: 'PUT', body: JSON.stringify(payload) }),
  deleteClientProductCosts: (id: string) =>
    request<{ success: boolean }>(`/fulfilment/client-product-costs?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getSupplierProductMappings: (supplierId?: string, productId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') => {
    const q = new URLSearchParams({ environment }); if (supplierId) q.set('supplierId', supplierId); if (productId) q.set('productId', productId);
    return request<{ mappings: Array<Record<string, any>> }>(`/purchasing/supplier-products?${q.toString()}`);
  },
  saveSupplierProductMapping: (payload: Record<string, unknown>) =>
    request<{ mapping: Record<string, any> }>('/purchasing/supplier-products', { method: 'PUT', body: JSON.stringify(payload) }),
  deleteSupplierProductMapping: (id: string) =>
    request<{ success: boolean }>(`/purchasing/supplier-products?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getProductImageAssets: (productId: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') =>
    request<{ images: Array<Record<string, any>> }>(`/catalogue/product-images?productId=${encodeURIComponent(productId)}&environment=${environment}`),
  createProductImageAsset: (payload: Record<string, unknown>) =>
    request<{ image: Record<string, any> }>('/catalogue/product-images', { method: 'POST', body: JSON.stringify(payload) }),
  deleteProductImageAsset: (id: string) =>
    request<{ success: boolean }>(`/catalogue/product-images?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getReplenishmentPolicies: (productId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') => {
    const q = new URLSearchParams({ environment }); if (productId) q.set('productId', productId);
    return request<{ policies: Array<Record<string, any>> }>(`/inventory/replenishment-policies?${q.toString()}`);
  },
  saveReplenishmentPolicy: (payload: Record<string, unknown>) =>
    request<{ policy: Record<string, any> }>('/inventory/replenishment-policies', { method: 'PUT', body: JSON.stringify(payload) }),
  deleteReplenishmentPolicy: (id: string) =>
    request<{ success: boolean }>(`/inventory/replenishment-policies?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getReplenishmentSuggestions: (environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION', productId?: string) => {
    const q = new URLSearchParams({ environment }); if (productId) q.set('productId', productId);
    return request<{ suggestions: Array<Record<string, any>>; summary: { monitored: number; reorderRequired: number; supplierMappingRequired: number } }>(`/inventory/replenishment-suggestions?${q.toString()}`);
  },

  createReplenishmentDraftPurchaseOrders: (productIds: string[], idempotencyKey: string) =>
    request<{ success: boolean; purchaseOrders: PurchaseOrder[]; approvalRequired: boolean; sendingRequired: boolean }>('/inventory/replenishment-suggestions', { method: 'POST', body: JSON.stringify({ productIds, idempotencyKey }) }),

  // Inventory & Ledger
  getBalances: (accountId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') => request<{ balances: StockBalance[] }>(`/inventory/balances?environment=${environment}${accountId && accountId !== 'ALL' ? `&accountId=${encodeURIComponent(accountId)}` : ''}`),
  getStockLedger: (accountId?: string, environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = 'PRODUCTION') => request<{ ledger: StockLedgerEntry[] }>(`/inventory/ledger?environment=${environment}${accountId && accountId !== 'ALL' ? `&accountId=${encodeURIComponent(accountId)}` : ''}`),
  allocateStoreInventory: (payload: { marketplaceAccountId: string; productId: string; allocatedQuantity: number; reservedQuantity?: number }) =>
    request<{ allocation: unknown }>('/inventory/allocations', { method: 'POST', body: JSON.stringify(payload) }),

  // Stock Adjustments
  getAdjustments: () => request<{ adjustments: StockAdjustment[] }>('/stock/adjustments'),
  createAdjustment: (payload: any) =>
    request<{ adjustment: StockAdjustment }>('/stock/adjustments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  processAdjustment: (id: string, decision: 'APPROVE' | 'REJECT', approvalNote: string) =>
    request<{ adjustment: StockAdjustment }>(`/stock/adjustments/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, approvalNote }),
    }),

  // eBay Accounts & Sync
  getEbayAccounts: (accountId?: string) => request<{ accounts: MarketplaceAccount[]; recentSyncs: any[]; integrationReady: boolean; integrationMessage: string; productionOAuthEnabled: boolean }>(`/ebay/accounts${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  createEbayAccount: (payload: { name: string; marketplace: 'EBAY_UK' | 'EBAY_US' | 'EBAY_DE'; environment: 'PRODUCTION' }) => request<{ account: MarketplaceAccount }>('/ebay/accounts', { method: 'POST', body: JSON.stringify(payload) }),
  deleteEbayAccount: (id: string, confirmationName: string) => request<{ success: boolean }>(`/ebay/accounts/${encodeURIComponent(id)}`, { method: 'DELETE', body: JSON.stringify({ confirmationName }) }),
  getEbayIntegrationConfig: () => request<{ environments: Array<{ environment: string; configured: boolean; clientIdMasked: string; credentialVersion: number; updatedAt: string | null }>; productionOAuthEnabled: boolean; encryptionReady: boolean }>('/ebay/integration/config'),
  getEbayIntegrationEvents: (accountId?: string) => request<{ events: Array<{ id: string; accountId: string | null; accountName: string; sellerUsername: string; eventType: string; severity: string; errorCode: string | null; message: string; apiName: string; httpStatus: number | null; providerCode: string | null; createdAt: string; nextSyncAt: string | null; retryable: boolean }> }>(`/ebay/integration/events${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  saveEbayIntegrationConfig: (payload: { environment: 'SANDBOX' | 'PRODUCTION'; clientId: string; clientSecret: string; ruName: string; expectedVersion: number }) => request<{ success: boolean }>('/ebay/integration/config', { method: 'POST', body: JSON.stringify(payload) }),
  syncEbayAccount: (id: string) =>
    request<{
      status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
      orders: {
        status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
        fetched?: number; imported?: number; skipped?: number; exceptions?: number; pagesPending?: boolean;
        error?: { code: string; message: string; stage: string; httpStatus: number | null };
      };
      inventory: {
        status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
        fetched?: number; offersFetched?: number; pagesPending?: boolean; failedSkus?: string[];
        error?: { code: string; message: string; stage: string; httpStatus: number | null };
      };
      imported: number; skipped: number; exceptions: number; fetched: number;
    }>(`/ebay/accounts/${id}/sync`, { method: 'POST' }),
  getEbayListings: (id: string, limit = 50, offset = 0) =>
    request<{ listings: Array<{ sku: string; title: string; description: string; imageUrls: string[]; condition: string; inventoryQuantity: number | null; listingStatus: string; offers: any[]; syncedAt: string; syncStatus?: 'SYNCED' | 'PARTIAL'; syncError?: string | null }>; tradingListings: Array<{ offerId: string; itemId: string; sku: string; title: string; listingStatus: string; inventoryQuantity: number | null; offers: any[]; source: 'TRADING_API'; syncedAt: string; syncStatus: 'SYNCED' }>; tradingTotal: number; total: number; limit: number; offset: number }>(`/ebay/accounts/${id}/listings?limit=${limit}&offset=${offset}`),
  syncEbayActiveListings: (id: string) =>
    request<{ success: boolean; batchId: string; fetched: number; totalEntries: number; pagesFetched: number; pagesPending: boolean }>(`/ebay/accounts/${id}/sync-active-listings`, { method: 'POST' }),
  syncEbaySellerAccount: (id: string) =>
    request<{ success: boolean; batchId: string; synced: string[]; failed: Array<{ resource: string; message: string }> }>(`/ebay/accounts/${id}/seller-account`, { method: 'POST' }),
  syncEbayReturns: (id: string) =>
    request<{ success: boolean; batchId: string; fetched: number; totalEntries: number; pagesFetched: number; pagesPending: boolean }>(`/ebay/accounts/${id}/sync-returns`, { method: 'POST' }),
  getEbayReturns: (id: string) =>
    request<{ returns: Array<Record<string, any>>; total: number; lastSyncedAt: string | null }>(`/ebay/accounts/${id}/returns`),
  syncEbayAnalytics: (id: string) =>
    request<{ success: boolean; batchId: string; synced: string[]; failed: Array<{ resource: string; message: string }> }>(`/ebay/accounts/${id}/sync-analytics`, { method: 'POST' }),
  syncEbayFinances: (id: string) =>
    request<{ success: boolean; batchId: string; payouts: number; transactions: number; pagesPending: boolean; synced: string[]; failed: Array<{ resource: string; message: string }> }>(`/ebay/accounts/${id}/sync-finances`, { method: 'POST' }),
  getEbayFinances: (id: string) =>
    request<{ payouts: Array<Record<string, any>>; transactions: Array<Record<string, any>>; summaries: Array<Record<string, any>>; lastSyncedAt: string | null }>(`/ebay/accounts/${id}/finances`),
  getEbayAnalytics: (id: string) =>
    request<{ resources: Array<{ type: string; key: string; snapshot: Record<string, unknown>; providerUpdatedAt: string | null; syncedAt: string }> }>(`/ebay/accounts/${id}/analytics`),
  getEbaySellerAccount: (id: string) =>
    request<{ accountId: string; environment: 'PRODUCTION'; lastSyncedAt: string | null; resources: Array<{ type: string; snapshot: Record<string, unknown>; providerUpdatedAt: string | null; syncedAt: string }> }>(`/ebay/accounts/${id}/seller-account`),
  connectEbayAccount: (id: string) =>
    request<{ authorizationUrl: string }>(`/ebay/accounts/${id}/connect`, { method: 'POST' }),
  getEbaySkuMappings: (accountId?: string) => request<{ mappings: Array<{ id: string; marketplaceAccountId: string; productId: string; externalSku: string; externalListingId: string; listingTitle: string; internalSku: string; internalName: string; createdAt: string }> }>(`/ebay/sku-mappings${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  createEbaySkuMapping: (payload: { marketplaceAccountId: string; productId: string; externalSku: string; externalListingId?: string; listingTitle?: string }) =>
    request<{ mapping: { id: string; marketplaceAccountId: string; productId: string; externalSku: string; externalListingId: string; listingTitle: string; internalSku: string; internalName: string; createdAt: string } }>('/ebay/sku-mappings', {
      method: 'POST', body: JSON.stringify(payload),
    }),
  getExceptions: (accountId?: string) => request<{ exceptions: ExceptionItem[]; pendingCount: number }>(`/ebay/exceptions${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  resolveException: (id: string, targetProductId: string, resolutionNote?: string) =>
    request<{ success: boolean; exception: ExceptionItem }>(`/ebay/exceptions/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ targetProductId, resolutionNote }),
    }),

  // Phase 2: Purchasing & Returns
  getSuppliers: (accountId?: string, environment?: 'DEMO' | 'SANDBOX' | 'PRODUCTION') => { const q = new URLSearchParams(); if (accountId && accountId !== 'ALL') q.set('accountId', accountId); if (environment) q.set('environment', environment); const query = q.toString(); return request<{ suppliers: Supplier[] }>(`/suppliers${query ? `?${query}` : ''}`); },
  createSupplier: (payload: { name: string; code: string; contactName?: string; email?: string; phone?: string; paymentTermsDays: number; currency: string; leadTimeDays: number }, accountId?: string, environment?: 'DEMO' | 'SANDBOX' | 'PRODUCTION') => {
    const q = new URLSearchParams(); if (accountId && accountId !== 'ALL') q.set('accountId', accountId); if (environment) q.set('environment', environment);
    return request<{ supplier: Supplier }>(`/suppliers${q.toString() ? `?${q.toString()}` : ''}`, { method: 'POST', body: JSON.stringify(payload) });
  },
  getSupplierInvoices: () =>
    request<{ supplierInvoices: Array<Record<string, unknown>> }>('/supplier-invoices'),
  createSupplierInvoice: (payload: Record<string, unknown>, idempotencyKey: string) =>
    request<{ supplierInvoice: Record<string, unknown> }>('/supplier-invoices', {
      method: 'POST',
      body: JSON.stringify({ invoice: payload, idempotencyKey }),
    }),
  submitSupplierInvoiceForReview: (id: string) =>
    request<{ supplierInvoice: Record<string, unknown> }>(`/supplier-invoices/${encodeURIComponent(id)}/submit-review`, { method: 'POST' }),
  approveSupplierInvoice: (id: string) =>
    request<{ supplierInvoice: Record<string, unknown> }>(`/supplier-invoices/${encodeURIComponent(id)}/approve`, { method: 'POST' }),
  rejectSupplierInvoice: (id: string, reason: string) =>
    request<{ supplierInvoice: Record<string, unknown> }>(`/supplier-invoices/${encodeURIComponent(id)}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  getPurchaseOrders: (accountId?: string) => request<{ purchaseOrders: PurchaseOrder[]; receipts: any[] }>(`/purchase-orders${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  createPurchaseOrder: (payload: { supplierId: string; expectedDate?: string; notes?: string; taxMinor: number; lines: Array<{ productId: string; orderedQty: number; unitCostMinor: number }> }, idempotencyKey: string, accountId?: string) =>
    request<{ purchaseOrder: PurchaseOrder }>(`/purchase-orders${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey }),
    }),
  approvePurchaseOrder: (id: string) =>
    request<{ purchaseOrder: PurchaseOrder }>(`/purchase-orders/${id}/approve`, { method: 'POST' }),
  receivePO: (id: string, items: any[], discrepancyNote: string | undefined, idempotencyKey: string) =>
    request<{ success: boolean; receipt: any; purchaseOrder: PurchaseOrder; duplicate: boolean }>(`/purchase-orders/${id}/receive`, {
      method: 'POST',
      body: JSON.stringify({ items, discrepancyNote, idempotencyKey }),
    }),
  getReturns: (accountId?: string) => request<{ returns: ReturnOrder[] }>(`/returns${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  processReturnDisposition: (id: string, dispositions: any[], issueRefund: boolean, idempotencyKey: string) =>
    request<{ success: boolean; return: ReturnOrder; duplicate: boolean }>(`/returns/${id}/disposition`, {
      method: 'POST',
      body: JSON.stringify({ dispositions, issueRefund, idempotencyKey }),
    }),

  // Phase 3: 3PL
  get3PLClients: (accountId?: string) => request<{ clients: Client3PL[]; rateCards: RateCard[] }>(`/3pl/clients${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  getStorageSnapshots: (accountId?: string) => request<{ snapshots: any[] }>(`/3pl/storage-snapshots${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  getBillingPreview: (clientId: string, accountId?: string) =>
    request<any>(`/3pl/billing-preview${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify({ clientId }),
    }),

  // Phase 4: Finance
  getInvoices: (accountId?: string) => request<{ invoices: Invoice[] }>(`/finance/invoices${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  voidInvoice: (id: string, reason: string) =>
    request<{ success: boolean; invoice: Invoice }>(`/finance/invoices/${id}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  getPayments: (accountId?: string) => request<{ payments: Payment[] }>(`/finance/payments${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  recordPayment: (payload: any) =>
    request<{ payment: Payment }>('/finance/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getExpenses: (accountId?: string) => request<{ expenses: Expense[] }>(`/finance/expenses${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  getFinancialLedger: (accountId?: string) => request<{ ledger: FinancialLedgerEntry[] }>(`/finance/ledger${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  allocateStoreFinance: (payload: { marketplaceAccountId: string; sourceType: 'INVOICE' | 'EXPENSE' | 'PAYMENT' | 'JOURNAL_ENTRY'; sourceId: string; amountMinor: number; currency: string; note?: string }) =>
    request<{ allocation: unknown }>('/finance/allocations', { method: 'POST', body: JSON.stringify(payload) }),

  // Reports
  getReport: (id: string, params: { startDate?: string; endDate?: string; accountId?: string; sku?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.startDate) q.set('startDate', params.startDate);
    if (params.endDate) q.set('endDate', params.endDate);
    if (params.accountId) q.set('accountId', params.accountId);
    if (params.sku) q.set('sku', params.sku);
    return request<any>(`/reports/${id}?${q.toString()}`);
  },
  exportReport: (id: string, params: { startDate?: string; endDate?: string; accountId?: string; sku?: string } = {}) => {
    const q = new URLSearchParams({ format: 'csv' });
    if (params.startDate) q.set('startDate', params.startDate);
    if (params.endDate) q.set('endDate', params.endDate);
    if (params.accountId) q.set('accountId', params.accountId);
    if (params.sku) q.set('sku', params.sku);
    return requestBlob(`/reports/${id}?${q.toString()}`);
  },

  // Order Editing
  editOrder: (
    id: string,
    payload: {
      items?: { sku: string; quantity: number; unitPriceMinor: number }[];
      shippingFeeMinor?: number;
      customerName?: string;
      customerEmail?: string;
      shippingAddress?: any;
      notes?: string;
      reason: string;
      status?: any;
      allowOverride?: boolean;
    }
  ) =>
    request<{ order: Order }>(`/orders/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Phase 4: eBay Payouts & Reconciliation
  getPayouts: (accountId?: string) => {
    const q = accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : '';
    return request<{ payouts: EbayPayout[]; balances: any }>(`/payouts${q}`);
  },
  confirmPayoutDeposit: (id: string, bankReference: string) =>
    request<{ payout: EbayPayout; success: boolean }>(`/payouts/${id}/confirm-deposit`, {
      method: 'POST',
      body: JSON.stringify({ bankReference }),
    }),
  getReconciliations: (accountId?: string) => {
    const q = accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : '';
    return request<{ reconciliations: FinancialReconciliation[] }>(`/reconciliation${q}`);
  },

  // Warehouse layout
  getWarehouseLayout: (accountId?: string) => request<{
    warehouses: Array<{ id: string; name: string; code: string; address: string; isActive: boolean; totalCapacity: number; occupiedQty: number; zones: Array<{ name: string; aisles: string; type: string; capacity: number; locationCount: number }> }>;
    locations: Array<{ id: string; warehouseId: string; warehouseName: string; zone: string; aisle: string; shelf: string; bin: string; locationCode: string; locationType: string; capacityUnits: number; currentQty: number; occupiedQty: number; skuCount: number; isActive: boolean }>;
  }>(`/warehouses${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  createWarehouse: (payload: { name: string; code: string; address?: string }, accountId?: string) =>
    request<{ warehouse: unknown }>(`/warehouses${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`, { method: 'POST', body: JSON.stringify(payload) }),
  createWarehouseLocation: (warehouseId: string, payload: { locationCode: string; locationType: string; zone?: string; aisle?: string; shelf?: string; bin?: string; capacityUnits?: number }, accountId?: string) =>
    request<{ location: unknown }>(`/warehouses/${warehouseId}/locations${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`, { method: 'POST', body: JSON.stringify(payload) }),

  // Seller Shipping & Royal Mail
  getSellerShippingProfiles: () => request<{ profiles: any[] }>('/shipping/seller-profiles'),
  createSellerShippingProfile: (payload: { sellerName: string; sellerCode: string }) =>
    request<{ profile: any }>('/shipping/seller-profiles', { method: 'POST', body: JSON.stringify(payload) }),
  getRoyalMailConnections: () => request<{ connections: any[] }>('/shipping/royal-mail-connections'),
  createRoyalMailConnection: (payload: { sellerProfileId: string; connectionName: string; apiKey: string }) =>
    request<{ connection: any; verification: string }>('/shipping/royal-mail-connections', { method: 'POST', body: JSON.stringify(payload) }),
  verifyRoyalMailConnection: (connectionId: string) =>
    request<{ connection: { id: string; status: string; verifiedAt: string } }>(`/shipping/royal-mail-connections/${encodeURIComponent(connectionId)}/verify`, { method: 'POST' }),
  assignEbayAccountToSeller: (payload: { sellerProfileId: string; marketplaceAccountId: string }) =>
    request<{ success: boolean }>('/shipping/assign-ebay-account', { method: 'POST', body: JSON.stringify(payload) }),
  getSellerShippingMappings: () => request<{ mappings: any[] }>('/shipping/account-mappings'),
  saveSellerShippingMapping: (payload: { sellerProfileId: string; marketplaceAccountId: string; royalMailConnectionId: string }) =>
    request<{ mapping: any }>('/shipping/account-mappings', { method: 'POST', body: JSON.stringify(payload) }),
  getSellerShippingShipments: (activeRoyalMailOnly = false) => request<{ shipments: any[]; royalMailOrders?: { matched: any[]; unmatched: any[] } }>(`/shipping/shipments${activeRoyalMailOnly ? '?activeRoyalMailOnly=true' : ''}`),
  uploadRoyalMailTrackingToEbay: (shipmentId: string) =>
    request<{ success: boolean; status: 'CREATED' | 'ALREADY_EXISTS'; shipmentId: string }>(`/shipping/shipments/${encodeURIComponent(shipmentId)}/upload-ebay`, { method: 'POST' }),

  // Phase 3: Warehouse Services
  getWarehouseServicesSummary: (accountId?: string) => request<any>(`/warehouse-services/summary${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  getPackagingJobs: (accountId?: string) => request<{ packagingJobs: WarehousePackagingJob[] }>(`/warehouse-services/packaging${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  createPackagingJob: (payload: Partial<WarehousePackagingJob>, accountId?: string) =>
    request<{ job: WarehousePackagingJob }>(`/warehouse-services/packaging${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getShippingJobs: (accountId?: string) => request<{ shippingJobs: WarehouseShippingJob[] }>(`/warehouse-services/shipping${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  createShippingJob: (payload: Partial<WarehouseShippingJob>, accountId?: string) =>
    request<{ job: WarehouseShippingJob }>(`/warehouse-services/shipping${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Phase 1: Dropshipping Calculator
  getDropshippingCalculations: (accountId?: string) =>
    request<{ calculations: DropshippingCalculation[] }>(`/dropshipping/calculations${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`),
  saveDropshippingCalculation: (payload: Partial<DropshippingCalculation>, accountId?: string) =>
    request<{ calculation: DropshippingCalculation }>(`/dropshipping/calculations${accountId && accountId !== 'ALL' ? `?accountId=${encodeURIComponent(accountId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // System
  getAuditLogs: () => request<{ logs: AuditLogEntry[] }>('/audit-logs'),
  getNotifications: () => request<{ notifications: NotificationItem[]; totalCount: number; unreadCount: number }>('/notifications'),
  dismissNotification: (id: string) =>
    request<{ success: boolean }>(`/notifications/${id}/dismiss`, { method: 'POST' }),
  markNotificationsRead: () =>
    request<{ success: boolean; updated: number }>('/notifications/read-all', { method: 'POST' }),
  getPushPublicKey: () => request<{ enabled: boolean; publicKey: string | null }>('/notifications/push/public-key'),
  savePushSubscription: (subscription: PushSubscriptionJSON) =>
    request<{ success: boolean; alreadySubscribed?: boolean }>('/notifications/push/subscriptions', { method: 'POST', body: JSON.stringify(subscription) }),
  removePushSubscription: (endpoint: string) =>
    request<{ success: boolean }>('/notifications/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint }) }),
  getConfig: () => request<{ config: SystemConfig }>('/system/config'),
  updateConfig: (config: Partial<SystemConfig>) =>
    request<{ config: SystemConfig }>('/system/config', {
      method: 'POST',
      body: JSON.stringify(config),
    }),
  getHealth: () => request<{ success: boolean; message: string; platform: string }>('/health'),
  inviteEmployee: (payload: { email: string; fullName: string; roleId: string }) =>
    request<{ success: boolean; invitationId: string; email: string; message: string }>('/access/invitations', {
      method: 'POST', body: JSON.stringify(payload),
    }),
};

