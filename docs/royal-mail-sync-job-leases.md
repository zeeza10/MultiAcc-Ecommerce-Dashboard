# Royal Mail tracking sync job leases

This change adds the database primitives required before a scheduled Royal Mail worker may process tracking uploads.

## Safety properties

- Claims are atomic and use `FOR UPDATE SKIP LOCKED`, so overlapping Cloudflare Cron executions cannot claim the same unexpired job.
- A claim is scoped to one job row and returns only jobs that are due and have fewer than five attempts.
- Every claim gets a caller-generated UUID lease token and a bounded lease expiry.
- Expired `PROCESSING` jobs can be reclaimed after a crashed Worker execution.
- Completion requires the exact job ID, organization ID, and current lease token. A stale worker cannot complete a job reclaimed by another worker.
- Only the Supabase `service_role` may execute either RPC. Browser roles have no execute permission.
- The functions do not create shipments, call Royal Mail, call eBay, or change existing order records.

## RPC contract

`claim_shipping_sync_jobs(p_worker_token, p_limit, p_lease_seconds)`

- Generate a fresh UUID token per Worker invocation.
- Limit is clamped to 1–25; lease duration is clamped to 30–300 seconds.
- Returns claimed rows with status `PROCESSING`, incremented attempt count, and lease fields.

`finish_shipping_sync_job(p_job_id, p_organization_id, p_worker_token, p_status, p_error_code, p_next_retry_at)`

- Allowed final states: `SUCCESS`, `FAILED`, `CANCELLED`.
- A retryable failure must set a future `p_next_retry_at`; a permanent failure can leave it null.
- Returns false if the row is not owned by the supplied organization and current lease token.

## Deliberately not enabled

No Cron integration or automatic eBay upload is added in this change. The Royal Mail sync feature must remain disabled until real Click & Drop order-reference mapping is verified for each seller, seller mappings and credentials are configured, and each eBay seller has reauthorized with the fulfillment write scope.
