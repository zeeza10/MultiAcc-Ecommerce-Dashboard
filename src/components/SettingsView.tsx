import React, { useRef, useState } from 'react';
import {
  Settings as SettingsIcon,
  Save,
  CheckCircle,
  AlertTriangle,
  Sliders,
  ShieldCheck,
  Cloud,
  RotateCcw,
} from 'lucide-react';
import { api } from '../services/api';
import { User, SystemConfig } from '../types';

interface SettingsViewProps {
  currentUser: User;
  config: SystemConfig;
  onUpdateConfig: (cfg: Partial<SystemConfig>) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  config,
  onUpdateConfig,
}) => {
  const [baseCurrency, setBaseCurrency] = useState(config.baseCurrency);
  const [timezone, setTimezone] = useState(config.businessTimezone);
  const [vatRate, setVatRate] = useState(String(config.defaultVatRatePercent));
  const [adjQtyThreshold, setAdjQtyThreshold] = useState(
    String(config.adjustmentApprovalThresholdQuantity)
  );
  const [adjValThreshold, setAdjValThreshold] = useState(
    String(config.adjustmentApprovalThresholdValueMinor / 100)
  );
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [workerHealth, setWorkerHealth] = useState<{
    success: boolean;
    message: string;
    platform: string;
  } | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const healthRequestSequence = useRef(0);

  React.useEffect(() => {
    void checkHealth();
    return () => {
      healthRequestSequence.current += 1;
    };
  }, []);

  const checkHealth = async () => {
    const requestId = ++healthRequestSequence.current;
    setCheckingHealth(true);
    try {
      const res = await api.getHealth();
      if (requestId === healthRequestSequence.current) setWorkerHealth(res);
    } catch {
      if (requestId === healthRequestSequence.current) {
        setWorkerHealth({
          success: false,
          message: 'Unable to reach backend worker',
          platform: 'Cloudflare Workers (Offline)',
        });
      }
    } finally {
      if (requestId === healthRequestSequence.current) setCheckingHealth(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSaveSuccess(false);

    if (currentUser.role !== 'SUPER_ADMIN') {
      setErrorMsg('Access denied: Only Super Admin can modify system configuration (SRS S4, A.4.2).');
      return;
    }

    try {
      const updated: Partial<SystemConfig> = {
        baseCurrency,
        businessTimezone: timezone,
        defaultVatRatePercent: parseFloat(vatRate) || 20,
        adjustmentApprovalThresholdQuantity: parseInt(adjQtyThreshold, 10) || 10,
        adjustmentApprovalThresholdValueMinor: Math.round(parseFloat(adjValThreshold || '0') * 100),
      };

      await api.updateConfig(updated);
      onUpdateConfig(updated);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update configuration');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-gray-900 tracking-tight">System & Operations Settings</h1>
        <p className="text-xs text-gray-500">
          Commercial parameters, adjustment approval thresholds, and backend health.
        </p>
      </div>

      {saveSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs flex items-center space-x-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>System configuration successfully updated and audited to the database.</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-xs flex items-center space-x-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5 text-xs">
        {/* Commercial & Approval Thresholds */}
        <div className="bg-white border border-gray-200 rounded-lg p-4 shadow-2xs space-y-4">
          <div className="flex items-center space-x-2 border-b border-gray-100 pb-2">
            <Sliders className="w-4 h-4 text-indigo-600" />
            <h3 className="font-bold text-gray-900 text-sm">Commercial Rules & Approval Thresholds</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Base Currency Code</label>
              <input
                type="text"
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value.toUpperCase())}
                className="w-full border border-gray-300 rounded-md p-2 font-mono"
              />
              <span className="text-[11px] text-gray-500 mt-0.5 block">Default operational ledger currency</span>
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">Business Timezone</label>
              <input
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full border border-gray-300 rounded-md p-2 font-mono"
              />
              <span className="text-[11px] text-gray-500 mt-0.5 block">e.g. Europe/London or America/New_York</span>
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">Default Standard VAT Rate (%)</label>
              <input
                type="number"
                step="0.1"
                value={vatRate}
                onChange={(e) => setVatRate(e.target.value)}
                className="w-full border border-gray-300 rounded-md p-2"
              />
              <span className="text-[11px] text-gray-500 mt-0.5 block">Standard VAT percentage applied to sales</span>
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">
                Stock Adjustment Max Quantity (Auto-Approval Limit)
              </label>
              <input
                type="number"
                value={adjQtyThreshold}
                onChange={(e) => setAdjQtyThreshold(e.target.value)}
                className="w-full border border-gray-300 rounded-md p-2"
              />
              <span className="text-[11px] text-gray-500 mt-0.5 block">
                Adjustments above this unit count require Operations Manager sign-off
              </span>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-gray-700 mb-1">
                Stock Adjustment Max Value (£) (Auto-Approval Limit)
              </label>
              <input
                type="number"
                step="0.01"
                value={adjValThreshold}
                onChange={(e) => setAdjValThreshold(e.target.value)}
                className="w-full min-w-0 border border-gray-300 rounded-md p-2 max-w-full sm:max-w-sm"
              />
              <span className="text-[11px] text-gray-500 mt-0.5 block">
                Adjustments evaluated above this monetary threshold require Operations Manager sign-off
              </span>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md shadow-2xs transition"
            >
              <Save className="w-4 h-4" />
              <span>Save System Settings</span>
            </button>
          </div>
        </div>
      </form>

      {/* Cloudflare Worker & API Synchronization Status */}
      <div className="bg-white border border-indigo-200 rounded-lg p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between border-b border-indigo-100 pb-2">
          <div className="flex items-center space-x-2">
            <Cloud className="w-4 h-4 text-indigo-600" />
            <h3 className="font-bold text-gray-900 text-sm">Cloudflare Worker Backend & API Status</h3>
          </div>
          <button
            type="button"
            onClick={checkHealth}
            disabled={checkingHealth}
            className="text-xs text-indigo-600 hover:text-indigo-800 font-medium inline-flex items-center gap-1"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
            <span className="text-gray-500 block text-[11px]">Runtime Platform</span>
            <span className="font-semibold text-gray-900">{workerHealth?.platform || 'Cloudflare Workers'}</span>
          </div>
          <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
            <span className="text-gray-500 block text-[11px]">Worker Endpoint Status (/api/health)</span>
            <span className="font-semibold text-emerald-600 flex items-center gap-1">
              <CheckCircle className="w-3.5 h-3.5" />
              {workerHealth?.success ? 'Active & Healthy' : 'Connecting...'}
            </span>
          </div>
          <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
            <span className="text-gray-500 block text-[11px]">Worker Status Message</span>
            <span className="font-medium text-gray-800">{workerHealth?.message || 'MultiAcc Backend Worker is running'}</span>
          </div>
        </div>
      </div>

    </div>
  );
};
