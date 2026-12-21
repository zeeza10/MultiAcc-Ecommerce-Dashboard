-- Restore the provider-issued eBay order number for existing eBay orders.
-- New imports now write order_number = external_order_id. This narrowly repairs
-- legacy synthetic display numbers without changing provider IDs, shipment rows,
-- seller mappings, non-eBay orders, or any order whose number is not synthetic.
UPDATE public.orders
SET order_number = external_order_id,
    updated_at = now()
WHERE sales_source = 'EBAY'
  AND external_order_id IS NOT NULL
  AND btrim(external_order_id) <> ''
  AND order_number LIKE 'EB-%'
  AND order_number <> external_order_id;
