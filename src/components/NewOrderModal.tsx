import React, { useState, useEffect } from 'react';
import { ShoppingCart, XCircle, Plus, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { Product, User, SystemConfig } from '../types';

interface NewOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User;
  config: SystemConfig;
  selectedStoreId: string;
  selectedEnvironment: 'DEMO' | 'SANDBOX' | 'PRODUCTION';
  onSuccess: () => void;
}

export const NewOrderModal: React.FC<NewOrderModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  config,
  selectedStoreId,
  selectedEnvironment,
  onSuccess,
}) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [lines, setLines] = useState<{ productId: string; quantity: number; unitPriceMinor: number }[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      loadProducts();
    }
  }, [isOpen, selectedStoreId, selectedEnvironment]);

  const loadProducts = async () => {
    try {
      const res = await api.getProducts(selectedStoreId, selectedEnvironment);
      setProducts(res.products);
      if (res.products.length > 0 && lines.length === 0) {
        setLines([{ productId: res.products[0].id, quantity: 1, unitPriceMinor: res.products[0].sellingPriceMinor }]);
      }
    } catch (err) {
      console.error(err);
    }
  };

  if (!isOpen) return null;

  const handleAddLine = () => {
    if (products.length > 0) {
      setLines([...lines, { productId: products[0].id, quantity: 1, unitPriceMinor: products[0].sellingPriceMinor }]);
    }
  };

  const handleRemoveLine = (index: number) => {
    setLines(lines.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);

    if (lines.length === 0) {
      setErrorMsg('At least one line item is required.');
      setSubmitting(false);
      return;
    }

    try {
      if (lines.some((line) => !products.some((product) => product.id === line.productId))) throw new Error('One or more selected products are unavailable. Refresh the product list and try again.');
      const payloadLines = lines.map((l) => {
        const prod = products.find((p) => p.id === l.productId);
        if (!prod) throw new Error('A selected product is no longer available. Please refresh products and try again.');
        if (!Number.isInteger(l.quantity) || l.quantity < 1) throw new Error('Each item quantity must be at least 1.');
        if (!Number.isInteger(l.unitPriceMinor) || l.unitPriceMinor < 0) throw new Error('Enter a valid selling price for every item.');
        return { productId: prod.id, sku: prod.sku, productName: prod.name, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor };
      });

      await api.createOrder({
        salesSource: 'MANUAL',
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        shippingAddress: {
          name: customerName,
          street,
          city,
          postalCode,
          country: 'United Kingdom',
        },
        lines: payloadLines,
        notes,
      }, selectedStoreId, selectedEnvironment);

      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to create order');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-60 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full border border-gray-200 p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-gray-200 pb-3">
          <div className="flex items-center space-x-2">
            <ShoppingCart className="w-5 h-5 text-indigo-600" />
            <h3 className="text-sm font-bold text-gray-900">Create Direct / Phone Order (FR-ORD-08)</h3>
          </div>
          <button onClick={onClose}>
            <XCircle className="w-5 h-5 text-gray-400" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-rose-800 text-xs">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Customer / Buyer Name *</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full border border-gray-300 rounded p-1.5"
                required
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Customer Email *</label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                className="w-full border border-gray-300 rounded p-1.5"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block font-semibold text-gray-700 mb-1">Street Address</label>
              <input
                type="text"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                className="w-full border border-gray-300 rounded p-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full border border-gray-300 rounded p-1.5"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-semibold text-gray-700">Order Line Items</label>
              <button
                type="button"
                onClick={handleAddLine}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Item</span>
              </button>
            </div>

            <input
              type="search"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Search products by SKU or title…"
              className="mb-2 w-full rounded border border-gray-300 p-2"
            />
            <div className="space-y-2">
              {lines.map((l, idx) => {
                const product = products.find((p) => p.id === l.productId);
                const matches = products.filter((p) => (p.sku + ' ' + p.name).toLowerCase().includes(productSearch.trim().toLowerCase()));
                const lineRevenue = l.quantity * l.unitPriceMinor;
                const hasProductCost = product?.costPriceMinor != null && Number.isFinite(Number(product.costPriceMinor));
                const lineCost = hasProductCost ? l.quantity * Number(product?.costPriceMinor) : null;
                return (
                  <div key={idx} className="rounded border border-gray-200 p-2 space-y-2">
                    <div className="flex items-center gap-2">
                      <select
                        value={l.productId}
                        onChange={(e) => {
                          const selected = products.find((p) => p.id === e.target.value);
                          setLines(lines.map((line, index) => index === idx ? { ...line, productId: e.target.value, unitPriceMinor: selected?.sellingPriceMinor ?? 0 } : line));
                        }}
                        className="min-w-0 flex-1 rounded border border-gray-300 bg-white p-1.5"
                        required
                      >
                        {matches.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
                        {product && !matches.some((p) => p.id === product.id) && <option value={product.id}>{product.sku} — {product.name}</option>}
                      </select>
                      <input type="number" min="1" step="1" value={l.quantity} aria-label="Quantity"
                        onChange={(e) => setLines(lines.map((line, index) => index === idx ? { ...line, quantity: Number(e.target.value) } : line))}
                        className="w-16 rounded border border-gray-300 p-1.5 text-center font-bold" />
                      {lines.length > 1 && <button type="button" onClick={() => handleRemoveLine(idx)} className="p-1.5 text-rose-500 hover:text-rose-700" aria-label="Remove item"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-gray-600">Unit selling price (£)
                        <input type="number" min="0" step="0.01" value={(l.unitPriceMinor / 100).toFixed(2)}
                          onChange={(e) => setLines(lines.map((line, index) => index === idx ? { ...line, unitPriceMinor: Math.round(Number(e.target.value) * 100) } : line))}
                          className="mt-1 w-full rounded border border-gray-300 p-1.5" />
                      </label>
                      <div className="text-gray-600">Available stock
                        <div className="mt-1 rounded bg-slate-50 p-1.5 font-semibold">{product && 'stockAvailable' in product ? Number((product as Product & { stockAvailable?: number }).stockAvailable ?? 0).toLocaleString('en-GB') : 'Not provided'}</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2 text-[11px] text-gray-600">
                      <span>Line revenue: £{(lineRevenue / 100).toFixed(2)}</span>
                      <span>Product cost: {lineCost == null ? 'Unavailable' : `£${(lineCost / 100).toFixed(2)}`}</span>
                      <span className={lineCost == null ? 'font-semibold text-slate-500' : lineRevenue - lineCost >= 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-rose-700'}>Gross profit: {lineCost == null ? 'Unavailable' : `£${((lineRevenue - lineCost) / 100).toFixed(2)}`}</span>
                    </div>
                  </div>
                );
              })}
              {products.length === 0 && <p className="rounded bg-amber-50 p-2 text-amber-800">No products are available for this account. No placeholder product will be used.</p>}
            </div>
          </div>

          <div className="flex justify-end space-x-2 pt-2 border-t border-gray-200">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 bg-gray-100 text-gray-700 font-medium rounded text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || products.length === 0 || lines.length === 0}
              className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded text-xs shadow-2xs disabled:opacity-50"
            >
              {submitting ? 'Creating...' : 'Place Direct Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
