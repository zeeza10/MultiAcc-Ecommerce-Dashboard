import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, ArrowDownToLine, ArrowUpRight, Boxes, ClipboardList, CreditCard,
  DollarSign, Package, Receipt, RotateCcw, ShoppingBag, Truck, Users, Wallet
} from 'lucide-react';
import { api } from '../services/api';
import { Invoice, ReturnOrder, Payment, Order, StockLedgerEntry } from '../types';

// Shape returned by the existing GET /3pl/storage-snapshots API.
interface StorageSnapshot {
  id: string;
  clientId: string;
  clientName: string;
  snapshotDate: string;
  occupiedPallets: number;
  occupiedShelves: number;
  occupiedBins: number;
  estimatedCostMinor: number;
}

interface DashboardOperationsPanelsProps {
  selectedStoreId: string;
  selectedEnvironment: 'DEMO' | 'SANDBOX' | 'PRODUCTION';
  orderKpis: any;
  kpis: any;
  charts: any;
  onNavigate: (tab: any, filterState?: any) => void;
}

const formatCount = (value: number | null | undefined) =>
  value == null ? '—' : new Intl.NumberFormat('en-GB').format(value);

const formatDateUTC = (value: string | null | undefined) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
};

const formatDateTimeUTC = (value: string | null | undefined) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date) + ' UTC';
};

const formatMoney = (minor: number | null | undefined, currency = 'GBP') =>
  minor == null ? '—' : new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(minor / 100);

const outstanding = (invoice: Invoice) =>
  Math.max(0, Number(invoice.totalMinor || 0) - Number(invoice.paidAmountMinor || 0));

type DashboardMetric = {
  label: string;
  value: string;
  note: string;
  icon: React.ElementType;
  color: string;
  tab: string;
  filter?: Record<string, string>;
};

