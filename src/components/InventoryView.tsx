import React, { useState, useEffect, useRef } from 'react';
import {
  Layers,
  History,
  Download,
  Search,
  XCircle,
  Filter,
  CheckCircle,
  AlertTriangle,
  ShieldCheck,
  Package,
} from 'lucide-react';
import { api } from '../services/api';
import { StockBalance, StockLedgerEntry, User, SystemConfig, Client3PL, Product } from '../types';
import { EbayStockSourcePanel } from './EbayStockSourcePanel';

const formatTimestampUTC = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date) + ' UTC';
};

interface InventoryViewProps {
  currentUser: User;
  config: SystemConfig;
  selectedStoreId: string;
  onOpenNewAdjustment: () => void;
  permissions: string[];
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  currentUser,
  config,
  selectedStoreId,
  onOpenNewAdjustment,
  permissions,
}) => {
  const canManageAdjustments = permissions.includes('*') || permissions.includes('inventory.adjust');
  const canExportReports = permissions.includes('*') || permissions.includes('reports.export');
  const productionEnvironment = 'PRODUCTION' as const;
  const [activeTab, setActiveTab] = useState<'BALANCES' | 'LEDGER'>('BALANCES');
  const [balances, setBalances] = useState<StockBalance[]>([]);
  const [physicalBalances, setPhysicalBalances] = useState<StockBalance[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [ledger, setLedger] = useState<StockLedgerEntry[]>([]);
  const [clients, setClients] = useState<Client3PL[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const inventoryRequestSequence = useRef(0);

  useEffect(() => {
    void loadInventoryData();
    return () => {
      inventoryRequestSequence.current += 1;
    };
  }, [currentUser.id, selectedStoreId]);

  const loadInventoryData = async () => {
    const requestId = ++inventoryRequestSequence.current;
    setLoading(true);
    setLoadError('');
    setBalances([]);
    setPhysicalBalances([]);
    setProducts([]);
    setLedger([]);
    setClients([]);
    try {
      const physicalBalancesRequest = api.getBalances('ALL', productionEnvironment);
      const selectedBalancesRequest = selectedStoreId === 'ALL'
        ? physicalBalancesRequest
        : api.getBalances(selectedStoreId, productionEnvironment);
      const [balRes, physicalRes, ledRes, clientRes, productRes] = await Promise.allSettled([
        selectedBalancesRequest,
        physicalBalancesRequest,
        api.getStockLedger(selectedStoreId, productionEnvironment),
        api.get3PLClients(selectedStoreId),
        api.getProducts(selectedStoreId, productionEnvironment),
      ]);
      if (requestId !== inventoryRequestSequence.current) return;
      const failures: string[] = [];
      if (balRes.status === 'fulfilled') setBalances(balRes.value.balances || []);
      else failures.push('Selected-seller inventory balances could not be loaded.');
      if (physicalRes.status === 'fulfilled') setPhysicalBalances(physicalRes.value.balances || []);
      else failures.push('Physical warehouse stock could not be loaded.');
      if (ledRes.status === 'fulfilled') setLedger(ledRes.value.ledger || []);
      else failures.push('Stock ledger could not be loaded.');
      if (clientRes.status === 'fulfilled') setClients(clientRes.value.clients || []);
      else setClients([]);
      if (productRes.status === 'fulfilled') setProducts(productRes.value.products || []);
      else failures.push('Production Product/SKU catalog could not be loaded.');
      if (failures.length) setLoadError(failures.join(' '));
    } catch (err) {
      if (requestId === inventoryRequestSequence.current) {
        setLoadError(err instanceof Error ? err.message : 'Inventory data could not be loaded.');
      }
    } finally {
      if (requestId === inventoryRequestSequence.current) setLoading(false);
    }
  };

  const csvTextCell = (value: string) => {
    const safeValue = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safeValue.replace(/"/g, '""')}"`;
  };

  const getOwnerLabel = (ownerId: string) => {
    if (ownerId === 'operator') return 'Operator';
    return clients.find((client) => client.id === ownerId)?.companyName || ownerId;
  };

  const exportCsv = () => {
    if (!canExportReports) return;
    if (activeTab === 'BALANCES') {
      const headers = ['SKU', 'Owner', 'Owner ID', 'Available', 'On Hand', 'Reserved', 'Incoming', 'Damaged', 'Quarantined', 'Total Stock'];
      const rows = filteredBalances.map((b) => [
        csvTextCell(b.sku),
        csvTextCell(getOwnerLabel(b.ownerId)),
        csvTextCell(b.ownerId),
        b.available,
        b.onHand,
        b.reserved,
        b.incoming,
        b.damaged,
        b.quarantined,
        b.totalStock,
      ]);
      const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      downloadBlob(csvContent, 'Stock_Balances.csv');
    } else {
      const headers = ['Timestamp (UTC)', 'SKU', 'Location', 'Delta', 'State', 'Source Type', 'Doc Ref', 'Created By', 'Note'];
      const rows = filteredLedger.map((l) => [
        csvTextCell(formatTimestampUTC(l.createdAt)),
        csvTextCell(l.sku),
        csvTextCell(l.locationCode),
        l.qtyDelta,
        csvTextCell(l.state),
        csvTextCell(l.sourceType),
        csvTextCell(l.sourceId),
        csvTextCell(l.createdBy),
        csvTextCell(l.note || ''),
      ]);
      const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      downloadBlob(csvContent, 'Stock_Ledger_Append_Only.csv');
    }
  };

  const downloadBlob = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename.replace('.csv', '')}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const normalizedSearch = search.trim().toLowerCase();

  const filteredBalances = balances.filter((balance) => {
    if (!normalizedSearch) return true;

    const ownerName = balance.ownerId === 'operator'
      ? 'operator'
      : getOwnerLabel(balance.ownerId);

    return [
      balance.sku,
      balance.ownerId,
      ownerName,
    ].some((value) => value.toLowerCase().includes(normalizedSearch));
  });

  const filteredLedger = ledger.filter((entry) => {
    if (!normalizedSearch) return true;

    return [
      entry.sku,
      entry.locationCode,
      entry.state,
      entry.sourceId,
      entry.sourceType,
      entry.createdBy,
      entry.note || '',
    ].some((value) => value.toLowerCase().includes(normalizedSearch));
  });

  return (
    <div className="space-y-4">
      <EbayStockSourcePanel selectedStoreId={selectedStoreId} selectedEnvironment={productionEnvironment} localRecords={products} stockRecords={physicalBalances} allocationRecords={balances} mode="INVENTORY" onAllocationSaved={loadInventoryData} />

      {loadError && <div role="alert" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 min-w-0"><span className="min-w-0 break-words">{loadError}</span><button type="button" onClick={() => void loadInventoryData()} className="w-full sm:w-auto shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 font-semibold">Retry</button></div>}
      {!loading && !loadError && products.length === 0 && balances.length === 0 && ledger.length === 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <p className="font-semibold">Production inventory has no internal Product or stock records yet.</p>
          <p className="mt-1">Create real Products/SKUs first, then use a Purchase Order and Goods Receiving or an approved Stock Adjustment to record physical stock. eBay quantities are not treated as warehouse stock.</p>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">Inventory & Stock Ledger</h1>
          <p className="text-[11px] text-indigo-600 mt-1">{selectedStoreId === 'ALL' ? 'All stores — physical workspace stock' : 'Selected store — allocated marketplace stock'}</p>
          <p className="text-xs text-gray-500">
            Append-only physical stock ledger ensuring 100% reconciliation between operational counts and ledger balances.
          </p>
        </div>

        <div className="flex w-full sm:w-auto flex-col min-[480px]:flex-row flex-wrap gap-2">
          {canExportReports && <button
            type="button"
            onClick={exportCsv}
            className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 shadow-2xs transition"
          >
            <Download className="w-3.5 h-3.5 text-gray-500" />
            <span>Export {activeTab === 'BALANCES' ? 'Balances' : 'Ledger'}</span>
          </button>}

          {canManageAdjustments && (
            <button
              onClick={onOpenNewAdjustment}
              className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 shadow-2xs transition"
            >
              <span>+ Stock Adjustment</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-nowrap items-center gap-1 sm:gap-2 border-b border-gray-200 text-xs overflow-x-auto overscroll-x-contain">
        <button
          onClick={() => setActiveTab('BALANCES')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 transition ${
            activeTab === 'BALANCES'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Current Stock Balances ({balances.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('LEDGER')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 transition ${
            activeTab === 'LEDGER'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Append-Only Stock Ledger ({ledger.length} entries)</span>
        </button>
      </div>

      {/* Search */}
      <div className="bg-white border border-gray-200 rounded-lg p-3 shadow-2xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs min-w-0">
        <div className="w-full sm:flex-1 sm:max-w-md min-w-0 relative">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label={activeTab === 'BALANCES' ? 'Search inventory balances' : 'Search stock ledger'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              activeTab === 'BALANCES'
                ? 'Search SKU or Owner...'
                : 'Search SKU, Location, State, Document ID, Source Type, Recorded By, Note...'
            }
            className="w-full pl-8 pr-9 py-1.5 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear inventory search"
              title="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <XCircle className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-gray-500 text-[11px] min-w-0">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Immutable Ledger Active (BR-01)</span>
        </div>
      </div>

      <div className="text-xs text-gray-500 break-words">
        {activeTab === 'BALANCES' ? (
          <>Matching stock balance records: <strong className="text-gray-900">{filteredBalances.length}</strong></>
        ) : (
          <>Matching ledger entries: <strong className="text-gray-900">{filteredLedger.length}</strong></>
        )}
      </div>

      {/* Tab 1: Current Balances */}
      {activeTab === 'BALANCES' && (
        <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 w-12">#</th>
                  <th className="py-2.5 px-3">SKU Code</th>
                  <th className="py-2.5 px-3">Ownership</th>
                  <th className="py-2.5 px-3">Available (Sellable)</th>
                  <th className="py-2.5 px-3">{selectedStoreId === 'ALL' ? 'On Hand (Physical)' : 'Allocated to Store'}</th>
                  <th className="py-2.5 px-3">Reserved</th>
                  <th className="py-2.5 px-3">Incoming (PO)</th>
                  <th className="py-2.5 px-3">Damaged</th>
                  <th className="py-2.5 px-3">Quarantined</th>
                  <th className="py-2.5 px-3 text-right">Total Stock Units</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-700">
                {loading ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-gray-500">
                      Calculating ledger balances...
                    </td>
                  </tr>
                ) : filteredBalances.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-gray-500">
                      No stock balances recorded.
                    </td>
                  </tr>
                ) : (
                  filteredBalances.map((b, index) => (
                    <tr key={b.productId} className="hover:bg-gray-50 transition">
                      <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{index + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">{b.sku}</td>
                      <td className="py-2.5 px-3 text-[11px]">
                        <span
                          className={`px-1.5 py-0.5 rounded font-bold ${
                            b.ownerId === 'operator'
                              ? 'bg-slate-100 text-slate-800'
                              : 'bg-indigo-100 text-indigo-800'
                          }`}
                        >
                          {b.ownerId === 'operator' ? 'Operator' : (getOwnerLabel(b.ownerId))}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                          {b.available}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-gray-900">{b.onHand}</td>
                      <td className="py-2.5 px-3 text-indigo-700 font-semibold">{b.reserved}</td>
                      <td className="py-2.5 px-3 text-blue-700 font-semibold">{b.incoming}</td>
                      <td className="py-2.5 px-3 text-rose-700">{b.damaged}</td>
                      <td className="py-2.5 px-3 text-amber-700">{b.quarantined}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-gray-900 font-mono">
                        {b.totalStock}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Append-Only Stock Movement Ledger */}
      {activeTab === 'LEDGER' && (
        <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-xs">
              <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 w-12">#</th>
                  <th className="py-2.5 px-3">Timestamp (UTC)</th>
                  <th className="py-2.5 px-3">SKU</th>
                  <th className="py-2.5 px-3">Warehouse Location</th>
                  <th className="py-2.5 px-3">Delta Units</th>
                  <th className="py-2.5 px-3">Stock State</th>
                  <th className="py-2.5 px-3">Source Type</th>
                  <th className="py-2.5 px-3">Source Document ID</th>
                  <th className="py-2.5 px-3">Recorded By</th>
                  <th className="py-2.5 px-3">Audit Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-700 font-mono text-[11px]">
                {loading ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-gray-500 font-sans">
                      Loading ledger rows...
                    </td>
                  </tr>
                ) : filteredLedger.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-gray-500 font-sans">
                      No stock movements recorded.
                    </td>
                  </tr>
                ) : (
                  filteredLedger.map((row, index) => (
                    <tr key={row.id} className="hover:bg-gray-50 transition">
                      <td className="py-2 px-3 text-gray-400 tabular-nums">{index + 1}</td>
                      <td className="py-2 px-3 text-gray-500">
                        {formatTimestampUTC(row.createdAt)}
                      </td>
                      <td className="py-2 px-3 font-bold text-indigo-700">{row.sku}</td>
                      <td className="py-2 px-3 text-gray-600">{row.locationCode}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`font-bold px-1.5 py-0.5 rounded ${
                            row.qtyDelta > 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {row.qtyDelta > 0 ? `+${row.qtyDelta}` : row.qtyDelta}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-semibold text-gray-800">{row.state}</td>
                      <td className="py-2 px-3">
                        <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-800 text-[10px] font-sans font-semibold">
                          {row.sourceType}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-gray-900 font-semibold">{row.sourceId}</td>
                      <td className="py-2 px-3 text-gray-500">{row.createdBy}</td>
                      <td className="py-2 px-3 text-gray-600 font-sans">{row.note || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
