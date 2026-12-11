-- Query-performance indexes for production order and exception reads.
-- Additive only: no rows or existing indexes are modified.
CREATE INDEX IF NOT EXISTS idx_marketplace_exceptions_org_created
  ON public.marketplace_exceptions (organization_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_marketplace_exceptions_org_account_created
  ON public.marketplace_exceptions (organization_id, marketplace_account_id, created_at DESC, id DESC);

-- Orders already have organization/environment and organization/created indexes.
-- This composite supports the common seller-account + environment + newest-first view.
CREATE INDEX IF NOT EXISTS idx_orders_org_env_account_created
  ON public.orders (organization_id, data_environment, marketplace_account_id, created_at DESC, id DESC);
