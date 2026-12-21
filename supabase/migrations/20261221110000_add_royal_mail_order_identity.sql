-- Stable identity for a Royal Mail Click & Drop order, independent of the
-- eBay display/order number. Additive only; does not alter existing 3PL data.
ALTER TABLE public.order_shipments
  ADD COLUMN IF NOT EXISTS royal_mail_order_identifier bigint NULL,
  ADD COLUMN IF NOT EXISTS royal_mail_order_reference text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS order_shipments_royal_mail_identity_uidx
  ON public.order_shipments (organization_id, royal_mail_connection_id, royal_mail_order_identifier)
  WHERE royal_mail_order_identifier IS NOT NULL
    AND royal_mail_connection_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS order_shipments_royal_mail_reference_idx
  ON public.order_shipments (organization_id, royal_mail_order_reference)
  WHERE royal_mail_order_reference IS NOT NULL;

COMMENT ON COLUMN public.order_shipments.royal_mail_order_identifier IS
  'Royal Mail Click & Drop internal orderIdentifier; never shown as the eBay Order ID.';
COMMENT ON COLUMN public.order_shipments.royal_mail_order_reference IS
  'Exact Royal Mail Channel & reference value, expected to equal the provider-issued eBay order ID.';
