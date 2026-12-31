import React, { useState, useEffect } from 'react';
import {
  Package,
  Plus,
  Search,
  Filter,
  Download,
  AlertTriangle,
  Lock,
  Tag,
  CheckCircle,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { Product, User, SystemConfig, Client3PL } from '../types';
import { EbayStockSourcePanel } from './EbayStockSourcePanel';
import { SellerProductPriceModal } from './SellerProductPriceModal';
import { ProductImageManager } from './ProductImageManager';
import { SupplierProductMappingModal } from './SupplierProductMappingModal';
import { ClientProductCostModal } from './ClientProductCostModal';
import { ReplenishmentPolicyModal } from './ReplenishmentPolicyModal';

interface ProductsViewProps {
  currentUser: User;
  config: SystemConfig;
  selectedStoreId: string;
  selectedEnvironment: 'DEMO' | 'SANDBOX' | 'PRODUCTION';
  permissions: string[];
  initialFilter?: any;
  initialAction?: string;
}

const formatMoney = (minor: number, currency: string) => new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format((Number(minor) || 0) / 100);

export const ProductsView: React.FC<ProductsViewProps> = ({
  currentUser,
  config,
  selectedStoreId,
  selectedEnvironment,
  permissions,
  initialFilter,
  initialAction,
}) => {
  const canManageInventory = permissions.includes('*') || permissions.includes('inventory.manage');
  const canManagePurchasing = permissions.includes('*') || permissions.includes('purchasing.manage');
  const canManageProducts = permissions.includes('*') || permissions.includes('products.manage');
  const canCreateProducts = permissions.includes('*') || permissions.includes('products.create');
  const canManageFulfilment = permissions.includes('*') || permissions.includes('fulfilment.manage');
  const [products, setProducts] = useState<any[]>([]);
  const [clients, setClients] = useState<Client3PL[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [filterLowStockOnly, setFilterLowStockOnly] = useState(initialFilter?.filter === 'LOW_STOCK');
  const [showAddModal, setShowAddModal] = useState(false);
  const [sellerPriceProduct, setSellerPriceProduct] = useState<any | null>(null);
  const [imageProduct, setImageProduct] = useState<any | null>(null);
  const [supplierProduct, setSupplierProduct] = useState<any | null>(null);
  const [costProduct, setCostProduct] = useState<any | null>(null);
  const [replenishmentProduct, setReplenishmentProduct] = useState<any | null>(null);

  // New product form
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newBarcode, setNewBarcode] = useState('');
  const [newWeightKg, setNewWeightKg] = useState('');
  const [newLengthCm, setNewLengthCm] = useState('');
  const [newWidthCm, setNewWidthCm] = useState('');
  const [newHeightCm, setNewHeightCm] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newCost, setNewCost] = useState('');
  const [newPackagingCost, setNewPackagingCost] = useState('');
  const [newAdditionalCost, setNewAdditionalCost] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newVatRate, setNewVatRate] = useState(String(config.defaultVatRatePercent ?? 0));
  const [newPrimaryImageUrl, setNewPrimaryImageUrl] = useState('');
  const [newAdditionalImageUrls, setNewAdditionalImageUrls] = useState('');
  const [newPackagingType, setNewPackagingType] = useState('STANDARD_BOX');
  const [newPackagingWeightKg, setNewPackagingWeightKg] = useState('');
  const [newThreshold, setNewThreshold] = useState('');
  const [newReorder, setNewReorder] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (initialAction === 'ADD_PRODUCT') setShowAddModal(true);
  }, [initialAction]);

  useEffect(() => {
    loadProducts();
  }, [currentUser.id, selectedStoreId, selectedEnvironment]);

  const loadProducts = async () => {
    setLoading(true);
    setLoadError('');
    setProducts([]);
    try {
      const [res, clientRes] = await Promise.all([
        api.getProducts(selectedStoreId, selectedEnvironment),
        api.get3PLClients(selectedStoreId).catch(() => ({ clients: [], rateCards: [] })),
      ]);
      setProducts(res.products || []);
      setClients(clientRes.clients || []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Production Product/SKU catalog could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!newSku.trim() || !newName.trim() || !newCategory.trim()) {
      setFormError('SKU, Product Name and Category are required.');
      return;
    }
    const cost = Number.parseFloat(newCost);
    const packagingCost = newPackagingCost.trim() ? Number.parseFloat(newPackagingCost) : 0;
    const additionalCost = newAdditionalCost.trim() ? Number.parseFloat(newAdditionalCost) : 0;
    const price = Number.parseFloat(newPrice);
    const vatRate = Number.parseFloat(newVatRate);
    const threshold = Number.parseInt(newThreshold, 10);
    const reorder = Number.parseInt(newReorder, 10);
    const dimensionValues = [newLengthCm, newWidthCm, newHeightCm];
    const enteredDimensions = dimensionValues.filter(value => value.trim() !== '').length;
    if (enteredDimensions > 0 && enteredDimensions < 3) {
      setFormError('Enter length, width and height together, or leave all three blank.');
      return;
    }
    const physicalValues = [newWeightKg, ...dimensionValues].filter(value => value.trim() !== '').map(Number);
    if (physicalValues.some(value => !Number.isFinite(value) || value < 0)) {
      setFormError('Weight and dimensions must be valid non-negative numbers.');
      return;
    }
    if (![cost, packagingCost, additionalCost, price].every(value => Number.isFinite(value) && value >= 0) ||
        !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100 ||
        ![threshold, reorder].every(value => Number.isSafeInteger(value) && value >= 0)) {
      setFormError('Enter valid non-negative cost, price and stock thresholds.');
      return;
    }

    try {
      await api.createProduct({
        sku: newSku.trim().toUpperCase(),
        name: newName.trim(),
        barcode: newBarcode.trim() || undefined,
        weightKg: newWeightKg.trim() ? Number(newWeightKg) : undefined,
        dimensions: enteredDimensions === 3 ? {
          lengthCm: Number(newLengthCm),
          widthCm: Number(newWidthCm),
          heightCm: Number(newHeightCm),
        } : undefined,
        category: newCategory.trim(),
        costPriceMinor: Math.round(cost * 100),
        packagingCostMinor: Math.round(packagingCost * 100),
        additionalCostMinor: Math.round(additionalCost * 100),
        sellingPriceMinor: Math.round(price * 100),
        vatRatePercent: vatRate,
        primaryImageUrl: newPrimaryImageUrl.trim() || undefined,
        additionalImageUrls: newAdditionalImageUrls.split(/\r?\n/).map(url => url.trim()).filter(Boolean),
        packagingDefaults: { packagingType: newPackagingType, weightKg: newPackagingWeightKg.trim() ? Number(newPackagingWeightKg) : undefined },
        lowStockThreshold: threshold,
        reorderLevel: reorder,
        ownerType: currentUser.role === 'CLIENT_USER' ? 'CLIENT' : 'OPERATOR',
        ownerId: currentUser.role === 'CLIENT_USER' ? currentUser.clientId : 'operator',
      }, selectedStoreId, selectedEnvironment);

      setShowAddModal(false);
      // Reset form
      setNewSku('');
      setNewName('');
      setNewBarcode('');
      setNewWeightKg('');
      setNewLengthCm('');
      setNewWidthCm('');
      setNewHeightCm('');
      setNewCategory('');
      setNewCost(''); setNewPackagingCost(''); setNewAdditionalCost('');
      setNewPrice('');
      setNewVatRate(String(config.defaultVatRatePercent ?? 0));
      setNewPrimaryImageUrl(''); setNewAdditionalImageUrls(''); setNewPackagingType('STANDARD_BOX'); setNewPackagingWeightKg('');
      setNewThreshold('');
      setNewReorder('');
      loadProducts();
    } catch (err: any) {
      setFormError(err.message || 'Failed to create product');
    }
  };

  const csvTextCell = (value: unknown) => {
    const text = String(value ?? '');
    const safeValue = /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safeValue.replace(/"/g, '""')}"`;
  };

  const exportCsv = () => {
    const headers = ['SKU', 'Product Name', 'Category', 'Barcode', 'Purchase Cost', 'Packaging Cost', 'Additional Cost', 'Total Landed Cost', 'Selling Price', 'Gross Profit', 'VAT Rate (%)', 'Weight (kg)', 'Length (cm)', 'Width (cm)', 'Height (cm)', 'Available', 'On Hand', 'Reserved', 'Incoming', 'Low Stock Threshold', 'Reorder Target Level'];
    const rows = filteredProducts.map((p) => [
      csvTextCell(p.sku),
      csvTextCell(p.name),
      csvTextCell(p.category),
      csvTextCell(p.barcode || ''),
      p.costPriceMinor / 100, p.packagingCostMinor / 100, p.additionalCostMinor / 100,
      (Number(p.costPriceMinor || 0) + Number(p.packagingCostMinor || 0) + Number(p.additionalCostMinor || 0)) / 100,
      p.sellingPriceMinor / 100,
      (Number(p.sellingPriceMinor || 0) - Number(p.costPriceMinor || 0) - Number(p.packagingCostMinor || 0) - Number(p.additionalCostMinor || 0)) / 100,
      p.vatRatePercent ?? 0,
      p.weightKg ?? '',
      p.dimensions?.lengthCm ?? '',
      p.dimensions?.widthCm ?? '',
      p.dimensions?.heightCm ?? '',
      p.stockAvailable,
      p.stockOnHand,
      p.stockReserved,
      p.stockIncoming,
      p.lowStockThreshold,
      p.reorderLevel,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Product_Catalog_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
  };

  const isWarehouseStaff = currentUser.role === 'WAREHOUSE_STAFF';
  const productTableColumnCount = 13 + (canManageProducts ? 1 : 0) + (isWarehouseStaff ? 0 : 3 + (canManageProducts ? 1 : 0) + (canManagePurchasing ? 1 : 0) + (canManageFulfilment ? 1 : 0)) + (canManageInventory ? 1 : 0);

  const filteredProducts = products.filter((p) => {
    if (filterLowStockOnly && p.stockAvailable > p.lowStockThreshold) return false;
    if (!search) return true;
    const s = search.toLowerCase();
    return (
      String(p.sku ?? '').toLowerCase().includes(s) ||
      String(p.name ?? '').toLowerCase().includes(s) ||
      String(p.category ?? '').toLowerCase().includes(s) ||
      String(p.barcode ?? '').toLowerCase().includes(s)
    );
  });

  return (
    <div className="space-y-4">
      {loadError && <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"><span>{loadError}</span><button type="button" onClick={() => void loadProducts()} className="shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 font-semibold">Retry</button></div>}
      <EbayStockSourcePanel selectedStoreId={selectedStoreId} selectedEnvironment={selectedEnvironment} localRecords={products} stockRecords={products} allocationRecords={[]} onCreateProduct={(listing) => { setNewSku(listing.sku.toUpperCase()); setNewName(listing.title); setShowAddModal(true); }} mode="PRODUCTS" />

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">Products & SKU Catalog</h1>
          <p className="text-xs text-gray-500">
            Master SKU definitions with real-time ledger-backed inventory levels and threshold alerts.
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          <button
            onClick={exportCsv}
            className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 shadow-2xs transition sm:w-auto"
          >
            <Download className="w-3.5 h-3.5 text-gray-500" />
            <span>Export Catalog</span>
          </button>

          {canCreateProducts && !isWarehouseStaff && (
            <button
              onClick={() => setShowAddModal(true)}
              className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 shadow-2xs transition sm:w-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add New Product</span>
            </button>
          )}
        </div>
      </div>

      {/* Warehouse Staff Privacy Banner */}
      {isWarehouseStaff && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs text-amber-800 flex items-center space-x-2">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Role Restriction Enforced (SRS S4):</strong> Cost prices and gross margins are redacted from warehouse staff view.
          </span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white border border-gray-200 rounded-lg p-3 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="relative w-full min-w-0 flex-1 sm:min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search products"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKU code, product title, category, barcode..."
            className="w-full pl-8 pr-9 py-1.5 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear product search"
              title="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <XCircle className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center space-x-3">
          <label className="flex items-center space-x-1.5 cursor-pointer text-gray-700 font-medium">
            <input
              type="checkbox"
              checked={filterLowStockOnly}
              onChange={(e) => setFilterLowStockOnly(e.target.checked)}
              className="rounded text-indigo-600 focus:ring-indigo-500"
            />
            <span>Show Low Stock Only</span>
          </label>
        </div>
      </div>

      <div className="text-xs text-gray-500">Showing <strong className="text-gray-900">{filteredProducts.length}</strong> of <strong className="text-gray-900">{products.length}</strong> products / SKUs</div>

      {/* Catalog Table */}
      <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-2.5 px-3 w-12">#</th>
                <th className="py-2.5 px-3">SKU Code</th>
                <th className="py-2.5 px-3">Product Name & Category</th>
                <th className="py-2.5 px-3">Owner</th>
                <th className="py-2.5 px-3">Barcode</th>
                <th className="py-2.5 px-3">Weight (kg)</th>
                <th className="py-2.5 px-3">Dimensions (cm)</th>
                {!isWarehouseStaff && <th className="py-2.5 px-3">Unit Cost (£)</th>}
                {!isWarehouseStaff && <th className="py-2.5 px-3">Selling Price (£)</th>}
                {!isWarehouseStaff && <th className="py-2.5 px-3">VAT (%)</th>}
                <th className="py-2.5 px-3">Available</th>
                <th className="py-2.5 px-3">On Hand</th>
                <th className="py-2.5 px-3">Reserved</th>
                <th className="py-2.5 px-3">Incoming</th>
                <th className="py-2.5 px-3 text-right">Low Stock Threshold</th>
                <th className="py-2.5 px-3 text-right">Reorder Target</th>
                {!isWarehouseStaff && canManageProducts && <th className="py-2.5 px-3">Seller Pricing</th>}
                {canManageProducts && <th className="py-2.5 px-3">Images</th>}
                {!isWarehouseStaff && canManagePurchasing && <th className="py-2.5 px-3">Supplier</th>}
                {!isWarehouseStaff && canManageFulfilment && <th className="py-2.5 px-3">Client Cost</th>}
                {canManageInventory && <th className="py-2.5 px-3">Replenishment</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-gray-700">
              {loading ? (
                <tr>
                  <td colSpan={productTableColumnCount} className="py-8 text-center text-gray-500">
                    Loading catalog items...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={isWarehouseStaff ? 13 : 15} className="py-8 text-center text-gray-500">
                    No products found.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p, index) => {
                  const isLow = p.stockAvailable <= p.lowStockThreshold;
                  return (
                    <tr key={p.id} className="hover:bg-gray-50/80 transition">
                      <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{index + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">
                        {p.sku}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-gray-900">{p.name}</div>
                        <div className="text-[11px] text-gray-500">{p.category}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            p.ownerType === 'OPERATOR'
                              ? 'bg-slate-100 text-slate-800'
                              : 'bg-indigo-100 text-indigo-800'
                          }`}
                        >
                          {p.ownerType === 'OPERATOR' ? 'Operator' : (clients.find(client => client.id === p.ownerId)?.companyName || '3PL Client')}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-gray-500 text-[11px]">
                        {p.barcode || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-gray-600">{p.weightKg != null ? `${p.weightKg} kg` : '—'}</td>
                      <td className="py-2.5 px-3 text-gray-600 whitespace-nowrap">{p.dimensions ? `${p.dimensions.lengthCm} × ${p.dimensions.widthCm} × ${p.dimensions.heightCm}` : '—'}</td>
                      {!isWarehouseStaff && (
                        <td className="py-2.5 px-3 font-medium text-gray-700">
                          {formatMoney(p.costPriceMinor, config.baseCurrency)}
                        </td>
                      )}
                      {!isWarehouseStaff && (
                        <td className="py-2.5 px-3 font-bold text-gray-900">
                          {formatMoney(p.sellingPriceMinor, config.baseCurrency)}
                        </td>
                      )}
                      {!isWarehouseStaff && <td className="py-2.5 px-3 text-gray-700">{Number(p.vatRatePercent ?? 0).toFixed(2)}%</td>}
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-bold px-2 py-0.5 rounded text-xs ${
                            isLow
                              ? 'bg-rose-100 text-rose-800 border border-rose-200'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {p.stockAvailable} units
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-gray-900">{p.stockOnHand}</td>
                      <td className="py-2.5 px-3 text-indigo-700 font-medium">{p.stockReserved}</td>
                      <td className="py-2.5 px-3 text-blue-700 font-medium">{p.stockIncoming}</td>
                      <td className="py-2.5 px-3 text-right text-gray-500 font-mono">
                        ≤ {p.lowStockThreshold}
                      </td>
                      <td className="py-2.5 px-3 text-right text-gray-500 font-mono">
                        {p.reorderLevel}
                      </td>
                      {!isWarehouseStaff && canManageProducts && <td className="py-2.5 px-3"><button type="button" disabled={selectedStoreId === 'ALL'} onClick={() => setSellerPriceProduct(p)} className="rounded border border-indigo-200 px-2 py-1 text-[11px] font-semibold text-indigo-700 disabled:opacity-40">Set seller price</button></td>}
                      {canManageProducts && <td className="py-2.5 px-3"><button type="button" onClick={() => setImageProduct(p)} className="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700">Manage images</button></td>}
                      {!isWarehouseStaff && canManagePurchasing && <td className="py-2.5 px-3"><button type="button" onClick={() => setSupplierProduct(p)} className="rounded border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-700">Map supplier</button></td>}
                      {!isWarehouseStaff && canManageFulfilment && <td className="py-2.5 px-3"><button type="button" onClick={() => setCostProduct(p)} className="rounded border border-violet-200 px-2 py-1 text-[11px] font-semibold text-violet-700">Set client costs</button></td>}
                      {canManageInventory && <td className="py-2.5 px-3"><button type="button" onClick={() => setReplenishmentProduct(p)} className="rounded border border-amber-200 px-2 py-1 text-[11px] font-semibold text-amber-700">Set policy</button></td>}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {replenishmentProduct && <ReplenishmentPolicyModal product={replenishmentProduct} environment="PRODUCTION" accountId="ALL" canManageInventory={canManageInventory} canManagePurchasing={canManagePurchasing} onClose={() => setReplenishmentProduct(null)} />}\n      {costProduct && <ClientProductCostModal product={costProduct} environment="PRODUCTION" accountId="ALL" currency={config.baseCurrency} onClose={() => setCostProduct(null)} />}\n      {supplierProduct && <SupplierProductMappingModal product={supplierProduct} environment="PRODUCTION" accountId="ALL" currency={config.baseCurrency} onClose={() => setSupplierProduct(null)} />}\n      {imageProduct && <ProductImageManager product={imageProduct} environment="PRODUCTION" onClose={() => setImageProduct(null)} />}\n      {sellerPriceProduct && <SellerProductPriceModal product={sellerPriceProduct} accountId={selectedStoreId} environment="PRODUCTION" currency={config.baseCurrency} onClose={() => setSellerPriceProduct(null)} />}

      {/* Add Product Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-60 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full border border-gray-200 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 pb-3">
              <div className="flex items-center space-x-2">
                <Package className="w-5 h-5 text-indigo-600" />
                <h3 className="text-sm font-bold text-gray-900">Create Catalog Product & SKU</h3>
              </div>
              <button onClick={() => setShowAddModal(false)}>
                <XCircle className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-rose-800 text-xs">
                {formError}
              </div>
            )}

            <form onSubmit={handleCreateProduct} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">SKU Code *</label>
                  <input
                    type="text"
                    value={newSku}
                    onChange={(e) => setNewSku(e.target.value)}
                    placeholder="e.g. NX-MIC-006"
                    className="w-full border border-gray-300 rounded-md p-2 font-mono uppercase"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="Enter category from your catalog"
                    className="w-full border border-gray-300 rounded-md p-2"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Product Title *</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Studio Condenser USB Microphone"
                  className="w-full border border-gray-300 rounded-md p-2"
                  required
                />
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Barcode / EAN</label>
                <input
                  type="text"
                  value={newBarcode}
                  onChange={(e) => setNewBarcode(e.target.value)}
                  placeholder="e.g. 5060001001099"
                  className="w-full border border-gray-300 rounded-md p-2 font-mono"
                />
              </div>

              <div className="rounded-md border border-gray-200 bg-slate-50 p-3 space-y-2">
                <div className="font-semibold text-gray-800">Physical Product Specifications</div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-gray-700 mb-1">Weight (kg)</label>
                    <input type="number" min="0" step="0.001" value={newWeightKg} onChange={(e) => setNewWeightKg(e.target.value)} placeholder="Optional" className="w-full border border-gray-300 rounded-md p-2" />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block font-semibold text-gray-700 mb-1">Length (cm)
                      <input type="number" min="0" step="0.1" value={newLengthCm} onChange={(e) => setNewLengthCm(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-md p-2" />
                    </label>
                    <label className="block font-semibold text-gray-700 mb-1">Width (cm)
                      <input type="number" min="0" step="0.1" value={newWidthCm} onChange={(e) => setNewWidthCm(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-md p-2" />
                    </label>
                    <label className="block font-semibold text-gray-700 mb-1">Height (cm)
                      <input type="number" min="0" step="0.1" value={newHeightCm} onChange={(e) => setNewHeightCm(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-md p-2" />
                    </label>
                  </div>
                </div>
                <p className="text-[10px] text-gray-500">Optional values are saved only when entered. Dimensions use centimetres and weight uses kilograms.</p>
              </div>

              <div className="rounded-md border border-gray-200 bg-slate-50 p-3 space-y-2">
                <div className="font-semibold text-gray-800">Product Images</div>
                <label className="block font-semibold text-gray-700">Primary Image URL</label>
                <input type="url" value={newPrimaryImageUrl} onChange={e => setNewPrimaryImageUrl(e.target.value)} placeholder="https://..." className="w-full border border-gray-300 rounded-md p-2" />
                <label className="block font-semibold text-gray-700">Additional Image URLs (one per line)</label>
                <textarea rows={3} value={newAdditionalImageUrls} onChange={e => setNewAdditionalImageUrls(e.target.value)} placeholder="https://image-2...&#10;https://image-3..." className="w-full border border-gray-300 rounded-md p-2" />
              </div>
              <div className="rounded-md border border-gray-200 bg-slate-50 p-3 space-y-2">
                <div className="font-semibold text-gray-800">Default Packaging</div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="font-semibold text-gray-700">Packaging Type
                    <select value={newPackagingType} onChange={e => setNewPackagingType(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-md p-2">
                      <option value="STANDARD_BOX">Standard Box</option><option value="BUBBLE_MAILER">Bubble Mailer</option><option value="POLY_MAILER">Poly Mailer</option><option value="CUSTOM">Custom</option>
                    </select>
                  </label>
                  <label className="font-semibold text-gray-700">Packed Weight (kg)
                    <input type="number" min="0" step="0.001" value={newPackagingWeightKg} onChange={e => setNewPackagingWeightKg(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-md p-2" />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Purchase Cost (£)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newCost}
                    onChange={(e) => setNewCost(e.target.value)}
                    className="w-full border border-gray-300 rounded-md p-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Packaging Cost (£)</label>
                  <input type="number" min="0" step="0.01" value={newPackagingCost} onChange={e => setNewPackagingCost(e.target.value)} className="w-full border border-gray-300 rounded-md p-2" />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Additional Costs (£)</label>
                  <input type="number" min="0" step="0.01" value={newAdditionalCost} onChange={e => setNewAdditionalCost(e.target.value)} className="w-full border border-gray-300 rounded-md p-2" />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Selling Price (£)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    className="w-full border border-gray-300 rounded-md p-2"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Product VAT Rate (%)</label>
                <input type="number" min="0" max="100" step="0.01" value={newVatRate} onChange={(e) => setNewVatRate(e.target.value)} className="w-full border border-gray-300 rounded-md p-2" />
                <p className="mt-1 text-[10px] text-gray-500">Defaults to the workspace VAT rate. Set 0 for VAT-exempt products.</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Low Stock Alert Threshold</label>
                  <input
                    type="number"
                    value={newThreshold}
                    onChange={(e) => setNewThreshold(e.target.value)}
                    className="w-full border border-gray-300 rounded-md p-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Reorder Target Level</label>
                  <input
                    type="number"
                    value={newReorder}
                    onChange={(e) => setNewReorder(e.target.value)}
                    className="w-full border border-gray-300 rounded-md p-2"
                  />
                </div>
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3 py-1.5 bg-gray-100 text-gray-700 font-medium rounded-md text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md text-xs shadow-2xs"
                >
                  Save Product to Catalog
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
