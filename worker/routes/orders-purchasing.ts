import type { AuthContext } from '../types';
import { json } from '../http';
import { SupabaseOrderRepository } from '../../server/repositories/orderRepository';
import { SupabasePurchasingRepository } from '../../server/repositories/purchasingRepository';

async function resolveDataEnvironment(_auth: AuthContext, _url: URL): Promise<'PRODUCTION'> {
  // This ERP workflow is currently production-only. Ignore legacy account/environment selectors.
  return 'PRODUCTION';
}



export async function handleOrderPurchasingRoute(path: string, request: Request, url: URL, auth: AuthContext): Promise<Response | null> {
  if (path === '/orders/count' && request.method === 'GET') {
    let query = auth.repositoryContext.supabase.from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', auth.organizationId)
      .eq('data_environment', await resolveDataEnvironment(auth, url));
    const accountId = url.searchParams.get('accountId');
    if (accountId && accountId !== 'ALL') query = query.eq('marketplace_account_id', accountId);
    if (auth.user.role === 'CLIENT_USER') {
      if (!auth.user.clientId) return json({ count: 0 });
      query = query.eq('client_3pl_id', auth.user.clientId);
    }
    const { count, error } = await query;
    if (error) throw new Error('Order count could not be loaded for this workspace.');
    return json({ count: count ?? 0 });
  }

  if (path === '/orders' && request.method === 'GET') {
    const limitParam = url.searchParams.get('limit');
    const offsetParam = url.searchParams.get('offset');
    const limit = limitParam === null ? undefined : Number(limitParam);
    const offset = offsetParam === null ? undefined : Number(offsetParam);
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > 250)) {
      return json({ error: 'Order page limit must be between 1 and 250.' }, 400);
    }
    if (offset !== undefined && limit === undefined) {
      return json({ error: 'An order page limit is required when an offset is provided.' }, 400);
    }
    if (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)) {
      return json({ error: 'Order page offset must be between 0 and 100000.' }, 400);
    }
    const repository = new SupabaseOrderRepository(auth.repositoryContext);
    const isClientUser = auth.user.role === 'CLIENT_USER';
    const orders = await repository.listOrders({
      status: url.searchParams.get('status') || undefined,
      accountId: url.searchParams.get('accountId') || undefined,
      dataEnvironment: await resolveDataEnvironment(auth, url),
      search: url.searchParams.get('search') || undefined,
      limit,
      offset,
      client3plId: auth.user.clientId,
      onlyClientOrders: isClientUser,
    });
    return json({ orders });
  }

  const orderDetailMatch = path.match(/^\/orders\/([^/]+)$/);
  if (orderDetailMatch && request.method === 'GET') {
    const result = await new SupabaseOrderRepository(auth.repositoryContext).getOrder(orderDetailMatch[1], {
      client3plId: auth.user.clientId,
      onlyClientOrders: auth.user.role === 'CLIENT_USER',
      includeRawPayload: auth.user.role === 'SUPER_ADMIN',
    });
    return result ? json(result) : json({ error: 'Order not found in this workspace.' }, 404);
  }

  const orderEditMatch = path.match(/^\/orders\/([^/]+)$/);
  if (orderEditMatch && request.method === 'PUT') {
    if (auth.user.role === 'CLIENT_USER') return json({ error: 'Client users cannot edit workspace orders.' }, 403);
    const body = await request.json() as Record<string, unknown>;
    const { error } = await auth.repositoryContext.supabase.rpc('update_workspace_order', {
      p_organization_id: auth.organizationId,
      p_order_id: orderEditMatch[1],
      p_order: body,
    });
    if (error) throw new Error(error.message || 'Order could not be updated.');
    const result = await new SupabaseOrderRepository(auth.repositoryContext).getOrder(orderEditMatch[1], {
      includeRawPayload: auth.user.role === 'SUPER_ADMIN',
    });
    return result ? json({ order: result.order }) : json({ error: 'Updated order could not be reloaded.' }, 500);
  }

  if (path === '/orders' && request.method === 'POST') {
    if (auth.user.role === 'CLIENT_USER') return json({ error: 'Client users cannot create workspace orders.' }, 403);
    const body = await request.json() as Record<string, unknown>;
    body.dataEnvironment = await resolveDataEnvironment(auth, url);
    const order = await new SupabaseOrderRepository(auth.repositoryContext).createOrder(body);
    return json({ order }, 201);
  }

  const orderTransitionMatch = path.match(/^\/orders\/([^/]+)\/transition$/);
  if (orderTransitionMatch && request.method === 'POST') {
    if (auth.user.role === 'CLIENT_USER') return json({ error: 'Client users cannot transition workspace orders.' }, 403);
    const body = await request.json() as Record<string, unknown>;
    if (typeof body.targetStatus !== 'string' || !body.targetStatus.trim()) {
      return json({ error: 'A target order status is required.' }, 400);
    }
    const order = await new SupabaseOrderRepository(auth.repositoryContext).transitionOrder(
      orderTransitionMatch[1],
      body.targetStatus as any,
      {
        carrier: typeof body.carrier === 'string' ? body.carrier : undefined,
        trackingNumber: typeof body.trackingNumber === 'string' ? body.trackingNumber : undefined,
        note: typeof body.note === 'string' ? body.note : undefined,
      },
    );
    return json({ order });
  }

  if (path === '/suppliers' && request.method === 'GET') {
    const suppliers = await new SupabasePurchasingRepository(auth.repositoryContext).listSuppliers(url.searchParams.get('accountId') || undefined, await resolveDataEnvironment(auth, url));
    return json({ suppliers });
  }

  if (path === '/suppliers' && request.method === 'POST') {
    const body = await request.json() as Record<string, unknown>;
    const dataEnvironment = await resolveDataEnvironment(auth, url);
    const supplier = await new SupabasePurchasingRepository(auth.repositoryContext).createSupplier({
      name: String(body.name || ''),
      code: String(body.code || ''),
      contactName: typeof body.contactName === 'string' ? body.contactName : undefined,
      email: typeof body.email === 'string' ? body.email : undefined,
      phone: typeof body.phone === 'string' ? body.phone : undefined,
      paymentTermsDays: Number(body.paymentTermsDays),
      currency: String(body.currency || ''),
      leadTimeDays: Number(body.leadTimeDays),
      dataEnvironment,
    });
    return json({ supplier }, 201);
  }

  if (path === '/purchase-orders' && request.method === 'POST') {
    const body = await request.json() as Record<string, unknown>;
    if (typeof body.idempotencyKey !== 'string' || !body.idempotencyKey.trim()) {
      return json({ error: 'An idempotency key is required to create a purchase order.' }, 400);
    }
    const dataEnvironment = await resolveDataEnvironment(auth, url);
    const supplierId = typeof body.supplierId === 'string' ? body.supplierId : '';
    const { data: supplier, error: supplierError } = await auth.repositoryContext.supabase.from('suppliers')
      .select('id,data_environment').eq('id', supplierId).eq('organization_id', auth.organizationId).maybeSingle();
    if (supplierError) throw supplierError;
    if (!supplier || supplier.data_environment !== dataEnvironment) return json({ error: 'The selected supplier belongs to a different data environment.' }, 400);
    const purchaseOrder = await new SupabasePurchasingRepository(auth.repositoryContext).createProductionPurchaseOrder(body, body.idempotencyKey);
    return json({ purchaseOrder }, 201);
  }

  const purchaseOrderActionMatch = path.match(/^\/purchase-orders\/([^/]+)\/(approve|receive)$/);
  if (purchaseOrderActionMatch && request.method === 'POST') {
    const repository = new SupabasePurchasingRepository(auth.repositoryContext);
    const { data: scopedPurchaseOrder, error: scopeError } = await auth.repositoryContext.supabase.from('purchase_orders')
      .select('id').eq('id', purchaseOrderActionMatch[1]).eq('organization_id', auth.organizationId)
      .eq('data_environment', 'PRODUCTION').maybeSingle();
    if (scopeError) throw scopeError;
    if (!scopedPurchaseOrder) return json({ error: 'Production purchase order was not found in this workspace.' }, 404);
    if (purchaseOrderActionMatch[2] === 'approve') {
      const purchaseOrder = await repository.approvePurchaseOrder(purchaseOrderActionMatch[1]);
      return json({ purchaseOrder });
    }
    const body = await request.json() as Record<string, unknown>;
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100 || typeof body.idempotencyKey !== 'string' || body.idempotencyKey.trim().length < 16 || body.idempotencyKey.trim().length > 128) {
      return json({ error: 'Receipt items and an idempotency key are required.' }, 400);
    }
    const result = await repository.receivePurchaseOrder(
      purchaseOrderActionMatch[1],
      body.items as Array<{ productId: string; receivedQty: number; damagedQty: number; locationId?: string }>,
      typeof body.discrepancyNote === 'string' ? body.discrepancyNote : undefined,
      body.idempotencyKey,
    );
    return json(result, 201);
  }

  if (path === '/supplier-invoices' && request.method === 'GET') {
    if (auth.user.role === 'CLIENT_USER') return json({ error: 'Client users cannot view supplier invoices.' }, 403);
    const { data: invoices, error } = await auth.repositoryContext.supabase
      .from('supplier_invoices')
      .select('*')
      .eq('organization_id', auth.organizationId)
      .eq('data_environment', 'PRODUCTION')
      .order('invoice_date', { ascending: false })
      .limit(500);
    if (error) throw error;
    const invoiceIds = (invoices || []).map((invoice: { id: string }) => invoice.id);
    let lines: Record<string, unknown>[] = [];
    for (let start = 0; start < invoiceIds.length; start += 100) {
      const ids = invoiceIds.slice(start, start + 100);
      const { data, error: lineError } = await auth.repositoryContext.supabase
        .from('supplier_invoice_lines').select('*')
        .eq('organization_id', auth.organizationId)
        .eq('data_environment', 'PRODUCTION')
        .in('supplier_invoice_id', ids);
      if (lineError) throw lineError;
      lines = lines.concat((data || []) as Record<string, unknown>[]);
    }
    const linesByInvoice = new Map<string, Record<string, unknown>[]>();
    for (const line of lines) {
      const invoiceId = String(line.supplier_invoice_id || '');
      const group = linesByInvoice.get(invoiceId) || [];
      group.push(line);
      linesByInvoice.set(invoiceId, group);
    }
    return json({ supplierInvoices: (invoices || []).map((invoice: Record<string, unknown>) => ({
      ...invoice, lines: linesByInvoice.get(String(invoice.id)) || [],
    })) });
  }

  if (path === '/supplier-invoices' && request.method === 'POST') {
    if (auth.user.role === 'CLIENT_USER') return json({ error: 'Client users cannot create supplier invoices.' }, 403);
    const body = await request.json() as Record<string, unknown>;
    if (!body.invoice || typeof body.invoice !== 'object' || Array.isArray(body.invoice)
      || typeof body.idempotencyKey !== 'string'
      || body.idempotencyKey.trim().length < 16
      || body.idempotencyKey.trim().length > 128) {
      return json({ error: 'A supplier invoice payload and valid idempotency key are required.' }, 400);
    }
    const invoice = await new SupabasePurchasingRepository(auth.repositoryContext)
      .createProductionSupplierInvoice(body.invoice as Record<string, unknown>, body.idempotencyKey.trim());
    return json({ supplierInvoice: invoice }, 201);
  }

  if (path === '/purchase-orders' && request.method === 'GET') {
    const repository = new SupabasePurchasingRepository(auth.repositoryContext);
    const [purchaseOrders, receipts] = await Promise.all([
      repository.listPurchaseOrders(undefined, 'PRODUCTION'),
      repository.listGoodsReceipts(undefined, 'PRODUCTION'),
    ]);
    return json({ purchaseOrders, receipts });
  }

  return null;
}
