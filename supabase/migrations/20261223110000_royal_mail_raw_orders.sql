-- Persist Royal Mail Click & Drop orders independently of eBay order matching.
-- Server-only staging table: the Royal Mail API is the source of truth for these records.
CREATE TABLE IF NOT EXISTS public.royal_mail_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  mapping_id uuid NOT NULL REFERENCES public.seller_shipping_account_mappings(id) ON DELETE CASCADE,
  royal_mail_connection_id uuid NOT NULL REFERENCES public.royal_mail_connections(id) ON DELETE CASCADE,
  marketplace_account_id uuid NOT NULL REFERENCES public.marketplace_accounts(id) ON DELETE CASCADE,
  royal_mail_order_identifier bigint NOT NULL,
  order_reference text,
  created_on timestamptz NOT NULL,
  order_date timestamptz,
  printed_on timestamptz,
  manifested_on timestamptz,
  shipped_on timestamptz,
  tracking_number text,
  packages jsonb,
  raw_order jsonb NOT NULL,
  first_imported_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mapping_id, royal_mail_order_identifier)
);

CREATE INDEX IF NOT EXISTS royal_mail_orders_org_created_idx
  ON public.royal_mail_orders (organization_id, created_on DESC);
CREATE INDEX IF NOT EXISTS royal_mail_orders_mapping_reference_idx
  ON public.royal_mail_orders (mapping_id, order_reference);

ALTER TABLE public.royal_mail_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.royal_mail_orders FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.royal_mail_orders IS
  'Raw Royal Mail Click & Drop orders imported directly from GET /api/v1/orders, before any eBay matching. Server-only staging data.';
