import { SupabaseInventoryRepository } from '../../server/repositories/inventoryRepository';
import type { AuthContext } from '../types';
import { json } from '../http';

// PostgREST applies a server-side row cap (commonly 1,000). KPI totals must
// read every matching row in bounded pages rather than silently summing only
// the first response page.
async function fetchAllRows(query: any, pageSize = 500): Promise<{ data: any[] | null; error: any }> {
  const rows: any[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await query.range(from, from + pageSize - 1);
    if (page.error) return { data: null, error: page.error };
    const pageRows = page.data || [];
    rows.push(...pageRows);
    if (pageRows.length < pageSize) break;
  }
  return { data: rows, error: null };
}

function getDashboardDateRange(url: URL, period: string): { start: Date; endExclusive?: Date } | null {
  const startValue = url.searchParams.get('startDate');
  const endValue = url.searchParams.get('endDate');
  if (!startValue && !endValue) {
    if (period === 'CUSTOM') return null;
    const start = new Date();
    if (period === '7D') start.setDate(start.getDate() - 7);
    else if (period === '90D') start.setDate(start.getDate() - 90);
    else if (period === 'YTD') start.setMonth(0, 1);
    else start.setDate(start.getDate() - 30);
    return { start };
  }
  if (!startValue || !endValue || !/^\d{4}-\d{2}-\d{2}$/.test(startValue) || !/^\d{4}-\d{2}-\d{2}$/.test(endValue)) return null;
  const start = new Date(`${startValue}T00:00:00.000Z`);
  const end = new Date(`${endValue}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start.toISOString().slice(0, 10) !== startValue || end.toISOString().slice(0, 10) !== endValue || end < start) return null;
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, endExclusive: end };
}


export async function handleDashboardRoute(path: string, request: Request, url: URL, auth: AuthContext): Promise<Response | null> {
  if (path === '/dashboard/order-kpis' && request.method === 'GET') {
    const period = url.searchParams.get('period') || '30D';
    if (!['7D', '30D', '90D', 'YTD', 'CUSTOM'].includes(period)) return json({ error: 'Invalid dashboard period.' }, 400);
    const dateRange = getDashboardDateRange(url, period);
    if (!dateRange) return json({ error: 'Select a valid start and end date. The end date must not be earlier than the start date.' }, 400);
    const accountId = url.searchParams.get('accountId');
    const requestedEnvironment = url.searchParams.get('environment') || 'PRODUCTION';
    if (!['DEMO', 'SANDBOX', 'PRODUCTION'].includes(requestedEnvironment)) return json({ error: 'Invalid data environment.' }, 400);
    const dataEnvironment = requestedEnvironment as 'DEMO' | 'SANDBOX' | 'PRODUCTION';

    if (accountId && accountId !== 'ALL') {
      const { data: selectedAccount, error } = await auth.repositoryContext.supabase
        .from('marketplace_accounts').select('id,is_demo,environment')
        .eq('id', accountId).eq('organization_id', auth.organizationId).maybeSingle();
      if (error) throw error;
      if (!selectedAccount) return json({ error: 'The selected marketplace account was not found.' }, 404);
      const accountEnvironment = selectedAccount.is_demo ? 'DEMO' : selectedAccount.environment === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX';
      if (accountEnvironment !== dataEnvironment) return json({ error: 'The selected account does not belong to this data environment.' }, 400);
    }

    const start = dateRange.start;

    const applyOrderScope = (query: any) => {
      let scoped = query
        .eq('organization_id', auth.organizationId)
        .eq('data_environment', dataEnvironment);
      if (accountId && accountId !== 'ALL') scoped = scoped.eq('marketplace_account_id', accountId);
      if (auth.user.role === 'CLIENT_USER' && auth.user.clientId) scoped = scoped.eq('client_3pl_id', auth.user.clientId);
      return scoped;
    };

    const applyPeriodScope = (query: any) => {
      let scoped = applyOrderScope(query);
      if (dateRange!.endExclusive) scoped = scoped.lt('created_at', dateRange!.endExclusive.toISOString());
      return scoped;
    };
    const allTimeCountQuery = applyOrderScope(
      auth.repositoryContext.supabase.from('orders').select('id', { count: 'exact', head: true }),
    );
    const firstPeriodPageQuery = applyPeriodScope(
      auth.repositoryContext.supabase.from('orders')
        .select('status,total_minor,currency,created_at', { count: 'exact' })
        .gte('created_at', start.toISOString())
        .order('created_at', { ascending: false })
        .range(0, 499),
    );

    const [allTimeResult, firstPage] = await Promise.all([allTimeCountQuery, firstPeriodPageQuery]);
    if (allTimeResult.error || firstPage.error) {
      console.error('Dashboard order KPI query failed:', {
        allTimeCountError: allTimeResult.error?.message || null,
        firstPageError: firstPage.error?.message || null,
        organizationId: auth.organizationId,
        dataEnvironment,
      });
      throw new Error('Order KPI source records could not be loaded.');
    }

    // Read the selected period in bounded pages. Large accounts can have thousands
    // of orders in a date range; fetching every remaining page concurrently can
    // overload the database connection and make the whole summary unavailable.
    const periodCount = firstPage.count ?? (firstPage.data || []).length;
    const pageSize = 500;
    const orders = [...(firstPage.data || [])];
    for (let from = pageSize; from < periodCount; from += pageSize) {
      const page = await applyPeriodScope(
        auth.repositoryContext.supabase.from('orders')
          .select('status,total_minor,currency,created_at')
          .gte('created_at', start.toISOString())
          .order('created_at', { ascending: false })
          .range(from, Math.min(from + pageSize - 1, periodCount - 1)),
      );
      if (page.error) {
        console.error('Dashboard order KPI page failed:', {
          pageFrom: from,
          pageError: page.error.message,
          organizationId: auth.organizationId,
          dataEnvironment,
        });
        throw new Error('Order KPI pages could not be loaded.');
      }
      orders.push(...(page.data || []));
    }
    const activeOrders = orders.filter(row => !['CANCELLED', 'VOID', 'REFUNDED'].includes(String(row.status).toUpperCase()));
    const pendingOrders = orders.filter(row => ['NEW', 'PENDING', 'CONFIRMED', 'ALLOCATED', 'PICKED', 'PACKED'].includes(String(row.status).toUpperCase()));
    const currencyCounts = new Map<string, number>();
    for (const row of activeOrders) {
      const currency = String(row.currency || 'GBP').trim();
      currencyCounts.set(currency, (currencyCounts.get(currency) || 0) + 1);
    }
    const currency = [...currencyCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const revenueMinor = activeOrders
      .filter(row => String(row.currency || 'GBP').trim() === currency)
      .reduce((sum, row) => sum + Number(row.total_minor || 0), 0);

    return json({
      orderKpis: {
        totalOrders: allTimeResult.count ?? 0,
        periodOrders: activeOrders.length,
        pendingOrders: pendingOrders.length,
        revenueMinor,
        currency,
      },
    });
  }

  if (path === '/dashboard/kpis' && request.method === 'GET') {
    const period = url.searchParams.get('period') || '30D';
    const accountId = url.searchParams.get('accountId');
    const requestedEnvironment = url.searchParams.get('environment') || 'PRODUCTION';
    if (!['DEMO', 'SANDBOX', 'PRODUCTION'].includes(requestedEnvironment)) return json({ error: 'Invalid data environment.' }, 400);
    let dataEnvironment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = requestedEnvironment as 'DEMO' | 'SANDBOX' | 'PRODUCTION';
    if (accountId && accountId !== 'ALL') {
      const { data: selectedAccount, error: selectedAccountError } = await auth.repositoryContext.supabase
        .from('marketplace_accounts').select('id,is_demo,environment')
        .eq('id', accountId).eq('organization_id', auth.organizationId).maybeSingle();
      if (selectedAccountError) throw selectedAccountError;
      if (!selectedAccount) return json({ error: 'The selected marketplace account was not found.' }, 404);
      const accountEnvironment = selectedAccount.is_demo ? 'DEMO' : selectedAccount.environment === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX';
      if (accountEnvironment !== dataEnvironment) return json({ error: 'The selected account does not belong to this data environment.' }, 400);
    }
    const dateRange = getDashboardDateRange(url, period);
    if (!dateRange) return json({ error: 'Select a valid start and end date. The end date must not be earlier than the start date.' }, 400);
    const start = dateRange.start;
    const now = new Date();

    const storeScoped = Boolean(accountId && accountId !== 'ALL');
    const canViewInventory = auth.permissions.has('*') || auth.permissions.has('inventory.view');

    let ordersQuery = auth.repositoryContext.supabase
      .from('orders')
      .select('id,status,total_minor,currency,created_at,marketplace_account_id')
      .eq('organization_id', auth.organizationId)
      .eq('data_environment', dataEnvironment)
      .gte('created_at', start.toISOString());
    if (dateRange.endExclusive) ordersQuery = ordersQuery.lt('created_at', dateRange.endExclusive.toISOString());
    if (accountId && accountId !== 'ALL') ordersQuery = ordersQuery.eq('marketplace_account_id', accountId);
    if (auth.user.role === 'CLIENT_USER' && auth.user.clientId) ordersQuery = ordersQuery.eq('client_3pl_id', auth.user.clientId);

    const settingsQuery = auth.repositoryContext.supabase.from('system_settings').select('active_release_phase').eq('organization_id', auth.organizationId).maybeSingle();
    let allTimeOrdersQuery = auth.repositoryContext.supabase.from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', auth.organizationId)
      .eq('data_environment', dataEnvironment);
    if (accountId && accountId !== 'ALL') allTimeOrdersQuery = allTimeOrdersQuery.eq('marketplace_account_id', accountId);
    if (auth.user.role === 'CLIENT_USER' && auth.user.clientId) allTimeOrdersQuery = allTimeOrdersQuery.eq('client_3pl_id', auth.user.clientId);

    const [ordersResult, allTimeOrdersResult, productsResult, inventoryBalances, invoiceResult, expenseResult, settingsResult, payoutResult] = await Promise.all([
      fetchAllRows(ordersQuery.order('created_at', { ascending: true }).order('id', { ascending: true })),
      allTimeOrdersQuery,
      canViewInventory && !storeScoped
        ? (() => {
            let query = auth.repositoryContext.supabase.from('products').select('id,currency,low_stock_threshold,cost_price_minor') .eq('organization_id', auth.organizationId).eq('data_environment', dataEnvironment);
            if (auth.user.role === 'CLIENT_USER' && auth.user.clientId) query = query.eq('client_3pl_id', auth.user.clientId).eq('owner_type', 'CLIENT');
            return fetchAllRows(query.order('id', { ascending: true }));
          })()
        : Promise.resolve({ data: [], error: null }),
      canViewInventory && !storeScoped
        ? new SupabaseInventoryRepository(auth.repositoryContext).listBalances({
            client3plId: auth.user.clientId,
            onlyClientProducts: auth.user.role === 'CLIENT_USER',
          })
        : Promise.resolve([]),
      !storeScoped && auth.user.role !== 'CLIENT_USER' && (auth.permissions.has('*') || auth.permissions.has('finance.view'))
        ? fetchAllRows(auth.repositoryContext.supabase.from('invoices').select('invoice_type,recipient_type,total_minor,paid_amount_minor,currency,status,issue_date').eq('organization_id', auth.organizationId).eq('data_environment', dataEnvironment).order('id', { ascending: true }))
        : Promise.resolve({ data: [], error: null }),
      !storeScoped && auth.user.role !== 'CLIENT_USER' && (auth.permissions.has('*') || auth.permissions.has('finance.view'))
        ? fetchAllRows(auth.repositoryContext.supabase.from('expenses').select('amount_minor,currency,status').eq('organization_id', auth.organizationId).eq('data_environment', dataEnvironment).order('id', { ascending: true }))
        : Promise.resolve({ data: [], error: null }),
      settingsQuery,
      storeScoped
        ? fetchAllRows(auth.repositoryContext.supabase.from('marketplace_payouts')
            .select('net_payout_minor,total_fees_minor,refunds_minor,currency,status')
            .eq('organization_id', auth.organizationId).eq('marketplace_account_id', accountId).order('id', { ascending: true }))
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (ordersResult.error || allTimeOrdersResult.error || productsResult.error || invoiceResult.error || expenseResult.error || settingsResult.error || payoutResult.error) {
      throw new Error('Dashboard source records could not be loaded.');
    }
    let products = productsResult.data || [];
    let balances: any[] = inventoryBalances || [];
    let invoices = invoiceResult.data || [];
    let expenses = expenseResult.data || [];
    let storeFinanceAllocationCount = 0;
    let storeInventoryAllocationCount = 0;
    let storeInvoiceAllocationCount = 0;
    let storeExpenseAllocationCount = 0;

    if (storeScoped) {
      const { data: store, error: storeError } = await auth.repositoryContext.supabase
        .from('marketplace_accounts').select('id').eq('organization_id', auth.organizationId).eq('id', accountId).maybeSingle();
      if (storeError) throw storeError;
      if (!store) return json({ error: 'Marketplace store was not found in this organization.' }, 404);

      const [inventoryAllocationsResult, financeAllocationsResult] = await Promise.all([
        canViewInventory
          ? fetchAllRows(auth.repositoryContext.supabase.from('marketplace_inventory_allocations')
              .select('product_id,allocated_quantity,reserved_quantity')
              .eq('organization_id', auth.organizationId).eq('marketplace_account_id', accountId).order('product_id', { ascending: true }))
          : Promise.resolve({ data: [], error: null }),
        auth.permissions.has('*') || auth.permissions.has('finance.view')
          ? fetchAllRows(auth.repositoryContext.supabase.from('marketplace_finance_allocations')
              .select('source_type,source_id,amount_minor,currency')
              .eq('organization_id', auth.organizationId).eq('marketplace_account_id', accountId).order('id', { ascending: true }))
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (inventoryAllocationsResult.error || financeAllocationsResult.error) {
        throw new Error('Store inventory or finance allocations could not be loaded.');
      }

      const allocatedRows = inventoryAllocationsResult.data || [];
      storeInventoryAllocationCount = allocatedRows.length;
      const productIds = [...new Set(allocatedRows.map(row => row.product_id))];
      const productResult = productIds.length
        ? await fetchAllRows(auth.repositoryContext.supabase.from('products')
            .select('id,currency,low_stock_threshold,cost_price_minor')
            .eq('organization_id', auth.organizationId).eq('data_environment', dataEnvironment).in('id', productIds).order('id', { ascending: true }))
        : { data: [], error: null };
      if (productResult.error) throw productResult.error;
      products = productResult.data || [];
      const productByIdForAllocation = new Map(products.map(row => [row.id, row]));
      balances = allocatedRows.map(row => ({
        productId: row.product_id,
        onHand: Number(row.allocated_quantity || 0),
        reserved: Number(row.reserved_quantity || 0),
        available: Math.max(0, Number(row.allocated_quantity || 0) - Number(row.reserved_quantity || 0)),
        incoming: 0, damaged: 0, quarantined: 0, missing: 0, totalStock: Number(row.allocated_quantity || 0),
        weightedAverageCostMinor: productByIdForAllocation.get(row.product_id)?.cost_price_minor == null
          ? null : Number(productByIdForAllocation.get(row.product_id)?.cost_price_minor),
      }));

      const financeAllocations = financeAllocationsResult.data || [];
      storeFinanceAllocationCount = financeAllocations.length;
      const invoiceIds = [...new Set(financeAllocations.filter(row => row.source_type === 'INVOICE').map(row => row.source_id))];
      storeInvoiceAllocationCount = invoiceIds.length;
      const expenseIds = [...new Set(financeAllocations.filter(row => row.source_type === 'EXPENSE').map(row => row.source_id))];
      storeExpenseAllocationCount = expenseIds.length;
      const [storeInvoices, storeExpenses] = await Promise.all([
        invoiceIds.length
          ? fetchAllRows(auth.repositoryContext.supabase.from('invoices')
              .select('invoice_type,recipient_type,total_minor,paid_amount_minor,currency,status,issue_date,id')
              .eq('organization_id', auth.organizationId).in('id', invoiceIds).order('id', { ascending: true }))
          : Promise.resolve({ data: [], error: null }),
        expenseIds.length
          ? fetchAllRows(auth.repositoryContext.supabase.from('expenses')
              .select('amount_minor,currency,status,id')
              .eq('organization_id', auth.organizationId).in('id', expenseIds).order('id', { ascending: true }))
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (storeInvoices.error || storeExpenses.error) throw new Error('Store finance source records could not be loaded.');
      const invoiceAllocations = new Map(financeAllocations.filter(row => row.source_type === 'INVOICE').map(row => [row.source_id, Number(row.amount_minor)]));
      invoices = (storeInvoices.data || []).map(row => ({
        ...row,
        total_minor: Math.min(Number(row.total_minor || 0), invoiceAllocations.get(row.id) || 0),
        paid_amount_minor: Math.min(Number(row.paid_amount_minor || 0), invoiceAllocations.get(row.id) || 0),
      }));
      const expenseAllocations = new Map(financeAllocations.filter(row => row.source_type === 'EXPENSE').map(row => [row.source_id, Number(row.amount_minor)]));
      expenses = (storeExpenses.data || []).map(row => ({
        ...row, amount_minor: Math.min(Number(row.amount_minor || 0), expenseAllocations.get(row.id) || 0),
      }));
    }

    const environmentProductIds = new Set(products.map((product: any) => product.id));
    balances = balances.filter((balance: any) => environmentProductIds.has(balance.productId));
    const orders = ordersResult.data || [];
    const activeOrders = orders.filter(row => !['CANCELLED', 'VOID', 'REFUNDED'].includes(String(row.status).toUpperCase()));
    const pendingOrders = orders.filter(row => ['NEW', 'PENDING', 'CONFIRMED', 'ALLOCATED', 'PICKED', 'PACKED'].includes(String(row.status).toUpperCase()));
    const currencies = new Map();
    for (const row of activeOrders) {
      const currency = String(row.currency || 'GBP').trim();
      currencies.set(currency, (currencies.get(currency) || 0) + 1);
    }
    const productCurrencyCounts = new Map();
    for (const product of products) {
      const productCurrency = String(product.currency || 'GBP').trim();
      productCurrencyCounts.set(productCurrency, (productCurrencyCounts.get(productCurrency) || 0) + 1);
    }
    const currency = [...currencies.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
      || [...productCurrencyCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
      || 'GBP';
    const revenueMinor = activeOrders.filter(row => String(row.currency || 'GBP').trim() === currency)
      .reduce((sum, row) => sum + Number(row.total_minor || 0), 0);
    const storePayouts = (payoutResult.data || []).filter(row => String(row.currency || '').trim() === currency);
    const netPayoutMinor = storePayouts.reduce((sum, row) => sum + Number(row.net_payout_minor || 0), 0);
    const marketplaceFeesMinor = storePayouts.reduce((sum, row) => sum + Number(row.total_fees_minor || 0), 0);
    const marketplaceRefundsMinor = storePayouts.reduce((sum, row) => sum + Number(row.refunds_minor || 0), 0);
    const storeAllocatedExpensesMinor = expenses.filter(row => String(row.currency || '').trim() === currency)
      .reduce((sum, row) => sum + Number(row.amount_minor || 0), 0);
    const productById = new Map(products.map(product => [product.id, product]));
    const productsMissingLowStockThreshold = products.filter(product =>
      product.low_stock_threshold == null || !Number.isFinite(Number(product.low_stock_threshold))
    ).length;
    const lowStockItems = productsMissingLowStockThreshold > 0 ? null : balances.filter(balance =>
      Number(balance.available || 0) <= Number(productById.get(balance.productId)?.low_stock_threshold)
    ).length;
    const totalStockUnits = balances.reduce((sum, balance) => sum + Number(balance.onHand || 0), 0);
    const inventoryHasUncostedStock = balances.some(balance => {
      const product = productById.get(balance.productId);
      const quantity = Number(balance.onHand || 0);
      if (quantity <= 0 || String(product?.currency || 'GBP').trim() !== currency) return false;
      const unitCost = balance.weightedAverageCostMinor ?? product?.cost_price_minor;
      return unitCost == null || !Number.isFinite(Number(unitCost));
    });
    const inventoryValueMinor = inventoryHasUncostedStock ? null : balances.reduce((sum, balance) => {
      const product = productById.get(balance.productId);
      if (String(product?.currency || 'GBP').trim() !== currency) return sum;
      const unitCost = balance.weightedAverageCostMinor ?? product?.cost_price_minor;
      return sum + Number(balance.onHand || 0) * Number(unitCost);
    }, 0);
    
    const outstandingForCurrency = (row: any) =>
      String(row.currency || '').trim() === currency
      && !['PAID', 'VOID', 'DRAFT'].includes(String(row.status).toUpperCase())
      ? Math.max(0, Number(row.total_minor || 0) - Number(row.paid_amount_minor || 0))
      : 0;
    const supplierPayablesMinor = invoices
      .filter(row => row.recipient_type === 'SUPPLIER')
      .reduce((sum, row) => sum + outstandingForCurrency(row), 0);
    const clientReceivablesMinor = invoices
      .filter(row => row.recipient_type === 'CLIENT')
      .reduce((sum, row) => sum + outstandingForCurrency(row), 0);
    const storageRevenueMinor = invoices
      .filter(row => row.invoice_type === 'STORAGE'
        && String(row.currency || '').trim() === currency
        && !['DRAFT', 'VOID'].includes(String(row.status).toUpperCase())
        && String(row.issue_date || '') >= start.toISOString().slice(0, 10)
        && String(row.issue_date || '') <= now.toISOString().slice(0, 10))
      .reduce((sum, row) => sum + Number(row.total_minor || 0), 0);
    const outstandingPaymentsMinor = invoices
      .filter(row => !['PAID', 'VOID', 'DRAFT'].includes(String(row.status).toUpperCase()))
      .reduce((sum, row) => sum + outstandingForCurrency(row), 0);
    return json({ kpis: {
      totalOrders: allTimeOrdersResult.count ?? 0,
      periodOrders: activeOrders.length,
      pendingOrders: pendingOrders.length,
      revenueMinor,
      lowStockItems: storeScoped && storeInventoryAllocationCount === 0 ? null : lowStockItems,
      productsMissingLowStockThreshold,
      totalStockUnits: storeScoped && storeInventoryAllocationCount === 0 ? null : totalStockUnits,
      inventoryValueMinor: storeScoped && storeInventoryAllocationCount === 0 ? null : inventoryValueMinor,
      supplierPayablesMinor: storeScoped && storeInvoiceAllocationCount === 0 ? null : supplierPayablesMinor,
      clientReceivablesMinor: storeScoped && storeInvoiceAllocationCount === 0 ? null : clientReceivablesMinor,
      storageRevenueMinor: storeScoped && storeInvoiceAllocationCount === 0 ? null : storageRevenueMinor,
      outstandingPaymentsMinor: storeScoped && storeInvoiceAllocationCount === 0 ? null : outstandingPaymentsMinor,
      storeFinanceAllocationCount,
      storeInventoryAllocationCount,
      storeInvoiceAllocationCount,
      storeExpenseAllocationCount,
      netPayoutMinor: storeScoped ? netPayoutMinor : null,
      marketplaceFeesMinor: storeScoped ? marketplaceFeesMinor : null,
      marketplaceRefundsMinor: storeScoped ? marketplaceRefundsMinor : null,
      storeAllocatedExpensesMinor: storeScoped ? storeAllocatedExpensesMinor : null,
      payoutCount: storeScoped ? storePayouts.length : null,
      storeScoped,
      currency,
      activePhase: settingsResult.data?.active_release_phase || 'ALL',
    }, userRole: auth.user.role, dataCoverage: {
      financeInvoices: invoices.length,
      expenseRecords: expenses.length,
      storeInventoryAllocationCount,
      storeInvoiceAllocationCount,
    } });
  }

  if (path === '/dashboard/charts' && request.method === 'GET') {
    const chartRange = getDashboardDateRange(url, '7D');
    if (!chartRange) return json({ error: 'Select a valid start and end date. The end date must not be earlier than the start date.' }, 400);
    const since = chartRange.start;
    const accountId = url.searchParams.get('accountId');
    const requestedEnvironment = url.searchParams.get('environment') || 'PRODUCTION';
    if (!['DEMO', 'SANDBOX', 'PRODUCTION'].includes(requestedEnvironment)) return json({ error: 'Invalid data environment.' }, 400);
    let dataEnvironment: 'DEMO' | 'SANDBOX' | 'PRODUCTION' = requestedEnvironment as 'DEMO' | 'SANDBOX' | 'PRODUCTION';
    if (accountId && accountId !== 'ALL') {
      const { data: selectedAccount, error: selectedAccountError } = await auth.repositoryContext.supabase
        .from('marketplace_accounts').select('id,is_demo,environment')
        .eq('id', accountId).eq('organization_id', auth.organizationId).maybeSingle();
      if (selectedAccountError) throw selectedAccountError;
      if (!selectedAccount) return json({ error: 'The selected marketplace account was not found.' }, 404);
      const accountEnvironment = selectedAccount.is_demo ? 'DEMO' : selectedAccount.environment === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX';
      if (accountEnvironment !== dataEnvironment) return json({ error: 'The selected account does not belong to this data environment.' }, 400);
    }
    const storeScoped = Boolean(accountId && accountId !== 'ALL');
    const canViewInventory = auth.permissions.has('*') || auth.permissions.has('inventory.view');
    const buildChartOrdersQuery = () => {
      let query = auth.repositoryContext.supabase.from('orders')
        .select('id,status,total_minor,currency,created_at', { count: 'exact' })
        .eq('organization_id', auth.organizationId)
        .eq('data_environment', dataEnvironment)
        .gte('created_at', since.toISOString());
      if (chartRange.endExclusive) query = query.lt('created_at', chartRange.endExclusive.toISOString());
      if (accountId && accountId !== 'ALL') query = query.eq('marketplace_account_id', accountId);
      if (auth.user.role === 'CLIENT_USER' && auth.user.clientId) query = query.eq('client_3pl_id', auth.user.clientId);
      return query;
    };
    const chartPageSize = 500;
    const firstChartPage = await buildChartOrdersQuery().order('created_at', { ascending: false }).range(0, chartPageSize - 1);
    if (firstChartPage.error) {
      console.error('Dashboard chart first-page query failed:', {
        message: firstChartPage.error.message,
        code: firstChartPage.error.code,
        details: firstChartPage.error.details,
        hint: firstChartPage.error.hint,
        organizationId: auth.organizationId,
        accountId: accountId || 'ALL',
        dataEnvironment,
      });
      throw new Error('Dashboard chart records could not be loaded.');
    }
    const chartOrderCount = firstChartPage.count ?? (firstChartPage.data || []).length;
    const chartOrders = [...(firstChartPage.data || [])];
    // Fetch the remaining records sequentially in bounded pages. Avoid a burst
    // of concurrent PostgREST requests for high-volume seller accounts.
    for (let from = chartPageSize; from < chartOrderCount; from += chartPageSize) {
      const page = await buildChartOrdersQuery()
        .order('created_at', { ascending: false })
        .range(from, Math.min(from + chartPageSize - 1, chartOrderCount - 1));
      if (page.error) {
        console.error('Dashboard chart page query failed:', {
          pageFrom: from,
          message: page.error.message,
          code: page.error.code,
          details: page.error.details,
          hint: page.error.hint,
          organizationId: auth.organizationId,
          accountId: accountId || 'ALL',
          dataEnvironment,
        });
        throw new Error('Dashboard chart order pages could not be loaded.');
      }
      chartOrders.push(...(page.data || []));
    }
    const [balances, environmentProducts] = await Promise.all([
      canViewInventory && !storeScoped
        ? new SupabaseInventoryRepository(auth.repositoryContext).listBalances({
            client3plId: auth.user.clientId,
            onlyClientProducts: auth.user.role === 'CLIENT_USER',
          })
        : Promise.resolve([]),
      canViewInventory ? auth.repositoryContext.supabase.from('products').select('id').eq('organization_id', auth.organizationId).eq('data_environment', dataEnvironment) : Promise.resolve({ data: [], error: null }),
    ]);
    const environmentProductIds = new Set((environmentProducts.data || []).map((row: any) => row.id));
    let chartBalances: any[] = (balances || []).filter((row: any) => environmentProductIds.has(row.productId));
    if (storeScoped && canViewInventory) {
      const { data: allocations, error: allocationError } = await auth.repositoryContext.supabase
        .from('marketplace_inventory_allocations')
        .select('allocated_quantity,reserved_quantity')
        .eq('organization_id', auth.organizationId)
        .eq('marketplace_account_id', accountId)
        .in('product_id', [...environmentProductIds]);
      if (allocationError) throw allocationError;
      chartBalances = (allocations || []).map(row => ({
        onHand: Number(row.allocated_quantity || 0),
        reserved: Number(row.reserved_quantity || 0),
        available: Math.max(0, Number(row.allocated_quantity || 0) - Number(row.reserved_quantity || 0)),
        incoming: 0, damaged: 0, quarantined: 0,
      }));
    }
    const trendDayCount = chartRange.endExclusive
      ? Math.min(31, Math.max(1, Math.ceil((chartRange.endExclusive.getTime() - since.getTime()) / 86400000)))
      : 7;
    const days = Array.from({ length: trendDayCount }, (_, index) => {
      const date = new Date(since);
      date.setUTCDate(since.getUTCDate() + index);
      return date.toISOString().slice(5, 10);
    });
    const chartCurrencyCounts = new Map();
    for (const row of chartOrders) {
      const currency = String(row.currency || 'GBP').trim();
      chartCurrencyCounts.set(currency, (chartCurrencyCounts.get(currency) || 0) + 1);
    }
    const chartCurrency = [...chartCurrencyCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'GBP';
    const trend = days.map(date => {
      const rows = (chartOrders).filter(row =>
        String(row.created_at).slice(5, 10) === date && String(row.currency || 'GBP').trim() === chartCurrency
      );
      return { date, orders: rows.length, revenue: rows.reduce((sum, row) => sum + Number(row.total_minor || 0), 0) / 100 };
    });
    const statusCounts: Record<string, number> = {};
    for (const row of chartOrders) statusCounts[String(row.status)] = (statusCounts[String(row.status)] || 0) + 1;
    const currencyOrderIds = (chartOrders)
      .filter(row => String(row.currency || 'GBP').trim() === chartCurrency)
      .slice(0, 1000)
      .map(row => row.id);
    const itemResult = currencyOrderIds.length
      ? await auth.repositoryContext.supabase.from('order_items')
          .select('sku,product_name,quantity,total_price_minor')
          .eq('organization_id', auth.organizationId)
          .in('order_id', currencyOrderIds)
      : { data: [], error: null };
    if (itemResult.error) throw new Error('Dashboard top SKU records could not be loaded.');
    const skuTotals = new Map<string, { sku: string; name: string; units: number; revenueMinor: number }>();
    for (const item of itemResult.data || []) {
      const sku = String(item.sku || '');
      const current = skuTotals.get(sku) || { sku, name: String(item.product_name || sku), units: 0, revenueMinor: 0 };
      current.units += Number(item.quantity || 0);
      current.revenueMinor += Number(item.total_price_minor || 0);
      skuTotals.set(sku, current);
    }
    const topSkus = [...skuTotals.values()]
      .sort((a, b) => b.revenueMinor - a.revenueMinor)
      .slice(0, 5)
      .map(item => ({ sku: item.sku, name: item.name, units: item.units, revenue: item.revenueMinor / 100 }));
    const stockByState = chartBalances.reduce((acc: Record<string, number>, row: any) => {
      acc.available = (acc.available || 0) + Number(row.available || 0);
      acc.reserved = (acc.reserved || 0) + Number(row.reserved || 0);
      acc.onHand = (acc.onHand || 0) + Number(row.onHand || 0);
      acc.incoming = (acc.incoming || 0) + Number(row.incoming || 0);
      acc.damaged = (acc.damaged || 0) + Number(row.damaged || 0);
      acc.quarantined = (acc.quarantined || 0) + Number(row.quarantined || 0);
      return acc;
    }, {});
    return json({ trend, statusCounts, stockByState: canViewInventory ? stockByState : null, topSkus, inventoryAvailable: canViewInventory, storeScoped });
  }


  return null;
}
