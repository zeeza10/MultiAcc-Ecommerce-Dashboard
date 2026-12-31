import React, { useState, useEffect, useRef } from 'react';
import {
  Sliders,
  Plus,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Search,
} from 'lucide-react';
import { api } from '../services/api';
import { StockAdjustment, User, SystemConfig } from '../types';

interface AdjustmentsViewProps {
  currentUser: User;
  config: SystemConfig;
  onOpenNewAdjustment: () => void;
  permissions: string[];
}

export const AdjustmentsView: React.FC<AdjustmentsViewProps> = ({
  currentUser,
  config,
  onOpenNewAdjustment,
  permissions,
}) => {
  const [adjustments, setAdjustments] = useState<StockAdjustment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedAdj, setSelectedAdj] = useState<StockAdjustment | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const loadRequestSequence = useRef(0);

  useEffect(() => {
    void loadAdjustments();
    return () => {
      loadRequestSequence.current += 1;
    };
  }, [currentUser.id]);

  const loadAdjustments = async () => {
    const requestId = ++loadRequestSequence.current;
    setLoading(true);
    setLoadError('');
    setAdjustments([]);
    try {
      const res = await api.getAdjustments();
      if (requestId !== loadRequestSequence.current) return;
      setAdjustments(res.adjustments || []);
    } catch (err) {
      if (requestId !== loadRequestSequence.current) return;
      setLoadError(err instanceof Error ? err.message : 'Stock adjustments could not be loaded.');
    } finally {
      if (requestId === loadRequestSequence.current) {
        setLoading(false);
      }
    }
  };

  const handleDecision = async (decision: 'APPROVE' | 'REJECT') => {
    if (!selectedAdj) return;
    setErrorMsg('');

    try {
      await api.processAdjustment(selectedAdj.id, decision, decisionNote);
      setSelectedAdj(null);
      setDecisionNote('');
      loadAdjustments();
    } catch (err: any) {
      setErrorMsg(err.message || 'Decision failed');
    }
  };

  // Safe accessor helpers to support both camelCase and seed variations
  const getRequester = (a: any): string => {
    return a.requestedBy || a.requestedByUserId || a.requester || '—';
  };

  const getApprover = (a: any): string => {
    return a.approvedBy || a.reviewedByUserId || (a.status === 'APPROVED' ? '—' : 'Pending');
  };

  const getTargetState = (a: any): string => {
    return a.targetState || a.stateTarget || '—';
  };

  const getReason = (a: any): string => {
    const raw = a.reasonCode || a.reasonNotes || a.reason || '—';
    return String(raw).replace(/_/g, ' ');
  };

  const getValueMinor = (a: any): number | null => {
    if (typeof a.evaluatedValueMinor === 'number') return a.evaluatedValueMinor;
    if (typeof a.valueMinor === 'number') return a.valueMinor;
    return null;
  };

  const canManageAdjustments = permissions.includes('*') || permissions.includes('inventory.adjust');
  const isOpsManagerOrAdmin = canManageAdjustments && (currentUser.role === 'OPS_MANAGER' || currentUser.role === 'SUPER_ADMIN');

  const filteredAdjustments = adjustments.filter((a) => {
    if (!search) return true;
    const s = search.toLowerCase();
    const adjNum = (a.adjustmentNumber || '').toLowerCase();
    const sku = (a.sku || '').toLowerCase();
    const req = getRequester(a).toLowerCase();
    const reason = getReason(a).toLowerCase();
    return adjNum.includes(s) || sku.includes(s) || req.includes(s) || reason.includes(s);
  });

  return (
    <div className="space-y-4">
      {loadError && <div role="alert" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 min-w-0"><span className="min-w-0 break-words">{loadError}</span><button type="button" onClick={() => void loadAdjustments()} className="w-full sm:w-auto shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 font-semibold">Retry</button></div>}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-gray-900 tracking-tight">Stock Adjustments & Variance</h1>
          <p className="text-xs text-gray-500">
            Controlled stock corrections with dual-control manager sign-offs (Threshold: {config.adjustmentApprovalThresholdQuantity} units or £{(config.adjustmentApprovalThresholdValueMinor / 100).toFixed(2)}).
          </p>
        </div>

        {canManageAdjustments && (
          <button
            onClick={onOpenNewAdjustment}
            className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 shadow-2xs transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Stock Adjustment</span>
          </button>
        )}
      </div>

      {/* Threshold Explanation Banner */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs flex flex-wrap items-start gap-2 min-w-0">
        <div className="flex flex-wrap items-start gap-2 text-slate-700 min-w-0">
          <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>
            <strong>Dual Control Governance (FR-ADJ-04):</strong> Requester cannot approve their own adjustment. Adjustments exceeding {config.adjustmentApprovalThresholdQuantity} units or £{((config.adjustmentApprovalThresholdValueMinor || 5000) / 100).toFixed(2)} require distinct Operations Manager sign-off.
          </span>
        </div>
      </div>

      {/* Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-3 border border-gray-200 rounded-lg shadow-2xs min-w-0">
        <div className="relative w-full sm:flex-1 sm:max-w-sm min-w-0">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Adjustment #, SKU, Requester..."
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-gray-300 rounded-md focus:outline-indigo-500"
          />
        </div>
        <div className="text-xs text-gray-500 break-words">
          Showing <strong className="text-gray-900">{filteredAdjustments.length}</strong> adjustment records
        </div>
      </div>

      {/* Adjustments Table */}
      <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1200px] text-left text-xs">
            <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-2.5 px-3 w-12">#</th>
                <th className="py-2.5 px-3">Adjustment #</th>
                <th className="py-2.5 px-3">Date (UTC)</th>
                <th className="py-2.5 px-3">SKU</th>
                <th className="py-2.5 px-3">Quantity Delta</th>
                <th className="py-2.5 px-3">Target State</th>
                <th className="py-2.5 px-3">Reason</th>
                <th className="py-2.5 px-3">Evaluated Value</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Requester</th>
                <th className="py-2.5 px-3">Approver</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-gray-700">
              {loading ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-gray-500">
                    Loading stock adjustments...
                  </td>
                </tr>
              ) : filteredAdjustments.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-gray-500">
                    No adjustments found.
                  </td>
                </tr>
              ) : (
                filteredAdjustments.map((a, index) => {
                  const req = getRequester(a);
                  const isRequester =
                    req.toLowerCase().includes((currentUser.email || '').toLowerCase()) ||
                    req.toLowerCase().includes((currentUser.id || '').toLowerCase());
                  const delta = a.quantityDelta || 0;
                  const dateStr = a.createdAt ? a.createdAt.split('T')[0] : '—';
                  const valMinor = getValueMinor(a);

                  return (
                    <tr key={a.id} className="hover:bg-gray-50 transition">
                      <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{index + 1}</td>
                      <td className="py-2.5 px-3 font-semibold font-mono text-gray-900">
                        {a.adjustmentNumber || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-gray-500 text-[11px]">
                        {dateStr}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">{a.sku}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-bold px-1.5 py-0.5 rounded ${
                            delta > 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-gray-800">{getTargetState(a)}</td>
                      <td className="py-2.5 px-3">
                        <span className="capitalize px-1.5 py-0.5 rounded bg-gray-100 text-gray-800 font-medium">
                          {getReason(a)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-gray-900">
                        {valMinor === null ? '—' : `£${(valMinor / 100).toFixed(2)}`}
                      </td>
                      <td className="py-2.5 px-3">
                        {a.status === 'APPROVED' && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            Approved
                          </span>
                        )}
                        {a.status === 'PENDING_APPROVAL' && isOpsManagerOrAdmin && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1 w-max">
                            <Clock className="w-3 h-3 text-amber-600" />
                            <span>Needs Sign-off</span>
                          </span>
                        )}
                        {a.status === 'REJECTED' && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                            Rejected
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-gray-600 text-[11px]">{req}</td>
                      <td className="py-2.5 px-3 text-gray-600 text-[11px]">
                        {getApprover(a)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {a.status === 'PENDING_APPROVAL' && isOpsManagerOrAdmin && (
                          <button
                            onClick={() => {
                              setSelectedAdj(a);
                              setErrorMsg('');
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded transition border border-indigo-200"
                          >
                            Review & Decide
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manager Decision Modal (SRS S6.4, AT-05) */}
      {selectedAdj && isOpsManagerOrAdmin && (
        <div className="fixed inset-0 z-60 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-start sm:items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full max-h-[calc(100dvh-1rem)] overflow-y-auto border border-gray-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-3">
              <div className="flex items-center space-x-2">
                <Sliders className="w-5 h-5 text-indigo-600" />
                <h3 className="text-sm font-bold text-gray-900">
                  Authorize Adjustment {selectedAdj.adjustmentNumber || '—'}
                </h3>
              </div>
              <button onClick={() => setSelectedAdj(null)}>
                <XCircle className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            {errorMsg && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-rose-800 text-xs flex items-start gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs">
              <div>
                <span className="font-semibold text-gray-600">Product SKU:</span>{' '}
                <span className="font-mono font-bold text-indigo-700">{selectedAdj.sku}</span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Proposed Delta:</span>{' '}
                <span className="font-bold text-gray-900">
                  {(selectedAdj.quantityDelta || 0) > 0 ? `+${selectedAdj.quantityDelta}` : selectedAdj.quantityDelta} units ({getTargetState(selectedAdj)})
                </span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Evaluated Value:</span>{' '}
                <span className="font-mono font-bold text-gray-900">
                  {getValueMinor(selectedAdj) === null ? '—' : `£${(getValueMinor(selectedAdj)! / 100).toFixed(2)}`}
                </span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Reason:</span>{' '}
                <span className="capitalize">{getReason(selectedAdj)}</span>
              </div>
              <div>
                <span className="font-semibold text-gray-600">Requester:</span>{' '}
                <span className="font-medium text-gray-800">{getRequester(selectedAdj)}</span>
              </div>
              {selectedAdj.approvalNote && (
                <div>
                  <span className="font-semibold text-gray-600">Note:</span>{' '}
                  <span className="italic text-gray-700">"{selectedAdj.approvalNote}"</span>
                </div>
              )}
            </div>

            {/* Requester Separation Check Warning */}
            {getRequester(selectedAdj).toLowerCase().includes((currentUser.email || '').toLowerCase()) && (
              <div className="p-2.5 bg-amber-50 border border-amber-300 rounded text-amber-900 text-xs">
                <strong>Attention:</strong> You requested this adjustment. Under dual control rules (FR-ADJ-04), you cannot approve your own submission. Switch to another Operations Manager or Super Admin in the top bar to test sign-off!
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Manager Review Note
              </label>
              <textarea
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder="State reason for sign-off or grounds for rejection..."
                className="w-full border border-gray-300 rounded-md p-2 text-xs"
                rows={2}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:justify-end gap-2 pt-2 border-t border-gray-200">
              <button
                onClick={() => setSelectedAdj(null)}
                className="w-full sm:w-auto px-3 py-2 bg-gray-100 text-gray-700 font-medium rounded-md text-xs"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDecision('REJECT')}
                className="w-full sm:w-auto px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-md text-xs transition"
              >
                Reject Adjustment
              </button>
              <button
                onClick={() => handleDecision('APPROVE')}
                className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-md text-xs shadow-2xs transition"
              >
                Approve & Post to Ledger
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
