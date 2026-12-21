import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Link2, PackageCheck, Plus, RefreshCw, ShieldCheck, Truck, Upload } from 'lucide-react';
import { api } from '../services/api';

type Seller = { id: string; seller_name: string; seller_code: string; status: string };
type Connection = { id: string; seller_profile_id: string; connection_name: string; credential_masked: string; status: string };
type Mapping = { id: string; seller_profile_id: string; marketplace_account_id: string; royal_mail_connection_id: string; is_default: boolean };
type Shipment = { id: string; tracking_number: string; status: string; shipped_at?: string | null; ebay_tracking_sync_status: string; ebay_order_fulfillment_status?: string | null; created_at: string; order?: { order_number: string; customer_name: string } | null };

const syncStatusLabel = (status: string) => status === 'NOT_REQUIRED' ? 'Not required · already fulfilled' : status.replaceAll('_', ' ');
const syncStatusClass = (status: string) => status === 'SUCCESS' ? 'bg-emerald-50 text-emerald-700' : status === 'NOT_REQUIRED' ? 'bg-slate-100 text-slate-700' : status === 'FAILED' || status === 'REAUTH_REQUIRED' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700';

export const SellerShippingView: React.FC = () => {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [sellerId, setSellerId] = useState('');
  const [connectionId, setConnectionId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [sellerName, setSellerName] = useState('');
  const [sellerCode, setSellerCode] = useState('');
  const [connectionName, setConnectionName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const tasks = await Promise.allSettled([
      api.getSellerShippingProfiles(),
      api.getRoyalMailConnections(),
      api.getSellerShippingMappings(),
      api.getSellerShippingShipments(),
      api.getEbayAccounts(),
      api.getOrders({ environment: 'PRODUCTION', limit: 100 }),
    ] as const);

    const failures: string[] = [];
    const [sellerResult, connectionResult, mappingResult, shipmentResult, accountResult, orderResult] = tasks;

    if (sellerResult.status === 'fulfilled') {
      const profiles = Array.isArray(sellerResult.value.profiles) ? sellerResult.value.profiles : [];
      setSellers(profiles);
      setSellerId(current => profiles.some(item => item.id === current) ? current : (profiles[0]?.id || ''));
    } else {
      failures.push(`Seller list: ${sellerResult.reason instanceof Error ? sellerResult.reason.message : 'could not load'}`);
      setSellers([]);
    }

    if (connectionResult.status === 'fulfilled') {
      const items = Array.isArray(connectionResult.value.connections) ? connectionResult.value.connections : [];
      setConnections(items);
      setConnectionId(current => items.some(item => item.id === current) ? current : (items[0]?.id || ''));
    } else {
      failures.push(`Royal Mail connections: ${connectionResult.reason instanceof Error ? connectionResult.reason.message : 'could not load'}`);
      setConnections([]);
    }

    if (mappingResult.status === 'fulfilled') setMappings(Array.isArray(mappingResult.value.mappings) ? mappingResult.value.mappings : []);
    else { failures.push('eBay mappings could not load'); setMappings([]); }

    if (shipmentResult.status === 'fulfilled') setShipments(Array.isArray(shipmentResult.value.shipments) ? shipmentResult.value.shipments : []);
    else { failures.push('Seller shipments could not load'); setShipments([]); }

    if (accountResult.status === 'fulfilled') setAccounts(Array.isArray(accountResult.value.accounts) ? accountResult.value.accounts : []);
    else { failures.push(`eBay account list: ${accountResult.reason instanceof Error ? accountResult.reason.message : 'could not load'}`); setAccounts([]); }

    if (orderResult.status === 'fulfilled') setOrders(Array.isArray(orderResult.value.orders) ? orderResult.value.orders : []);
    else { failures.push('Production orders could not load'); setOrders([]); }

    if (failures.length) setError(failures.join(' · '));
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'The operation could not be completed.'); }
    finally { setBusy(false); }
  };

  const sellerConnections = connections.filter(item => item.seller_profile_id === sellerId);
  const sellerAccounts = accounts.filter(item => item.sellerProfileId === sellerId);
  // Mapping can start with either an account already assigned to this seller or an unassigned Production account.
  const mappingAccounts = accounts.filter(item => item.environment === 'PRODUCTION' && !item.isDemo && (!item.sellerProfileId || item.sellerProfileId === sellerId));
  const sellerOrders = orders.filter(item => sellerAccounts.some(account => account.id === item.marketplaceAccountId || account.id === item.marketplace_account_id));

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-indigo-700"><Truck className="h-5 w-5" /><span className="text-xs font-bold uppercase tracking-wider">Shipping Integrations</span></div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Seller Shipping & Tracking</h1>
          <p className="mt-1 text-sm text-slate-500">Royal Mail tracking is imported automatically. Upload it to eBay only when you press the button.</p>
        </div>
        <button onClick={() => void load()} disabled={loading || busy} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className="h-4 w-4" /> Refresh</button>
      </div>

      {error && <div role="alert" className="flex gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"><AlertCircle className="h-5 w-5 shrink-0" />{error}</div>}
      {notice && <div role="status" className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"><CheckCircle2 className="h-5 w-5 shrink-0" />{notice}</div>}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-slate-900">1. Seller Profiles</h2>
          <p className="mt-1 text-xs text-slate-500">Separate shipping ownership for each seller.</p>
          <form className="mt-4 space-y-2" onSubmit={e => { e.preventDefault(); void run(async () => { await api.createSellerShippingProfile({ sellerName, sellerCode }); setSellerName(''); setSellerCode(''); }, 'Seller profile created.'); }}>
            <input value={sellerName} onChange={e => setSellerName(e.target.value)} required minLength={2} maxLength={120} placeholder="Seller / business name" className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" />
            <input value={sellerCode} onChange={e => setSellerCode(e.target.value.toUpperCase())} required minLength={2} maxLength={40} pattern="[A-Za-z0-9_-]+" placeholder="Seller code (e.g. SELLER01)" className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm uppercase" />
            <button disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-sm font-semibold text-white disabled:opacity-50"><Plus className="h-4 w-4" /> Add Seller</button>
          </form>
          <label className="mt-4 block text-xs font-semibold text-slate-600">Selected seller</label>
          <select value={sellerId} onChange={e => { setSellerId(e.target.value); setConnectionId(''); setAccountId(''); }} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
            <option value="">Select seller</option>{sellers.map(s => <option key={s.id} value={s.id}>{s.seller_name} ({s.seller_code})</option>)}
          </select>
          <label className="mt-3 block text-xs font-semibold text-slate-600">Assign an unassigned Production eBay account</label>
          <select value={accountId} onChange={e => setAccountId(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="">Select eBay account</option>{accounts.filter(a => a.environment === 'PRODUCTION' && !a.sellerProfileId).map(a => <option key={a.id} value={a.id}>{a.name || a.sellerUsername || a.id}</option>)}</select>
          <button type="button" disabled={busy || !sellerId || !accountId} onClick={() => void run(() => api.assignEbayAccountToSeller({ sellerProfileId: sellerId, marketplaceAccountId: accountId }), 'eBay account assigned to seller.')} className="mt-2 inline-flex h-9 items-center gap-2 rounded-lg border border-indigo-200 px-3 text-sm font-semibold text-indigo-700 disabled:opacity-50"><Link2 className="h-4 w-4" /> Assign Account</button>
          <div className="mt-3 space-y-2">{sellers.map(s => <div key={s.id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm"><span>{s.seller_name}</span><span className="text-xs text-slate-500">{s.status}</span></div>)}</div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-slate-900">2. Royal Mail Accounts</h2>
          <p className="mt-1 text-xs text-slate-500">Connect Click & Drop with its API authorisation key. OAuth and redirect URLs are not used.</p>
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <div className="font-semibold text-slate-900">Get your Click & Drop API key</div>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              <li>Open <a className="font-semibold text-indigo-700 underline" href="https://auth.parcel.royalmail.com/account/login" target="_blank" rel="noreferrer">Royal Mail Click & Drop</a> and sign in.</li>
              <li>Go to Settings → Integrations → Add a new integration.</li>
              <li>Choose Click & Drop API, select the trading name and save the integration.</li>
              <li>Open the new integration row and copy its API authorisation key.</li>
              <li>Paste that key below, save it, then press Verify.</li>
            </ol>
            <p className="mt-2">Do not create an OAuth application in the Royal Mail API Portal for this connection. Leave its OAuth Redirect URL(s) empty; OriaFuture uses the Click & Drop API key.</p>
            <a className="mt-2 inline-block font-semibold text-indigo-700 underline" href="https://help.parcel.royalmail.com/hc/en-gb/articles/360011462338-Integrating-with-the-Click-Drop-API" target="_blank" rel="noreferrer">Royal Mail official API key instructions</a>
          </div>
          <p className="mt-2 text-xs text-slate-500">Your key is encrypted server-side before it is stored. It is never returned to the browser or displayed again.</p>
          <form className="mt-3 space-y-2" onSubmit={e => { e.preventDefault(); void run(async () => { await api.createRoyalMailConnection({ sellerProfileId: sellerId, connectionName, apiKey }); setConnectionName(''); setApiKey(''); }, 'Royal Mail connection saved as pending verification.'); }}>
            <input value={connectionName} onChange={e => setConnectionName(e.target.value)} required minLength={2} maxLength={100} placeholder="Connection name" className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" />
            <input value={apiKey} onChange={e => setApiKey(e.target.value)} required type="password" autoComplete="new-password" maxLength={2048} placeholder="Paste Click & Drop API authorisation key" className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" />
            <button disabled={busy || !sellerId} className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-sm font-semibold text-white disabled:opacity-50"><ShieldCheck className="h-4 w-4" /> Save API Key Securely</button>
          </form>
          <div className="mt-3 space-y-2">{sellerConnections.map(c => <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-3"><div className="min-w-0"><div className="truncate text-sm font-medium">{c.connection_name}</div><div className="text-xs text-slate-500">{c.credential_masked}</div></div><div className="flex items-center gap-2"><span className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${c.status === 'CONNECTED' ? 'bg-emerald-50 text-emerald-700' : c.status === 'ERROR' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>{c.status}</span><button type="button" disabled={busy} onClick={() => void run(() => api.verifyRoyalMailConnection(c.id), 'Royal Mail connection verified successfully.')} className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-200 px-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"><ShieldCheck className="h-3.5 w-3.5" />{c.status === 'CONNECTED' ? 'Recheck' : 'Verify'}</button></div></div>)}</div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-slate-900">3. eBay Account Mapping</h2>
          <p className="mt-1 text-xs text-slate-500">Select an existing Production eBay account. Unassigned accounts are assigned to this seller automatically when you save the mapping.</p>
          <form className="mt-4 space-y-2" onSubmit={e => { e.preventDefault(); void run(async () => { const selected = mappingAccounts.find(a => a.id === accountId); if (!selected) throw new Error('Select a Production eBay account available for this seller.'); if (!selected.sellerProfileId) await api.assignEbayAccountToSeller({ sellerProfileId: sellerId, marketplaceAccountId: accountId }); await api.saveSellerShippingMapping({ sellerProfileId: sellerId, marketplaceAccountId: accountId, royalMailConnectionId: connectionId }); }, 'eBay account assigned and Royal Mail mapping saved.'); }}>
            <select required value={accountId} onChange={e => setAccountId(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="">Select eBay account</option>{mappingAccounts.map(a => <option key={a.id} value={a.id}>{a.name || a.sellerUsername || a.seller_username || a.id}{a.sellerProfileId === sellerId ? ' · Assigned' : ' · Ready to assign'}</option>)}</select>
            <select required value={connectionId} onChange={e => setConnectionId(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="">Select Royal Mail connection</option>{sellerConnections.map(c => <option key={c.id} value={c.id}>{c.connection_name}</option>)}</select>
            <button disabled={busy || !sellerId || !accountId || !connectionId} className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-sm font-semibold text-white disabled:opacity-50"><Link2 className="h-4 w-4" /> Save Mapping</button>
          </form>
          <div className="mt-3 space-y-2">{mappings.filter(m => m.seller_profile_id === sellerId).map(m => <div key={m.id} className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{accounts.find(a => a.id === m.marketplace_account_id)?.name || m.marketplace_account_id} → {connections.find(c => c.id === m.royal_mail_connection_id)?.connection_name || 'Royal Mail'} {m.is_default ? '· Default' : ''}</div>)}</div>
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2"><PackageCheck className="h-5 w-5 text-indigo-600" /><h2 className="font-semibold text-slate-900">Manual Tracking Entry</h2></div>
        <p className="mt-1 text-xs text-slate-500">Enter a tracking number after dispatch in Royal Mail Click & Drop. eBay sync remains disabled until write authorization is configured.</p>
        <form className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4" onSubmit={e => { e.preventDefault(); void run(async () => { await api.saveManualShipmentTracking({ orderId, sellerProfileId: sellerId, royalMailConnectionId: connectionId, trackingNumber }); setTrackingNumber(''); }, 'Tracking number saved against the order.'); }}>
          <select required value={orderId} onChange={e => setOrderId(e.target.value)} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm md:col-span-2"><option value="">Select seller eBay order</option>{sellerOrders.map(o => <option key={o.id} value={o.id}>{o.orderNumber || o.order_number} · {o.customerName || o.customer_name || 'Customer'}</option>)}</select>
          <input required minLength={5} maxLength={100} value={trackingNumber} onChange={e => setTrackingNumber(e.target.value)} placeholder="Royal Mail tracking number" className="h-10 rounded-lg border border-slate-200 px-3 text-sm" />
          <button disabled={busy || !sellerId || !connectionId} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-sm font-semibold text-white disabled:opacity-50"><Plus className="h-4 w-4" /> Save Tracking</button>
        </form>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="font-semibold text-slate-900">All Seller Shipments</h2><p className="mt-1 text-xs text-slate-500">Production Royal Mail shipments · latest 250 records</p></div>
        {loading ? <div className="p-8 text-center text-sm text-slate-500">Loading shipments…</div> : shipments.length === 0 ? <div className="p-8 text-center text-sm text-slate-500">No seller shipments recorded yet.</div> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Order</th><th className="px-4 py-3">Tracking</th><th className="px-4 py-3">Carrier</th><th className="px-4 py-3">Shipment</th><th className="px-4 py-3">eBay Fulfillment</th><th className="px-4 py-3">Tracking Sync</th><th className="px-4 py-3">eBay Action</th></tr></thead><tbody className="divide-y divide-slate-100">{shipments.map(s => <tr key={s.id}><td className="px-4 py-3 font-medium">{s.order?.order_number || '—'}</td><td className="px-4 py-3 font-mono text-xs">{s.tracking_number}</td><td className="px-4 py-3">Royal Mail</td><td className="px-4 py-3">{s.status}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${s.ebay_order_fulfillment_status === 'FULFILLED' ? 'bg-emerald-50 text-emerald-700' : s.ebay_order_fulfillment_status === 'NOT_STARTED' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>{s.ebay_order_fulfillment_status === 'FULFILLED' ? 'Fulfilled' : s.ebay_order_fulfillment_status === 'NOT_STARTED' ? 'Not fulfilled' : 'Not verified'}</span></td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${syncStatusClass(s.ebay_tracking_sync_status)}`}>{syncStatusLabel(s.ebay_tracking_sync_status)}</span></td><td className="px-4 py-3">{s.ebay_tracking_sync_status === "SUCCESS" ? <span className="text-xs font-semibold text-emerald-700">Uploaded to eBay</span> : s.ebay_tracking_sync_status === "NOT_REQUIRED" ? <span className="text-xs text-slate-500">Already fulfilled</span> : <button type="button" disabled={busy || !s.tracking_number || !s.shipped_at} onClick={() => void run(() => api.uploadRoyalMailTrackingToEbay(s.id), "Royal Mail tracking uploaded to eBay successfully.")} className="inline-flex h-8 items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><Upload className="h-3.5 w-3.5" /> Upload to eBay</button>}</td></tr>)}</tbody></table></div>}
      </section>
    </div>
  );
};
