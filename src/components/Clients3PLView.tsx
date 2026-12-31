import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  Archive,
  Receipt,
  CheckCircle,
  Clock,
  ArrowRight,
  ShieldCheck,
  Calculator,
  Building,
  Package,
  Truck,
  ExternalLink,
  Layers,
  MapPin,
  Search,
} from 'lucide-react';
import { api } from '../services/api';
import { Client3PL, RateCard, User, SystemConfig, Order } from '../types';

interface Clients3PLViewProps {
  currentUser: User;
  config: SystemConfig;
  selectedStoreId: string;
  defaultSubTab?: 'CLIENTS' | 'FULFILMENT' | 'SHIPPING' | 'STORAGE';
}

const formatMoney = (minor: number, currency: string) => new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format((Number(minor) || 0) / 100);

export const Clients3PLView: React.FC<Clients3PLViewProps> = ({
  currentUser,
  config,
  selectedStoreId,
  defaultSubTab = 'CLIENTS',
}) => {
  const [subTab, setSubTab] = useState<'CLIENTS' | 'FULFILMENT' | 'SHIPPING' | 'STORAGE'>(defaultSubTab);
  const [clients, setClients] = useState<Client3PL[]>([]);
  const [rateCards, setRateCards] = useState<RateCard[]>([]);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [shipmentRecords, setShipmentRecords] = useState<any[]>([]);
  const [shipmentLoadError, setShipmentLoadError] = useState('');
  const [billingPreview, setBillingPreview] = useState<any>(null);
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState('');
  const loadRequestSequence = useRef(0);
  const billingPreviewRequestSequence = useRef(0);

  useEffect(() => {
    if (defaultSubTab) {
      setSubTab(defaultSubTab);
    }
  }, [defaultSubTab]);

  useEffect(() => {
    void load3PLData();
    return () => {
      loadRequestSequence.current += 1;
      billingPreviewRequestSequence.current += 1;
    };
  }, [currentUser.id, selectedStoreId]);

  const load3PLData = async () => {
    const requestId = ++loadRequestSequence.current;
    setLoading(true);
    setClients([]);
    setRateCards([]);
    setSnapshots([]);
    setOrders([]);
    setShipmentRecords([]);
    setShipmentLoadError('');
    setBillingPreview(null);
    setSelectedClientId('');
    try {
      const [clientRes, snapRes, ordRes] = await Promise.all([
        api.get3PLClients(selectedStoreId),
        api.getStorageSnapshots(selectedStoreId),
        api.getOrders({ accountId: selectedStoreId }),
      ]);
      if (requestId !== loadRequestSequence.current) return;
      setClients(clientRes.clients);
      setRateCards(clientRes.rateCards);
      setSnapshots(snapRes.snapshots);
      setOrders(ordRes.orders);
      try {
        const shipmentRes = await api.getSellerShippingShipments();
        if (requestId !== loadRequestSequence.current) return;
        setShipmentRecords(Array.isArray(shipmentRes.shipments) ? shipmentRes.shipments : []);
        setShipmentLoadError('');
      } catch (shipmentErr) {
        if (requestId !== loadRequestSequence.current) return;
        setShipmentRecords([]);
        setShipmentLoadError(shipmentErr instanceof Error ? shipmentErr.message : 'Shipment records could not be loaded.');
      }
      if (requestId !== loadRequestSequence.current) return;
      if (clientRes.clients.length > 0) {
        void runBillingPreview(clientRes.clients[0].id);
      }
    } catch (err) {
      if (requestId !== loadRequestSequence.current) return;
      console.error('Failed to load 3PL data:', err);
    } finally {
      if (requestId === loadRequestSequence.current) {
        setLoading(false);
      }
    }
  };

  const runBillingPreview = async (clientId: string) => {
    const requestId = ++billingPreviewRequestSequence.current;
    setSelectedClientId(clientId);
    setBillingPreview(null);
    try {
      const res = await api.getBillingPreview(clientId, selectedStoreId);
      if (requestId === billingPreviewRequestSequence.current) {
        setBillingPreview(res);
      }
    } catch (err) {
      if (requestId !== billingPreviewRequestSequence.current) return;
      console.error('Billing preview failed:', err);
    }
  };

  const handleQuickPick = async (orderId: string) => {
    try {
      await api.transitionOrder(orderId, 'Picked');
      setActionMsg(`Order ${orderId} successfully marked as Picked.`);
      load3PLData();
      setTimeout(() => setActionMsg(''), 4000);
    } catch (err: any) {
      alert(err.message || 'Pick action failed');
    }
  };

  const handleQuickPack = async (orderId: string) => {
    try {
      await api.transitionOrder(orderId, 'Packed');
      setActionMsg(`Order ${orderId} successfully boxed and marked as Packed.`);
      load3PLData();
      setTimeout(() => setActionMsg(''), 4000);
    } catch (err: any) {
      alert(err.message || 'Pack action failed');
    }
  };

  const pickPackOrders = orders.filter((o) => ['Allocated', 'Picked', 'Packed'].includes(o.status));
  // Order status is not proof of carrier dispatch. Only persisted order_shipments rows count as dispatched parcels.
  const shippingOrders = orders.filter((o) => ['Shipped', 'Delivered'].includes(o.status));
  const ordersById = new Map(orders.map((order) => [order.id, order]));
  const visibleShipmentRecords = shipmentRecords.filter((shipment) => {
    const accountId = shipment.order?.marketplace_account_id || shipment.order?.marketplaceAccountId;
    return selectedStoreId === 'ALL' || accountId === selectedStoreId;
  });
  const ordersWithShipmentRecords = new Set(visibleShipmentRecords.map((shipment) => shipment.order_id || shipment.orderId));
  const shippedOrdersWithoutRecords = shipmentLoadError ? [] : shippingOrders.filter((order) => !ordersWithShipmentRecords.has(order.id));

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h1 className="min-w-0 break-words text-xl font-bold text-gray-900 tracking-tight">
              3PL Logistics & Fulfilment Operations
            </h1>
</div>
          <p className="text-xs text-gray-500">
            Multi-client inventory isolation (AT-07), Pick & Pack waves, carrier parcel manifests, and periodic storage billing.
          </p>
          <p className="mt-2 max-w-3xl rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] leading-relaxed text-sky-900">
            <strong>Account scope:</strong> Records in this module are contracted 3PL logistics clients used for fulfilment and storage operations. They are not a complete customer master and must not be treated as Seller (eBay), Direct Wholesale Customer, or FBA Client profiles unless the relevant account relationship is separately established in the system.
          </p>
        </div>

        {/* Sub-Tabs Selector */}
        <div className="flex max-w-full flex-nowrap items-center overflow-x-auto overscroll-x-contain bg-gray-100 p-1 rounded-lg text-xs font-semibold">
          <button
            onClick={() => setSubTab('CLIENTS')}
            className={`shrink-0 px-3 py-1.5 rounded-md transition ${
              subTab === 'CLIENTS' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            3PL Clients ({clients.length})
          </button>
          <button
            onClick={() => setSubTab('FULFILMENT')}
            className={`shrink-0 px-3 py-1.5 rounded-md transition ${
              subTab === 'FULFILMENT' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Pick & Pack Queue ({pickPackOrders.length})
          </button>
          <button
            onClick={() => setSubTab('SHIPPING')}
            className={`shrink-0 px-3 py-1.5 rounded-md transition ${
              subTab === 'SHIPPING' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Shipping & Parcels ({shippingOrders.length})
          </button>
          <button
            onClick={() => setSubTab('STORAGE')}
            className={`shrink-0 px-3 py-1.5 rounded-md transition ${
              subTab === 'STORAGE' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Storage Billing
          </button>
        </div>
      </div>

      {actionMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800 flex flex-wrap items-start gap-2 min-w-0">
          <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}

      {/* 3PL Security & Isolation Banner */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs flex flex-wrap items-start gap-2 text-slate-700 min-w-0">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>
          <strong>Client Isolation Guarantee (FR-AUTH-07):</strong> In client user mode, queries and reports are strictly partitioned by client ID on the backend. No operator margins or other client inventories are exposed.
        </span>
      </div>

      {/* SUB-TAB 1: 3PL CLIENTS */}
      {subTab === 'CLIENTS' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left Column: 3PL Clients */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
              <div className="p-3 border-b border-gray-200 bg-slate-50 font-semibold text-xs text-gray-800 flex items-center justify-between">
                <span>Contracted 3PL Client Accounts ({clients.length})</span>
                <span className="text-gray-500 font-normal">SRS S13 Compliance</span>
              </div>
              <div className="divide-y divide-gray-100">
                {clients.map((c, index) => (
                  <div key={c.id} className="p-4 hover:bg-gray-50 transition text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center font-bold text-slate-600 text-xs">{index + 1}</div>
                        <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center font-bold text-indigo-700 text-xs">
                          {c.code}
                        </div>
                        <div>
                          <div className="font-bold text-gray-900 text-sm">{c.companyName}</div>
                          <div className="text-gray-500 font-mono text-[11px]">ID: {c.id} | Code: {c.code}</div>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                        {c.accountStatus}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-gray-600 text-[11px] pt-1">
                      <div>
                        <span className="font-medium text-gray-500">Billing Cycle:</span> {c.billingPeriod}
                      </div>
                      <div>
                        <span className="font-medium text-gray-500">Contact:</span> {c.contactEmail}
                      </div>
                      <div>
                        <span className="font-medium text-gray-500">Phone:</span> {c.contactPhone}
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                      <button
                        onClick={() => {
                          runBillingPreview(c.id);
                          setSubTab('STORAGE');
                        }}
                        className={`px-3 py-1 rounded text-xs font-semibold transition ${
                          selectedClientId === c.id
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                        }`}
                      >
                        Calculate Billing Preview →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Rate Card Rules */}
            <div className="bg-white border border-gray-200 rounded-lg p-4 shadow-2xs space-y-3">
              <h3 className="font-bold text-gray-900 text-xs uppercase tracking-wide">
                Contracted Rate Card Parameters
              </h3>
              {rateCards.map((rc, index) => (
                <div key={rc.id} className="relative grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-t border-gray-100 pt-2"><span className="absolute -top-2 left-0 bg-white px-1 text-[10px] text-gray-400">#{index + 1}</span>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-200">
                    <div className="text-gray-500 font-medium">Pick Fee</div>
                    <div className="font-bold text-gray-900 mt-1">{formatMoney(rc.pickFeeMinor, rc.currency || config.baseCurrency)} / pick</div>
                  </div>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-200">
                    <div className="text-gray-500 font-medium">Pack Fee</div>
                    <div className="font-bold text-gray-900 mt-1">{formatMoney(rc.packFeeMinor, rc.currency || config.baseCurrency)} / pack</div>
                  </div>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-200">
                    <div className="text-gray-500 font-medium">Pallet Storage</div>
                    <div className="font-bold text-gray-900 mt-1">{formatMoney(rc.storagePalletPerMonthMinor, rc.currency || config.baseCurrency)} / mo</div>
                  </div>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-200">
                    <div className="text-gray-500 font-medium">Shelf Storage</div>
                    <div className="font-bold text-gray-900 mt-1">{formatMoney(rc.storageShelfPerMonthMinor, rc.currency || config.baseCurrency)} / mo</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Column: Rate Card Rules & Policies */}
          <div className="space-y-4">
            <div className="bg-white border border-gray-200 rounded-lg p-4 shadow-2xs space-y-3 text-xs">
              <h3 className="font-bold text-gray-900 uppercase tracking-wide flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-indigo-600" />
                <span>3PL Commercial SLA Summary</span>
              </h3>
              <div className="space-y-2 text-gray-600 text-[11px]">
                <div className="p-2 bg-slate-50 rounded">
                  <strong>Same-Day Dispatch SLA:</strong> Orders imported prior to 14:00 GMT are guaranteed picked, packed, and tendered to carrier manifest same day.
                </div>
                <div className="p-2 bg-slate-50 rounded">
                  <strong>Periodic Billing:</strong> Weekly storage fee accruals are invoiced on the 1st calendar day of each calendar month.
                </div>
                <div className="p-2 bg-slate-50 rounded">
                  <strong>Client Portal Access:</strong> Client users have dedicated filtered visibility over their catalog, stock levels, and order pipelines.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: FULFILMENT (PICK & PACK) */}
      {subTab === 'FULFILMENT' && (
        <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
          <div className="p-3 border-b border-gray-200 bg-slate-50 font-semibold text-xs text-gray-800 flex items-center justify-between">
            <div>
              <span className="font-bold">Active Pick & Pack Workstation Queue</span>
              <span className="ml-2 text-gray-500 font-normal">
                Orders allocated from inventory awaiting physical handling (SRS FR-ORD-04)
              </span>
            </div>
            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
              {pickPackOrders.length} Orders in Queue
            </span>
          </div>

          <div className="divide-y divide-gray-100">
            {pickPackOrders.length === 0 ? (
              <div className="p-8 text-center text-gray-400 text-xs">
                No orders currently in the active Pick & Pack queue.
              </div>
            ) : (
              pickPackOrders.map((ord, index) => (
                <div key={ord.id} className="p-4 hover:bg-gray-50 transition text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"><span className="text-[10px] font-mono text-gray-400">#{index + 1}</span>
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-indigo-700 text-sm">{ord.orderNumber}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        ord.status === 'Allocated' ? 'bg-indigo-100 text-indigo-800' :
                        ord.status === 'Picked' ? 'bg-amber-100 text-amber-800' :
                        'bg-purple-100 text-purple-800'
                      }`}>
                        {ord.status}
                      </span>
                      <span className="text-gray-400 font-mono text-[11px]">[{ord.salesSource}]</span>
                    </div>

                    <div className="text-gray-600">
                      <strong>Customer:</strong> {ord.customerName} ({ord.shippingAddress?.city || 'UK'})
                    </div>

                    <div className="text-gray-500 text-[11px] pt-0.5 flex flex-wrap gap-2">
                      {ord.lines.map((l) => (
                        <span key={l.id} className="bg-gray-100 px-2 py-0.5 rounded text-gray-700 font-mono">
                          {l.quantity}x {l.sku} ({l.productName})
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0">
                    {currentUser.role !== 'CLIENT_USER' && ord.status === 'Allocated' && (
                      <button
                        onClick={() => handleQuickPick(ord.id)}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-md shadow-2xs transition"
                      >
                        Confirm Pick →
                      </button>
                    )}
                    {currentUser.role !== 'CLIENT_USER' && ord.status === 'Picked' && (
                      <button
                        onClick={() => handleQuickPack(ord.id)}
                        className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-md shadow-2xs transition"
                      >
                        Box & Pack →
                      </button>
                    )}
                    {ord.status === 'Packed' && (
                      <span className="text-purple-700 font-semibold px-2 py-1 bg-purple-50 rounded border border-purple-200 text-[11px]">
                        Ready for Carrier Dispatch
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: SHIPPING & PARCELS */}
      {subTab === 'SHIPPING' && (
        <div className="bg-white border border-gray-200 rounded-lg shadow-2xs overflow-hidden">
          <div className="p-3 border-b border-gray-200 bg-slate-50 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-800">
              <div>
                <span className="font-bold">Carrier Parcel Dispatches & Live Tracking</span>
                <span className="ml-2 text-gray-500 font-normal">Only recorded shipment records appear as dispatched parcels (latest 250 records loaded).</span>
              </div>
              <span className="px-2 py-1 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                {shipmentLoadError ? 'Count unavailable' : `${visibleShipmentRecords.length} Recorded Shipment Parcels`}
              </span>
            </div>
            <div className="flex flex-wrap gap-4 text-[11px] text-gray-600">
              <span>Orders marked Shipped / Delivered: <strong className="text-gray-900">{shippingOrders.length}</strong></span>
              <span>Without a shipment record: <strong className="text-amber-700">{shippedOrdersWithoutRecords.length}</strong></span>
            </div>
          </div>
          {shipmentLoadError && (
            <div role="alert" className="m-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
              Shipment records could not be verified. The dispatched parcel count is not available: {shipmentLoadError}
            </div>
          )}

          <div className="max-w-full overflow-x-auto overscroll-x-contain touch-pan-x">
            <table className="w-full min-w-[800px] text-left text-xs">
              <thead className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 w-12">#</th>
                  <th className="py-2.5 px-3">Order Number</th>
                  <th className="py-2.5 px-3">Customer & Destination</th>
                  <th className="py-2.5 px-3">Carrier Service</th>
                  <th className="py-2.5 px-3">Tracking Reference</th>
                  <th className="py-2.5 px-3">Postage Cost</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-700">
                {visibleShipmentRecords.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-gray-400">
                      {shipmentLoadError ? 'Shipment records could not be verified.' : 'No recorded shipment records found.'}
                    </td>
                  </tr>
                ) : (
                  visibleShipmentRecords.map((shipment, index) => {
                    const orderId = shipment.order_id || shipment.orderId;
                    const ord = ordersById.get(orderId);
                    const orderNumber = ord?.orderNumber || shipment.order?.order_number || 'Order details unavailable';
                    const customerName = ord?.customerName || shipment.order?.customer_name || 'Customer details unavailable';
                    const city = ord?.shippingAddress?.city;
                    const postalCode = ord?.shippingAddress?.postalCode;
                    const tracking = shipment.tracking_number || shipment.trackingNumber;
                    const carrier = shipment.carrier;
                    const postageCost = ord?.shippingCostMinor;
                    return (
                      <tr key={shipment.id} className="hover:bg-gray-50 transition">
                        <td className="py-2.5 px-3 text-gray-400 font-mono tabular-nums">{index + 1}</td>
                        <td className="py-2.5 px-3 font-semibold text-gray-900">{orderNumber}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium">{customerName}</div>
                          <div className="text-[11px] text-gray-500">{[city, postalCode].filter(Boolean).join(', ') || 'Destination unavailable'}</div>
                        </td>
                        <td className="py-2.5 px-3 font-medium text-gray-800">{carrier || 'Not assigned'}</td>
                        <td className="py-2.5 px-3 font-mono text-indigo-700 font-medium">{tracking || 'Tracking Not Available'}</td>
                        <td className="py-2.5 px-3 font-semibold text-gray-900">
                          {postageCost == null ? 'Not available' : formatMoney(postageCost, ord?.currency || config.baseCurrency)}
                        </td>
                        <td className="py-2.5 px-3">{shipment.status || 'Status unavailable'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-gray-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-gray-800">Orders marked Shipped / Delivered — status only</h3>
              <span className="rounded bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-800">
                {shipmentLoadError ? 'Verification unavailable' : `${shippedOrdersWithoutRecords.length} without shipment record`}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-gray-500">These order statuses are preserved as-is. They are not counted as dispatched parcels unless a separate shipment record exists.</p>
            {!shipmentLoadError && shippedOrdersWithoutRecords.length > 0 && (
              <div className="mt-2 max-w-full overflow-x-auto overscroll-x-contain touch-pan-x">
                <table className="w-full min-w-[800px] text-left text-xs">
                  <thead className="bg-amber-50 text-gray-600"><tr><th className="px-3 py-2">Order Number</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Order Status</th><th className="px-3 py-2">Shipment Record</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {shippedOrdersWithoutRecords.map((order) => (
                      <tr key={order.id}>
                        <td className="px-3 py-2 font-semibold text-gray-900">{order.orderNumber}</td>
                        <td className="px-3 py-2">{order.customerName || 'Customer details unavailable'}</td>
                        <td className="px-3 py-2">{order.status}</td>
                        <td className="px-3 py-2 font-medium text-amber-700">No shipment record found</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!shipmentLoadError && shippedOrdersWithoutRecords.length === 0 && (
              <p className="mt-2 text-xs text-gray-500">No Shipped / Delivered orders are missing a shipment record in the loaded order set.</p>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: STORAGE BILLING */}
      {subTab === 'STORAGE' && (
        <div className="space-y-4">
          {billingPreview ? (
            <div className="bg-white border border-gray-200 rounded-lg p-5 shadow-2xs space-y-4 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 pb-3">
                <div>
                  <h3 className="font-bold text-gray-900 text-sm">
                    Monthly Storage Billing Statement Preview: {billingPreview.client?.companyName}
                  </h3>
                  <div className="text-gray-500 text-[11px]">
                    Period: {billingPreview.period?.start} to {billingPreview.period?.end} (Cycle: {billingPreview.client?.billingPeriod})
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-gray-500 font-medium">Estimated Statement Total</div>
                  <div className="text-2xl font-bold text-indigo-700">
                    {formatMoney(billingPreview.totalEstimatedChargesMinor || 0, billingPreview.currency || config.baseCurrency)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-gray-500 font-medium">Estimated Pallet Storage</div>
                  <div className="text-lg font-bold text-gray-900 mt-1">
                    {formatMoney(billingPreview.estimatedStorageMinor || 0, billingPreview.currency || config.baseCurrency)}
                  </div>
                  <div className="text-[10px] text-gray-500">Based on active warehouse footprint</div>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-gray-500 font-medium">Pick & Pack Service Fees</div>
                  <div className="text-lg font-bold text-gray-900 mt-1">
                    {formatMoney(billingPreview.estimatedHandlingMinor || 0, billingPreview.currency || config.baseCurrency)}
                  </div>
                  <div className="text-[10px] text-gray-500">Handling of client parcel orders</div>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-gray-500 font-medium">VAT ({billingPreview.vatRatePercent ?? config.defaultVatRatePercent}%)</div>
                  <div className="text-lg font-bold text-gray-900 mt-1">
                    {formatMoney(billingPreview.estimatedVatMinor || 0, billingPreview.currency || config.baseCurrency)}
                  </div>
                  <div className="text-[10px] text-gray-500">UK Standard Rate</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-gray-400 text-xs bg-white rounded-lg border border-gray-200">
              Select a client to calculate the live storage billing preview.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
