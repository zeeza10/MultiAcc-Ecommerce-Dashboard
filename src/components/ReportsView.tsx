import React, { useState, useEffect, useRef } from 'react';
import {
  BarChart3,
  Download,
  Filter,
  CheckCircle,
  AlertTriangle,
  Scale,
  Calendar,
  Layers,
  FileSpreadsheet,
} from 'lucide-react';
import { api } from '../services/api';
import { User, SystemConfig } from '../types';

interface ReportsViewProps {
  currentUser: User;
  config: SystemConfig;
  selectedStoreId: string;
  permissions: string[];
  initialReportId?: string;
}

const ALL_REPORTS = [
  { id: 'R-01', name: 'R-01 Sales by Period', phase: 'P1', desc: 'Orders, units, and net revenue by period and account' },
  { id: 'R-02', name: 'R-02 Orders by Status', phase: 'P1', desc: 'Count and aging across the canonical order status pipeline' },
  { id: 'R-03', name: 'R-03 Stock on Hand', phase: 'P1', desc: 'Physical quantities by SKU, location, owner, and state' },
  { id: 'R-04', name: 'R-04 Stock Movement', phase: 'P1', desc: 'Full append-only stock movement ledger with source document audit' },
  { id: 'R-05', name: 'R-05 Low Stock', phase: 'P1', desc: 'SKUs with available quantities at or below reorder threshold' },
  { id: 'R-06', name: 'R-06 Adjustments', phase: 'P1', desc: 'Reason, quantity delta, value, and manager approval outcomes' },
  { id: 'R-07', name: 'R-07 Inventory Valuation', phase: 'P2', desc: 'Weighted average cost inventory asset valuation by owner' },
  { id: 'R-08', name: 'R-08 Purchase Orders & Receiving', phase: 'P2', desc: 'Ordered vs received quantities with discrepancy tracking' },
  { id: 'R-09', name: 'R-09 Returns & Dispositions', phase: 'P2', desc: 'Reasons, restock / damage dispositions, and refund values' },
  { id: 'R-10', name: 'R-10 3PL Client Activity', phase: 'P3', desc: 'Orders, units picked and packed, and service charges by client' },
  { id: 'R-11', name: 'R-11 Storage Billing', phase: 'P3', desc: 'Pallet and shelf space occupancy snapshots and billing calculations' },
  { id: 'R-12', name: 'R-12 Receivables & Payables Ageing', phase: 'P4', desc: 'Open balances categorized by 30-day age buckets' },
  { id: 'R-13', name: 'R-13 Profitability', phase: 'P4', desc: 'Revenue, COGS, marketplace fees, postage, and net margins' },
  { id: 'R-14', name: 'R-14 Reconciliation', phase: 'P4', desc: 'General ledger trial balance vs subledgers (AT-12 zero variance check)' },
];

