import type { AuthContext } from '../types';
import { json } from '../http';

const environments = new Set(['DEMO', 'SANDBOX', 'PRODUCTION']);
const pageSize = 500;

async function readAll<T>(load: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await load(from, from + pageSize - 1);
    if (error) throw error;
    const page = (data || []) as T[];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

type Policy = {
  product_id: string; preferred_supplier_id: string | null; reorder_point: number;
  target_stock_level: number; safety_stock: number; auto_purchase_order_enabled: boolean; is_active: boolean;
};
type Product = { id: string; sku: string; name: string; cost_price_minor: number | string };
type Mapping = {
  product_id: string; supplier_id: string; last_cost_minor: number | string | null;
  currency: string; minimum_order_quantity: number; is_preferred: boolean; is_active: boolean;
};
type Ledger = { product_id: string; stock_state: string; quantity_delta: number };
type PurchaseOrder = { id: string };
type PoItem = { product_id: string; ordered_qty: number; received_qty: number };

export async function handleReplenishmentSuggestionsRoute(
  path: string, request: Request, url: URL, auth: AuthContext,
): Promise<Response | null> {
  if (path !== '/inventory/replenishment-suggestions' || request.method !== 'GET') return null;
  const environment = url.searchParams.get('environment') || 'PRODUCTION';
  const productId = url.searchParams.get('productId');
  if (!environments.has(environment)) return json({ error: 'A valid data environment is required.' }, 400);

  const db = auth.repositoryContext.supabase;
  const policies = await readAll<Policy>((from, to) => db.from('product_replenishment_policies')
    .select('product_id,preferred_supplier_id,reorder_point,target_stock_level,safety_stock,auto_purchase_order_enabled,is_active')
    .eq('organization_id', auth.organizationId).eq('data_environment', environment)
    .eq('is_active', true).range(from, to));
  const selectedPolicies = productId ? policies.filter(row => row.product_id === productId) : policies;
  if (!selectedPolicies.length) return json({ suggestions: [], summary: { monitored: 0, reorderRequired: 0 } });

  const productIds = [...new Set(selectedPolicies.map(row => row.product_id))];
  const [products, mappings, ledger, openOrders] = await Promise.all([
    readAll<Product>((from, to) => db.from('products')
      .select('id,sku,name,cost_price_minor').eq('organization_id', auth.organizationId)
      .eq('data_environment', environment).in('id', productIds).range(from, to)),
    readAll<Mapping>((from, to) => db.from('supplier_product_mappings')
      .select('product_id,supplier_id,last_cost_minor,currency,minimum_order_quantity,is_preferred,is_active')
      .eq('organization_id', auth.organizationId).eq('data_environment', environment)
      .eq('is_active', true).in('product_id', productIds).range(from, to)),
    readAll<Ledger>((from, to) => db.from('stock_ledger')
      .select('product_id,stock_state,quantity_delta').eq('organization_id', auth.organizationId)
      .eq('data_environment', environment).in('product_id', productIds).range(from, to)),
    readAll<PurchaseOrder>((from, to) => db.from('purchase_orders').select('id')
      .eq('organization_id', auth.organizationId).eq('data_environment', environment)
      .in('status', ['APPROVED', 'SENT', 'PARTIALLY_RECEIVED']).range(from, to)),
  ]);
  const productById = new Map(products.map(row => [row.id, row]));
  const openPoIds = openOrders.map(row => row.id);
  const openPoItems = openPoIds.length ? await readAll<PoItem>((from, to) => db.from('purchase_order_items')
    .select('product_id,ordered_qty,received_qty').eq('organization_id', auth.organizationId)
    .in('purchase_order_id', openPoIds).in('product_id', productIds).range(from, to)) : [];
  const openPoByProduct = new Map<string, number>();
  for (const row of openPoItems) openPoByProduct.set(row.product_id, (openPoByProduct.get(row.product_id) || 0) + Math.max(0, Number(row.ordered_qty) - Number(row.received_qty)));
  const stockByProduct = new Map<string, { onHand: number; reserved: number; incoming: number }>();
  for (const row of ledger) {
    const stock = stockByProduct.get(row.product_id) || { onHand: 0, reserved: 0, incoming: 0 };
    const quantity = Number(row.quantity_delta || 0);
    if (row.stock_state === 'ON_HAND') stock.onHand += quantity;
    if (row.stock_state === 'RESERVED') stock.reserved += quantity;
    if (row.stock_state === 'INCOMING') stock.incoming += quantity;
    stockByProduct.set(row.product_id, stock);
  }

  const suggestions = selectedPolicies.flatMap(policy => {
    const product = productById.get(policy.product_id);
    if (!product) return [];
    const stock = stockByProduct.get(product.id) || { onHand: 0, reserved: 0, incoming: 0 };
    const available = Math.max(0, stock.onHand - stock.reserved);
    const outstandingPurchaseOrders = openPoByProduct.get(product.id) || 0;
    const projectedAvailable = available + stock.incoming + outstandingPurchaseOrders;
    const needsReorder = projectedAvailable <= policy.reorder_point;
    const candidates = mappings.filter(row => row.product_id === product.id);
    const mapping = candidates.find(row => row.supplier_id === policy.preferred_supplier_id)
      || candidates.find(row => row.is_preferred) || candidates[0] || null;
    const rawQuantity = Math.max(0, policy.target_stock_level + policy.safety_stock - projectedAvailable);
    const moq = mapping?.minimum_order_quantity || 1;
    const suggestedQuantity = rawQuantity > 0 ? Math.ceil(rawQuantity / moq) * moq : 0;
    return [{
      productId: product.id, sku: product.sku, productName: product.name,
      onHand: stock.onHand, reserved: stock.reserved, available, incoming: stock.incoming,
      outstandingPurchaseOrders, projectedAvailable,
      reorderPoint: policy.reorder_point, targetStockLevel: policy.target_stock_level,
      safetyStock: policy.safety_stock, needsReorder,
      supplierId: mapping?.supplier_id || null, supplierMapped: Boolean(mapping),
      minimumOrderQuantity: moq, suggestedQuantity,
      unitCostMinor: mapping?.last_cost_minor == null ? Number(product.cost_price_minor || 0) : Number(mapping.last_cost_minor),
      currency: mapping?.currency?.trim() || 'GBP',
      autoPurchaseOrderEnabled: policy.auto_purchase_order_enabled,
      action: !needsReorder ? 'NO_ACTION' : mapping ? 'READY_FOR_DRAFT_PO' : 'SUPPLIER_MAPPING_REQUIRED',
    }];
  });
  return json({
    suggestions,
    summary: {
      monitored: suggestions.length,
      reorderRequired: suggestions.filter(row => row.needsReorder).length,
      supplierMappingRequired: suggestions.filter(row => row.action === 'SUPPLIER_MAPPING_REQUIRED').length,
    },
  });
}
