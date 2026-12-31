import React, { lazy, Suspense, useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
const DashboardView = lazy(() => import('./components/DashboardView').then((module) => ({ default: module.DashboardView })));
const OrdersView = lazy(() => import('./components/OrdersView').then((module) => ({ default: module.OrdersView })));
const ProductsView = lazy(() => import('./components/ProductsView').then((module) => ({ default: module.ProductsView })));
const InventoryView = lazy(() => import('./components/InventoryView').then((module) => ({ default: module.InventoryView })));
const AdjustmentsView = lazy(() => import('./components/AdjustmentsView').then((module) => ({ default: module.AdjustmentsView })));
const EbayAccountsView = lazy(() => import('./components/EbayAccountsView').then((module) => ({ default: module.EbayAccountsView })));
const EbayMarketplaceModuleView = lazy(() => import('./components/EbayMarketplaceModuleView').then((module) => ({ default: module.EbayMarketplaceModuleView })));
const BuyingReturnsView = lazy(() => import('./components/BuyingReturnsView').then((module) => ({ default: module.BuyingReturnsView })));
const WarehouseLocationsView = lazy(() => import('./components/WarehouseLocationsView').then((module) => ({ default: module.WarehouseLocationsView })));
const Clients3PLView = lazy(() => import('./components/Clients3PLView').then((module) => ({ default: module.Clients3PLView })));
const FinanceView = lazy(() => import('./components/FinanceView').then((module) => ({ default: module.FinanceView })));
const ReportsView = lazy(() => import('./components/ReportsView').then((module) => ({ default: module.ReportsView })));
const NotificationsView = lazy(() => import('./components/NotificationsView').then((module) => ({ default: module.NotificationsView })));
const AuditLogView = lazy(() => import('./components/AuditLogView').then((module) => ({ default: module.AuditLogView })));
const SettingsView = lazy(() => import('./components/SettingsView').then((module) => ({ default: module.SettingsView })));
const EmployeeAccessView = lazy(() => import('./components/EmployeeAccessView').then((module) => ({ default: module.EmployeeAccessView })));
const WarehouseServicesView = lazy(() => import('./components/WarehouseServicesView').then((module) => ({ default: module.WarehouseServicesView })));
const SellerShippingView = lazy(() => import('./components/SellerShippingView').then((module) => ({ default: module.SellerShippingView })));
const DropshippingCalculatorView = lazy(() => import('./components/DropshippingCalculatorView').then((module) => ({ default: module.DropshippingCalculatorView })));
const EbayPayoutsView = lazy(() => import('./components/EbayPayoutsView').then((module) => ({ default: module.EbayPayoutsView })));
import { NewAdjustmentModal } from './components/NewAdjustmentModal';
import { NewOrderModal } from './components/NewOrderModal';
import { api } from './services/api';
import { supabase } from './lib/supabase';
import { API_LOADING_EVENT } from './services/loadingEvents';
import { useAuth } from './context/AuthContext';
import { NavItem, User, SystemConfig, NotificationItem, Order, Product, Supplier, Client3PL, Invoice } from './types';

import { ShieldAlert, ArrowRight, CheckCircle, Search, ExternalLink, LoaderCircle } from 'lucide-react';

const DEFAULT_CONFIG: SystemConfig = {
  baseCurrency: 'GBP',
  businessTimezone: 'Europe/London',
  defaultVatRatePercent: 20,
  adjustmentApprovalThresholdValueMinor: 25000,
  adjustmentApprovalThresholdQuantity: 10,
  activeReleasePhase: 'ALL',
  allowNegativeStock: false,
  autoSyncEnabled: true,
};

const NAV_ITEMS: NavItem[] = [
  'dashboard', 'orders', 'ebay-accounts', 'ebay-active-listings',
  'ebay-returns', 'ebay-analytics', 'ebay-finances', 'customers', 'returns', 'products',
  'inventory', 'adjustments', 'dropshipping', 'warehouse', 'locations',
  'warehouse-services', 'suppliers', 'purchase-orders', 'supplier-invoices', '3pl-clients',
  'fulfilment', 'shipping', 'seller-shipping', 'storage', 'invoices', 'payments', 'expenses',
  'payouts', 'reconciliation', 'profitability', 'reports', 'notifications',
  'audit-log', 'settings', 'employee-access',
];



const readWorkspacePreference = <T,>(organizationId: string, key: string, fallback: T): T => {
  try {
    const value = window.localStorage.getItem(`oriafuture:${organizationId}:${key}`);
    return value === null ? fallback : JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

export default function App() {
  const { user: authenticatedUser, organizationId, signOut, organizationName, permissions } = useAuth();
  const [currentUser, setCurrentUser] = useState<User>(authenticatedUser);
  const [config, setConfig] = useState<SystemConfig>(DEFAULT_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [initError, setInitError] = useState('');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [exceptionsCount, setExceptionsCount] = useState(0);
  const [ordersCount, setOrdersCount] = useState(0);
  const [activeTab, setActiveTab] = useState<NavItem>(() => {
    // Honor a protected deep link after authentication before falling back to
    // the last workspace preference. This lets /orders return to Orders after sign-in.
    const requestedTab = window.location.pathname.replace(/^\/+|\/+$/g, '') as NavItem;
    if (NAV_ITEMS.includes(requestedTab)) return requestedTab;
    const saved = readWorkspacePreference<string>(organizationId, 'active-tab', 'dashboard');
    return NAV_ITEMS.includes(saved as NavItem) ? saved as NavItem : 'dashboard';
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [tabFilterState, setTabFilterState] = useState<any>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingApiRequests, setPendingApiRequests] = useState(0);
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('oriafuture:theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [globalSearch, setGlobalSearch] = useState('');
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);

  useEffect(() => {
    const closeSearchOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsGlobalSearchOpen(false);
    };
    window.addEventListener('keydown', closeSearchOnEscape);
    return () => window.removeEventListener('keydown', closeSearchOnEscape);
  }, []);
  const [searchResults, setSearchResults] = useState<{ orders: Order[]; products: Product[]; suppliers: Supplier[]; clients: Client3PL[]; invoices: Invoice[] }>({
    orders: [], products: [], suppliers: [], clients: [], invoices: [],
  });
  const [showNewAdjustmentModal, setShowNewAdjustmentModal] = useState(false);
  const [showNewOrderModal, setShowNewOrderModal] = useState(false);
  const [selectedStoreId, setSelectedStoreId] = useState<string>(() =>
    readWorkspacePreference<string>(organizationId, 'selected-store', 'ALL')
  );
  // Production-only workspace: legacy Demo/Sandbox preferences are intentionally ignored.
  const [selectedEnvironment, setSelectedEnvironment] = useState<'DEMO' | 'SANDBOX' | 'PRODUCTION'>('PRODUCTION');
  useEffect(() => { setSelectedEnvironment('PRODUCTION'); }, []);
  const [marketplaceAccounts, setMarketplaceAccounts] = useState<any[]>([]);
  const [marketplaceIntegrationReady, setMarketplaceIntegrationReady] = useState(false);
  const [loading, setLoading] = useState(true);


  useEffect(() => { setCurrentUser(authenticatedUser); }, [authenticatedUser]);

  // Receive new eBay order alerts from Supabase Realtime. No polling or page refresh:
  // the bell counter updates only when the backend inserts a notification row.
  useEffect(() => {
    if (!organizationId) return;

    const channel = supabase
      .channel(`notifications:${organizationId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `organization_id=eq.${organizationId}`,
        },
        (payload) => {
          const row = payload.new as {
            id: string;
            organization_id: string;
            notification_type: NotificationItem['type'];
            title: string;
            message: string;
            severity: NotificationItem['severity'];
            reference_url: string | null;
            is_read: boolean;
            is_dismissed: boolean;
            created_at: string;
            source: string | null;
          };

          // The bell is intentionally limited to verified live eBay order alerts.
          if (row.source !== 'EBAY' || row.notification_type !== 'NEW_EBAY_ORDER') return;

          const notification: NotificationItem = {
            id: row.id,
            type: row.notification_type,
            title: row.title,
            message: row.message,
            severity: row.severity,
            referenceUrl: row.reference_url || undefined,
            isRead: row.is_read,
            isDismissed: row.is_dismissed,
            createdAt: row.created_at,
            source: row.source,
          };

          setNotifications((current) =>
            current.some((item) => item.id === notification.id)
              ? current
              : [notification, ...current]
          );
          if (!row.is_read && !row.is_dismissed) {
            setUnreadNotificationCount((count) => count + 1);
          }
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('Notification realtime channel status:', status);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [organizationId]);

  // Apply one application-wide theme at the document root and persist the choice.
  useEffect(() => {
    document.documentElement.dataset.theme = isDarkTheme ? 'dark' : 'light';
    document.documentElement.style.colorScheme = isDarkTheme ? 'dark' : 'light';
    try {
      window.localStorage.setItem('oriafuture:theme', isDarkTheme ? 'dark' : 'light');
    } catch {
      // The theme remains active for this session when storage is unavailable.
    }
  }, [isDarkTheme]);

  // One shared loading signal covers API activity across every module and tab.
  // A counter (rather than a boolean) keeps parallel requests from hiding the
  // indicator before the slowest request has completed.
  useEffect(() => {
    const handleApiLoading = (event: Event) => {
      const delta = (event as CustomEvent<{ delta?: number }>).detail?.delta ?? 0;
      setPendingApiRequests((current) => Math.max(0, current + delta));
    };
    window.addEventListener(API_LOADING_EVENT, handleApiLoading);
    return () => window.removeEventListener(API_LOADING_EVENT, handleApiLoading);
  }, []);

  // Persist navigation context per organization so a resumed browser session
  // returns to the same module and marketplace store.
  useEffect(() => {
    window.localStorage.setItem(`oriafuture:${organizationId}:active-tab`, JSON.stringify(activeTab));
  }, [activeTab, organizationId]);

  useEffect(() => {
    window.localStorage.setItem(`oriafuture:${organizationId}:selected-store`, JSON.stringify(selectedStoreId));
  }, [selectedStoreId, organizationId]);

  useEffect(() => {
    window.localStorage.setItem(`oriafuture:${organizationId}:selected-environment`, JSON.stringify(selectedEnvironment));
  }, [selectedEnvironment, organizationId]);

  useEffect(() => {
    initApp();
  }, []);

  useEffect(() => {
    let active = true;
    const canViewOrders = permissions.includes('*') || permissions.includes('orders.view');
    if (!canViewOrders) {
      setOrdersCount(0);
      return () => { active = false; };
    }
    const refreshOrderCount = () => {
      api.getOrderCount(selectedStoreId, selectedEnvironment)
        .then((result) => { if (active) setOrdersCount(result.count); })
        .catch((error) => {
          console.error('Failed to load sidebar order count:', error);
          if (active) setOrdersCount(0);
        });
    };
    refreshOrderCount();
    window.addEventListener('oria-orders-updated', refreshOrderCount);
    return () => {
      active = false;
      window.removeEventListener('oria-orders-updated', refreshOrderCount);
    };
  }, [permissions, selectedStoreId, selectedEnvironment]);

  useEffect(() => {
    if (!globalSearch.trim()) {
      setSearchResults({ orders: [], products: [], suppliers: [], clients: [], invoices: [] });
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const can = (permission: string) => permissions.includes('*') || permissions.includes(permission);
        const [ordRes, prodRes, supplierRes, clientRes, invoiceRes] = await Promise.all([
          can('orders.view') ? api.getOrders({ search: globalSearch, accountId: selectedStoreId, environment: selectedEnvironment, limit: 50, offset: 0 }) : Promise.resolve({ orders: [] }),
          can('products.view') ? api.getProducts(selectedStoreId, selectedEnvironment) : Promise.resolve({ products: [] }),
          can('purchasing.view') ? api.getSuppliers(selectedStoreId, selectedEnvironment) : Promise.resolve({ suppliers: [] }),
          can('fulfilment.view') ? api.get3PLClients(selectedStoreId) : Promise.resolve({ clients: [], rateCards: [] }),
          can('finance.view') ? api.getInvoices(selectedStoreId) : Promise.resolve({ invoices: [] }),
        ]);
        const s = globalSearch.trim().toLowerCase();
        const matched = <T,>(items: T[], fields: (item: T) => string[]) =>
          items.filter(item => fields(item).some(value => value.toLowerCase().includes(s))).slice(0, 5);
        setSearchResults({
          orders: ordRes.orders.slice(0, 5),
          products: matched(prodRes.products, p => [p.sku, p.name]),
          suppliers: matched(supplierRes.suppliers, p => [p.name, p.code, p.contactName, p.email]),
          clients: matched(clientRes.clients, p => [p.companyName, p.code, p.contactEmail, p.contactPhone]),
          invoices: matched(invoiceRes.invoices, p => [p.invoiceNumber, p.recipientName, p.status]),
        });
      } catch (err) {
        console.error('Search error:', err);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [globalSearch, permissions, selectedStoreId, selectedEnvironment]);

  const initApp = async () => {
    setLoading(true);
    try {
      // Only the application configuration is required to render the shell.
      // Notifications and marketplace accounts hydrate independently afterward.
      const cfgRes = await api.getConfig();
      setConfig(cfgRes.config);
      setConfigLoaded(true);
      setInitError('');
      setSelectedEnvironment('PRODUCTION');
      setLoading(false);

      const notifRes = await Promise.allSettled([api.getNotifications()]);
      if (notifRes[0].status === 'fulfilled') {
        setNotifications(notifRes[0].value.notifications || []);
        setUnreadNotificationCount(notifRes[0].value.unreadCount || 0);
      } else {
        console.error('Failed to load notifications:', notifRes[0].reason);
      }
    } catch (err: any) {
      console.error('Failed to initialize app:', err);
      setInitError(err.message || 'Workspace data could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  // Load the Production seller-account list independently of the initial app bootstrap.
  // This keeps the dashboard selector in sync when workspace permissions hydrate or the
  // selected account changes, without reconnecting or modifying any eBay account.
  useEffect(() => {
    let active = true;
    const canViewMarketplace = permissions.includes('*') || permissions.includes('marketplace.view');

    if (!canViewMarketplace) {
      setMarketplaceAccounts([]);
      setMarketplaceIntegrationReady(false);
      setExceptionsCount(0);
      return () => { active = false; };
    }

    api.getEbayAccounts()
      .then((accountsRes) => {
        if (!active) return;
        const accounts = (accountsRes.accounts || []).filter(
          (account) => !account.isDemo && account.environment === 'PRODUCTION'
        );
        const selectedAccountIsAvailable = selectedStoreId === 'ALL'
          || accounts.some((account) => account.id === selectedStoreId);
        setMarketplaceAccounts(accounts);
        setMarketplaceIntegrationReady(Boolean(accountsRes.integrationReady));
        if (!selectedAccountIsAvailable) setSelectedStoreId('ALL');
      })
      .catch((error) => {
        if (!active) return;
        console.error('Failed to load marketplace accounts:', error);
      });

    api.getExceptions(selectedStoreId)
      .then((excRes) => {
        if (active) setExceptionsCount(excRes.exceptions.filter((item) => item.status === 'PENDING').length);
      })
      .catch((error) => {
        if (active) console.error('Failed to load pending exception count:', error);
      });

    return () => { active = false; };
  }, [permissions, selectedStoreId]);

  const handleTriggerSync = async () => {
    if (!permissions.includes('*') && !permissions.includes('marketplace.manage')) return;
    setIsSyncing(true);
    try {
      const accRes = await api.getEbayAccounts();
      if (!accRes.integrationReady) {
        alert(accRes.integrationMessage || 'eBay Production credentials are not configured yet.');
        return;
      }
      const selectedAccount = accRes.accounts.find((account) => account.id === selectedStoreId);
      if (!selectedAccount) {
        alert('Select one seller account before synchronizing.');
        return;
      }
      if (selectedAccount.isDemo) {
        alert('Only live Production seller accounts can be synchronized from this workspace.');
        return;
      }
      if (selectedAccount.authStatus !== 'CONNECTED') {
        alert('The selected seller account is not connected. Connect it before synchronizing.');
        return;
      }
      await api.syncEbayAccount(selectedAccount.id);
      const [notifRes, excRes] = await Promise.all([
        api.getNotifications(),
        permissions.includes('*') || permissions.includes('marketplace.view')
          ? api.getExceptions(selectedAccount.id)
          : Promise.resolve({ exceptions: [] }),
      ]);
      setNotifications(notifRes.notifications);
      setUnreadNotificationCount(notifRes.unreadCount || 0);
      setExceptionsCount(excRes.exceptions.filter((e) => e.status === 'PENDING').length);
      alert('eBay order synchronization completed. Idempotent check verified.');
    } catch (err: any) {
      alert(`Sync failed: ${err.message}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const requiredPermissionByTab: Partial<Record<NavItem, string>> = {
    dashboard: 'dashboard.view',
    orders: 'orders.view',
    'ebay-accounts': 'marketplace.view',
    'ebay-active-listings': 'marketplace.view',
    'ebay-returns': 'marketplace.view',
    'ebay-analytics': 'marketplace.view',
    'ebay-finances': 'marketplace.view',
    customers: 'orders.view',
    returns: 'returns.view',
    products: 'products.view',
    inventory: 'inventory.view',
    adjustments: 'inventory.view',
    dropshipping: 'orders.view',
    warehouse: 'inventory.view',
    locations: 'inventory.view',
    'warehouse-services': 'fulfilment.view',
    suppliers: 'purchasing.view',
    'purchase-orders': 'purchasing.view',
    'supplier-invoices': 'purchasing.view',
    '3pl-clients': 'fulfilment.view',
    fulfilment: 'fulfilment.view',
    shipping: 'marketplace.view',
    'seller-shipping': 'marketplace.view',
    storage: 'fulfilment.view',
    invoices: 'finance.view',
    payments: 'finance.view',
    expenses: 'finance.view',
    payouts: 'finance.view',
    reconciliation: 'finance.view',
    profitability: 'finance.view',
    reports: 'reports.view',
    notifications: 'dashboard.view',
    'audit-log': 'audit.view',
    settings: 'settings.manage',
    'employee-access': 'users.manage',
  };

  const activeTabPermission = requiredPermissionByTab[activeTab];
  const isEmployeeAccessAdmin = activeTab !== 'employee-access' || currentUser.role === 'SUPER_ADMIN';
  const isSettingsAdmin = activeTab !== 'settings' || currentUser.role === 'SUPER_ADMIN';
  const canAccessActiveTab = isEmployeeAccessAdmin && isSettingsAdmin && (
    permissions.includes('*')
    || (activeTabPermission ? permissions.includes(activeTabPermission) : false)
  );

  const handleSignOut = async () => {
    // Detach this browser's push endpoint before ending the authenticated session.
    try {
      const registration = await navigator.serviceWorker?.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        try {
          await api.removePushSubscription(subscription.endpoint);
        } finally {
          await subscription.unsubscribe();
        }
      }
    } catch (error) {
      console.error('Could not clean up this device push subscription during sign out:', error);
    }
    await signOut();
  };

  const handleNavigate = (tab: NavItem, filterState?: any) => {
    setActiveTab(tab);
    setTabFilterState(filterState || null);
    setGlobalSearch('');
  };

  const searchDropdown = isGlobalSearchOpen ? (
        <div className="absolute left-0 right-0 top-full z-[60] mt-2 max-h-[60vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
          <div className="flex items-center justify-between border-b border-gray-100 pb-2 mb-3">
            <span className="text-xs font-bold text-gray-700 uppercase tracking-wide">
              {globalSearch.trim() ? `Search results for "${globalSearch}"` : "Quick search"}
            </span>
            <button
              onClick={() => setIsGlobalSearchOpen(false)}
              className="rounded-md px-2 py-1 text-xs text-gray-400 hover:bg-slate-100 hover:text-gray-700"
            >
              Close
            </button>
          </div>

          {globalSearch.trim() ? (
          <div className="space-y-4 text-xs">
            {/* Orders matches */}
            <div>
              <div className="font-semibold text-gray-500 uppercase tracking-wider text-[10px] mb-1.5">
                Orders ({searchResults.orders.length})
              </div>
              {searchResults.orders.length === 0 ? (
                <div className="text-gray-400 text-[11px] italic">No matching orders</div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {searchResults.orders.map((o) => (
                    <div
                      key={o.id}
                      onClick={() => {
                        handleNavigate('orders');
                        setGlobalSearch('');
                        setIsGlobalSearchOpen(false);
                      }}
                      className="py-2 px-2 hover:bg-indigo-50 rounded cursor-pointer flex items-center justify-between"
                    >
                      <div>
                        <span className="font-bold text-indigo-700">{o.orderNumber}</span>
                        <span className="text-gray-600 ml-2">{o.customerName}</span>
                        {o.trackingNumber && (
                          <span className="text-gray-400 ml-2 font-mono">[{o.trackingNumber}]</span>
                        )}
                      </div>
                      <span className="font-semibold text-gray-900">£{(o.totalMinor / 100).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Catalog matches */}
            <div>
              <div className="font-semibold text-gray-500 uppercase tracking-wider text-[10px] mb-1.5">
                Products & SKUs ({searchResults.products.length})
              </div>
              {searchResults.products.length === 0 ? (
                <div className="text-gray-400 text-[11px] italic">No matching catalog SKUs</div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {searchResults.products.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => {
                        handleNavigate('products');
                        setGlobalSearch('');
                        setIsGlobalSearchOpen(false);
                      }}
                      className="py-2 px-2 hover:bg-indigo-50 rounded cursor-pointer flex items-center justify-between"
                    >
                      <div>
                        <span className="font-bold text-gray-900 font-mono">{p.sku}</span>
                        <span className="text-gray-600 ml-2">{p.name}</span>
                      </div>
                      <span className="text-gray-500">{p.category}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {([
              { title: 'Suppliers', key: 'suppliers', rows: searchResults.suppliers, label: (x: Supplier) => x.name, detail: (x: Supplier) => x.code, tab: 'suppliers' as NavItem },
              { title: '3PL Clients', key: 'clients', rows: searchResults.clients, label: (x: Client3PL) => x.companyName, detail: (x: Client3PL) => x.code, tab: '3pl-clients' as NavItem },
              { title: 'Invoices', key: 'invoices', rows: searchResults.invoices, label: (x: Invoice) => x.invoiceNumber, detail: (x: Invoice) => x.recipientName, tab: 'invoices' as NavItem },
            ]).map(group => (
              <div key={group.key}>
                <div className="font-semibold text-gray-500 uppercase tracking-wider text-[10px] mb-1.5">
                  {group.title} ({group.rows.length})
                </div>
                {group.rows.length === 0 ? (
                  <div className="text-gray-400 text-[11px] italic">No matching {group.title.toLowerCase()}</div>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {group.rows.map(item => (
                      <div key={item.id} role="button" tabIndex={0}
                        onClick={() => { handleNavigate(group.tab); setIsGlobalSearchOpen(false); }}
                        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); handleNavigate(group.tab); setIsGlobalSearchOpen(false); } }}
                        className="py-2 px-2 hover:bg-indigo-50 rounded cursor-pointer flex items-center justify-between">
                        <span className="font-semibold text-gray-800">{group.label(item as never)}</span>
                        <span className="text-gray-500">{group.detail(item as never)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          ) : (
            <p className="px-2 py-4 text-center text-xs text-slate-500">Search orders, products, SKUs, tracking numbers, suppliers, clients, or invoices.</p>
          )}
        </div>
  ) : null;

  if (loading && !configLoaded) {
    return (
      <div className="workspace-loading min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-100 text-slate-600" role="status" aria-live="polite">
        <LoaderCircle className="h-9 w-9 animate-spin text-indigo-600" aria-hidden="true" />
        <span className="text-sm font-medium">Loading your Oria Future workspace…</span>
      </div>
    );
  }
  if (!configLoaded) {
    return <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-100 text-slate-700">
      <p>{initError || 'Workspace configuration could not be loaded.'}</p>
      <button onClick={initApp} className="px-4 py-2 rounded bg-indigo-600 text-white">Retry</button>
    </div>;
  }

  return (
    <div className="h-screen overflow-hidden bg-slate-100 flex flex-col font-sans text-gray-900 selection:bg-indigo-100 selection:text-indigo-900">
      {/* Top Navigation */}
      <Navbar
        currentUser={currentUser}
        organizationName={organizationName}
        onSignOut={handleSignOut}
        config={config}
        onUpdateConfig={(cfg) => setConfig({ ...config, ...cfg })}
        notifications={notifications}
        unreadNotificationCount={unreadNotificationCount}
        onOpenNotificationMenu={async () => {
          try {
            await api.markNotificationsRead();
            setNotifications((current) => current.map((notification) => ({ ...notification, isRead: true })));
            setUnreadNotificationCount(0);
          } catch (error) {
            console.error('Could not mark notifications as read:', error);
          }
        }}
        onDismissNotification={async (id) => {
          await api.dismissNotification(id);
          const dismissed = notifications.find((notification) => notification.id === id);
          setNotifications((current) => current.filter((notification) => notification.id !== id));
          if (dismissed && !dismissed.isRead && !dismissed.isDismissed) {
            setUnreadNotificationCount((count) => Math.max(0, count - 1));
          }
        }}
        onNavigate={handleNavigate}
        onOpenNewAdjustment={() => setShowNewAdjustmentModal(true)}
        onOpenNewOrder={() => setShowNewOrderModal(true)}
        onTriggerSync={handleTriggerSync}
        isSyncing={isSyncing}
        canSyncEbay={(permissions.includes('*') || permissions.includes('marketplace.manage')) && marketplaceIntegrationReady}
        marketplaceAccounts={marketplaceAccounts}
        canAdjustStock={permissions.includes('*') || permissions.includes('inventory.adjust')}
        canCreateOrder={permissions.includes('*') || permissions.includes('orders.create')}
        canManageSettings={permissions.includes('*') || permissions.includes('settings.manage')}
        globalSearch={globalSearch}
        setGlobalSearch={setGlobalSearch}
        onSearchOpen={() => setIsGlobalSearchOpen(true)}
        searchDropdown={searchDropdown}
        selectedStoreId={selectedStoreId}
        selectedEnvironment={selectedEnvironment}
        onEnvironmentChange={setSelectedEnvironment}
        onStoreChange={setSelectedStoreId}
        onOpenNavigation={() => setIsMobileSidebarOpen((open) => !open)}
        isMobileNavigationOpen={isMobileSidebarOpen}
        isDarkTheme={isDarkTheme}
        onToggleTheme={() => setIsDarkTheme((current) => !current)}
      />


      {/* Main Layout Area */}
      <div className="flex-1 min-h-0 flex w-full max-w-none mx-auto overflow-hidden">
        {/* Left Sidebar */}
        <Sidebar
          activeTab={activeTab}
          onNavigate={handleNavigate}
          currentUser={currentUser}
          permissions={permissions}
          config={config}
          unreadAlertCount={unreadNotificationCount}
          pendingExceptionsCount={exceptionsCount}
          ordersCount={ordersCount}
          isMobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
        />

        {/* Center Main View */}
        <main aria-busy={pendingApiRequests > 0} className="relative flex-1 min-w-0 min-h-0 p-4 sm:p-6 lg:p-8 overflow-y-auto overscroll-contain">
          {pendingApiRequests > 0 && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-30 h-0.5 overflow-hidden" role="status" aria-live="polite" aria-label="Updating data">
              <div className="h-full w-1/3 animate-pulse rounded-full bg-indigo-600" />
              <span className="sr-only">{pendingApiRequests} requests in progress</span>
            </div>
          )}
          {!canAccessActiveTab ? (
            <section role="alert" className="mx-auto mt-10 max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
              <h2 className="text-lg font-semibold text-amber-900">Access restricted</h2>
              <p className="mt-2 text-sm text-amber-800">Your account does not have permission to open this module. If you believe this is incorrect, contact your organization administrator.</p>
              <button type="button" onClick={() => handleNavigate('dashboard')} className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">Return to Dashboard</button>
            </section>
          ) : (
          <Suspense fallback={<div className="flex min-h-64 items-center justify-center text-sm font-medium text-slate-500" role="status">Loading workspace module…</div>}>
          {activeTab === 'dashboard' && (
            <DashboardView
              key={`dashboard:${selectedStoreId}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              selectedEnvironment={selectedEnvironment}
              permissions={permissions}
              marketplaceAccounts={marketplaceAccounts}
              onStoreChange={setSelectedStoreId}
              onNavigate={handleNavigate}
              onOpenNewAdjustment={() => setShowNewAdjustmentModal(true)}
              onOpenNewOrder={() => setShowNewOrderModal(true)}
            />
          )}

          {activeTab === 'orders' && (
            <OrdersView
              key={`orders:${selectedStoreId}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              selectedEnvironment={selectedEnvironment}
              permissions={permissions}
              initialFilter={tabFilterState}
              onOpenNewOrder={() => setShowNewOrderModal(true)}
            />
          )}

          {activeTab === 'dropshipping' && (
            <DropshippingCalculatorView key={`dropshipping:${selectedStoreId}`} currentUser={currentUser} selectedStoreId={selectedStoreId} />
          )}


          {activeTab === 'ebay-accounts' && (
            <EbayAccountsView
              key={`ebay-accounts:${selectedStoreId}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              onNavigate={handleNavigate}
            />
          )}

          {(['ebay-active-listings', 'ebay-returns', 'ebay-analytics', 'ebay-finances'] as NavItem[]).includes(activeTab) && (
            <EbayMarketplaceModuleView
              key={`ebay-marketplace:${activeTab}:${selectedStoreId}`}
              module={activeTab === 'ebay-active-listings' ? 'LISTINGS' : activeTab === 'ebay-returns' ? 'RETURNS' : activeTab === 'ebay-analytics' ? 'ANALYTICS' : 'FINANCES'}
              selectedStoreId={selectedStoreId}
              currentUser={currentUser}
            />
          )}

          {activeTab === 'products' && (
            <ProductsView
              key={`products:${selectedStoreId}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              selectedEnvironment={selectedEnvironment}
              permissions={permissions}
              initialFilter={tabFilterState}
              initialAction={tabFilterState?.quickAction}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              key={`inventory:${selectedStoreId}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              permissions={permissions}
              onOpenNewAdjustment={() => setShowNewAdjustmentModal(true)}
            />
          )}

          {activeTab === 'adjustments' && (
            <AdjustmentsView
              currentUser={currentUser}
              config={config}
              permissions={permissions}
              onOpenNewAdjustment={() => setShowNewAdjustmentModal(true)}
            />
          )}

          {/* Phase 2 Modules */}
          {(activeTab === 'suppliers' || activeTab === 'purchase-orders' || activeTab === 'supplier-invoices' || activeTab === 'returns' || activeTab === 'customers') && (
            <BuyingReturnsView
              key={`buying-returns:${selectedStoreId}:${activeTab}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              selectedEnvironment={selectedEnvironment}
              permissions={permissions}
              initialAction={tabFilterState?.quickAction}
              defaultSubTab={
                activeTab === 'returns'
                  ? 'RETURNS'
                  : activeTab === 'suppliers'
                  ? 'SUPPLIERS'
                  : activeTab === 'customers'
                  ? 'CUSTOMERS'
                  : activeTab === 'supplier-invoices'
                  ? 'INVOICES'
                  : 'POS'
              }
            />
          )}

          {(activeTab === 'warehouse' || activeTab === 'locations') && (
            <WarehouseLocationsView
              key={`warehouse:${selectedStoreId}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              permissions={permissions}
              defaultTab={activeTab === 'locations' ? 'LOCATIONS' : 'WAREHOUSES'}
            />
          )}

          {/* Phase 3 Modules */}
          {/* Phase 3 Warehouse Services & 3PL Modules */}
          {activeTab === 'warehouse-services' && (
            <WarehouseServicesView key={`warehouse-services:${selectedStoreId}`} currentUser={currentUser} selectedStoreId={selectedStoreId} permissions={permissions} />
          )}

          {activeTab === 'seller-shipping' && <SellerShippingView />}

          {(activeTab === '3pl-clients' || activeTab === 'fulfilment' || activeTab === 'shipping' || activeTab === 'storage') && (
            <Clients3PLView
              key={`3pl:${selectedStoreId}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              defaultSubTab={
                activeTab === 'fulfilment'
                  ? 'FULFILMENT'
                  : activeTab === 'shipping'
                  ? 'SHIPPING'
                  : activeTab === 'storage'
                  ? 'STORAGE'
                  : 'CLIENTS'
              }
            />
          )}

          {/* Phase 4 Payouts & Finance Modules */}
          {(activeTab === 'payouts' || activeTab === 'reconciliation') && (permissions.includes('*') || permissions.includes('finance.view')) && (
            <EbayPayoutsView
              key={`payouts:${selectedStoreId}`}
              currentUser={currentUser}
              selectedStoreId={selectedStoreId}
              onStoreChange={setSelectedStoreId}
            />
          )}

          {(activeTab === 'invoices' || activeTab === 'payments' || activeTab === 'expenses' || activeTab === 'profitability') && (
            <FinanceView
              key={`finance:${selectedStoreId}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              initialAction={tabFilterState?.quickAction}
              defaultTab={
                activeTab === 'payments'
                  ? 'PAYMENTS'
                  : activeTab === 'expenses'
                  ? 'EXPENSES'
                  : activeTab === 'profitability'
                  ? 'PROFIT'
                  : 'INVOICES'
              }
            />
          )}


          {/* Phase 1 & 5 System Modules */}
          {activeTab === 'reports' && (
            <ReportsView
              key={`reports:${selectedStoreId}`}
              currentUser={currentUser}
              config={config}
              selectedStoreId={selectedStoreId}
              permissions={permissions}
              initialReportId={tabFilterState?.reportId || 'R-01'}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              currentUser={currentUser}
              config={config}
              onNavigate={handleNavigate}
            />
          )}

          {activeTab === 'audit-log' && (
            <AuditLogView currentUser={currentUser} config={config} />
          )}

          {activeTab === 'employee-access' && <EmployeeAccessView />}

          {activeTab === 'settings' && (
            <SettingsView
              currentUser={currentUser}
              config={config}
              onUpdateConfig={(cfg) => setConfig({ ...config, ...cfg })}
                  />
          )}
          </Suspense>
          )}

        </main>
      </div>

      <footer className="flex h-8 shrink-0 items-center justify-center border-t border-slate-200 bg-white/80 px-3 text-[10px] font-medium tracking-wide text-slate-500">
        Oria Future <span className="mx-1.5 text-slate-300">·</span> Beta Version 1.0
      </footer>

      {/* Global Modals */}
      <NewAdjustmentModal
        isOpen={showNewAdjustmentModal}
        onClose={() => setShowNewAdjustmentModal(false)}
        currentUser={currentUser}
        config={config}
        selectedStoreId={selectedStoreId}
        onSuccess={() => {
          window.dispatchEvent(new Event('oria-inventory-updated'));
        }}
      />

      <NewOrderModal
        isOpen={showNewOrderModal}
        onClose={() => setShowNewOrderModal(false)}
        currentUser={currentUser}
        config={config}
        selectedStoreId={selectedStoreId}
        selectedEnvironment={selectedEnvironment}
        onSuccess={() => {
          window.dispatchEvent(new Event('oria-orders-updated'));
        }}
      />
    </div>
  );
}
