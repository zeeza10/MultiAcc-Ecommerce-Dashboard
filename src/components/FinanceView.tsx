import React, { useState, useEffect, useRef } from 'react';
import {
  FileText,
  CreditCard,
  Receipt,
  TrendingUp,
  Plus,
  AlertTriangle,
  Lock,
  CheckCircle,
  XCircle,
  ShieldCheck,
  Scale,
} from 'lucide-react';
import { api } from '../services/api';
import { Invoice, Payment, Expense, FinancialLedgerEntry, User, SystemConfig } from '../types';

interface FinanceViewProps {
  currentUser: User;
  config: SystemConfig;
  selectedStoreId: string;
  defaultTab?: 'INVOICES' | 'PAYMENTS' | 'EXPENSES' | 'LEDGER' | 'PROFIT';
  initialAction?: string;
}

export const FinanceView: React.FC<FinanceViewProps> = ({
  currentUser,
  config,
  selectedStoreId,
  defaultTab = 'INVOICES',
  initialAction,
}) => {
  const [activeTab, setActiveTab] = useState<'INVOICES' | 'PAYMENTS' | 'EXPENSES' | 'LEDGER' | 'PROFIT'>(defaultTab);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [ledger, setLedger] = useState<FinancialLedgerEntry[]>([]);
  const [profitRows, setProfitRows] = useState<any[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [voidError, setVoidError] = useState('');
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'BANK_TRANSFER' | 'CARD' | 'CASH' | 'OTHER'>('BANK_TRANSFER');
  const [selectedInvoiceForPay, setSelectedInvoiceForPay] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [allocationAccounts, setAllocationAccounts] = useState<any[]>([]);
  const [allocationInvoices, setAllocationInvoices] = useState<Invoice[]>([]);
  const [allocationExpenses, setAllocationExpenses] = useState<Expense[]>([]);
  const [allocationExpenseId, setAllocationExpenseId] = useState('');
  const [allocationExpenseAmount, setAllocationExpenseAmount] = useState('');
  const [allocationAccountId, setAllocationAccountId] = useState('');
  const [allocationInvoiceId, setAllocationInvoiceId] = useState('');
  const [allocationAmount, setAllocationAmount] = useState('');
  const [allocationNote, setAllocationNote] = useState('');
  const [allocationSaving, setAllocationSaving] = useState(false);
  const [allocationMessage, setAllocationMessage] = useState('');
  const financeRequestSequence = useRef(0);
  const isClientUser = currentUser.role === 'CLIENT_USER';
  const formatMoney = (minor: number, currency = config.baseCurrency) => new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format((Number(minor) || 0) / 100);

  useEffect(() => {
    if (initialAction === 'RECORD_PAYMENT' && currentUser.role !== 'CLIENT_USER' && currentUser.role !== 'VIEWER') setShowPaymentModal(true);
  }, [initialAction, currentUser.role]);

  useEffect(() => {
    if (currentUser.role === 'CLIENT_USER') setActiveTab(defaultTab === 'PAYMENTS' ? 'PAYMENTS' : 'INVOICES');
    else if (defaultTab) setActiveTab(defaultTab);
  }, [defaultTab, currentUser.role]);

  useEffect(() => {
    void loadFinanceData();
    return () => {
      financeRequestSequence.current += 1;
    };
  }, [currentUser.id, selectedStoreId]);

  useEffect(() => {
    if (currentUser.role !== 'SUPER_ADMIN') return;
    let active = true;
    Promise.allSettled([api.getEbayAccounts(), api.getInvoices('ALL'), api.getExpenses('ALL')]).then(results => {
      if (!active) return;
      if (results[0].status === 'fulfilled') {
        const accounts = (results[0].value.accounts || []).filter((account: any) => !account.isDemo && (account.environment || 'PRODUCTION') === 'PRODUCTION');
        setAllocationAccounts(accounts);
        if (accounts.length && !allocationAccountId) setAllocationAccountId(accounts[0].id);
      }
      if (results[1].status === 'fulfilled') {
        const rows = results[1].value.invoices || [];
        setAllocationInvoices(rows);
        if (rows.length && !allocationInvoiceId) setAllocationInvoiceId(rows[0].id);
      }
      if (results[2].status === 'fulfilled') {
        const rows = results[2].value.expenses || [];
        setAllocationExpenses(rows);
        if (rows.length && !allocationExpenseId) setAllocationExpenseId(rows[0].id);
      }
    });
    return () => { active = false; };
  }, [currentUser.id, currentUser.role]);

  const loadFinanceData = async () => {
    const requestId = ++financeRequestSequence.current;
    setLoading(true);
    setLoadError('');
    setInvoices([]);
    setPayments([]);
    setExpenses([]);
    setLedger([]);
    setProfitRows([]);
    try {
      const [invRes, payRes, expRes, ledRes, profRes] = await Promise.allSettled([
        api.getInvoices(selectedStoreId), api.getPayments(selectedStoreId),
        isClientUser ? Promise.resolve({ expenses: [] }) : api.getExpenses(selectedStoreId),
        isClientUser ? Promise.resolve({ ledger: [] }) : api.getFinancialLedger(selectedStoreId),
        isClientUser ? Promise.resolve({ data: [] }) : api.getReport('R-13', { accountId: selectedStoreId }),
      ]);
      if (requestId !== financeRequestSequence.current) return;
      const failures: string[] = [];
      if (invRes.status === 'fulfilled') {
        setInvoices(invRes.value.invoices || []);
        if (invRes.value.invoices?.length) setSelectedInvoiceForPay(invRes.value.invoices[0].id);
      } else failures.push('Invoices could not be loaded.');
      if (payRes.status === 'fulfilled') setPayments(payRes.value.payments || []);
      else failures.push('Payments could not be loaded.');
      if (expRes.status === 'fulfilled') setExpenses(expRes.value.expenses || []);
      else failures.push('Expenses could not be loaded.');
      if (ledRes.status === 'fulfilled') setLedger(ledRes.value.ledger || []);
      else failures.push('Financial ledger could not be loaded.');
      if (profRes.status === 'fulfilled') setProfitRows(profRes.value.data || []);
      else failures.push('Profitability report could not be loaded.');
      if (failures.length) setLoadError(failures.join(' '));
      if (isClientUser && !['INVOICES', 'PAYMENTS'].includes(activeTab)) setActiveTab('INVOICES');
    } catch (err) {
      if (requestId !== financeRequestSequence.current) return;
      console.error('Failed to load finance data:', err);
      setLoadError(err instanceof Error ? err.message : 'Finance data could not be loaded. Check your connection and selected store.');
    } finally {
      if (requestId === financeRequestSequence.current) {
        setLoading(false);
      }
    }
  };

  const handleVoidInvoice = async () => {
    if (!selectedInvoice) return;
    setVoidError('');

    if (currentUser.role !== 'SUPER_ADMIN') {
      setVoidError('Security restriction: Voiding financial documents requires Super Admin authority (AT-13).');
      return;
    }

    if (!voidReason.trim()) {
      setVoidError('A mandatory audit reason is required for voiding.');
      return;
    }

    try {
      await api.voidInvoice(selectedInvoice.id, voidReason);
      setShowVoidModal(false);
      setSelectedInvoice(null);
      setVoidReason('');
      loadFinanceData();
    } catch (err: any) {
      setVoidError(err.message || 'Voiding failed');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const inv = invoices.find((i) => i.id === selectedInvoiceForPay);
    if (!inv) return;

    const amount = Number.parseFloat(paymentAmount);
    const amtMinor = Math.round(amount * 100);
    const outstanding = Math.max(0, inv.totalMinor - inv.paidAmountMinor);
    if (!Number.isFinite(amount) || amtMinor <= 0 || amtMinor > outstanding) {
      alert('Enter a positive payment amount that does not exceed the invoice balance.');
      return;
    }

    try {
      await api.recordPayment({
        invoiceId: inv.id,
        amountMinor: amtMinor,
        paymentDate: new Date().toISOString().slice(0, 10),
        paymentMethod,
        reference: paymentRef,
        payerName: inv.recipientName,
        allocations: [
          {
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
            amountMinor: amtMinor,
          },
        ],
      });
      setShowPaymentModal(false);
      loadFinanceData();
    } catch (err: any) {
      alert(err.message || 'Payment recording failed');
    }
  };

  const handleAllocateInvoiceToStore = async () => {
    const invoice = allocationInvoices.find(row => row.id === allocationInvoiceId);
    if (!invoice || !allocationAccountId) return;
    const amount = Number(allocationAmount);
    const amountMinor = Math.round(amount * 100);
    if (!Number.isFinite(amount) || amountMinor <= 0) {
      setAllocationMessage('Enter a positive allocation amount.');
      return;
    }
    setAllocationSaving(true);
    setAllocationMessage('');
    try {
      await api.allocateStoreFinance({
        marketplaceAccountId: allocationAccountId,
        sourceType: 'INVOICE',
        sourceId: invoice.id,
        amountMinor,
        currency: invoice.currency || config.baseCurrency,
        note: allocationNote.trim() || undefined,
      });
      setAllocationMessage('Invoice allocation saved. Refresh the Dashboard to see the updated account KPIs.');
      setAllocationAmount('');
      setAllocationNote('');
    } catch (error: any) {
      setAllocationMessage(error?.message || 'Invoice allocation could not be saved. Check the remaining allocatable balance and your finance permissions.');
    } finally {
      setAllocationSaving(false);
    }
  };

  const handleAllocateExpenseToStore = async () => {
    const expense = allocationExpenses.find(row => row.id === allocationExpenseId);
    if (!expense || !allocationAccountId) return;
    const amount = Number(allocationExpenseAmount);
    const amountMinor = Math.round(amount * 100);
    if (!Number.isFinite(amount) || amountMinor <= 0) {
      setAllocationMessage('Enter a positive expense allocation amount.');
      return;
    }
    setAllocationSaving(true);
    setAllocationMessage('');
    try {
      await api.allocateStoreFinance({
        marketplaceAccountId: allocationAccountId,
        sourceType: 'EXPENSE',
        sourceId: expense.id,
        amountMinor,
        currency: expense.currency || config.baseCurrency,
        note: allocationNote.trim() || undefined,
      });
      setAllocationMessage('Expense allocation saved. Refresh the Dashboard to see allocated expenses for this seller.');
      setAllocationExpenseAmount('');
      setAllocationNote('');
    } catch (error: any) {
      setAllocationMessage(error?.message || 'Expense allocation could not be saved. Check the remaining allocatable balance and your finance permissions.');
    } finally {
      setAllocationSaving(false);
    }
  };

  const totalDebits = ledger.reduce((a, b) => a + (b.debitMinor || 0), 0);
  const totalCredits = ledger.reduce((a, b) => a + (b.creditMinor || 0), 0);
  const isBalanced = totalDebits === totalCredits;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="text-xl font-bold text-gray-900 tracking-tight">
              {isClientUser ? 'Client Invoices & Payments' : 'Finance, Invoicing & Financial Ledger'}
            </h1>
</div>
          <p className="text-xs text-gray-500">
            {isClientUser ? 'Invoices and payments allocated to your 3PL client account.' : `Double-entry journals, VAT (${config.defaultVatRatePercent}%) compliance, payment allocations, immutable document audit, and order-level unit profitability.`}
          </p>
        </div>

        <div className="flex items-center space-x-2">
          {currentUser.role !== 'CLIENT_USER' && currentUser.role !== 'VIEWER' && (
            <button
              onClick={() => setShowPaymentModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 shadow-2xs transition"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Record Client Payment</span>
            </button>
          )}
        </div>
      </div>

      {currentUser.role === 'SUPER_ADMIN' && (
        <section className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-4 space-y-3">
          <div><h2 className="text-sm font-bold text-slate-900">Assign an Invoice to a Seller Account</h2><p className="mt-1 text-xs text-slate-600">Account-level payables, receivables, storage revenue and outstanding balances use explicit finance allocations. Select the correct seller account and allocate only the amount that belongs to it; no records are assigned automatically.</p></div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs font-semibold text-slate-700">Production seller account<select value={allocationAccountId} onChange={event => setAllocationAccountId(event.target.value)} className="mt-1 h-9 w-full rounded border border-slate-300 bg-white px-2 font-normal" disabled={!allocationAccounts.length}><option value="">Select account</option>{allocationAccounts.map(account => <option key={account.id} value={account.id}>{account.name || account.username || account.id}</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-700">Invoice<select value={allocationInvoiceId} onChange={event => setAllocationInvoiceId(event.target.value)} className="mt-1 h-9 w-full rounded border border-slate-300 bg-white px-2 font-normal"><option value="">Select invoice</option>{allocationInvoices.map(invoice => <option key={invoice.id} value={invoice.id}>{invoice.invoiceNumber} · {invoice.recipientName} · {formatMoney(invoice.totalMinor, invoice.currency)}</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-700">Amount to allocate ({allocationInvoices.find(row => row.id === allocationInvoiceId)?.currency || config.baseCurrency})<input type="number" min="0.01" step="0.01" value={allocationAmount} onChange={event => setAllocationAmount(event.target.value)} placeholder="Enter actual account share" className="mt-1 h-9 w-full rounded border border-slate-300 bg-white px-2 font-normal" /></label>
            <label className="text-xs font-semibold text-slate-700">Allocation note<input value={allocationNote} onChange={event => setAllocationNote(event.target.value)} placeholder="Reason / account reference" className="mt-1 h-9 w-full rounded border border-slate-300 bg-white px-2 font-normal" /></label>
          </div>
          <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={allocationSaving || !allocationAccountId || !allocationInvoiceId || !allocationAmount} onClick={() => void handleAllocateInvoiceToStore()} className="rounded-md bg-indigo-700 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50">{allocationSaving ? 'Saving allocation…' : 'Save Account Allocation'}</button>{allocationMessage && <span role="status" className="text-xs text-slate-700">{allocationMessage}</span>}</div>
        </section>
      )}

      {currentUser.role === 'SUPER_ADMIN' && (
        <section className="rounded-lg border border-indigo-200 bg-white p-4 space-y-3">
          <div><h2 className="text-sm font-bold text-slate-900">Assign an Operating Expense to a Seller Account</h2><p className="mt-1 text-xs text-slate-600">Allocate only the actual portion of this recorded expense attributable to the selected seller. The original expense remains unchanged.</p></div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className="text-xs font-semibold text-slate-700">Production expense<select value={allocationExpenseId} onChange={event => setAllocationExpenseId(event.target.value)} className="mt-1 h-9 w-full rounded border border-slate-300 bg-white px-2 font-normal"><option value="">Select expense</option>{allocationExpenses.map(expense => <option key={expense.id} value={expense.id}>{expense.expenseNumber} · {expense.category} · {formatMoney(expense.amountMinor, expense.currency)}</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-700">Amount to allocate ({allocationExpenses.find(row => row.id === allocationExpenseId)?.currency || config.baseCurrency})<input type="number" min="0.01" step="0.01" value={allocationExpenseAmount} onChange={event => setAllocationExpenseAmount(event.target.value)} placeholder="Enter actual account share" className="mt-1 h-9 w-full rounded border border-slate-300 bg-white px-2 font-normal" /></label>
            <div className="flex items-end"><button type="button" disabled={allocationSaving || !allocationAccountId || !allocationExpenseId || !allocationExpenseAmount} onClick={() => void handleAllocateExpenseToStore()} className="rounded-md bg-indigo-700 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50">Allocate Expense</button></div>
          </div>
        </section>
      )}

      {loadError && (
        <div role="alert" className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <div>
            <p className="font-semibold">Finance data could not be loaded</p>
            <p className="text-xs mt-1">{loadError}</p>
          </div>
          <button type="button" onClick={loadFinanceData} className="shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-rose-100">Retry</button>
        </div>
      )}

      {!loading && !loadError && invoices.length === 0 && payments.length === 0 && expenses.length === 0 && ledger.length === 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <p className="font-semibold">No Production finance documents have been recorded yet.</p>
          <p className="mt-1">Invoices, payments, expenses and the internal financial ledger are isolated from Demo/Sandbox records. Create or import genuine Production business records through the existing workflows; no demo entries have been copied into Production.</p>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center space-x-2 border-b border-gray-200 text-xs overflow-x-auto">
        <button
          onClick={() => setActiveTab('INVOICES')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            activeTab === 'INVOICES'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Invoices ({invoices.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('PAYMENTS')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            activeTab === 'PAYMENTS'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <CreditCard className="w-4 h-4" />
          <span>Payments & Allocations ({payments.length})</span>
        </button>

        {!isClientUser && (
        <button
          onClick={() => setActiveTab('EXPENSES')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            activeTab === 'EXPENSES'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Receipt className="w-4 h-4" />
          <span>Operating Expenses ({expenses.length})</span>
        </button>
        )}

        {!isClientUser && (
        <button
          onClick={() => setActiveTab('LEDGER')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            activeTab === 'LEDGER'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Scale className="w-4 h-4" />
          <span>Append-Only Ledger ({ledger.length})</span>
        </button>
        )}

        {!isClientUser && (
        <button
          onClick={() => setActiveTab('PROFIT')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            activeTab === 'PROFIT'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>Order Profitability</span>
        </button>
        )}
      </div>

      {/* Tab: Invoices */}
      {activeTab === 'INVOICES' && <div className="text-xs text-gray-500">Total invoices: <strong className="text-gray-900">{invoices.length}</strong></div>}
      {activeTab === 'INVOICES' && (
        <div className="space-y-4">
          <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3 w-12">#</th>
                    <th className="py-2.5 px-3">Invoice #</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Recipient</th>
                    <th className="py-2.5 px-3">Issue Date</th>
                    <th className="py-2.5 px-3">Due Date</th>
                    <th className="py-2.5 px-3">Subtotal ({config.baseCurrency})</th>
                    <th className="py-2.5 px-3">VAT ({config.defaultVatRatePercent}%)</th>
                    <th className="py-2.5 px-3">Total ({config.baseCurrency})</th>
                    <th className="py-2.5 px-3">Paid ({config.baseCurrency})</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {invoices.map((inv, index) => {
                    const issueDateStr = inv.issueDate ? inv.issueDate.split('T')[0] : '—';
                    const dueDateStr = inv.dueDate ? inv.dueDate.split('T')[0] : '—';

                    return (
                      <tr key={inv.id} className="hover:bg-gray-50 transition">
                        <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{index + 1}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-800 text-[10px] font-semibold">
                            {inv.type}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-gray-900">{inv.recipientName}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-gray-500">{issueDateStr}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-gray-500">{dueDateStr}</td>
                        <td className="py-2.5 px-3">{formatMoney(inv.subtotalMinor, inv.currency)}</td>
                        <td className="py-2.5 px-3 text-gray-500">{formatMoney(inv.vatAmountMinor, inv.currency)}</td>
                        <td className="py-2.5 px-3 font-bold text-gray-900">
                          {formatMoney(inv.totalMinor, inv.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-emerald-700 font-semibold">
                          {formatMoney(inv.paidAmountMinor, inv.currency)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              inv.status === 'PAID'
                                ? 'bg-emerald-100 text-emerald-800'
                                : inv.status === 'OVERDUE'
                                ? 'bg-rose-100 text-rose-800'
                                : inv.status === 'VOID'
                                ? 'bg-gray-200 text-gray-700 line-through'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {inv.status !== 'VOID' && inv.status !== 'PAID' && currentUser.role === 'SUPER_ADMIN' && (
                            <button
                              onClick={() => {
                                setSelectedInvoice(inv);
                                setShowVoidModal(true);
                                setVoidError('');
                              }}
                              className="px-2.5 py-1 text-xs text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded transition font-medium"
                            >
                              Void (AT-13)
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {invoices.length === 0 && (
                    <tr>
                      <td colSpan={12} className="py-8 text-center text-gray-400">
                        No invoices recorded.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Payments */}
      {activeTab === 'PAYMENTS' && <div className="text-xs text-gray-500">Total payments: <strong className="text-gray-900">{payments.length}</strong></div>}
      {activeTab === 'PAYMENTS' && (
        <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 w-12">#</th>
                  <th className="py-2.5 px-3">Payment #</th>
                  <th className="py-2.5 px-3">Date (UTC)</th>
                  <th className="py-2.5 px-3">Method</th>
                  <th className="py-2.5 px-3">Reference</th>
                  <th className="py-2.5 px-3">Payer</th>
                  <th className="py-2.5 px-3">Amount ({config.baseCurrency})</th>
                  <th className="py-2.5 px-3">Allocated Invoices</th>
                  <th className="py-2.5 px-3">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-700">
                {payments.map((p, index) => {
                  const methodStr = (p.paymentMethod || (p as any).method || 'BANK_TRANSFER').replace(/_/g, ' ');
                  const dateStr = p.paymentDate
                    ? p.paymentDate.split('T')[0]
                    : p.createdAt
                    ? p.createdAt.split('T')[0]
                    : '—';
                  const payer = p.payerName || (p as any).payer || '—';
                  const amt = p.amountMinor || 0;
                  const recorded = p.recordedBy || 'Elena Rostova (Finance)';

                  // Safe allocation rendering
                  const allocations =
                    p.allocations && p.allocations.length > 0
                      ? p.allocations
                      : (p as any).invoiceId
                      ? [
                          {
                            invoiceId: (p as any).invoiceId,
                            invoiceNumber: (p as any).invoiceId.toUpperCase(),
                            amountMinor: amt,
                          },
                        ]
                      : [];

                  return (
                    <tr key={p.id} className="hover:bg-gray-50 transition">
                      <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{index + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">{p.paymentNumber}</td>
                      <td className="py-2.5 px-3 font-mono text-gray-500">{dateStr}</td>
                      <td className="py-2.5 px-3">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold text-[10px]">
                          {methodStr}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono">{p.reference || '—'}</td>
                      <td className="py-2.5 px-3 font-semibold text-gray-900">{payer}</td>
                      <td className="py-2.5 px-3 font-bold text-emerald-700">
                        {formatMoney(amt, p.currency)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        {allocations.length > 0 ? (
                          allocations.map((a, idx) => (
                            <span key={idx} className="mr-2 inline-block">
                              {a.invoiceNumber || a.invoiceId}: {formatMoney(a.amountMinor || amt, p.currency)}
                            </span>
                          ))
                        ) : (
                          <span className="text-gray-400">Unallocated</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-gray-500 text-[11px]">{recorded}</td>
                    </tr>
                  );
                })}
                {payments.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-gray-400">
                      No payments recorded yet. Click "Record Client Payment" to add one.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Expenses */}
      {activeTab === 'EXPENSES' && <div className="text-xs text-gray-500">Total expenses: <strong className="text-gray-900">{expenses.length}</strong></div>}
      {activeTab === 'EXPENSES' && (
        <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 w-12">#</th>
                  <th className="py-2.5 px-3">Expense #</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Supplier / Description</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Net Amount ({config.baseCurrency})</th>
                  <th className="py-2.5 px-3">VAT ({config.baseCurrency})</th>
                  <th className="py-2.5 px-3">Total Amount ({config.baseCurrency})</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-700">
                {expenses.map((exp, index) => {
                  const cat = (exp.category || 'OTHER').replace(/_/g, ' ');
                  const desc = (exp as any).description || exp.supplierName || 'Operating Expense';
                  const dateStr = exp.date ? exp.date.split('T')[0] : '—';
                  const net = exp.amountMinor || 0;
                  const vat = exp.vatMinor || 0;
                  const total = net + vat;

                  return (
                    <tr key={exp.id} className="hover:bg-gray-50 transition">
                      <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{index + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">
                        {exp.expenseNumber || exp.id}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold text-[10px]">
                          {cat}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-gray-900">{desc}</td>
                      <td className="py-2.5 px-3 font-mono text-gray-500">{dateStr}</td>
                      <td className="py-2.5 px-3">{formatMoney(net, exp.currency)}</td>
                      <td className="py-2.5 px-3 text-gray-500">{formatMoney(vat, exp.currency)}</td>
                      <td className="py-2.5 px-3 font-bold text-gray-900">{formatMoney(total, exp.currency)}</td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          {exp.status || 'PAID'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {expenses.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-gray-400">
                      No operating expenses recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Append-Only Financial Ledger */}
      {activeTab === 'LEDGER' && (
        <div className="space-y-4">
          <div className="bg-white border border-gray-200 rounded-lg p-3.5 shadow-2xs flex items-center justify-between text-xs">
            <div className="flex items-center space-x-2">
              <ShieldCheck className="w-5 h-5 text-indigo-600" />
              <div>
                <span className="font-bold text-gray-900">Trial Balance Verification:</span>{' '}
                <span className="text-gray-600">
                  Total Debits: {formatMoney(totalDebits)} | Total Credits: {formatMoney(totalCredits)}
                </span>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded font-bold ${
                isBalanced ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
              }`}
            >
              {isBalanced ? '100% BALANCED (DEBITS = CREDITS)' : 'UNBALANCED VARIANCE'}
            </span>
          </div>

          <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3">Date (UTC)</th>
                    <th className="py-2.5 px-3">Account Code</th>
                    <th className="py-2.5 px-3">General Ledger Account Name</th>
                    <th className="py-2.5 px-3">Debit Amount ({config.baseCurrency})</th>
                    <th className="py-2.5 px-3">Credit Amount ({config.baseCurrency})</th>
                    <th className="py-2.5 px-3">Source Type</th>
                    <th className="py-2.5 px-3">Source ID</th>
                    <th className="py-2.5 px-3">Posting Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700 font-mono text-[11px]">
                  {ledger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-gray-50 transition">
                      <td className="py-2 px-3 text-gray-500">
                        {entry.createdAt ? entry.createdAt.split('.')[0].replace('T', ' ') : '—'}
                      </td>
                      <td className="py-2 px-3 font-bold text-indigo-700">{entry.accountId || (entry as any).accountCode || 'GL'}</td>
                      <td className="py-2 px-3 font-sans font-semibold text-gray-900">
                        {entry.accountName || (entry as any).account || 'General Account'}
                      </td>
                      <td className="py-2 px-3">
                        {(entry.debitMinor || 0) > 0 ? (
                          <span className="font-bold text-gray-900">
                            {formatMoney(entry.debitMinor || 0)}
                          </span>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        {(entry.creditMinor || 0) > 0 ? (
                          <span className="font-bold text-gray-900">
                            {formatMoney(entry.creditMinor || 0)}
                          </span>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-sans">
                        <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-800 text-[10px]">
                          {entry.sourceType || 'MANUAL'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-gray-900 font-medium">{entry.sourceId || '—'}</td>
                      <td className="py-2 px-3 font-sans text-gray-600">{entry.note || '—'}</td>
                    </tr>
                  ))}
                  {ledger.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-gray-400 font-sans">
                        No financial ledger entries found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Profitability */}
      {activeTab === 'PROFIT' && (
        <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
          <div className="p-3 border-b border-gray-200 bg-slate-50 font-semibold text-xs text-gray-800">
            Unit Economics & Gross Profit Breakdown by Order (FR-PRF-01)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold text-[11px]">
                <tr>
                  <th className="py-2.5 px-3">Order #</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Revenue ({config.baseCurrency})</th>
                  <th className="py-2.5 px-3">COGS ({config.baseCurrency})</th>
                  <th className="py-2.5 px-3">Marketplace Fee ({config.baseCurrency})</th>
                  <th className="py-2.5 px-3">Postage Cost ({config.baseCurrency})</th>
                  <th className="py-2.5 px-3">Gross Profit ({config.baseCurrency})</th>
                  <th className="py-2.5 px-3 text-right">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-700">
                {profitRows.map((r, i) => (
                  <tr key={i} className="hover:bg-gray-50">
                    <td className="py-2 px-3 font-mono font-bold text-indigo-700">{r.orderNumber}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-gray-500">{r.date}</td>
                    <td className="py-2 px-3 font-medium text-gray-900">{r.buyer}</td>
                    <td className="py-2 px-3 font-bold text-gray-900">{r.revenue}</td>
                    <td className="py-2 px-3 text-gray-600">{r.cogs}</td>
                    <td className="py-2 px-3 text-gray-600">{r.fees}</td>
                    <td className="py-2 px-3 text-gray-600">{r.shipping}</td>
                    <td className="py-2 px-3 font-bold text-emerald-700">{r.grossProfit}</td>
                    <td className="py-2 px-3 text-right font-bold text-emerald-700">{r.marginPercent}</td>
                  </tr>
                ))}
                {profitRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-gray-400">
                      No order profitability data available.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 z-60 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto border border-gray-200 p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-gray-200 pb-3">
              <div className="flex items-center space-x-2">
                <CreditCard className="w-5 h-5 text-indigo-600" />
                <h3 className="text-sm font-bold text-gray-900">Record Client Payment</h3>
              </div>
              <button onClick={() => setShowPaymentModal(false)}>
                <XCircle className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="space-y-3">
              <div>
                <label className="block text-gray-700 font-semibold mb-1">Target Client Invoice</label>
                <select
                  value={selectedInvoiceForPay}
                  onChange={(e) => setSelectedInvoiceForPay(e.target.value)}
                  className="w-full border border-gray-300 rounded p-2 bg-white"
                >
                  {invoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} - {inv.recipientName} ({formatMoney((inv.totalMinor || 0) - (inv.paidAmountMinor || 0), inv.currency)} due)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-semibold mb-1">Payment Amount (£)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    className="w-full border border-gray-300 rounded p-2 font-bold text-gray-900"
                    required
                  />
                </div>
                <div>
                  <label className="block text-gray-700 font-semibold mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as any)}
                    className="w-full border border-gray-300 rounded p-2 bg-white"
                  >
                    <option value="BANK_TRANSFER">Bank Transfer (BACS)</option>
                    <option value="CARD">Credit / Debit Card</option>
                    <option value="CASH">Cash / Cheque</option>
                    <option value="OTHER">Other / Wire</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-gray-700 font-semibold mb-1">Bank Reference / Identifier</label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="e.g. BACS-APEX-0921"
                  className="w-full border border-gray-300 rounded p-2 font-mono"
                  required
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-3 py-1.5 bg-gray-100 text-gray-700 font-medium rounded text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded text-xs shadow-2xs"
                >
                  Allocate Payment & Post Journal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Void Invoice Modal (SRS FR-INVC-04, AT-13) */}
      {showVoidModal && selectedInvoice && (
        <div className="fixed inset-0 z-60 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto border border-gray-200 p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-gray-200 pb-3">
              <div className="flex items-center space-x-2">
                <AlertTriangle className="w-5 h-5 text-rose-600" />
                <h3 className="text-sm font-bold text-gray-900">
                  Void Invoice {selectedInvoice.invoiceNumber}
                </h3>
              </div>
              <button onClick={() => setShowVoidModal(false)}>
                <XCircle className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            {voidError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-rose-800 text-xs">
                {voidError}
              </div>
            )}

            <p className="text-gray-600">
              Under <strong>BR-05 & AT-13</strong>, issued invoices are strictly immutable and cannot be deleted. Voiding generates an automatic reversing entry in the Financial Ledger.
            </p>

            <div>
              <label className="block text-gray-700 font-semibold mb-1">
                Reason for Voiding (Mandatory Audit Requirement)
              </label>
              <textarea
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Invoiced client under obsolete rate card RC-001 instead of agreed RC-002."
                className="w-full border border-gray-300 rounded p-2"
                rows={3}
                required
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-gray-200">
              <button
                onClick={() => setShowVoidModal(false)}
                className="px-3 py-1.5 bg-gray-100 text-gray-700 font-medium rounded text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleVoidInvoice}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded text-xs shadow-2xs"
              >
                Confirm Voiding & Post Reversal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
