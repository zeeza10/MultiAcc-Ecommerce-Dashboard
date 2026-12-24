CREATE TABLE IF NOT EXISTS public.royal_mail_raw_order_sync_cursors (
  mapping_id uuid PRIMARY KEY
    REFERENCES public.seller_shipping_account_mappings(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL,
  window_start_at timestamptz,
  window_end_at timestamptz,
  continuation_token text,
  last_completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.royal_mail_raw_order_sync_cursors ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.royal_mail_raw_order_sync_cursors FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.royal_mail_raw_order_sync_cursors IS
  'Independent cursor for raw Royal Mail history import. Isolated from the operational Royal Mail tracking/dispatch cursor.';
