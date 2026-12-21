-- Distinguish fulfilled orders whose existing eBay fulfillment makes a second tracking upload unnecessary.
-- This does not change order fulfillment or shipment data and leaves the 3PL module untouched.
ALTER TABLE public.order_shipments
  DROP CONSTRAINT IF EXISTS order_shipments_ebay_tracking_sync_status_check;

ALTER TABLE public.order_shipments
  ADD CONSTRAINT order_shipments_ebay_tracking_sync_status_check
  CHECK (ebay_tracking_sync_status IN (
    'NOT_REQUESTED',
    'NOT_REQUIRED',
    'PENDING',
    'PROCESSING',
    'SUCCESS',
    'FAILED',
    'REAUTH_REQUIRED',
    'NOT_CONFIGURED'
  ));