export const ReportsView: React.FC<ReportsViewProps> = ({
  currentUser,
  config,
  selectedStoreId,
  permissions,
  initialReportId = 'R-01',
}) => {
  const [selectedReportId, setSelectedReportId] = useState(initialReportId);
  const [reportData, setReportData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sku, setSku] = useState('');
  const [appliedFilters, setAppliedFilters] = useState<{ startDate?: string; endDate?: string; sku?: string }>({});
  const [filterError, setFilterError] = useState('');
  const [reportError, setReportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [reportSearch, setReportSearch] = useState('');
  const reportRequestSequence = useRef(0);
  const canExportReports = permissions.includes('*') || permissions.includes('reports.export');

  useEffect(() => {
    setPage(1);
  }, [selectedReportId, selectedStoreId, appliedFilters, reportSearch]);

  useEffect(() => {
    void loadReport(selectedReportId);
    return () => {
      reportRequestSequence.current += 1;
    };
  }, [selectedReportId, currentUser.id, selectedStoreId, appliedFilters]);

  const loadReport = async (id: string) => {
    const requestId = ++reportRequestSequence.current;
    setLoading(true);
    setReportError('');
    setReportData(null);
    try {
      const data = await api.getReport(id, { accountId: selectedStoreId, ...appliedFilters });
      if (requestId !== reportRequestSequence.current) return;
      setReportData(data);
    } catch (err: any) {
      if (requestId !== reportRequestSequence.current) return;
      console.error('Failed to run report:', err);
      setReportError(err?.message || 'The report could not be loaded. Please try again.');
    } finally {
      if (requestId === reportRequestSequence.current) {
        setLoading(false);
      }
    }
  };

  const reportRows = Array.isArray(reportData?.data) ? reportData.data : [];
  const normalizedSearch = reportSearch.trim().toLowerCase();
  const filteredRows = normalizedSearch
    ? reportRows.filter((row: any) => Object.values(row).some(value => String(value ?? '').toLowerCase().includes(normalizedSearch)))
    : reportRows;
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const visibleRows = filteredRows.slice((page - 1) * pageSize, page * pageSize);

  const exportCurrentReport = async () => {
    if (!canExportReports || !reportData || exporting) return;
    setExporting(true);
    try {
      const blob = await api.exportReport(selectedReportId, { accountId: selectedStoreId, ...appliedFilters });
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `${selectedReportId}_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err: any) {
      alert(err.message || 'Report export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-gray-900 tracking-tight break-words">
            Operational & Financial Reports (14 Standard Reports)
          </h1>
          <p className="text-xs text-gray-500">
            SRS Section 15 compliance. Reconciled directly to append-only stock and financial ledgers with CSV export.
          </p>
        </div>

        {canExportReports && (
          <button
            type="button"
            onClick={exportCurrentReport}
            disabled={!reportData || loading || exporting}
            className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-gray-800 bg-white border border-gray-300 rounded-md hover:bg-gray-50 shadow-2xs transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-indigo-600" />
            <span>{exporting ? 'Exporting…' : `Export ${selectedReportId} CSV`}</span>
          </button>
        )}
      </div>

      <section className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-3 rounded-lg border border-gray-200 bg-white p-3 shadow-2xs min-w-0">
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-gray-600">From date
          <input type="date" value={startDate} max={endDate || undefined} onChange={event => setStartDate(event.target.value)} className="h-8 w-full min-w-0 rounded-md border border-gray-300 px-2 text-xs font-normal text-gray-800 sm:w-auto" />
        </label>
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-gray-600">To date
          <input type="date" value={endDate} min={startDate || undefined} onChange={event => setEndDate(event.target.value)} className="h-8 rounded-md border border-gray-300 px-2 text-xs font-normal text-gray-800" />
        </label>
        <label className="col-span-2 sm:col-span-1 flex min-w-0 flex-col gap-1 text-[11px] font-semibold text-gray-600 sm:min-w-40">SKU (optional)
          <input type="search" value={sku} onChange={event => setSku(event.target.value)} placeholder="Filter by SKU" className="h-8 rounded-md border border-gray-300 px-2 text-xs font-normal text-gray-800" />
        </label>
        <button type="button" onClick={() => { if (startDate && endDate && endDate < startDate) { setFilterError('End date must be on or after start date.'); return; } setFilterError(''); setAppliedFilters({ startDate: startDate || undefined, endDate: endDate || undefined, sku: sku.trim() || undefined }); }} className="col-span-1 h-8 w-full rounded-md bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 sm:w-auto">Apply filters</button>
        <button type="button" onClick={() => { setStartDate(''); setEndDate(''); setSku(''); setFilterError(''); setAppliedFilters({}); }} className="col-span-1 h-8 w-full rounded-md border border-gray-300 px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 sm:w-auto">Clear</button>
        {filterError && <p role="alert" className="w-full text-xs text-rose-700">{filterError}</p>}
      </section>

      {/* Report Selector Pills */}
      <div className="bg-white border border-gray-200 rounded-lg p-2.5 shadow-2xs">
        <div className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-1">
          Select Standard Report (S15)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
          {ALL_REPORTS.map((r) => (
            <button
              key={r.id}
              onClick={() => setSelectedReportId(r.id)}
              className={`text-left p-2 rounded-md transition text-xs flex flex-col justify-between border ${
                selectedReportId === r.id
                  ? 'bg-indigo-600 text-white border-indigo-700 shadow-2xs'
                  : 'bg-gray-50/80 text-gray-700 border-gray-200 hover:bg-indigo-50/50'
              }`}
            >
              <div className="font-bold flex items-center justify-between">
                <span>{r.id}</span>
                <span
                  className={`text-[9px] px-1 rounded uppercase ${
                    selectedReportId === r.id
                      ? 'bg-indigo-700 text-white'
                      : 'bg-gray-200 text-gray-700'
                  }`}
                >
                  {r.phase}
                </span>
              </div>
              <div className="text-[10px] truncate mt-1 opacity-90">{r.name.replace(`${r.id} `, '')}</div>
            </button>
          ))}
        </div>
      </div>

      {reportError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <span>{reportError}</span>
          <button type="button" onClick={() => loadReport(selectedReportId)} className="rounded-md border border-rose-300 bg-white px-3 py-1.5 font-semibold hover:bg-rose-100">Retry report</button>
        </div>
      )}

      {loading && !reportData && !reportError && (
        <div role="status" className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading {selectedReportId}…</div>
      )}

      {/* Active Report Header & Summary Banner */}
      {reportData && (
        <div className="bg-white border border-gray-200 rounded-lg p-4 shadow-2xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h2 className="min-w-0 break-words text-base font-bold text-gray-900">{reportData.name}</h2>
                <span className="text-xs px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                  {reportData.id} ({reportData.phase})
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Calculated dynamically from source records. Reconciled with append-only ledgers.
              </p>
            </div>

            {reportData.id === 'R-14' && Math.abs(Number(String(reportData.summary?.variance ?? '').replace(/[^0-9.-]/g, ''))) < 0.005 && (
              <div className="flex items-center space-x-1.5 text-xs font-semibold px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200">
                <CheckCircle className="w-4 h-4" />
                <span>Zero ledger variance</span>
              </div>
            )}
          </div>

          {/* Metric Badges */}
          {reportData.summary && (
            <div className="flex flex-wrap items-center gap-3 text-xs bg-slate-50 p-2.5 rounded-md border border-slate-200">
              {Object.entries(reportData.summary).map(([key, val]: any) => (
                <div key={key} className="flex items-center space-x-1">
                  <span className="text-gray-500 capitalize">{key.replace(/([A-Z])/g, ' $1')}:</span>
                  <span className="font-bold text-gray-900">{String(val)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500"><span>Matching records: <strong className="text-gray-900">{filteredRows.length}</strong> <span className="text-gray-400">of {reportRows.length}</span></span><div className="flex flex-wrap items-center gap-3"><label className="flex w-full flex-col items-start gap-1 sm:w-auto sm:flex-row sm:items-center sm:gap-2">Search rows<input type="search" value={reportSearch} onChange={event => setReportSearch(event.target.value)} placeholder="Search visible report data" className="h-8 w-full min-w-0 rounded border border-gray-300 bg-white px-2 text-xs text-gray-800 sm:h-7 sm:w-48" /></label><label className="flex w-full flex-col items-start gap-1 sm:w-auto sm:flex-row sm:items-center sm:gap-2">Rows per page<select value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }} className="h-8 w-full rounded border border-gray-300 bg-white px-2 text-xs text-gray-800 sm:h-7 sm:w-auto"><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label></div></div>

          {/* Table Data */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs border border-gray-200 rounded-lg overflow-hidden">
              <thead className="bg-slate-50 border-b border-gray-200 text-gray-700 font-semibold text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-3 w-12">#</th>
                  {reportData.columns?.map((col: string, idx: number) => (
                    <th key={idx} className="py-2.5 px-3">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-700">
                {loading ? (
                  <tr>
                    <td colSpan={(reportData.columns?.length || 5) + 1} className="py-8 text-center text-gray-500">
                      Generating report...
                    </td>
                  </tr>
                ) : filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={(reportData.columns?.length || 5) + 1} className="py-8 text-center text-gray-500">
                      No records found for current criteria.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row: any, rIdx: number) => (
                    <tr key={rIdx} className="hover:bg-gray-50 transition">
                      <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{(page - 1) * pageSize + rIdx + 1}</td>
                      {Object.values(row).map((val: any, cIdx: number) => {
                        const isStatusCol = String(val) === 'BALANCED' || String(val) === 'HEALTHY' || String(val) === 'ACTIVE';
                        const isWarning = String(val).includes('WARNING') || String(val).includes('CRITICAL');
                        return (
                          <td key={cIdx} className="py-2.5 px-3">
                            {isStatusCol ? (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                                {String(val)}
                              </span>
                            ) : isWarning ? (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[10px]">
                                {String(val)}
                              </span>
                            ) : (
                              <span>{String(val ?? '—')}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 text-xs text-gray-600"><span>Showing {filteredRows.length === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, filteredRows.length)} of {filteredRows.length}</span><div className="flex items-center gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))} className="rounded border border-gray-300 px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40">Previous</button><span>Page {page} of {totalPages}</span><button type="button" disabled={page >= totalPages} onClick={() => setPage(value => Math.min(totalPages, value + 1))} className="rounded border border-gray-300 px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40">Next</button></div></div>
        </div>
      )}
    </div>
  );
};
