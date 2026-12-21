import React, { useState } from 'react';
import {
  Search,
  Bell,
  RefreshCw,
  Plus,
  ShieldCheck,
  Building,
  UserCheck,
  AlertTriangle,
  CheckCircle,
  ExternalLink,
  Menu,
  X,
  Moon,
  Sun,
} from 'lucide-react';
import { User, NotificationItem, SystemConfig } from '../types';

interface NavbarProps {
  currentUser: User;
  organizationName: string;
  onSignOut: () => void;
  config: SystemConfig;
  onUpdateConfig: (cfg: Partial<SystemConfig>) => void;
  notifications: NotificationItem[];
  unreadNotificationCount: number;
  onDismissNotification: (id: string) => void;
  onOpenNotificationMenu: () => void;
  onNavigate: (tab: any) => void;
  onOpenNewAdjustment: () => void;
  onOpenNewOrder: () => void;
  onTriggerSync: () => void;
  isSyncing: boolean;
  canSyncEbay: boolean;
  marketplaceAccounts: any[];
  canAdjustStock: boolean;
  canCreateOrder: boolean;
  canManageSettings: boolean;
  globalSearch: string;
  setGlobalSearch: (s: string) => void;
  selectedStoreId?: string;
  selectedEnvironment: 'DEMO' | 'SANDBOX' | 'PRODUCTION';
  onEnvironmentChange: (environment: 'DEMO' | 'SANDBOX' | 'PRODUCTION') => void;
  onStoreChange?: (storeId: string) => void;
  onOpenNavigation: () => void;
  onSearchOpen: () => void;
  searchDropdown?: React.ReactNode;
  isMobileNavigationOpen: boolean;
  isDarkTheme: boolean;
  onToggleTheme: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  organizationName,
  onSignOut,
  config,
  onUpdateConfig,
  notifications,
  unreadNotificationCount,
  onDismissNotification,
  onOpenNotificationMenu,
  onNavigate,
  onOpenNewAdjustment,
  onOpenNewOrder,
  onTriggerSync,
  isSyncing,
  canSyncEbay,
  marketplaceAccounts,
  canAdjustStock,
  canCreateOrder,
  canManageSettings,
  globalSearch,
  setGlobalSearch,
  selectedStoreId = 'ALL',
  selectedEnvironment,
  onEnvironmentChange,
  onStoreChange,
  onOpenNavigation,
  onSearchOpen,
  searchDropdown,
  isMobileNavigationOpen,
  isDarkTheme,
  onToggleTheme,
}) => {

  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [showPhaseMenu, setShowPhaseMenu] = useState(false);

  const unreadNotifications = notifications.filter((n) => !n.isRead && !n.isDismissed);

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'SUPER_ADMIN':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-purple-100 text-purple-800 border border-purple-200">Super Admin</span>;
      case 'OPS_MANAGER':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-200">Ops Manager</span>;
      case 'WAREHOUSE_STAFF':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">Warehouse Staff</span>;
      case 'FINANCE_USER':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">Finance User</span>;
      case 'CLIENT_USER':
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-indigo-100 text-indigo-800 border border-indigo-200">3PL Client User</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-xs font-semibold bg-gray-100 text-gray-800 border border-gray-200">Viewer</span>;
    }
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-gray-200 bg-white shadow-sm">
      {/* Main Navigation Bar */}
      <div className="mx-auto flex min-h-14 w-full max-w-none flex-nowrap items-center justify-between gap-x-1 px-2 py-1.5 sm:gap-x-3 sm:px-5 sm:py-2 xl:gap-x-3 xl:px-4">
        {/* Brand / Logo */}
        <div className="flex min-w-0 shrink-0 items-center space-x-1 sm:space-x-3 cursor-pointer" onClick={() => onNavigate('dashboard')}>
          <button type="button" onClick={(event) => { event.stopPropagation(); onOpenNavigation(); }} aria-label={isMobileNavigationOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={isMobileNavigationOpen} aria-controls="oria-mobile-navigation" className="lg:hidden inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:mr-1 sm:h-9 sm:w-9">{isMobileNavigationOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-base font-bold text-white shadow-sm sm:h-9 sm:w-9 sm:text-lg">
            O
          </div>
          <div>
            <div className="flex min-w-0 items-center space-x-2">
              <span className="whitespace-nowrap text-xs font-bold tracking-tight text-gray-900 sm:text-lg">Oria</span>
            </div>
          </div>
        </div>

        {/* Global Search Bar (FR-SRCH-01) & Global Store Filter */}
        <div className="relative z-20 flex min-w-0 shrink items-center justify-end gap-1 sm:gap-2 xl:w-[420px] xl:flex-none xl:flex-nowrap">
          <div className="relative z-20 min-w-0 w-auto sm:w-full sm:max-w-md sm:flex-1 xl:w-[150px] xl:flex-none xl:max-w-[150px]">
            <button type="button" onClick={onSearchOpen} aria-label="Open global search" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 sm:hidden"><Search className="h-4 w-4" /></button>
            <Search className="absolute left-3 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-gray-400 sm:block" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              onFocus={onSearchOpen}
              onClick={onSearchOpen}
              placeholder="Global Search (Orders, SKUs, Tracking #, Buyers)..."
              className="hidden h-9 w-full rounded-full border border-slate-200 bg-slate-50 pl-9 pr-4 text-[13px] text-slate-700 shadow-sm transition placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100 sm:block"
            />
            {searchDropdown}
          </div>

          <div className="w-[92px] min-w-0 shrink-0 sm:w-48 xl:w-[190px]">
            <select
              value={selectedStoreId}
              onChange={(e) => {
                const accountId = e.target.value;
                if (accountId === 'ALL') {
                  onStoreChange && onStoreChange('ALL');
                  return;
                }
                const account = marketplaceAccounts.find((item) => item.id === accountId);
                if (account) {
                  onEnvironmentChange(account.isDemo ? 'DEMO' : account.environment);
                }
                onStoreChange && onStoreChange(accountId);
              }}
              aria-label="All Accounts or an individual seller account"
              title="View all seller accounts together or select one seller account"
              className="h-8 w-full truncate rounded-lg border border-slate-300 bg-slate-50 px-1.5 text-[10px] font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer sm:h-auto sm:px-2.5 sm:py-2 sm:text-xs"
            >
              <option value="ALL">All Accounts</option>
              {marketplaceAccounts.filter((account) => !account.isDemo && account.environment === 'PRODUCTION').map((account) => (
                <option key={account.id} value={account.id}>{account.name} ({account.marketplace})</option>
              ))}
              {marketplaceAccounts.filter((account) => !account.isDemo && account.environment === 'PRODUCTION').length === 0 && <option value="ALL" disabled>No seller accounts available</option>}
            </select>
          </div>
        </div>


        {/* Action Controls & Role Switcher */}
        <div className="flex min-w-0 shrink-0 flex-nowrap items-center justify-end gap-0.5 sm:gap-2 xl:gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDarkTheme ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-pressed={isDarkTheme}
            title={isDarkTheme ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 text-slate-600 transition hover:bg-slate-100 hover:text-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:h-9 sm:w-9"
          >
            {isDarkTheme ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
          </button>
          {/* Quick Actions */}
          {canSyncEbay && <button
            onClick={onTriggerSync}
            disabled={isSyncing}
            title="Poll eBay Accounts for New Orders"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Sync eBay'}</span>
          </button>}

          {(canAdjustStock || canCreateOrder) && (
            <div className="hidden sm:flex items-center space-x-2">
              {canAdjustStock && <button
                onClick={onOpenNewAdjustment}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md hover:bg-indigo-100 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adjust Stock</span>
              </button>}

              {canCreateOrder && <button
                onClick={onOpenNewOrder}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 shadow-xs transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Order</span>
              </button>}
            </div>
          )}

          {/* Notifications Center Bell */}
          <div className="relative shrink-0">
            <button
              onClick={() => { const opening = !showNotifMenu; setShowNotifMenu(opening); if (opening) onOpenNotificationMenu(); }}
              className="relative inline-flex h-8 w-8 items-center justify-center text-gray-500 hover:text-gray-700 rounded-md hover:bg-gray-100 focus:outline-none sm:h-9 sm:w-9"
              title="Live eBay Order Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadNotificationCount > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 bg-rose-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                  {unreadNotificationCount > 500 ? '500+' : unreadNotificationCount}
                </span>
              )}
            </button>

            {showNotifMenu && (
              <div className="fixed right-2 top-[7.5rem] z-[70] w-[min(24rem,calc(100vw-1rem))] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-96">
                <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-3 sm:px-4">
                  <span className="min-w-0 text-[11px] font-bold text-gray-800 uppercase tracking-wider">
                    New eBay Orders
                  </span>
                  <button
                    onClick={() => {
                      onNavigate('notifications');
                      setShowNotifMenu(false);
                    }}
                    className="text-xs text-indigo-600 hover:underline"
                  >
                    View All
                  </button>
                </div>

                <div className="max-h-[min(70dvh,28rem)] overflow-y-auto overscroll-contain divide-y divide-gray-100">
                  {notifications.length === 0 ? (
                    <div className="p-4 text-center text-xs text-gray-500">No new live eBay order alerts.</div>
                  ) : (
                    notifications.slice(0, 10).map((n) => (
                      <div key={n.id} className="p-3 text-xs hover:bg-gray-50 break-words">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-gray-900">{n.title}</span>
                          <button
                            onClick={() => onDismissNotification(n.id)}
                            className="text-[10px] text-gray-400 hover:text-gray-600"
                          >
                            Dismiss
                          </button>
                        </div>
                        <p className="text-gray-600 mt-0.5 line-clamp-2">{n.message}</p>
                        {n.referenceUrl && (
                          <button
                            onClick={() => {
                              setShowNotifMenu(false);
                              onNavigate(n.referenceUrl?.replace('/', '') || 'dashboard');
                            }}
                            className="mt-1 text-[11px] text-indigo-600 hover:underline font-medium flex items-center gap-1"
                          >
                            <span>Inspect record</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 px-1 py-1 sm:gap-2 sm:px-3">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-semibold text-white sm:h-7 sm:w-7">{currentUser.name.charAt(0).toUpperCase()}</div>
            <div className="hidden sm:block text-left">
              <div className="text-xs font-semibold text-gray-900">{currentUser.name}</div>
              <div className="text-[10px] text-gray-500">{currentUser.email}</div>
            </div>
            <span className="hidden sm:inline-flex">{getRoleBadge(currentUser.role)}</span>
            <button onClick={onSignOut} className="ml-0.5 whitespace-nowrap rounded-md px-1 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-200 sm:px-2 sm:text-xs">Exit</button>
          </div>
        </div>
      </div>
    </header>
  );
};
