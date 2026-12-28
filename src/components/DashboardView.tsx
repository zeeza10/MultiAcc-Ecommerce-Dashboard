import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, Boxes, Clock3, Download, Package, RefreshCw, ShoppingCart, Truck } from 'lucide-react';
import { api } from '../services/api';
import { SystemConfig, User } from '../types';

interface DashboardViewProps {
  currentUser: User;
  config: SystemConfig;
  selectedStoreId: string;
  selectedEnvironment: 'DEMO' | 'SANDBOX' | 'PRODUCTION';
  onNavigate: (tab: any, filterState?: any) => void;
  onOpenNewAdjustment: () => void;
  onOpenNewOrder: () => void;
}

const count = (value: unknown) => value == null ? '—' : new Intl.NumberFormat('en-GB').format(Number(value) || 0);

export const DashboardView: React.FC<DashboardViewProps> = ({
  currentUser, config, selectedStoreId, selectedEnvironment, onNavigate, onOpenNewAdjustment, onOpenNewOrder,
}) => {
  const [period, setPeriod] = useState('30D');
  const [orderKpis, setOrderKpis] = useState<any>(null);
  const [kpis, setKpis] = useState<any>(null);
  const [charts, setCharts] = useState<any>(null);
  const [exceptions, setExceptions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    const results = await Promise.allSettled([
      api.getOrderKPIs(period, selectedStoreId, selectedEnvironment),
      api.getKPIs(period, selectedStoreId, selectedEnvironment),
      api.getCharts(selectedStoreId, selectedEnvironment),
      api.getExceptions(selectedStoreId),
    ]);
    const errors: string[] = [];
    if (results[0].status === 'fulfilled') setOrderKpis(results[0].value?.orderKpis || null);
    else errors.push('Order summary unavailable.');
    if (results[1].status === 'fulfilled') setKpis(results[1].value?.kpis || null);
    else errors.push('Inventory summary unavailable.');
    if (results[2].status === 'fulfilled') setCharts(results[2].value || null);
    else errors.push('Chart data unavailable.');
    if (results[3].status === 'fulfilled') setExceptions((results[3].value?.exceptions || []).filter((item: any) => item.status === 'PENDING'));
    else setExceptions([]);
    setError(errors.join(' '));
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.allSettled([
      api.getOrderKPIs(period, selectedStoreId, selectedEnvironment),
      api.getKPIs(period, selectedStoreId, selectedEnvironment),
      api.getCharts(selectedStoreId, selectedEnvironment),
      api.getExceptions(selectedStoreId),
    ]).then(results => {
      if (!active) return;
      const errors: string[] = [];
      if (results[0].status === 'fulfilled') setOrderKpis(results[0].value?.orderKpis || null);
      else errors.push('Order summary unavailable.');
      if (results[1].status === 'fulfilled') setKpis(results[1].value?.kpis || null);
      else errors.push('Inventory summary unavailable.');
      if (results[2].status === 'fulfilled') setCharts(results[2].value || null);
      else errors.push('Chart data unavailable.');
      if (results[3].status === 'fulfilled') setExceptions((results[3].value?.exceptions || []).filter((item: any) => item.status === 'PENDING'));
      else setExceptions([]);
      setError(errors.join(' '));
      setLoading(false);
    });
    return () => { active = false; };
  }, [period, selectedStoreId, selectedEnvironment, currentUser.id]);

  const currency = orderKpis?.currency || kpis?.currency || config.baseCurrency || 'GBP';
  const money = (minor: number | null | undefined) => minor == null ? '—' : new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(Number(minor) / 100);
  const statuses = charts?.statusCounts || {};
  const dispatched = Number(statuses.Shipped || 0) + Number(statuses.Delivered || 0);
  const stock = charts?.stockByState;
  const available = stock?.available;

  const exportSummary = (kind: 'orders' | 'inventory') => {
    const rows = kind === 'orders'
      ? [['Orders in selected period', orderKpis?.periodOrders ?? 'Not available'], ['Open order pipeline', orderKpis?.pendingOrders ?? 'Not available'], ['Shipped and delivered', charts?.statusCounts ? dispatched : 'Not available'], ['Recorded sales revenue', orderKpis?.revenueMinor == null ? 'Not available' : money(orderKpis.revenueMinor)]]
      : [['Available units', available ?? 'Not available'], ['Inventory value', kpis?.inventoryValueMinor == null ? 'Not available' : money(kpis.inventoryValueMinor)], ['Low-stock products', kpis?.lowStockItems ?? 'Not available'], ['Reserved units', stock?.reserved ?? 'Not available']];
    const cell = (value: unknown) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const csv = [['Metric', 'Live value'], ...rows].map(row => row.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'OriaFuture_' + kind + '_dashboard_summary_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const cards = [
    { label: 'Total Orders', value: count(orderKpis?.periodOrders), note: period + ' · unique order records', icon: ShoppingCart, action: () => onNavigate('orders'), color: 'text-indigo-700 bg-indigo-50' },
    { label: 'Due to Dispatch', value: count(orderKpis?.pendingOrders), note: 'Open canonical order pipeline', icon: Clock3, action: () => onNavigate('orders', { status: 'PENDING_GROUP' }), color: 'text-amber-700 bg-amber-50' },
    { label: 'Dispatched Orders', value: charts?.statusCounts ? count(dispatched) : '—', note: 'Shipped + delivered statuses', icon: Truck, action: () => onNavigate('orders', { status: 'Shipped' }), color: 'text-emerald-700 bg-emerald-50' },
    { label: 'Available Units', value: count(available), note: 'Existing warehouse stock balance', icon: Boxes, action: () => onNavigate('inventory'), color: 'text-blue-700 bg-blue-50' },
  ];

  return <div className="space-y-5">
    <header className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-bold tracking-tight text-slate-900">Multi-Store Operations Dashboard</h1><span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-800">Live data</span></div>
        <p className="mt-1 text-xs text-slate-500">{currentUser.role === 'CLIENT_USER' ? 'Your client inventory and orders overview.' : 'Orders, dispatch and inventory from existing connected records.'}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-1 text-xs shadow-sm" aria-label="Dashboard date range">
          {['7D', '30D', '90D', 'YTD'].map(value => <button key={value} type="button" onClick={() => setPeriod(value)} aria-pressed={period === value} className={'rounded px-3 py-1.5 font-semibold ' + (period === value ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100')}>{value}</button>)}
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={'h-3.5 w-3.5 ' + (loading ? 'animate-spin' : '')} /> Refresh</button>
      </div>
    </header>

    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"><span>{error}</span><button type="button" onClick={() => void load()} className="font-semibold underline">Retry</button></div>}
    {exceptions.length > 0 && currentUser.role !== 'CLIENT_USER' && <div className="flex items-start justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3.5"><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" /><div><div className="text-xs font-bold uppercase text-amber-900">Exception queue · {exceptions.length} pending item(s)</div><p className="mt-0.5 text-xs text-amber-800">Marketplace order lines with unmapped SKUs are held for review.</p></div></div><button type="button" onClick={() => onNavigate('ebay-accounts')} className="shrink-0 text-xs font-semibold text-amber-900 underline">Review queue</button></div>}

    <section>
      <div className="mb-2 flex items-center justify-between"><h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">Business snapshot</h2><span className="text-[11px] text-slate-500">Select a card to open source records</span></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(card => { const Icon = card.icon; return <button key={card.label} type="button" onClick={card.action} className="group rounded-lg border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-slate-400 hover:shadow"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-600">{card.label}</span><span className={'rounded-md p-2 ' + card.color}><Icon className="h-4 w-4" /></span></div><div className="mt-3 text-2xl font-bold tabular-nums text-slate-900">{loading && !orderKpis && !charts ? '…' : card.value}</div><p className="mt-1 text-[11px] text-slate-500">{card.note}</p></button>; })}
      </div>
    </section>

    <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-800 px-4 py-3 text-white"><div><h2 className="text-sm font-bold">Orders & Dispatch Overview</h2><p className="mt-0.5 text-[10px] text-slate-300">{period} · {selectedStoreId === 'ALL' ? 'All selected stores' : 'Selected store'}</p></div><button type="button" onClick={() => onNavigate('orders')} className="inline-flex items-center gap-1 rounded border border-slate-500 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-700">Open Orders <ArrowRight className="h-3 w-3" /></button></div>
        <div className="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-md border border-slate-200 p-3"><div className="text-[11px] text-slate-500">Orders in period</div><div className="mt-1 text-xl font-bold text-slate-900">{count(orderKpis?.periodOrders)}</div></div>
            <div className="rounded-md border border-slate-200 p-3"><div className="text-[11px] text-slate-500">Open pipeline</div><div className="mt-1 text-xl font-bold text-amber-700">{count(orderKpis?.pendingOrders)}</div></div>
            <div className="rounded-md border border-slate-200 p-3"><div className="text-[11px] text-slate-500">Shipped / delivered</div><div className="mt-1 text-xl font-bold text-emerald-700">{charts?.statusCounts ? count(dispatched) : '—'}</div></div>
            <div className="rounded-md border border-slate-200 p-3"><div className="text-[11px] text-slate-500">Recorded sales revenue</div><div className="mt-1 text-xl font-bold text-slate-900">{money(orderKpis?.revenueMinor)}</div></div>
          </div>
          <p className="text-[11px] leading-5 text-slate-500">Dispatch totals use the existing canonical order status breakdown. Dispatch deadlines and carrier tracking remain in the Orders / Shipping modules where source data is available.</p>
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => onNavigate('orders', { status: 'PENDING_GROUP' })} className="rounded-md bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700">Generate View</button><button type="button" onClick={() => exportSummary('orders')} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Download className="h-3.5 w-3.5" /> Export Summary CSV</button><button type="button" onClick={onOpenNewOrder} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Create Order</button></div>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-800 px-4 py-3 text-white"><div><h2 className="text-sm font-bold">Inventory & Low Stock</h2><p className="mt-0.5 text-[10px] text-slate-300">Current inventory · not date-filtered</p></div><button type="button" onClick={() => onNavigate('inventory')} className="inline-flex items-center gap-1 rounded border border-slate-500 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-700">Open Inventory <ArrowRight className="h-3 w-3" /></button></div>
        <div className="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-md border border-slate-200 p-3"><div className="text-[11px] text-slate-500">Available units</div><div className="mt-1 text-xl font-bold text-slate-900">{count(available)}</div></div>
            <div className="rounded-md border border-slate-200 p-3"><div className="text-[11px] text-slate-500">Inventory value</div><div className="mt-1 text-xl font-bold text-slate-900">{money(kpis?.inventoryValueMinor)}</div></div>
            <div className="rounded-md border border-slate-200 p-3"><div className="text-[11px] text-slate-500">Low-stock products</div><div className="mt-1 text-xl font-bold text-rose-700">{count(kpis?.lowStockItems)}</div></div>
            <div className="rounded-md border border-slate-200 p-3"><div className="text-[11px] text-slate-500">Reserved units</div><div className="mt-1 text-xl font-bold text-indigo-700">{count(stock?.reserved)}</div></div>
          </div>
          <div className="rounded-md bg-slate-50 p-3 text-[11px] leading-5 text-slate-600"><div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-800"><Package className="h-3.5 w-3.5" /> Data definitions</div>Low-stock count uses each product's configured reorder threshold. Inventory value uses the existing weighted-average-cost calculation. COGS and connected-store count are not exposed by the current dashboard API and are intentionally not estimated.</div>
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => onNavigate('inventory')} className="rounded-md bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700">Generate View</button><button type="button" onClick={() => exportSummary('inventory')} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Download className="h-3.5 w-3.5" /> Export Summary CSV</button><button type="button" onClick={onOpenNewAdjustment} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Stock Adjustment</button></div>
        </div>
      </div>
    </section>

    <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-bold text-slate-900">Order Status Distribution</h2><p className="text-[11px] text-slate-500">Existing canonical order statuses</p></div><button type="button" onClick={() => onNavigate('orders')} className="text-xs font-semibold text-indigo-700 hover:underline">Manage orders</button></div>
        {charts?.statusCounts ? <div className="space-y-2.5">{Object.entries(statuses).map(([label, raw]) => { const value = Number(raw) || 0; const total = Math.max(1, Object.values(statuses).reduce((sum: number, item: any) => sum + (Number(item) || 0), 0)); const percent = Math.round(value / total * 100); return <div key={label}><div className="mb-1 flex justify-between text-xs"><span className="font-medium text-slate-700">{label}</span><span className="tabular-nums text-slate-500">{count(value)} · {percent}%</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-600" style={{ width: percent + '%' }} /></div></div>; })}</div> : <p className="py-6 text-center text-xs text-slate-500">{loading ? 'Loading status data…' : 'No status data available.'}</p>}
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-bold text-slate-900">Warehouse Stock Breakdown</h2><p className="text-[11px] text-slate-500">Live stock balance totals</p></div><button type="button" onClick={() => onNavigate('inventory')} className="text-xs font-semibold text-indigo-700 hover:underline">View inventory</button></div>
        {stock ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{[['Available', stock.available], ['Reserved', stock.reserved], ['On hand', stock.onHand], ['Incoming', stock.incoming], ['Damaged', stock.damaged], ['Quarantined', stock.quarantined]].map(([label, value]) => <div key={String(label)} className="rounded-md border border-slate-200 p-3"><div className="text-[11px] text-slate-500">{label}</div><div className="mt-1 text-lg font-bold tabular-nums text-slate-900">{count(value)}</div></div>)}</div> : <p className="py-6 text-center text-xs text-slate-500">{loading ? 'Loading stock data…' : 'No stock data available.'}</p>}
      </div>
    </section>
  </div>;
};
