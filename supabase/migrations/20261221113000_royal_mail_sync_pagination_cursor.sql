-- Server-only paging state so large Click & Drop accounts continue from the
-- last page instead of repeatedly scanning the first page and starving orders.
CREATE TABLE IF NOT EXISTS public.royal_mail_sync_cursors (
  mapping_id uuid PRIMARY KEY
    REFERENCES public.seller_shipping_account_mappings(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL,
  window_start_at timestamptz NOT NULL,
  window_end_at timestamptz NOT NULL,
  continuation_token text,
  last_completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.royal_mail_sync_cursors ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.royal_mail_sync_cursors FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.royal_mail_sync_cursors IS
  'Server-only Royal Mail Click & Drop pagination cursor, isolated per seller-to-Royal-Mail mapping.';
