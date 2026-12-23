-- Store Click & Drop dispatch state independently from local/eBay fulfillment.
-- Royal Mail's public GET /orders response exposes shippedOn and manifestedOn
-- timestamps, not a status field. Values below are derived only from those dates.
ALTER TABLE public.order_shipments
  ADD COLUMN IF NOT EXISTS royal_mail_dispatch_status text NULL;

ALTER TABLE public.order_shipments
  DROP CONSTRAINT IF EXISTS order_shipments_royal_mail_dispatch_status_check;

ALTER TABLE public.order_shipments
  ADD CONSTRAINT order_shipments_royal_mail_dispatch_status_check
  CHECK (
    royal_mail_dispatch_status IS NULL OR
    royal_mail_dispatch_status IN ('NOT_DISPATCHED', 'DISPATCHED', 'MANIFESTED')
  );

COMMENT ON COLUMN public.order_shipments.royal_mail_dispatch_status IS
  'Royal Mail Click & Drop state inferred from shippedOn/manifestedOn; not an eBay fulfillment state.';