export const DashboardOperationsPanels: React.FC<DashboardOperationsPanelsProps> = ({
  selectedStoreId, selectedEnvironment, orderKpis, kpis, charts, onNavigate
}) => {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [returns, setReturns] = useState<ReturnOrder[]>([]);
  const [ebayReturnCount, setEbayReturnCount] = useState<number | null>(null);
  const [ebayReturnLoading, setEbayReturnLoading] = useState(true);
  const [ebayReturnError, setEbayReturnError] = useState('');
  const [payments, setPayments] = useState<Payment[]>([]);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [recentStockMovements, setRecentStockMovements] = useState<StockLedgerEntry[]>([]);
  const [storageSnapshots, setStorageSnapshots] = useState<StorageSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    setEbayReturnCount(null);
    setEbayReturnLoading(true);
    setEbayReturnError('');
    const loadEbayReturns = async () => {
      try {
        const accountsResult = await api.getEbayAccounts();
        const accounts = (accountsResult.accounts || []).filter((account: any) =>
          !account.isDemo && (account.environment || 'PRODUCTION') === selectedEnvironment
          && (selectedStoreId === 'ALL' || account.id === selectedStoreId)
        );
        const results = await Promise.allSettled(accounts.map((account: any) => api.getEbayReturns(account.id)));
        if (!active) return;
        if (results.some(result => result.status === 'rejected')) {
          console.error('[Dashboard] One or more eBay return feeds could not be loaded:', results.filter(result => result.status === 'rejected'));
          setEbayReturnError('Some connected seller return feeds could not be loaded');
        }
        const total = results.reduce((sum, result) => result.status === 'fulfilled' ? sum + Number(result.value.total ?? result.value.returns?.length ?? 0) : sum, 0);
        setEbayReturnCount(total);
      } catch (error) {
        console.error('[Dashboard] eBay return feed could not be loaded:', error);
        if (active) {
          setEbayReturnCount(null);
          setEbayReturnError('Connected seller return data could not be loaded');
        }
      } finally {
        if (active) setEbayReturnLoading(false);
      }
    };
    void loadEbayReturns();
    return () => { active = false; };
  }, [selectedEnvironment, selectedStoreId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    // Clear the previous account/environment's rows before loading the new scope.
    setInvoices([]);
    setReturns([]);
    setPayments([]);
    setRecentOrders([]);
    setRecentStockMovements([]);
    setStorageSnapshots([]);
    Promise.allSettled([
      api.getInvoices(selectedStoreId),
      api.getReturns(selectedStoreId),
      api.getPayments(selectedStoreId),
      api.getOrders({ accountId: selectedStoreId, environment: selectedEnvironment, limit: 5, offset: 0 }),
      api.getStockLedger(selectedStoreId, selectedEnvironment),
      api.getStorageSnapshots(selectedStoreId),
    ]).then(results => {
      if (!active) return;
      const errors: string[] = [];
      if (results[0].status === 'fulfilled') setInvoices(results[0].value.invoices || []);
      else errors.push('Finance data is unavailable.');
      if (results[1].status === 'fulfilled') setReturns(results[1].value.returns || []);
      else {
        console.error('[Dashboard] Returns request failed:', results[1].reason);
        errors.push('Returns data is unavailable.');
      }
      if (results[2].status === 'fulfilled') setPayments(results[2].value.payments || []);
      else errors.push('Payments data is unavailable.');
      if (results[3].status === 'fulfilled') {
        setRecentOrders([...(results[3].value.orders || [])].sort((a, b) => {
          const aDate = new Date(a.createdAt).getTime();
          const bDate = new Date(b.createdAt).getTime();
          if (!Number.isFinite(aDate)) return Number.isFinite(bDate) ? 1 : 0;
          if (!Number.isFinite(bDate)) return -1;
          return bDate - aDate;
        }));
      }
      else errors.push('Recent orders are unavailable.');
      if (results[4].status === 'fulfilled') {
        setRecentStockMovements([...(results[4].value.ledger || [])].sort((a, b) => {
          const aDate = new Date(a.createdAt).getTime();
          const bDate = new Date(b.createdAt).getTime();
          if (!Number.isFinite(aDate)) return Number.isFinite(bDate) ? 1 : 0;
          if (!Number.isFinite(bDate)) return -1;
          return bDate - aDate;
        }).slice(0, 5));
      } else errors.push('Recent stock movements are unavailable.');
      if (results[5].status === 'fulfilled') setStorageSnapshots(results[5].value.snapshots || []);
      else errors.push('Storage occupancy data is unavailable.');
      setLoadError(errors.join(' '));
      setLoading(false);
    });
    return () => { active = false; };
  }, [selectedEnvironment, selectedStoreId]);

  const metrics = useMemo<DashboardMetric[]>(() => {
    const statuses = charts?.statusCounts || {};
    const dispatched = Number(statuses.Shipped || 0);
    const currency = kpis?.currency || orderKpis?.currency || invoices.find(invoice => invoice.currency)?.currency || 'GBP';
    const inventoryNote = kpis?.inventoryValueMinor == null
      ? (Number(kpis?.storeInventoryAllocationCount || 0) === 0 && selectedStoreId !== 'ALL'
        ? 'No stock allocated to this seller yet · Map in Inventory'
        : 'Unit cost missing for allocated stock · Review Products')
      : 'Existing inventory valuation';
    const financeNote = Number(kpis?.storeInvoiceAllocationCount || 0) === 0 && selectedStoreId !== 'ALL'
      ? 'No invoices allocated to this seller yet · Allocate in Finance'
      : 'Account-allocated finance records';

    return [
      { label: 'Total Orders', value: formatCount(orderKpis?.totalOrders), note: 'All recorded orders', icon: ShoppingBag, color: 'text-indigo-700 bg-indigo-50', tab: 'orders' },
      { label: 'Pending Orders', value: formatCount(orderKpis?.pendingOrders), note: 'Existing open-order pipeline', icon: ClipboardList, color: 'text-amber-700 bg-amber-50', tab: 'orders', filter: { status: 'PENDING_GROUP' } },
      { label: 'Dispatched Orders', value: charts?.statusCounts ? formatCount(dispatched) : '—', note: 'Orders marked Shipped', icon: Truck, color: 'text-emerald-700 bg-emerald-50', tab: 'orders', filter: { status: 'Shipped' } },
      { label: 'Workspace Returns', value: loading ? '…' : formatCount(returns.length), note: 'Return cases linked to this seller account', icon: RotateCcw, color: 'text-rose-700 bg-rose-50', tab: 'returns' },
      { label: 'eBay Returns', value: ebayReturnLoading ? '…' : ebayReturnCount == null ? '—' : formatCount(ebayReturnCount), note: ebayReturnError || 'Synced returns from connected seller accounts', icon: RotateCcw, color: 'text-red-700 bg-red-50', tab: 'ebay-returns' },
      { label: 'Inventory Value', value: formatMoney(kpis?.inventoryValueMinor, currency), note: inventoryNote, icon: Boxes, color: 'text-blue-700 bg-blue-50', tab: 'inventory' },
      { label: 'Low Stock', value: formatCount(kpis?.lowStockItems), note: Number(kpis?.productsMissingLowStockThreshold || 0) > 0 ? `${kpis.productsMissingLowStockThreshold} products need a reorder threshold before this KPI is complete` : 'At or below configured reorder threshold', icon: Package, color: 'text-orange-700 bg-orange-50', tab: 'inventory' },
      { label: 'Supplier Payables', value: loading ? '…' : formatMoney(kpis?.supplierPayablesMinor, currency), note: financeNote, icon: ArrowDownToLine, color: 'text-violet-700 bg-violet-50', tab: 'invoices' },
      { label: 'Client Receivables', value: loading ? '…' : formatMoney(kpis?.clientReceivablesMinor, currency), note: financeNote, icon: Users, color: 'text-cyan-700 bg-cyan-50', tab: 'invoices' },
      { label: 'Storage Revenue', value: loading ? '…' : formatMoney(kpis?.storageRevenueMinor, currency), note: financeNote, icon: DollarSign, color: 'text-teal-700 bg-teal-50', tab: 'storage' },
      { label: 'Outstanding Payments', value: loading ? '…' : formatMoney(kpis?.outstandingPaymentsMinor, currency), note: financeNote, icon: Wallet, color: 'text-pink-700 bg-pink-50', tab: 'invoices' },
      { label: 'Allocated Expenses', value: loading ? '…' : formatMoney(kpis?.storeAllocatedExpensesMinor, currency), note: Number(kpis?.storeExpenseAllocationCount || 0) === 0 && selectedStoreId !== 'ALL' ? 'No expenses allocated to this seller yet' : 'Explicitly allocated operating expenses', icon: Receipt, color: 'text-amber-700 bg-amber-50', tab: 'expenses' },
    ];
  }, [charts, ebayReturnCount, ebayReturnError, ebayReturnLoading, invoices, kpis, loading, orderKpis, returns, selectedStoreId]);

  const recentPaymentRows = [...payments].sort((a, b) => {
    const aDate = new Date(a.paymentDate).getTime();
    const bDate = new Date(b.paymentDate).getTime();
    if (!Number.isFinite(aDate)) return Number.isFinite(bDate) ? 1 : 0;
    if (!Number.isFinite(bDate)) return -1;
    return bDate - aDate;
  }).slice(0, 5);
  const todayUtc = new Date();
  todayUtc.setUTCHours(0, 0, 0, 0);
  const overdueInvoices = invoices.filter(invoice => {
    if (['PAID', 'VOID', 'DRAFT'].includes(invoice.status) || outstanding(invoice) <= 0) return false;
    const dueDate = new Date(invoice.dueDate);
    dueDate.setUTCHours(0, 0, 0, 0);
    return invoice.status === 'OVERDUE' || (Number.isFinite(dueDate.getTime()) && dueDate < todayUtc);
  }).sort((a, b) => {
    const aDue = new Date(a.dueDate).getTime();
    const bDue = new Date(b.dueDate).getTime();
    if (!Number.isFinite(aDue)) return Number.isFinite(bDue) ? 1 : 0;
    if (!Number.isFinite(bDue)) return -1;
    return aDue - bDue;
  }).slice(0, 5);
  const latestStorageSnapshots = [...storageSnapshots].sort((a, b) => {
    const aDate = new Date(a.snapshotDate).getTime();
    const bDate = new Date(b.snapshotDate).getTime();
    if (!Number.isFinite(aDate)) return Number.isFinite(bDate) ? 1 : 0;
    if (!Number.isFinite(bDate)) return -1;
    return bDate - aDate;
  }).filter((snapshot, index, rows) => rows.findIndex(item => item.clientId === snapshot.clientId) === index).slice(0, 5);

  return (
    <div className="space-y-4">
      {loadError && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0" />{loadError}
        </div>
      )}
      <section aria-label="Business key performance indicators">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">Business KPI Overview</h2>
          <span className="text-[11px] text-slate-500">Live values from existing records</span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {metrics.map((metric, index) => {
            const Icon = metric.icon;
            const palettes = [
              'border-indigo-200 from-indigo-50 via-white to-white hover:border-indigo-300',
              'border-amber-200 from-amber-50 via-white to-white hover:border-amber-300',
              'border-emerald-200 from-emerald-50 via-white to-white hover:border-emerald-300',
              'border-rose-200 from-rose-50 via-white to-white hover:border-rose-300',
              'border-blue-200 from-blue-50 via-white to-white hover:border-blue-300',
              'border-orange-200 from-orange-50 via-white to-white hover:border-orange-300',
              'border-violet-200 from-violet-50 via-white to-white hover:border-violet-300',
              'border-cyan-200 from-cyan-50 via-white to-white hover:border-cyan-300',
              'border-teal-200 from-teal-50 via-white to-white hover:border-teal-300',
              'border-fuchsia-200 from-fuchsia-50 via-white to-white hover:border-fuchsia-300',
            ];
            return (
              <button key={metric.label} type="button" onClick={() => onNavigate(metric.tab, metric.filter)}
                className={`group relative min-h-[148px] overflow-hidden rounded-xl border bg-gradient-to-br p-4 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 ${palettes[index % palettes.length]}`}>
                <div className="flex items-start justify-between gap-3">
                  <span className="pt-1 text-xs font-bold tracking-wide text-slate-700">{metric.label}</span>
                  <span className={`shrink-0 rounded-xl p-3 shadow-sm ring-1 ring-black/5 ${metric.color}`}><Icon className="h-8 w-8" strokeWidth={2.1} aria-hidden="true" /></span>
                </div>
                <div className="mt-3 truncate text-2xl font-extrabold tracking-tight tabular-nums text-slate-950">{metric.value}</div>
                <p className="mt-1 text-[11px] font-medium text-slate-600">{metric.note}</p>
                <span className="pointer-events-none absolute -bottom-5 -right-4 h-16 w-16 rounded-full bg-white/50" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div><h2 className="text-sm font-bold text-slate-900">Recent Orders</h2><p className="text-[11px] text-slate-500">Latest imported order records</p></div>
            <button type="button" onClick={() => onNavigate('orders')} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline">View all <ArrowUpRight className="h-3.5 w-3.5" /></button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Order</th><th className="px-4 py-2">Date</th><th className="px-4 py-2">Status</th><th className="px-4 py-2 text-right">Total</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {loading && recentOrders.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">Loading orders…</td></tr>
                  : recentOrders.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">No recent orders recorded.</td></tr>
                  : recentOrders.map(order => <tr key={order.id} className="hover:bg-slate-50"><td className="px-4 py-2.5 font-semibold text-slate-800">{order.orderNumber || order.externalOrderId || '—'}</td><td className="px-4 py-2.5 text-slate-500">{formatDateUTC(order.createdAt)}</td><td className="px-4 py-2.5"><span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">{order.status}</span></td><td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(order.totalMinor, order.currency || 'GBP')}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div><h2 className="text-sm font-bold text-slate-900">Recent Payments</h2><p className="text-[11px] text-slate-500">Latest recorded finance transactions</p></div>
            <button type="button" onClick={() => onNavigate('payments')} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline">View all <ArrowUpRight className="h-3.5 w-3.5" /></button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Payment</th><th className="px-4 py-2">Date</th><th className="px-4 py-2">Payer</th><th className="px-4 py-2 text-right">Amount</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {loading && payments.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">Loading payments…</td></tr>
                  : recentPaymentRows.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">No payments recorded.</td></tr>
                  : recentPaymentRows.map(payment => <tr key={payment.id} className="hover:bg-slate-50"><td className="px-4 py-2.5 font-semibold text-slate-800">{payment.paymentNumber || '—'}</td><td className="px-4 py-2.5 text-slate-500">{formatDateUTC(payment.paymentDate)}</td><td className="px-4 py-2.5 text-slate-700">{payment.payerName || '—'}</td><td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatMoney(payment.amountMinor, payment.currency || 'GBP')}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div><h2 className="text-sm font-bold text-slate-900">Recent Stock Movements</h2><p className="text-[11px] text-slate-500">Latest entries from the existing append-only stock ledger</p></div>
          <button type="button" onClick={() => onNavigate('inventory')} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline">View inventory <ArrowUpRight className="h-3.5 w-3.5" /></button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Date</th><th className="px-4 py-2">SKU</th><th className="px-4 py-2">Product</th><th className="px-4 py-2">Movement</th><th className="px-4 py-2">Source</th><th className="px-4 py-2">Location</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {loading && recentStockMovements.length === 0 ? <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">Loading stock movements…</td></tr>
                : recentStockMovements.length === 0 ? <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No stock movements recorded.</td></tr>
                : recentStockMovements.map(movement => <tr key={movement.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 text-slate-500">{formatDateTimeUTC(movement.createdAt)}</td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">{movement.sku || '—'}</td>
                  <td className="px-4 py-2.5 text-slate-700">{movement.productName || '—'}</td>
                  <td className="px-4 py-2.5 font-semibold tabular-nums"><span className={movement.qtyDelta > 0 ? 'text-emerald-700' : movement.qtyDelta < 0 ? 'text-rose-700' : 'text-slate-600'}>{movement.qtyDelta > 0 ? '+' : ''}{movement.qtyDelta}</span> <span className="font-normal text-slate-500">({movement.state})</span></td>
                  <td className="px-4 py-2.5 text-slate-600">{movement.sourceType || '—'}</td>
                  <td className="px-4 py-2.5 text-slate-600">{movement.locationCode || '—'}</td>
                </tr>)}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div><h2 className="text-sm font-bold text-slate-900">Overdue Invoices</h2><p className="text-[11px] text-slate-500">Unpaid invoices past their due date</p></div>
            <button type="button" onClick={() => onNavigate('invoices')} className="text-xs font-semibold text-indigo-700 hover:underline">View invoices</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Invoice</th><th className="px-4 py-2">Recipient</th><th className="px-4 py-2">Due Date</th><th className="px-4 py-2 text-right">Balance</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {loading && invoices.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">Loading invoices…</td></tr>
                  : overdueInvoices.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">No overdue invoices found.</td></tr>
                  : overdueInvoices.map(invoice => <tr key={invoice.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{invoice.invoiceNumber || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-700">{invoice.recipientName || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDateUTC(invoice.dueDate)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-rose-700">{formatMoney(outstanding(invoice), invoice.currency || 'GBP')}</td>
                  </tr>)}
              </tbody>
            </table>
          </div>
        </div>
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div><h2 className="text-sm font-bold text-slate-900">Warehouse Storage Occupancy</h2><p className="text-[11px] text-slate-500">Latest recorded snapshot for each 3PL client</p></div>
            <button type="button" onClick={() => onNavigate('storage')} className="text-xs font-semibold text-indigo-700 hover:underline">View storage</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Client</th><th className="px-4 py-2">Snapshot</th><th className="px-4 py-2">Pallets</th><th className="px-4 py-2">Shelves</th><th className="px-4 py-2">Bins</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {loading && storageSnapshots.length === 0 ? <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">Loading occupancy…</td></tr>
                  : latestStorageSnapshots.length === 0 ? <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No storage snapshots recorded.</td></tr>
                  : latestStorageSnapshots.map(snapshot => <tr key={snapshot.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{snapshot.clientName || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDateUTC(snapshot.snapshotDate)}</td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-700">{formatCount(snapshot.occupiedPallets)}</td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-700">{formatCount(snapshot.occupiedShelves)}</td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-700">{formatCount(snapshot.occupiedBins)}</td>
                  </tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Add Product', tab: 'products', action: 'ADD_PRODUCT', icon: Package },
          { label: 'Create Purchase Order', tab: 'purchase-orders', action: 'CREATE_PURCHASE_ORDER', icon: ClipboardList },
          { label: 'Receive Stock', tab: 'purchase-orders', icon: ArrowDownToLine },
          { label: 'Fulfilment', tab: 'fulfilment', icon: Truck },
          { label: 'Create Invoice', tab: 'invoices', icon: CreditCard },
          { label: 'Record Payment', tab: 'payments', action: 'RECORD_PAYMENT', icon: Wallet },
        ].map(action => {
          const Icon = action.icon;
          return <button key={action.label} type="button" onClick={() => onNavigate(action.tab, action.action ? { quickAction: action.action } : undefined)}
            className="flex min-h-[62px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/40">
            <Icon className="h-4 w-4 shrink-0 text-indigo-600" />{action.label}
          </button>;
        })}
      </section>
    </div>
  );
};
