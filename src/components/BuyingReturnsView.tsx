import React, { useState, useEffect, useRef } from 'react';
import { exportReportCsv, exportReportPdf } from '../utils/reportExport';
import {
  Truck,
  Boxes,
  RotateCcw,
  CheckCircle,
  PackageCheck,
  AlertTriangle,
  Clock,
  XCircle,
  ShieldCheck,
  Users,
  Search,
  ExternalLink,
  FileText,
} from 'lucide-react';
import { api } from '../services/api';
import { Supplier, PurchaseOrder, ReturnOrder, Order, User, SystemConfig, Product } from '../types';

interface BuyingReturnsViewProps {
  currentUser: User;
  config: SystemConfig;
  selectedStoreId: string;
  selectedEnvironment: 'DEMO' | 'SANDBOX' | 'PRODUCTION';
  permissions: string[];
  defaultSubTab?: 'SUPPLIERS' | 'POS' | 'RETURNS' | 'CUSTOMERS' | 'INVOICES';
  initialAction?: string;
}

const formatMoney = (minor: number, currency: string) => new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format((Number(minor) || 0) / 100);

export const BuyingReturnsView: React.FC<BuyingReturnsViewProps> = ({
  currentUser,
  config,
  selectedStoreId,
  selectedEnvironment,
  permissions,
  defaultSubTab = 'POS',
  initialAction,
}) => {
  const [subTab, setSubTab] = useState<'SUPPLIERS' | 'POS' | 'RETURNS' | 'CUSTOMERS' | 'INVOICES'>(defaultSubTab);
  const canManagePurchasing = permissions.includes('*') || permissions.includes('purchasing.manage');
  const canManageReturns = permissions.includes('*') || permissions.includes('returns.manage');
  const canManageFinance = permissions.includes('*') || permissions.includes('finance.manage');
  const canExportReports = permissions.includes('*') || permissions.includes('reports.export');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [supplierInvoices, setSupplierInvoices] = useState<Array<Record<string, any>>>([]);
  const [showInvoiceForm, setShowInvoiceForm] = useState(false);
  const [savingInvoice, setSavingInvoice] = useState(false);
  const [transitioningInvoiceId, setTransitioningInvoiceId] = useState<string | null>(null);
  const [invoicePoId, setInvoicePoId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [invoiceDueDate, setInvoiceDueDate] = useState('');
  const [invoiceTax, setInvoiceTax] = useState('0');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [invoiceDraftLines, setInvoiceDraftLines] = useState<Array<{ receiptItemId: string; purchaseOrderItemId: string; productId: string; sku: string; quantity: string; maxQuantity: number; unitPrice: string }>>([]);
  const [invoiceRequestId, setInvoiceRequestId] = useState('');
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('ALL');
  const [productionLocations, setProductionLocations] = useState<Array<{ id: string; locationCode: string; warehouseName: string; isActive: boolean }>>([]);
  const [receiptLocationId, setReceiptLocationId] = useState('');
  const [returns, setReturns] = useState<ReturnOrder[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedPo, setSelectedPo] = useState<PurchaseOrder | null>(null);
  const [selectedReturn, setSelectedReturn] = useState<ReturnOrder | null>(null);
  const [receiveInputs, setReceiveInputs] = useState<Record<string, { received: number; damaged: number }>>({});
  const [discrepancyNote, setDiscrepancyNote] = useState('');
  const [receiptRequestId, setReceiptRequestId] = useState('');
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [showPoForm, setShowPoForm] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poExpectedDate, setPoExpectedDate] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poTaxAmount, setPoTaxAmount] = useState('0');
  const [poLines, setPoLines] = useState<Array<{ productId: string; quantity: string; unitCost: string }>>([]);
  const [poRequestId, setPoRequestId] = useState('');
  const [savingPo, setSavingPo] = useState(false);
  const [approvingPoId, setApprovingPoId] = useState<string | null>(null);
  const [showSupplierForm, setShowSupplierForm] = useState(false);
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [supplierForm, setSupplierForm] = useState({ name: '', code: '', contactName: '', email: '', phone: '', paymentTermsDays: '30', currency: config.baseCurrency, leadTimeDays: '7' });
  const [returnDispositions, setReturnDispositions] = useState<Record<string, string>>({});
  const [issueRefund, setIssueRefund] = useState(true);
  const [returnRequestId, setReturnRequestId] = useState('');
  const [savingReturn, setSavingReturn] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [returnSearch, setReturnSearch] = useState('');
  const [poSearch, setPoSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const loadRequestSequence = useRef(0);

  useEffect(() => {
    if (initialAction === 'CREATE_PURCHASE_ORDER') {
      setSubTab('POS');
      setShowPoForm(true);
    }
  }, [initialAction]);

  useEffect(() => {
    if (defaultSubTab) {
      setSubTab(defaultSubTab);
    }
  }, [defaultSubTab]);

  useEffect(() => {
    void loadData();
    return () => {
      loadRequestSequence.current += 1;
    };
  }, [currentUser.id, selectedStoreId]);

  const loadData = async () => {
    const requestId = ++loadRequestSequence.current;
    setLoading(true);
    setLoadError('');
    setSuppliers([]);
    setPurchaseOrders([]);
    setReceipts([]);
    setSupplierInvoices([]);
    setReturns([]);
    setOrders([]);
    setProducts([]);
    try {
      const [supRes, poRes, retRes, ordRes, prodRes, warehouseRes, invoiceRes] = await Promise.allSettled([
        api.getSuppliers(selectedStoreId, selectedEnvironment),
        api.getPurchaseOrders(selectedStoreId),
        api.getReturns(selectedStoreId),
        api.getOrders({ accountId: selectedStoreId }),
        api.getProducts(selectedStoreId),
        api.getWarehouseLayout('ALL'),
        api.getSupplierInvoices(),
      ]);
      if (requestId !== loadRequestSequence.current) return;
      const failures: string[] = [];
      if (supRes.status === 'fulfilled') setSuppliers(supRes.value.suppliers || []);
      else failures.push('Suppliers could not be loaded.');
      if (poRes.status === 'fulfilled') {
        setPurchaseOrders(poRes.value.purchaseOrders || []);
        setReceipts(poRes.value.receipts || []);
      } else failures.push('Purchase Orders and Goods Receipts could not be loaded.');
      if (retRes.status === 'fulfilled') setReturns(retRes.value.returns || []);
      else failures.push('Returns could not be loaded.');
      if (ordRes.status === 'fulfilled') setOrders(ordRes.value.orders || []);
      else failures.push('Orders could not be loaded.');
      if (prodRes.status === 'fulfilled') setProducts(prodRes.value.products || []);
      else failures.push('Production Products/SKUs could not be loaded.');
      if (invoiceRes.status === 'fulfilled') setSupplierInvoices(invoiceRes.value.supplierInvoices || []);
      else failures.push('Production supplier invoices could not be loaded.');
      if (warehouseRes.status === 'fulfilled') {
        const activeLocations = (warehouseRes.value.locations || []).filter((location: any) => location.isActive);
        setProductionLocations(activeLocations);
        setReceiptLocationId(current => activeLocations.some((location: any) => location.id === current) ? current : activeLocations[0]?.id || '');
      } else failures.push('Production warehouse locations could not be loaded.');
      if (failures.length) setLoadError(failures.join(' '));
    } catch (err) {
      if (requestId !== loadRequestSequence.current) return;
      setLoadError(err instanceof Error ? err.message : 'Buying and Returns data could not be loaded.');
    } finally {
      if (requestId === loadRequestSequence.current) {
        setLoading(false);
      }
    }
  };

  const handleCreateSupplier = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManagePurchasing || savingSupplier) return;

    const paymentTermsDays = Number(supplierForm.paymentTermsDays);
    const leadTimeDays = Number(supplierForm.leadTimeDays);
    const validDayValue = (value: number) => Number.isInteger(value) && value >= 0 && value <= 365;
    if (!supplierForm.name.trim() || !supplierForm.code.trim() ||
        !validDayValue(paymentTermsDays) || !validDayValue(leadTimeDays)) {
      alert('Enter a supplier name and code, and valid whole-number payment terms and lead time between 0 and 365 days.');
      return;
    }

    setSavingSupplier(true);
    try {
      await api.createSupplier({
        name: supplierForm.name.trim(),
        code: supplierForm.code.trim(),
        contactName: supplierForm.contactName.trim() || undefined,
        email: supplierForm.email.trim() || undefined,
        phone: supplierForm.phone.trim() || undefined,
        paymentTermsDays,
        currency: supplierForm.currency,
        leadTimeDays,
      }, selectedStoreId, selectedEnvironment);
      setSupplierForm({ name: '', code: '', contactName: '', email: '', phone: '', paymentTermsDays: '30', currency: config.baseCurrency, leadTimeDays: '7' });
      setShowSupplierForm(false);
      await loadData();
    } catch (err: any) {
      alert(err.message || 'Supplier creation failed');
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleCreateSupplierInvoice = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManagePurchasing || savingInvoice) return;
    const po = purchaseOrders.find(item => item.id === invoicePoId);
    const tax = Number(invoiceTax);
    const validLines = invoiceDraftLines.length > 0 && invoiceDraftLines.every(line =>
      Boolean(line.receiptItemId && line.purchaseOrderItemId && line.productId) &&
      Number.isInteger(Number(line.quantity)) && Number(line.quantity) > 0 && Number(line.quantity) <= line.maxQuantity &&
      line.unitPrice.trim() !== '' && Number.isFinite(Number(line.unitPrice)) && Number(line.unitPrice) >= 0
    );
    if (!po || !['APPROVED', 'SENT', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(String(po.status).toUpperCase()) ||
        !invoiceNumber.trim() || invoiceNumber.trim().length > 120 ||
        !invoiceDate || (invoiceDueDate && invoiceDueDate < invoiceDate) ||
        !Number.isFinite(tax) || tax < 0 || !validLines) {
      alert('Select an eligible Production purchase order and enter a valid invoice number, dates, tax and received invoice lines.');
      return;
    }
    const requestId = invoiceRequestId || window.crypto.randomUUID();
    setInvoiceRequestId(requestId);
    setSavingInvoice(true);
    try {
      await api.createSupplierInvoice({
        supplierId: po.supplierId,
        purchaseOrderId: po.id,
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate,
        dueDate: invoiceDueDate || undefined,
        currency: po.currency,
        taxMinor: Math.round(tax * 100),
        notes: invoiceNotes.trim() || undefined,
        lines: invoiceDraftLines.map(line => ({
          purchaseOrderItemId: line.purchaseOrderItemId,
          goodsReceiptItemId: line.receiptItemId,
          productId: line.productId,
          invoicedQty: Number(line.quantity),
          unitPriceMinor: Math.round(Number(line.unitPrice) * 100),
        })),
      }, requestId);
      setShowInvoiceForm(false);
      setInvoicePoId('');
      setInvoiceNumber('');
      setInvoiceDueDate('');
      setInvoiceTax('0');
      setInvoiceNotes('');
      setInvoiceDraftLines([]);
      setInvoiceRequestId('');
      await loadData();
    } catch (err: any) {
      alert(err.message || 'Supplier invoice draft creation failed.');
    } finally {
      setSavingInvoice(false);
    }
  };

  const rejectSupplierInvoice = async (invoiceId: string) => {
    if (transitioningInvoiceId) return;
    const reason = window.prompt('Enter the reason for rejecting this supplier invoice (1–2,000 characters):');
    if (reason === null) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 1 || trimmedReason.length > 2000) { alert('Please enter a rejection reason between 1 and 2,000 characters.'); return; }
    if (!window.confirm('Reject this supplier invoice? This will not post a ledger entry or make a payment.')) return;
    setTransitioningInvoiceId(invoiceId);
    try { await api.rejectSupplierInvoice(invoiceId, trimmedReason); await loadData(); }
    catch (err: any) { alert(err?.message || 'Supplier invoice could not be rejected.'); }
    finally { setTransitioningInvoiceId(null); }
  };

  const transitionSupplierInvoice = async (invoiceId: string, action: 'SUBMIT_FOR_REVIEW' | 'APPROVE') => {
    if (transitioningInvoiceId) return;
    const confirmed = window.confirm(action === 'APPROVE'
      ? 'Approve this Production supplier invoice? This does not post a ledger entry or make a payment.'
      : 'Submit this Production supplier invoice for review?');
    if (!confirmed) return;
    setTransitioningInvoiceId(invoiceId);
    try {
      if (action === 'APPROVE') await api.approveSupplierInvoice(invoiceId);
      else await api.submitSupplierInvoiceForReview(invoiceId);
      await loadData();
    } catch (err: any) {
      alert(err?.message || 'Supplier invoice status could not be updated.');
    } finally {
      setTransitioningInvoiceId(null);
    }
  };

  const openSupplierInvoiceForm = () => {
    if (!canManagePurchasing) return;
    const eligiblePo = purchaseOrders.find(po => ['APPROVED', 'SENT', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(String(po.status).toUpperCase()));
    setInvoicePoId(eligiblePo?.id || '');
    setInvoiceNumber('');
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setInvoiceDueDate('');
    setInvoiceTax('0');
    setInvoiceNotes('');
    setInvoiceRequestId(window.crypto.randomUUID());
    setInvoiceDraftLines([]);
    setShowInvoiceForm(true);
    if (eligiblePo) handleInvoicePurchaseOrderChange(eligiblePo.id);
  };

  const handleInvoicePurchaseOrderChange = (purchaseOrderId: string) => {
    setInvoicePoId(purchaseOrderId);
    setInvoiceRequestId(window.crypto.randomUUID());
    const po = purchaseOrders.find(item => item.id === purchaseOrderId);
    if (!po) {
      setInvoiceDraftLines([]);
      return;
    }
    const receivedLines = receipts
      .filter((receipt: any) => receipt.poId === purchaseOrderId)
      .flatMap((receipt: any) => Array.isArray(receipt.lines) ? receipt.lines : []);
    const lines = receivedLines.flatMap((receiptLine: any) => {
      const poLine = po.lines.find(line => line.productId === receiptLine.productId);
      if (!receiptLine.id || !poLine) return [];
      const previouslyInvoiced = supplierInvoices
        .filter(invoice => String(invoice.status || '').toUpperCase() !== 'VOID')
        .flatMap(invoice => Array.isArray(invoice.lines) ? invoice.lines : [])
        .filter((line: any) => String(line.goods_receipt_item_id || line.goodsReceiptItemId || '') === String(receiptLine.id))
        .reduce((sum: number, line: any) => sum + Number(line.invoiced_qty ?? line.invoicedQty ?? 0), 0);
      const availableQty = Math.max(0, Number(receiptLine.receivedQty || 0) + Number(receiptLine.damagedQty || 0) - previouslyInvoiced);
      if (availableQty < 1) return [];
      return [{
        receiptItemId: String(receiptLine.id),
        purchaseOrderItemId: poLine.id,
        productId: poLine.productId,
        sku: poLine.sku || receiptLine.sku || '',
        quantity: String(availableQty),
        maxQuantity: availableQty,
        unitPrice: (Number(poLine.unitCostMinor || 0) / 100).toFixed(2),
      }];
    });
    setInvoiceDraftLines(lines);
  };

  const refreshPoRequestId = () => setPoRequestId(window.crypto.randomUUID());

  const openPoForm = () => {
    if (!canManagePurchasing) return;
    const firstSupplier = suppliers.find(supplier => supplier.isActive);
    const firstProduct = products.find(product => product.status === 'ACTIVE');
    setPoSupplierId(firstSupplier?.id || '');
    setPoExpectedDate('');
    setPoNotes('');
    setPoTaxAmount('0');
    setPoLines(firstProduct ? [{
      productId: firstProduct.id,
      quantity: '1',
      unitCost: '',
    }] : []);
    refreshPoRequestId();
    setShowPoForm(true);
  };

  const handleCreatePurchaseOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManagePurchasing || savingPo) return;
    const taxAmount = Number(poTaxAmount);
    const hasValidTax = poTaxAmount.trim() !== '' && Number.isFinite(taxAmount) && taxAmount >= 0;
    const hasValidLines = poLines.length > 0 && poLines.every(line => {
      const quantity = Number(line.quantity);
      const unitCost = Number(line.unitCost);
      return Boolean(line.productId) && line.quantity.trim() !== '' && Number.isInteger(quantity) && quantity > 0 && line.unitCost.trim() !== '' && Number.isFinite(unitCost) && unitCost >= 0;
    });
    if (!poSupplierId || !hasValidTax || !hasValidLines) {
      alert('Select a supplier and enter a valid tax amount, product, positive whole-number quantity, and non-negative unit cost for every line.');
      return;
    }
    const requestId = poRequestId || window.crypto.randomUUID();
    setPoRequestId(requestId);
    setSavingPo(true);
    try {
      await api.createPurchaseOrder({
        supplierId: poSupplierId,
        expectedDate: poExpectedDate || undefined,
        notes: poNotes || undefined,
        taxMinor: Math.round(taxAmount * 100),
        lines: poLines.map(line => ({
          productId: line.productId,
          orderedQty: Number(line.quantity),
          unitCostMinor: Math.round(Number(line.unitCost) * 100),
        })),
      }, requestId, selectedStoreId);
      setShowPoForm(false);
      setPoRequestId('');
      await loadData();
    } catch (err: any) {
      alert(err.message || 'Purchase order creation failed');
    } finally {
      setSavingPo(false);
    }
  };

  const handleApprovePurchaseOrder = async (id: string) => {
    if (!canManagePurchasing || approvingPoId) return;
    setApprovingPoId(id);
    try {
      await api.approvePurchaseOrder(id);
      await loadData();
    } catch (err: any) {
      alert(err.message || 'Purchase order approval failed');
    } finally {
      setApprovingPoId(null);
    }
  };

  const openReceiveModal = (po: PurchaseOrder) => {
    if (!canManagePurchasing) return;
    setSelectedPo(po);
    const initialInputs: Record<string, { received: number; damaged: number }> = {};
    (po.lines || []).forEach((l) => {
      const remaining = Math.max(0, l.orderedQty - l.receivedQty);
      initialInputs[l.productId] = { received: remaining, damaged: 0 };
    });
    setReceiveInputs(initialInputs);
    setDiscrepancyNote('');
    setReceiptRequestId(window.crypto.randomUUID());
    setReceiptLocationId(current => productionLocations.some(location => location.id === current) ? current : productionLocations[0]?.id || '');
  };

  const handleConfirmReceipt = async () => {
    if (!canManagePurchasing || !selectedPo || savingReceipt) return;

    const items = (selectedPo.lines || []).map((l) => ({
      productId: l.productId,
      sku: l.sku,
      receivedQty: receiveInputs[l.productId]?.received || 0,
      damagedQty: receiveInputs[l.productId]?.damaged || 0,
      locationId: receiptLocationId || undefined,
    }));

    setSavingReceipt(true);
    try {
      await api.receivePO(selectedPo.id, items, discrepancyNote, receiptRequestId);
      setSelectedPo(null);
      setReceiptRequestId('');
      await loadData();
    } catch (err: any) {
      alert(err.message || 'Receipt recording failed');
    } finally {
      setSavingReceipt(false);
    }
  };

  const openReturnModal = (ret: ReturnOrder) => {
    if (!canManageReturns) return;
    setSelectedReturn(ret);
    const initialDisp: Record<string, string> = {};
    (ret.lines || []).forEach((l) => {
      initialDisp[l.id] = l.disposition || 'RESTOCK';
    });
    setReturnDispositions(initialDisp);
    setIssueRefund(true);
    setReturnRequestId(window.crypto.randomUUID());
  };

  const handleConfirmDisposition = async () => {
    if (!canManageReturns || !selectedReturn || savingReturn) return;

    const disps = (selectedReturn.lines || []).map((l) => ({
      lineId: l.id,
      disposition: returnDispositions[l.id] || 'RESTOCK',
      quantity: l.quantity,
    }));

    const requestId = returnRequestId || window.crypto.randomUUID();
    setReturnRequestId(requestId);
    setSavingReturn(true);
    try {
      await api.processReturnDisposition(selectedReturn.id, disps, issueRefund, requestId);
      setSelectedReturn(null);
      setReturnRequestId('');
      await loadData();
    } catch (err: any) {
      alert(err.message || 'Disposition recording failed');
    } finally {
      setSavingReturn(false);
    }
  };

  // Build a buyer summary from verified orders. Only a real email is a stable grouping key;
  // without one, keep each order separate rather than merging different buyers by name.
  const customerMap = new Map<string, {
    name: string;
    email: string;
    phone: string;
    address: string;
    orderCount: number;
    spendByCurrency: Record<string, number>;
    recentOrderDate: string;
    recentStatus: string;
  }>();

  orders.forEach((o) => {
    const customerEmail = (o.customerEmail || '').trim();
    const key = customerEmail ? `EMAIL:${customerEmail.toLowerCase()}` : `ORDER:${o.id}`;
    const displayName = (o.customerName || '').trim() || 'Anonymous Buyer';
    const existing = customerMap.get(key);
    const addressParts = o.shippingAddress
      ? [o.shippingAddress.street, o.shippingAddress.city, o.shippingAddress.postalCode]
          .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      : [];
    const addressStr = addressParts.join(', ') || 'N/A';
    if (!existing) {
      customerMap.set(key, {
        name: displayName,
        email: customerEmail,
        phone: (o as any).customerPhone || '—',
        address: addressStr,
        orderCount: 1,
        spendByCurrency: { [o.currency || config.baseCurrency]: o.totalMinor || 0 },
        recentOrderDate: o.createdAt,
        recentStatus: o.status,
      });
    } else {
      existing.orderCount += 1;
      const orderCurrency = o.currency || config.baseCurrency;
      existing.spendByCurrency[orderCurrency] = (existing.spendByCurrency[orderCurrency] || 0) + (o.totalMinor || 0);
      if (new Date(o.createdAt) > new Date(existing.recentOrderDate)) {
        existing.recentOrderDate = o.createdAt;
        existing.recentStatus = o.status;
      }
    }
  });

  const customerList = Array.from(customerMap.values()).filter((c) =>
    customerSearch
      ? c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
        c.email.toLowerCase().includes(customerSearch.toLowerCase()) ||
        c.address.toLowerCase().includes(customerSearch.toLowerCase())
      : true
  );


  const filteredReturns = returns.filter((ret) => {
    const query = returnSearch.trim().toLowerCase();
    if (!query) return true;
    const searchableValues = [
      ret.returnNumber, ret.orderNumber, ret.customerName, ret.reasonCode,
      ret.status, ret.refundStatus,
      ...(ret.lines || []).flatMap(line => [line.notes, line.disposition]),
    ];
    return searchableValues.some(value => String(value || '').toLowerCase().includes(query));
  });

  const getSupplierInvoiceReviewChecks = (invoice: Record<string, any>, lines: any[]) => {
    const hasLines = lines.length > 0;
    const invoiceMatch = String(invoice.match_status || invoice.matchStatus || 'UNMATCHED').toUpperCase();
    const allLinesMatched = hasLines && lines.every(line =>
      String(line.match_status || line.matchStatus || 'UNMATCHED').toUpperCase() === 'MATCHED' &&
      Number(line.variance_minor ?? line.varianceMinor ?? 0) === 0
    );
    return [
      {
        label: 'Invoice line items recorded',
        passed: hasLines,
        detail: hasLines ? `${lines.length} persisted line item(s)` : 'No invoice lines are recorded.',
      },
      {
        label: 'Purchase order / goods receipt matching',
        passed: invoiceMatch === 'MATCHED' && allLinesMatched,
        detail: invoiceMatch === 'MATCHED' && allLinesMatched
          ? 'Every invoice line is matched to its recorded PO and goods-receipt references.'
          : 'Matching is incomplete or one or more lines require investigation.',
      },
      {
        label: 'No purchase-price variance',
        passed: hasLines && lines.every(line => Number(line.variance_minor ?? line.varianceMinor ?? 0) === 0),
        detail: hasLines && lines.every(line => Number(line.variance_minor ?? line.varianceMinor ?? 0) === 0)
          ? 'All persisted line variances are zero.'
          : 'Review the line-level price variance before approval.',
      },
    ];
  };

  const filteredSupplierInvoices = supplierInvoices.filter(invoice => {
    const status = String(invoice.status || '').toUpperCase();
    if (invoiceStatusFilter !== 'ALL' && status !== invoiceStatusFilter) return false;
    const supplier = suppliers.find(item => item.id === invoice.supplier_id);
    const po = purchaseOrders.find(item => item.id === invoice.purchase_order_id);
    const query = invoiceSearch.trim().toLowerCase();
    if (!query) return true;
    return [
      invoice.supplier_invoice_number, invoice.invoice_number, invoice.invoice_date,
      supplier?.name, po?.poNumber, invoice.match_status, invoice.status,
    ].some(value => String(value || '').toLowerCase().includes(query));
  });

  const filteredSuppliers = suppliers.filter((supplier) => {
    const query = supplierSearch.trim().toLowerCase();
    if (!query) return true;
    return [supplier.name, supplier.code, supplier.contactName, supplier.email, supplier.phone,
      supplier.currency, supplier.isActive ? 'active' : 'inactive']
      .some(value => String(value || '').toLowerCase().includes(query));
  });

  const filteredPurchaseOrders = purchaseOrders.filter((po) => {
    const query = poSearch.trim().toLowerCase();
    if (!query) return true;
    return [po.poNumber, po.supplierName, po.status, po.createdAt, po.expectedDate,
      ...(po.lines || []).map(line => line.sku)]
      .some(value => String(value || '').toLowerCase().includes(query));
  });

  const poReportColumns = [{ key: 'poNumber', label: 'PO Number' }, { key: 'supplier', label: 'Supplier' }, { key: 'status', label: 'Status' }, { key: 'date', label: 'Created Date' }, { key: 'expected', label: 'Expected Delivery' }, { key: 'items', label: 'Items / Quantities' }, { key: 'total', label: 'Total' }];
  const poReportRows = purchaseOrders.map(po => ({ poNumber: po.poNumber, supplier: po.supplierName, status: po.status, date: po.createdAt || '', expected: po.expectedDate || '', items: (po.lines || []).map(line => line.sku + ': ' + line.receivedQty + '/' + line.orderedQty).join('; '), total: new Intl.NumberFormat('en-GB', { style: 'currency', currency: po.currency || config.baseCurrency }).format((po.totalMinor || 0) / 100) }));
  const returnReportColumns = [{ key: 'returnNumber', label: 'Return Number' }, { key: 'orderNumber', label: 'Order Number' }, { key: 'customer', label: 'Customer' }, { key: 'reason', label: 'Reason' }, { key: 'status', label: 'Inspection Status' }, { key: 'disposition', label: 'Disposition' }, { key: 'refundStatus', label: 'Refund Status' }, { key: 'refund', label: 'Refund Amount' }];
  const returnReportRows = returns.map(ret => {
    const refundCurrency = orders.find(order => order.id === ret.orderId)?.currency || config.baseCurrency;
    return { returnNumber: ret.returnNumber, orderNumber: ret.orderNumber, customer: ret.customerName, reason: ret.reasonCode || ret.lines?.[0]?.notes || 'Customer Return', status: ret.status, disposition: (ret.lines || []).map(line => line.disposition || 'Pending').join(', '), refundStatus: ret.refundStatus || 'Pending', refund: formatMoney(ret.refundAmountMinor ?? (ret as any).totalRefundMinor ?? 0, refundCurrency) };
  });
  const supplierReportColumns = [{ key: 'name', label: 'Supplier Name' }, { key: 'code', label: 'Supplier Code' }, { key: 'status', label: 'Supplier Status' }, { key: 'contact', label: 'Contact Person' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { key: 'terms', label: 'Payment Terms (Days)' }, { key: 'currency', label: 'Currency' }, { key: 'leadTime', label: 'Lead Time (Days)' }];
  const supplierReportRows = suppliers.map(s => ({ name: s.name, code: s.code, status: s.isActive ? 'Active' : 'Inactive', contact: s.contactName || '', email: s.email || '', phone: s.phone || '', terms: s.paymentTermsDays, currency: s.currency, leadTime: s.leadTimeDays }));
  const customerReportColumns = [{ key: 'name', label: 'Customer Name' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { key: 'address', label: 'Shipping Address' }, { key: 'orders', label: 'Orders Placed' }, { key: 'spend', label: 'Lifetime Spend' }, { key: 'recent', label: 'Recent Activity' }];
  const customerReportRows = customerList.map(c => ({ name: c.name, email: c.email, phone: c.phone, address: c.address, orders: c.orderCount, spend: Object.entries(c.spendByCurrency).map(([currency, minor]) => formatMoney(minor, currency)).join(' + '), recent: c.recentOrderDate + ' (' + c.recentStatus + ')' }));

  const poCurrency = suppliers.find(supplier => supplier.id === poSupplierId)?.currency || config.baseCurrency;
  const poSubtotalMinor = poLines.reduce((sum, line) =>
    sum + (Number.parseInt(line.quantity, 10) || 0) * Math.round((Number.parseFloat(line.unitCost) || 0) * 100), 0);
  const poTaxMinor = Math.round((Number.parseFloat(poTaxAmount) || 0) * 100);
  const poTotalMinor = poSubtotalMinor + poTaxMinor;
  const formatPoMoney = (minor: number) => new Intl.NumberFormat('en-GB', {
    style: 'currency', currency: poCurrency,
  }).format(minor / 100);

  return (
    <div className="space-y-4">
      {loadError && <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"><span>{loadError}</span><button type="button" onClick={() => void loadData()} className="shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 font-semibold">Retry</button></div>}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="text-xl font-bold text-gray-900 tracking-tight">
              Purchasing, Receipts, Returns & Marketplace Buyers
            </h1>
</div>
          <p className="text-xs text-gray-500">
            Control buying, goods receiving with partial / discrepancy notes, return inspections with dispositions, and customer directory.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-nowrap items-center gap-1 sm:gap-2 border-b border-gray-200 text-xs overflow-x-auto overscroll-x-contain">
        <button
          onClick={() => setSubTab('POS')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            subTab === 'POS'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Boxes className="w-4 h-4" />
          <span>Purchase Orders ({purchaseOrders.length})</span>
        </button>

        <button
          onClick={() => setSubTab('INVOICES')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            subTab === 'INVOICES' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Supplier Invoices ({supplierInvoices.length})</span>
        </button>

        <button
          onClick={() => setSubTab('RETURNS')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            subTab === 'RETURNS'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <RotateCcw className="w-4 h-4" />
          <span>Customer Returns ({returns.length})</span>
        </button>

        <button
          onClick={() => setSubTab('SUPPLIERS')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            subTab === 'SUPPLIERS'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Truck className="w-4 h-4" />
          <span>Suppliers Directory ({suppliers.length})</span>
        </button>

        <button
          onClick={() => setSubTab('CUSTOMERS')}
          className={`flex items-center gap-2 px-4 py-2 font-semibold border-b-2 whitespace-nowrap transition ${
            subTab === 'CUSTOMERS'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Marketplace Buyers ({customerList.length})</span>
        </button>
      </div>

      {/* Tab: Production Supplier Invoice Register */}
      {subTab === 'INVOICES' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3 sm:p-4 min-w-0">
            <div>
              <h2 className="text-sm font-bold text-gray-900">Supplier Invoice Register</h2>
              <p className="mt-1 text-xs text-gray-500">Production supplier invoices and their purchase-order / goods-receipt matching lines.</p>
            </div>
            <div className="flex w-full sm:w-auto flex-col min-[420px]:flex-row flex-wrap gap-2">
              {canManagePurchasing && <button type="button" onClick={openSupplierInvoiceForm} disabled={loading || !purchaseOrders.some(po => ['APPROVED', 'SENT', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(String(po.status).toUpperCase()))}
                className="flex-1 rounded-md bg-indigo-600 px-3 py-2 text-xs font-semibold text-center text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                + New Supplier Invoice
              </button>}
              <button type="button" onClick={() => void loadData()} disabled={loading}
                className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-xs font-semibold text-center text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                {loading ? 'Refreshing…' : 'Refresh Register'}
              </button>
            </div>
          </div>
          {showInvoiceForm && (
            <form onSubmit={handleCreateSupplierInvoice} className="space-y-4 rounded-lg border border-indigo-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="min-w-0 break-words text-sm font-bold text-gray-900">Create Production Supplier Invoice Draft</h3>
                <button type="button" onClick={() => setShowInvoiceForm(false)} disabled={savingInvoice} className="text-xs font-semibold text-gray-500 hover:text-gray-800">Close</button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <label className="text-xs font-semibold text-gray-600">Purchase Order
                  <select required value={invoicePoId} onChange={event => handleInvoicePurchaseOrderChange(event.target.value)} className="mt-1 w-full rounded-md border border-gray-300 bg-white p-2 text-sm">
                    <option value="">Select approved / received PO</option>
                    {purchaseOrders.filter(po => ['APPROVED', 'SENT', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(String(po.status).toUpperCase())).map(po => (
                      <option key={po.id} value={po.id}>{po.poNumber} · {po.supplierName} · {po.currency}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-gray-600">Supplier Invoice Number
                  <input required maxLength={120} value={invoiceNumber} onChange={event => { setInvoiceNumber(event.target.value); setInvoiceRequestId(window.crypto.randomUUID()); }} className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-gray-600">Invoice Date
                  <input required type="date" value={invoiceDate} onChange={event => { setInvoiceDate(event.target.value); setInvoiceRequestId(window.crypto.randomUUID()); }} className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-gray-600">Due Date
                  <input type="date" min={invoiceDate} value={invoiceDueDate} onChange={event => { setInvoiceDueDate(event.target.value); setInvoiceRequestId(window.crypto.randomUUID()); }} className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-gray-600">Tax Amount
                  <input type="number" min="0" step="0.01" value={invoiceTax} onChange={event => { setInvoiceTax(event.target.value); setInvoiceRequestId(window.crypto.randomUUID()); }} className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm" />
                </label>
                <label className="text-xs font-semibold text-gray-600">Currency
                  <input readOnly value={purchaseOrders.find(po => po.id === invoicePoId)?.currency || ''} className="mt-1 w-full rounded-md border border-gray-200 bg-gray-50 p-2 text-sm" />
                </label>
              </div>
              <label className="block text-xs font-semibold text-gray-600">Notes
                <textarea rows={2} maxLength={2000} value={invoiceNotes} onChange={event => { setInvoiceNotes(event.target.value); setInvoiceRequestId(window.crypto.randomUUID()); }} className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm" />
              </label>
              <div className="overflow-x-auto rounded-md border border-gray-200">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase text-gray-500"><tr><th className="p-2">SKU</th><th className="p-2">Received GRN Line</th><th className="p-2">Invoice Qty</th><th className="p-2">Unit Price</th><th className="p-2 text-right">Line Total</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {invoiceDraftLines.map((line, index) => (
                      <tr key={line.receiptItemId}>
                        <td className="p-2 font-semibold text-gray-800">{line.sku}</td>
                        <td className="p-2 font-mono text-[10px] text-gray-500">{line.receiptItemId.slice(0, 8)}</td>
                        <td className="p-2"><input aria-label={`Invoice quantity for ${line.sku}`} type="number" min="1" max={line.maxQuantity} step="1" value={line.quantity} onChange={event => { setInvoiceDraftLines(rows => rows.map((row, rowIndex) => rowIndex === index ? { ...row, quantity: event.target.value } : row)); setInvoiceRequestId(window.crypto.randomUUID()); }} className="w-24 rounded border border-gray-300 p-1.5" /></td>
                        <td className="p-2"><input aria-label={`Unit price for ${line.sku}`} type="number" min="0" step="0.01" value={line.unitPrice} onChange={event => { setInvoiceDraftLines(rows => rows.map((row, rowIndex) => rowIndex === index ? { ...row, unitPrice: event.target.value } : row)); setInvoiceRequestId(window.crypto.randomUUID()); }} className="w-28 rounded border border-gray-300 p-1.5" /></td>
                        <td className="p-2 text-right font-semibold">{formatMoney(Math.round(Number(line.quantity || 0) * Number(line.unitPrice || 0) * 100), purchaseOrders.find(po => po.id === invoicePoId)?.currency || config.baseCurrency)}</td>
                      </tr>
                    ))}
                    {invoiceDraftLines.length === 0 && <tr><td colSpan={5} className="p-5 text-center text-gray-500">No un-invoiced Production goods-receipt lines are available for this purchase order.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-3">
                <div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-3 sm:gap-4 text-xs">
                  <div className="text-gray-500">Subtotal<strong className="mt-1 block text-gray-900">{formatMoney(invoiceDraftLines.reduce((sum, line) => sum + Math.round(Number(line.quantity || 0) * Number(line.unitPrice || 0) * 100), 0), purchaseOrders.find(po => po.id === invoicePoId)?.currency || config.baseCurrency)}</strong></div>
                  <div className="text-gray-500">Tax<strong className="mt-1 block text-gray-900">{formatMoney(Math.round(Math.max(0, Number(invoiceTax) || 0) * 100), purchaseOrders.find(po => po.id === invoicePoId)?.currency || config.baseCurrency)}</strong></div>
                  <div className="text-gray-500">Invoice Total<strong className="mt-1 block text-indigo-700">{formatMoney(invoiceDraftLines.reduce((sum, line) => sum + Math.round(Number(line.quantity || 0) * Number(line.unitPrice || 0) * 100), 0) + Math.round(Math.max(0, Number(invoiceTax) || 0) * 100), purchaseOrders.find(po => po.id === invoicePoId)?.currency || config.baseCurrency)}</strong></div>
                </div>
                <button type="submit" disabled={savingInvoice || !invoicePoId || invoiceDraftLines.length === 0} className="rounded-md bg-indigo-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{savingInvoice ? 'Saving Draft…' : 'Save Invoice Draft'}</button>
              </div>
              <p className="text-[10px] text-gray-500">Saving creates a DRAFT only. It does not approve, post to the ledger or make a supplier payment.</p>
            </form>
          )}
          <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-gray-200 bg-white p-3 sm:flex-row sm:items-center">
            <input type="search" value={invoiceSearch} onChange={event => setInvoiceSearch(event.target.value)}
              placeholder="Search invoice number, supplier, PO or match status…" aria-label="Search supplier invoices"
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-xs sm:flex-1" />
            <select value={invoiceStatusFilter} onChange={event => setInvoiceStatusFilter(event.target.value)} aria-label="Filter supplier invoices by status"
              className="w-full sm:w-auto min-w-0 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs">
              <option value="ALL">All invoice statuses</option>
              {['DRAFT', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'POSTED', 'VOID'].map(status => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}
            </select>
            <span className="self-start sm:self-center text-xs text-gray-500 break-words">Showing {filteredSupplierInvoices.length} of {supplierInvoices.length}</span>
          </div>
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3 xl:grid-cols-6">
            <div className="rounded-lg border border-gray-200 bg-white p-4">
              <div className="text-xs text-gray-500">Total Invoices</div>
              <div className="mt-1 text-2xl font-bold text-gray-900">{supplierInvoices.length}</div>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-4">
              <div className="text-xs text-gray-500">Draft / Under Review</div>
              <div className="mt-1 text-2xl font-bold text-amber-600">{supplierInvoices.filter(invoice => ['DRAFT', 'UNDER_REVIEW'].includes(String(invoice.status || '').toUpperCase())).length}</div>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-4">
              <div className="text-xs text-gray-500">Posted Invoices</div>
              <div className="mt-1 text-2xl font-bold text-emerald-600">{supplierInvoices.filter(invoice => String(invoice.status || '').toUpperCase() === 'POSTED').length}</div>
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4">
              <div className="text-xs text-rose-700">Invoices with Price Variance</div>
              <div className="mt-1 text-2xl font-bold text-rose-700">{supplierInvoices.filter(invoice => Array.isArray(invoice.lines) && invoice.lines.some((line: any) => Number(line.variance_minor ?? line.varianceMinor ?? 0) !== 0)).length}</div>
              <div className="mt-1 text-[10px] text-rose-600">Calculated from persisted invoice lines</div>
            </div>
            <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-4">
              <div className="text-xs text-indigo-700">Review Ready</div>
              <div className="mt-1 text-2xl font-bold text-indigo-700">{supplierInvoices.filter(invoice => ['DRAFT', 'UNDER_REVIEW'].includes(String(invoice.status || '').toUpperCase()) && getSupplierInvoiceReviewChecks(invoice, Array.isArray(invoice.lines) ? invoice.lines : []).every(check => check.passed)).length}</div>
              <div className="mt-1 text-[10px] text-indigo-600">All informational checks passed</div>
            </div>
            <div className="rounded-lg border border-orange-200 bg-orange-50 p-4">
              <div className="text-xs text-orange-700">Gross Price Variance</div>
              <div className="mt-1 text-2xl font-bold text-orange-700">{new Set(supplierInvoices.map(invoice => String(invoice.currency || config.baseCurrency).trim())).size > 1 ? 'Mixed currencies' : formatMoney(supplierInvoices.reduce((total, invoice) => total + (Array.isArray(invoice.lines) ? invoice.lines.reduce((lineTotal: number, line: any) => lineTotal + Math.abs(Number(line.variance_minor ?? line.varianceMinor ?? 0)), 0) : 0), 0), String(supplierInvoices[0]?.currency || config.baseCurrency).trim())}</div>
              <div className="mt-1 text-[10px] text-orange-600">Absolute total across persisted invoice lines</div>
            </div>
          </div>
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="border-b border-gray-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                  <tr>
                    <th className="px-3 py-3">Invoice No.</th><th className="px-3 py-3">Invoice Date</th>
                    <th className="px-3 py-3">Supplier</th><th className="px-3 py-3">PO Reference</th>
                    <th className="px-3 py-3 text-right">Total</th><th className="px-3 py-3">Match</th>
                    <th className="px-3 py-3">Status</th><th className="px-3 py-3 text-center">Lines</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredSupplierInvoices.map((invoice) => {
                    const supplier = suppliers.find(item => item.id === invoice.supplier_id);
                    const po = purchaseOrders.find(item => item.id === invoice.purchase_order_id);
                    const status = String(invoice.status || 'DRAFT').toUpperCase();
                    const match = String(invoice.match_status || 'UNMATCHED').toUpperCase();
                    const currency = String(invoice.currency || supplier?.currency || config.baseCurrency).trim();
                    const lines = Array.isArray(invoice.lines) ? invoice.lines : [];
                    return (
                      <React.Fragment key={String(invoice.id)}>
                      <tr className="hover:bg-gray-50">
                        <td className="px-3 py-3 font-semibold text-gray-900">{invoice.supplier_invoice_number || invoice.invoiceNumber || '—'}</td>
                        <td className="px-3 py-3 text-gray-600">{invoice.invoice_date || '—'}</td>
                        <td className="px-3 py-3 text-gray-700">{supplier?.name || invoice.supplier_id || '—'}</td>
                        <td className="px-3 py-3 text-gray-600">{po?.poNumber || invoice.purchase_order_id || '—'}</td>
                        <td className="px-3 py-3 text-right font-semibold text-gray-900">{formatMoney(Number(invoice.total_minor || 0), currency)}</td>
                        <td className="px-3 py-3"><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">{match.replaceAll('_', ' ')}</span></td>
                        <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${status === 'POSTED' || status === 'APPROVED' ? 'bg-emerald-100 text-emerald-700' : status === 'VOID' || status === 'REJECTED' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>{status.replaceAll('_', ' ')}</span></td>
                        <td className="px-3 py-3 text-center">
                          <button type="button" onClick={() => setExpandedInvoiceId(current => current === String(invoice.id) ? null : String(invoice.id))}
                            aria-expanded={expandedInvoiceId === String(invoice.id)}
                            className="rounded px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-50">
                            {lines.length} · {expandedInvoiceId === String(invoice.id) ? 'Hide' : 'View'}
                          </button>
                        </td>
                      </tr>
                      {expandedInvoiceId === String(invoice.id) && (
                        <tr className="bg-slate-50">
                          <td colSpan={8} className="px-4 py-3">
                            <div className="mb-3 grid grid-cols-2 gap-3 rounded-md border border-gray-200 bg-white p-3 text-xs sm:grid-cols-4">
                              <div><span className="text-gray-500">Supplier</span><strong className="mt-1 block text-gray-800">{supplier?.name || invoice.supplier_id || '—'}</strong></div>
                              <div><span className="text-gray-500">Purchase Order</span><strong className="mt-1 block text-gray-800">{po?.poNumber || invoice.purchase_order_id || '—'}</strong></div>
                              <div><span className="text-gray-500">Due Date</span><strong className="mt-1 block text-gray-800">{invoice.due_date || '—'}</strong></div>
                              <div><span className="text-gray-500">Subtotal / Tax</span><strong className="mt-1 block text-gray-800">{formatMoney(Number(invoice.subtotal_minor || 0), currency)} / {formatMoney(Number(invoice.tax_minor || 0), currency)}</strong></div>
                            </div>
                            {invoice.notes && <p className="mb-3 rounded-md bg-white px-3 py-2 text-xs text-gray-600"><strong>Notes:</strong> {String(invoice.notes)}</p>}
                            {status === 'REJECTED' && <div className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"><strong>Rejection reason:</strong> {String(invoice.rejection_reason || 'No reason returned')}</div>}
                            <div className="mb-3 rounded-md border border-indigo-100 bg-white p-3">
                              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                <h4 className="text-[10px] font-bold uppercase tracking-wide text-gray-600">Review readiness</h4>
                                <span className="text-[10px] text-gray-500">Approval is permission-controlled · approval does not post or pay</span>
                              </div>
                              <div className="mb-3 flex flex-wrap gap-2">
                                {status === 'DRAFT' && canManagePurchasing && (
                                  <button type="button" onClick={() => void transitionSupplierInvoice(String(invoice.id), 'SUBMIT_FOR_REVIEW')} disabled={transitioningInvoiceId !== null}
                                    className="rounded-md bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                                    {transitioningInvoiceId === String(invoice.id) ? 'Submitting…' : 'Submit for Review'}
                                  </button>
                                )}
                                {status === 'UNDER_REVIEW' && canManageFinance && (
                                  <>
                                  <button type="button" onClick={() => void transitionSupplierInvoice(String(invoice.id), 'APPROVE')} disabled={transitioningInvoiceId !== null}
                                    className="rounded-md bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                                    {transitioningInvoiceId === String(invoice.id) ? 'Approving…' : 'Approve Invoice'}
                                  </button>
                                  <button type="button" onClick={() => void rejectSupplierInvoice(String(invoice.id))} disabled={transitioningInvoiceId !== null} className="rounded-md bg-rose-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50">{transitioningInvoiceId === String(invoice.id) ? 'Processing…' : 'Reject Invoice'}</button>
                                  </>
                                )}
                              </div>
                              <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                                {getSupplierInvoiceReviewChecks(invoice, lines).map(check => (
                                  <div key={check.label} className={`rounded-md border p-2 ${check.passed ? 'border-emerald-100 bg-emerald-50' : 'border-amber-100 bg-amber-50'}`}>
                                    <div className={`text-[11px] font-semibold ${check.passed ? 'text-emerald-800' : 'text-amber-800'}`}>{check.passed ? '✓' : '•'} {check.label}</div>
                                    <p className={`mt-1 text-[10px] ${check.passed ? 'text-emerald-700' : 'text-amber-700'}`}>{check.detail}</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                            <div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-gray-500">Invoice line matching details</div>
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[620px] text-left text-[11px]">
                                <thead className="text-gray-500"><tr><th className="p-2">SKU</th><th className="p-2">Quantity</th><th className="p-2 text-right">Unit Price</th><th className="p-2 text-right">Line Total</th><th className="p-2 text-right">Variance</th><th className="p-2">Match</th></tr></thead>
                                <tbody className="divide-y divide-gray-200">
                                  {lines.map((line: any, lineIndex: number) => (
                                    <tr key={String(line.id || lineIndex)}>
                                      <td className="p-2 font-mono">{line.sku || '—'}</td>
                                      <td className="p-2">{Number(line.invoiced_qty ?? line.invoicedQty ?? 0)}</td>
                                      <td className="p-2 text-right">{formatMoney(Number(line.unit_price_minor ?? line.unitPriceMinor ?? 0), currency)}</td>
                                      <td className="p-2 text-right">{formatMoney(Number(line.line_total_minor ?? line.lineTotalMinor ?? 0), currency)}</td>
                                      <td className={`p-2 text-right ${Number(line.variance_minor ?? line.varianceMinor ?? 0) === 0 ? 'text-gray-500' : 'font-semibold text-rose-700'}`}>{formatMoney(Number(line.variance_minor ?? line.varianceMinor ?? 0), currency)}</td>
                                      <td className="p-2">{String(line.match_status || line.matchStatus || 'UNMATCHED').replaceAll('_', ' ')}</td>
                                    </tr>
                                  ))}
                                  {lines.length === 0 && <tr><td colSpan={6} className="p-3 text-center text-gray-500">No invoice lines recorded.</td></tr>}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })}
                  {filteredSupplierInvoices.length === 0 && (
                    <tr><td colSpan={8} className="px-4 py-10 text-center text-gray-500">{supplierInvoices.length === 0 ? 'No Production supplier invoices have been recorded yet.' : 'No invoices match the current search or status filter.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <p className="text-[11px] text-gray-500">This register is read-only at this stage. Invoice creation, matching review and ledger posting are separate controlled workflows.</p>
        </div>
      )}

      {/* Tab: Purchase Orders */}
      {subTab === 'POS' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex-1">
              <h2 className="font-bold text-sm text-gray-900">Purchase Orders</h2>
              <p className="text-xs text-gray-500">Create a draft, approve it, then receive goods against the approved order.</p>
            </div>
            {canExportReports && <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { if (canExportReports) exportReportCsv('Purchase Orders Report', poReportColumns, poReportRows); }} className="px-3 py-2 rounded-md border border-gray-300 text-xs font-semibold text-gray-700">Export CSV</button>
              <button type="button" onClick={() => { if (canExportReports) exportReportPdf('Purchase Orders Report', poReportColumns, poReportRows); }} className="px-3 py-2 rounded-md bg-slate-800 text-white text-xs font-semibold">Export PDF</button>
            </div>}
            {canManagePurchasing && <button
              onClick={openPoForm}
              disabled={!suppliers.some(supplier => supplier.isActive) || !products.some(product => product.status === 'ACTIVE')}
              className="px-3 py-2 rounded-md bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-40"
            >
              + Create Purchase Order
            </button>}
          </div>

          {showPoForm && (
            <form onSubmit={handleCreatePurchaseOrder} className="bg-white border border-gray-200 rounded-lg p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-sm text-gray-900">New Purchase Order</h3>
                  <p className="text-xs text-gray-500">A new order is saved as DRAFT and must be approved before receiving.</p>
                </div>
                <button type="button" onClick={() => setShowPoForm(false)} disabled={savingPo} className="text-xs text-gray-500 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-50">Close</button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="text-xs font-medium text-gray-600">Supplier
                  <select required value={poSupplierId} onChange={e => { setPoSupplierId(e.target.value); refreshPoRequestId(); }} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm">
                    <option value="">Select supplier</option>
                    {suppliers.filter(supplier => supplier.isActive).map(supplier => (
                      <option key={supplier.id} value={supplier.id}>{supplier.name} ({supplier.currency})</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-600">Expected Delivery Date
                  <input type="date" value={poExpectedDate} onChange={e => { setPoExpectedDate(e.target.value); refreshPoRequestId(); }} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-gray-600">Tax Amount ({poCurrency})
                  <input type="number" min="0" step="0.01" value={poTaxAmount} onChange={e => { setPoTaxAmount(e.target.value); refreshPoRequestId(); }} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-gray-800">Order Lines</h4>
                  <button type="button" onClick={() => { setPoLines(lines => [...lines, { productId: '', quantity: '1', unitCost: '' }]); refreshPoRequestId(); }} className="text-xs font-semibold text-indigo-700">+ Add Item</button>
                </div>
                {poLines.map((line, index) => {
                  const selectedProduct = products.find(product => product.id === line.productId);
                  return (
                    <div key={index} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <label className="md:col-span-6 text-xs font-medium text-gray-600">Product
                        <select required value={line.productId} onChange={e => {
                          const product = products.find(item => item.id === e.target.value);
                          setPoLines(lines => lines.map((item, lineIndex) => lineIndex === index ? {
                            ...item,
                            productId: e.target.value,
                            unitCost: '',
                          } : item));
                          refreshPoRequestId();
                        }} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm">
                          <option value="">Select product</option>
                          {products.filter(product => product.status === 'ACTIVE').map(product => (
                            <option key={product.id} value={product.id}>{product.sku} — {product.name}</option>
                          ))}
                        </select>
                      </label>
                      <label className="md:col-span-2 text-xs font-medium text-gray-600">Quantity
                        <input required type="number" min="1" step="1" value={line.quantity} onChange={e => {
                          setPoLines(lines => lines.map((item, lineIndex) => lineIndex === index ? { ...item, quantity: e.target.value } : item));
                          refreshPoRequestId();
                        }} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                      </label>
                      <label className="md:col-span-3 text-xs font-medium text-gray-600">Unit Cost ({poCurrency})
                        <input required type="number" min="0" step="0.01" value={line.unitCost} onChange={e => {
                          setPoLines(lines => lines.map((item, lineIndex) => lineIndex === index ? { ...item, unitCost: e.target.value } : item));
                          refreshPoRequestId();
                        }} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                      </label>
                      <div className="md:col-span-1 flex items-center justify-between md:justify-end gap-2">
                        <span className="text-xs font-bold text-gray-800">{formatPoMoney((Number.parseInt(line.quantity, 10) || 0) * Math.round((Number.parseFloat(line.unitCost) || 0) * 100))}</span>
                        <button type="button" disabled={poLines.length <= 1} onClick={() => { setPoLines(lines => lines.filter((_, lineIndex) => lineIndex !== index)); refreshPoRequestId(); }} className="text-rose-600 disabled:opacity-30" aria-label="Remove purchase order line">×</button>
                      </div>
                      {selectedProduct && <div className="md:col-span-12 text-[11px] text-gray-500">SKU: {selectedProduct.sku}. Enter the supplier's quoted unit cost in {poCurrency}; the product catalogue cost is not assumed to use the supplier's currency.</div>}
                    </div>
                  );
                })}
              </div>

              <label className="block text-xs font-medium text-gray-600">Purchase Order Notes
                <textarea rows={2} maxLength={2000} value={poNotes} onChange={e => { setPoNotes(e.target.value); refreshPoRequestId(); }} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" placeholder="Delivery instructions, supplier reference, or terms..." />
              </label>

              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-t border-gray-100 pt-3">
                <div className="text-xs text-gray-600 space-y-1">
                  <div>Subtotal: <strong>{formatPoMoney(poSubtotalMinor)}</strong></div>
                  <div>Tax: <strong>{formatPoMoney(poTaxMinor)}</strong></div>
                  <div className="text-sm text-gray-900">Total: <strong>{formatPoMoney(poTotalMinor)}</strong></div>
                </div>
                <button type="submit" disabled={savingPo || !poSupplierId || poTaxAmount.trim() === '' || !Number.isFinite(Number(poTaxAmount)) || Number(poTaxAmount) < 0 || poLines.length === 0 || poLines.some(line => !line.productId || line.quantity.trim() === '' || !Number.isInteger(Number(line.quantity)) || Number(line.quantity) <= 0 || line.unitCost.trim() === '' || !Number.isFinite(Number(line.unitCost)) || Number(line.unitCost) < 0)} className="px-4 py-2 rounded-md bg-indigo-600 text-white text-xs font-semibold disabled:opacity-50">
                  {savingPo ? 'Creating...' : 'Save Draft Purchase Order'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-gray-200 bg-white p-3">
              <div className="relative w-full max-w-md">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                <input type="text" aria-label="Search purchase orders" value={poSearch} onChange={event => setPoSearch(event.target.value)} placeholder="Search PO number, supplier, status, SKU or date..." className="w-full rounded-md border border-gray-300 py-1.5 pl-8 pr-9 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                {poSearch && <button type="button" onClick={() => setPoSearch('')} aria-label="Clear purchase order search" title="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><XCircle className="h-3.5 w-3.5" /></button>}
              </div>
              <span className="shrink-0 text-xs text-gray-500">Showing {filteredPurchaseOrders.length} of {purchaseOrders.length}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3 w-12">#</th>
                    <th className="py-2.5 px-3">PO Number</th>
                    <th className="py-2.5 px-3">Supplier Name</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Date (UTC)</th>
                    <th className="py-2.5 px-3">Expected Date</th>
                    <th className="py-2.5 px-3">Items & Qty</th>
                    <th className="py-2.5 px-3">Total</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {filteredPurchaseOrders.map((po, index) => (
                    <tr key={po.id} className="hover:bg-gray-50 transition">
                      <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{index + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">{po.poNumber}</td>
                      <td className="py-2.5 px-3 font-semibold text-gray-900">{po.supplierName}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            po.status === 'RECEIVED' || po.status === 'CLOSED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : po.status === 'PARTIALLY_RECEIVED'
                              ? 'bg-amber-100 text-amber-800'
                              : po.status === 'CANCELLED'
                              ? 'bg-rose-100 text-rose-800'
                              : po.status === 'DRAFT'
                              ? 'bg-slate-100 text-slate-700'
                              : po.status === 'APPROVED' || po.status === 'SENT'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {(po.status || '').replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-gray-500 font-mono text-[11px]">
                        {po.createdAt ? po.createdAt.split('T')[0] : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-gray-500 font-mono text-[11px]">
                        {po.expectedDate ? po.expectedDate.split('T')[0] : '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        {(po.lines || []).map((l) => (
                          <div key={l.id} className="text-[11px]">
                            <span className="font-semibold text-gray-900">{l.sku}:</span>{' '}
                            <span>{l.receivedQty} / {l.orderedQty} rec'd</span>
                          </div>
                        ))}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-gray-900">
                        {new Intl.NumberFormat('en-GB', { style: 'currency', currency: po.currency || config.baseCurrency }).format((po.totalMinor || 0) / 100)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {canManagePurchasing && po.status === 'DRAFT' ? (
                          <button
                            onClick={() => void handleApprovePurchaseOrder(po.id)}
                            disabled={approvingPoId !== null}
                            className="px-3 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition shadow-2xs disabled:opacity-50"
                          >
                            {approvingPoId === po.id ? 'Approving...' : 'Approve'}
                          </button>
                        ) : canManagePurchasing && ['APPROVED', 'SENT', 'PARTIALLY_RECEIVED'].includes(po.status) ? (
                          <button
                            onClick={() => openReceiveModal(po)}
                            className="px-3 py-1 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition shadow-2xs"
                          >
                            Receive Goods
                          </button>
                        ) : <span className="text-[11px] text-gray-400">—</span>}
                      </td>
                    </tr>
                  ))}
                  {filteredPurchaseOrders.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-gray-400">
                        {purchaseOrders.length === 0 ? 'No purchase orders found.' : 'No purchase orders match your search.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Customer Returns */}
      {subTab === "RETURNS" && <div className="text-xs text-gray-500">Total customer returns: <strong className="text-gray-900">{returns.length}</strong></div>}

      {subTab === 'RETURNS' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="relative w-full sm:max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type="search"
                aria-label="Search customer returns"
                value={returnSearch}
                onChange={e => setReturnSearch(e.target.value)}
                placeholder="Search return, order, customer, reason or status..."
                className="w-full rounded-md border border-gray-300 py-2 pl-9 pr-9 text-xs focus:outline-indigo-500"
              />
              {returnSearch && (
                <button type="button" onClick={() => setReturnSearch('')} aria-label="Clear customer returns search" title="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
                  <XCircle className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-3">
              <p className="min-w-0 text-xs text-gray-500 break-words" aria-live="polite">Showing <strong className="text-gray-900">{filteredReturns.length}</strong> of {returns.length} returns</p>
              <div className="flex gap-2"><button onClick={() => exportReportCsv('Customer Returns Report', returnReportColumns, returnReportRows)} className="px-3 py-2 rounded-md border border-gray-300 text-xs font-semibold text-gray-700">Export CSV</button><button onClick={() => exportReportPdf('Customer Returns Report', returnReportColumns, returnReportRows)} className="px-3 py-2 rounded-md bg-slate-800 text-white text-xs font-semibold">Export PDF</button></div>
            </div>
          </div>
          <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3 w-12">#</th>
                    <th className="py-2.5 px-3">Return #</th>
                    <th className="py-2.5 px-3">Order Number</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Reason</th>
                    <th className="py-2.5 px-3">Inspection Status</th>
                    <th className="py-2.5 px-3">Disposition Outcome</th>
                    <th className="py-2.5 px-3">Refund Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {filteredReturns.map((ret, index) => {
                    const reasonDisplay = ret.reasonCode
                      ? ret.reasonCode.replace(/_/g, ' ')
                      : (ret.lines?.[0]?.notes || (ret.lines?.[0] as any)?.reason || 'Customer Return');

                    const refundAmount =
                      ret.refundAmountMinor ?? (ret as any).totalRefundMinor ?? 0;
                    const refundCurrency = orders.find(order => order.id === ret.orderId)?.currency || config.baseCurrency;

                    return (
                      <tr key={ret.id} className="hover:bg-gray-50 transition">
                        <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{index + 1}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">{ret.returnNumber}</td>
                        <td className="py-2.5 px-3 font-semibold text-gray-900">{ret.orderNumber}</td>
                        <td className="py-2.5 px-3">{ret.customerName}</td>
                        <td className="py-2.5 px-3 capitalize text-gray-800">{reasonDisplay}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              ret.status === 'CLOSED' || ret.status === 'INSPECTED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : ret.status === 'RECEIVED'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {ret.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-gray-900">
                          {(ret.lines || []).map((l) => l.disposition || 'Pending Inspection').join(', ') || 'Pending'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`font-semibold ${ret.refundStatus === 'ISSUED' ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {ret.refundStatus || 'Pending'} {refundAmount > 0 ? `(${formatMoney(refundAmount, refundCurrency)})` : ''}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {canManageReturns && ['OPEN', 'RECEIVED'].includes(ret.status) ? (
                            <button
                              onClick={() => openReturnModal(ret)}
                              className="px-3 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-md transition"
                            >
                              Inspect & Dispose
                            </button>
                          ) : <span className="text-xs text-gray-400">Processed</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredReturns.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-gray-400">
                        {returns.length === 0 ? 'No customer returns recorded.' : 'No customer returns match your search.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Suppliers */}
      {subTab === 'SUPPLIERS' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
            <div className="min-w-0 flex-1">
              <h2 className="font-bold text-sm text-gray-900 break-words">Suppliers Directory</h2>
              <p className="text-xs text-gray-500">Manage suppliers used to create purchase orders.</p>
            </div>
            <div className="flex w-full sm:w-auto flex-wrap gap-2">
              {canExportReports && <><button type="button" onClick={() => { if (canExportReports) exportReportCsv('Suppliers Directory', supplierReportColumns, supplierReportRows); }} className="flex-1 sm:flex-none px-3 py-2 rounded-md border border-gray-300 text-xs font-semibold text-gray-700">Export CSV</button><button type="button" onClick={() => { if (canExportReports) exportReportPdf('Suppliers Directory', supplierReportColumns, supplierReportRows); }} className="flex-1 sm:flex-none px-3 py-2 rounded-md bg-slate-800 text-white text-xs font-semibold">Export PDF</button></>}
              {canManagePurchasing && <button type="button" onClick={() => setShowSupplierForm(value => !value)} className="flex-1 sm:flex-none px-3 py-2 rounded-md bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700">
              {showSupplierForm ? 'Close Form' : '+ Add Supplier'}
            </button>}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-gray-200 bg-white p-3">
            <div className="relative w-full sm:max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type="search"
                aria-label="Search suppliers"
                value={supplierSearch}
                onChange={e => setSupplierSearch(e.target.value)}
                placeholder="Search by supplier, code, contact, email, phone or status..."
                className="w-full rounded-md border border-gray-300 py-2 pl-9 pr-9 text-xs focus:outline-indigo-500"
              />
              {supplierSearch && (
                <button
                  type="button"
                  onClick={() => setSupplierSearch('')}
                  aria-label="Clear supplier search"
                  title="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <XCircle className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="text-xs text-gray-500" aria-live="polite">
              Showing <strong className="text-gray-900">{filteredSuppliers.length}</strong> of {suppliers.length} suppliers
            </p>
          </div>

          {showSupplierForm && canManagePurchasing && (
            <form onSubmit={handleCreateSupplier} className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
              <h3 className="font-bold text-sm text-gray-900">Create Supplier</h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <label className="text-xs font-medium text-gray-600">Supplier Name
                  <input required maxLength={160} value={supplierForm.name} onChange={e => setSupplierForm({ ...supplierForm, name: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-gray-600">Supplier Code
                  <input required maxLength={40} value={supplierForm.code} onChange={e => setSupplierForm({ ...supplierForm, code: e.target.value.toUpperCase() })} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" placeholder="SUP-001" />
                </label>
                <label className="text-xs font-medium text-gray-600">Contact Person
                  <input maxLength={120} value={supplierForm.contactName} onChange={e => setSupplierForm({ ...supplierForm, contactName: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-gray-600">Email
                  <input type="email" maxLength={254} value={supplierForm.email} onChange={e => setSupplierForm({ ...supplierForm, email: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-gray-600">Phone
                  <input maxLength={40} value={supplierForm.phone} onChange={e => setSupplierForm({ ...supplierForm, phone: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-gray-600">Payment Terms (days)
                  <input type="number" min="0" max="365" step="1" value={supplierForm.paymentTermsDays} onChange={e => setSupplierForm({ ...supplierForm, paymentTermsDays: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-gray-600">Currency
                  <select value={supplierForm.currency} onChange={e => setSupplierForm({ ...supplierForm, currency: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm">
                    {['GBP', 'USD', 'EUR', 'PKR', 'AED', 'SAR'].map(currency => <option key={currency} value={currency}>{currency}</option>)}
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-600">Lead Time (days)
                  <input type="number" min="0" max="365" step="1" value={supplierForm.leadTimeDays} onChange={e => setSupplierForm({ ...supplierForm, leadTimeDays: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-md p-2 text-sm" />
                </label>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={savingSupplier} className="px-4 py-2 rounded-md bg-indigo-600 text-white text-xs font-semibold disabled:opacity-50">{savingSupplier ? 'Saving...' : 'Save Supplier'}</button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSuppliers.map((s, index) => (
            <div key={s.id} className="bg-white border border-gray-200 rounded-lg p-4 shadow-2xs space-y-2 text-xs">
              <div className="flex flex-col min-[420px]:flex-row min-[420px]:justify-between items-start gap-2 min-w-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2 min-w-0"><span className="shrink-0 text-[10px] font-mono text-gray-400">#{index + 1}</span><h3 className="min-w-0 break-words font-bold text-gray-900 text-sm">{s.name}</h3></div>
                  <div className="text-gray-500 font-mono text-[11px]">Vendor Code: {s.code}</div>
                </div>
                <span className={`px-2 py-0.5 rounded font-semibold text-[10px] ${s.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                  {s.isActive ? "Active Supplier" : "Inactive Supplier"}
                </span>
              </div>
              <div className="space-y-1 text-gray-700 pt-2 border-t border-gray-100 break-words [overflow-wrap:anywhere]">
                <div>
                  <span className="font-medium text-gray-500">Contact Person:</span> {s.contactName || '—'}
                </div>
                <div>
                  <span className="font-medium text-gray-500">Email:</span> {s.email || '—'}
                </div>
                <div>
                  <span className="font-medium text-gray-500">Phone:</span> {s.phone || '—'}
                </div>
                <div>
                  <span className="font-medium text-gray-500">Payment Terms:</span> Net {s.paymentTermsDays} Days
                </div>
                <div>
                  <span className="font-medium text-gray-500">Default Currency:</span> {s.currency}
                </div>
                <div>
                  <span className="font-medium text-gray-500">Lead Time:</span> {s.leadTimeDays} Days
                </div>
                <div>
                  <span className="font-medium text-gray-500">Purchase Orders:</span> {purchaseOrders.filter(po => po.supplierId === s.id).length}
                </div>
              </div>
            </div>
          ))}
          {filteredSuppliers.length === 0 && (
            <div className="col-span-2 py-8 text-center text-gray-400 bg-white rounded-lg border border-gray-200">
              {suppliers.length === 0 ? 'No suppliers configured.' : 'No suppliers match your search.'}
            </div>
          )}
          </div>
        </div>
      )}

      {/* Tab: Customers Directory */}
      {subTab === 'CUSTOMERS' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4 bg-white p-3 border border-gray-200 rounded-lg shadow-2xs">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search marketplace buyers"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search buyers by name, email or address..."
                className="w-full pl-9 pr-9 py-1.5 text-xs border border-gray-300 rounded-md focus:outline-indigo-500"
              />
              {customerSearch && (
                <button
                  type="button"
                  onClick={() => setCustomerSearch('')}
                  aria-label="Clear buyer search"
                  title="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <XCircle className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="text-xs text-gray-500">
              Showing <strong className="text-gray-900">{customerList.length}</strong> buyer records derived from imported marketplace orders. These are not Seller, Wholesale or FBA account profiles.
            </div>
            <div className="flex gap-2"><button onClick={() => exportReportCsv('Marketplace Buyers Directory', customerReportColumns, customerReportRows)} className="px-3 py-2 rounded-md border border-gray-300 text-xs font-semibold text-gray-700">Export CSV</button><button onClick={() => exportReportPdf('Marketplace Buyers Directory', customerReportColumns, customerReportRows)} className="px-3 py-2 rounded-md bg-slate-800 text-white text-xs font-semibold">Export PDF</button></div>
          </div>

          <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3 w-12">#</th>
                    <th className="py-2.5 px-3">Buyer Name</th>
                    <th className="py-2.5 px-3">Email Address</th>
                    <th className="py-2.5 px-3">Primary Shipping Address</th>
                    <th className="py-2.5 px-3 text-center">Orders Placed</th>
                    <th className="py-2.5 px-3 text-right">Lifetime Spend</th>
                    <th className="py-2.5 px-3">Recent Activity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {customerList.map((c, idx) => (
                    <tr key={idx} className="hover:bg-gray-50 transition">
                      <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-semibold text-gray-900 flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-[10px]">
                          {c.name.charAt(0)}
                        </div>
                        <span>{c.name}</span>
                      </td>
                      <td className="py-2.5 px-3 text-gray-600 font-mono text-[11px]">{c.email || '—'}</td>
                      <td className="py-2.5 px-3 text-gray-600 max-w-xs truncate">{c.address}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold">
                          {c.orderCount}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-gray-900">
                        {Object.entries(c.spendByCurrency).map(([currency, minor]) => formatMoney(minor, currency)).join(' + ')}
                      </td>
                      <td className="py-2.5 px-3 text-gray-500 font-mono text-[11px]">
                        {c.recentOrderDate.split('T')[0]} ({c.recentStatus})
                      </td>
                    </tr>
                  ))}
                  {customerList.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-gray-400">
                        No marketplace buyer records match the search criteria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Receive Goods Modal (FR-PO-02, AT-06) */}
      {selectedPo && canManagePurchasing && (
        <div className="fixed inset-0 z-60 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full max-h-[calc(100dvh-2rem)] overflow-y-auto border border-gray-200 p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3 border-b border-gray-200 pb-3">
              <div className="flex items-center space-x-2">
                <PackageCheck className="w-5 h-5 text-indigo-600" />
                <h3 className="text-sm font-bold text-gray-900">Goods Receiving: {selectedPo.poNumber}</h3>
              </div>
              <button onClick={() => setSelectedPo(null)}>
                <XCircle className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            <p className="text-gray-600">
              Enter physical received quantities. Shortages and damages will automatically generate discrepancy notes, post to the <strong>Stock Ledger</strong>, and update GRNI liability.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Production Warehouse Location</label>
                <select value={receiptLocationId} onChange={e => setReceiptLocationId(e.target.value)} disabled={productionLocations.length === 0} className="w-full border border-gray-300 rounded p-2 bg-white">
                  {productionLocations.length === 0 && <option value="">No active Production location available</option>}
                  {productionLocations.map(location => <option key={location.id} value={location.id}>{location.warehouseName} · {location.locationCode}</option>)}
                </select>
                {productionLocations.length === 0 && <p className="mt-1 text-rose-600">Create an active Production warehouse location before posting this receipt.</p>}
              </div>
              {(selectedPo.lines || []).map((line) => {
                const input = receiveInputs[line.productId] || { received: 0, damaged: 0 };
                return (
                  <div key={line.id} className="p-3 bg-gray-50 border border-gray-200 rounded-lg space-y-2">
                    <div className="flex justify-between font-bold text-gray-900">
                      <span>{line.sku}</span>
                      <span>Total Ordered: {line.orderedQty} (Already rec'd: {line.receivedQty})</span>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-gray-600 font-medium mb-1">Received (Sellable)</label>
                        <input
                          type="number"
                          min="0"
                          max={Math.max(0, line.orderedQty - line.receivedQty)}
                          step="1"
                          value={input.received}
                          onChange={(e) => {
                            setReceiveInputs({
                              ...receiveInputs,
                              [line.productId]: { ...input, received: parseInt(e.target.value, 10) || 0 },
                            });
                            setReceiptRequestId(window.crypto.randomUUID());
                          }}
                          className="w-full border border-gray-300 rounded p-1.5 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-600 font-medium mb-1">Damaged on Arrival</label>
                        <input
                          type="number"
                          min="0"
                          max={Math.max(0, line.orderedQty - line.receivedQty - input.received)}
                          step="1"
                          value={input.damaged}
                          onChange={(e) => {
                            setReceiveInputs({
                              ...receiveInputs,
                              [line.productId]: { ...input, damaged: parseInt(e.target.value, 10) || 0 },
                            });
                            setReceiptRequestId(window.crypto.randomUUID());
                          }}
                          className="w-full border border-gray-300 rounded p-1.5 font-bold text-rose-700"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Receiving / Discrepancy Note</label>
                <textarea
                  value={discrepancyNote}
                  onChange={(e) => {
                    setDiscrepancyNote(e.target.value);
                    setReceiptRequestId(window.crypto.randomUUID());
                  }}
                  placeholder="e.g. Inbound pallet 1 of 2. Remainder backordered by supplier."
                  className="w-full border border-gray-300 rounded p-2"
                  rows={2}
                />
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-gray-200">
              <button
                onClick={() => setSelectedPo(null)}
                disabled={savingReceipt}
                className="px-3 py-1.5 bg-gray-100 text-gray-700 font-medium rounded text-xs disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReceipt}
                disabled={!canManagePurchasing || savingReceipt || !receiptLocationId || (selectedPo.lines || []).some(line => {
                  const input = receiveInputs[line.productId] || { received: 0, damaged: 0 };
                  const remaining = Math.max(0, line.orderedQty - line.receivedQty);
                  return input.received < 0 || input.damaged < 0 || input.received + input.damaged > remaining;
                })}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded text-xs shadow-2xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingReceipt ? 'Posting Receipt...' : 'Post Goods Receipt to Ledger'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Return Disposition Modal (FR-RET-02, AT-10) */}
      {selectedReturn && (
        <div className="fixed inset-0 z-60 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto border border-gray-200 p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3 border-b border-gray-200 pb-3">
              <div className="flex items-center space-x-2">
                <RotateCcw className="w-5 h-5 text-indigo-600" />
                <h3 className="text-sm font-bold text-gray-900">
                  Inspect & Dispose Return {selectedReturn.returnNumber}
                </h3>
              </div>
              <button onClick={() => setSelectedReturn(null)} disabled={savingReturn}>
                <XCircle className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            <p className="text-gray-600">
              Assign inspection outcome for each unit: <strong>Restock</strong> (returns to available sellable inventory), <strong>Damaged</strong> (moves to damaged quarantine), or <strong>Dispose</strong>.
            </p>

            <div className="space-y-3">
              {(selectedReturn.lines || []).map((line) => (
                <div key={line.id} className="p-3 bg-gray-50 border border-gray-200 rounded-lg space-y-2">
                  <div className="flex justify-between font-bold text-gray-900">
                    <span>{line.sku}</span>
                    <span>Quantity: {line.quantity}</span>
                  </div>

                  <div>
                    <label className="block text-gray-600 font-medium mb-1">Target Disposition Outcome</label>
                    <select
                      value={returnDispositions[line.id] || 'RESTOCK'}
                      onChange={(e) => {
                        setReturnDispositions({
                          ...returnDispositions,
                          [line.id]: e.target.value,
                        });
                        setReturnRequestId(window.crypto.randomUUID());
                      }}
                      className="w-full border border-gray-300 rounded p-1.5 bg-white font-medium"
                    >
                      <option value="RESTOCK">Restock (Re-enter sellable On-Hand)</option>
                      <option value="DAMAGED">Damaged (Move to damaged quarantine location)</option>
                      <option value="QUARANTINE">Quarantine (Hold pending specialist test)</option>
                      <option value="DISPOSE">Dispose / Scrap (Do not add back to stock)</option>
                    </select>
                  </div>
                </div>
              ))}

              <label className="flex items-center space-x-2 text-gray-700 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={issueRefund}
                  onChange={(e) => {
                    setIssueRefund(e.target.checked);
                    setReturnRequestId(window.crypto.randomUUID());
                  }}
                  className="rounded text-indigo-600"
                />
                <span>
                  Issue & Record Refund in Financial Ledger ({formatMoney((selectedReturn.refundAmountMinor ?? (selectedReturn as any).totalRefundMinor ?? 0), orders.find(order => order.id === selectedReturn.orderId)?.currency || config.baseCurrency)})
                </span>
              </label>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-gray-200">
              <button
                onClick={() => setSelectedReturn(null)}
                disabled={savingReturn}
                className="px-3 py-1.5 bg-gray-100 text-gray-700 font-medium rounded text-xs disabled:opacity-50"
              >
                Cancel
              </button>
              {canManageReturns && <button
                type="button"
                onClick={handleConfirmDisposition}
                disabled={savingReturn}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded text-xs shadow-2xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingReturn ? 'Posting Return...' : 'Finalize Inspection & Post Ledger'}
              </button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
