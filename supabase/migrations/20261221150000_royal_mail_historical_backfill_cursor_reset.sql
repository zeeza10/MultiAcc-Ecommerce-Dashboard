-- Start a one-time resumable historical Royal Mail import for existing mappings.
-- The scheduled worker persists each continuation token and processes bounded pages.
-- Reset only sync cursors; no orders, shipments, credentials or seller mappings are modified.
update public.royal_mail_sync_cursors
set continuation_token = null,
    last_completed_at = null,
    window_start_at = '2000-01-01T00:00:00Z'::timestamptz,
    window_end_at = now(),
    updated_at = now();
