-- Atomic, tenant-safe leases for Royal Mail tracking jobs.
-- This migration is intentionally additive. It does not enqueue or execute jobs.
ALTER TABLE public.shipping_sync_jobs
  ADD COLUMN IF NOT EXISTS lease_token uuid NULL,
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS shipping_sync_jobs_claim_idx
  ON public.shipping_sync_jobs(status, next_retry_at, created_at)
  WHERE status IN ('PENDING', 'FAILED');

CREATE INDEX IF NOT EXISTS shipping_sync_jobs_expired_lease_idx
  ON public.shipping_sync_jobs(lease_expires_at)
  WHERE status = 'PROCESSING';

CREATE OR REPLACE FUNCTION public.claim_shipping_sync_jobs(
  p_worker_token uuid,
  p_limit integer DEFAULT 5,
  p_lease_seconds integer DEFAULT 120
)
RETURNS SETOF public.shipping_sync_jobs
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH candidates AS (
    SELECT j.id
    FROM public.shipping_sync_jobs AS j
    WHERE p_worker_token IS NOT NULL
      AND j.attempt_count < 5
      AND (
        (j.status = 'PENDING' AND (j.next_retry_at IS NULL OR j.next_retry_at <= clock_timestamp()))
        OR (j.status = 'FAILED' AND j.next_retry_at IS NOT NULL AND j.next_retry_at <= clock_timestamp())
        OR (j.status = 'PROCESSING' AND j.lease_expires_at IS NOT NULL AND j.lease_expires_at <= clock_timestamp())
      )
    ORDER BY COALESCE(j.next_retry_at, j.created_at), j.created_at, j.id
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 5), 25))
  )
  UPDATE public.shipping_sync_jobs AS j
  SET status = 'PROCESSING',
      attempt_count = j.attempt_count + 1,
      lease_token = p_worker_token,
      lease_expires_at = clock_timestamp()
        + make_interval(secs => GREATEST(30, LEAST(COALESCE(p_lease_seconds, 120), 300))),
      updated_at = clock_timestamp()
  FROM candidates AS c
  WHERE j.id = c.id
  RETURNING j.*;
$function$;

CREATE OR REPLACE FUNCTION public.finish_shipping_sync_job(
  p_job_id uuid,
  p_organization_id uuid,
  p_worker_token uuid,
  p_status text,
  p_error_code text DEFAULT NULL,
  p_next_retry_at timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  affected integer;
BEGIN
  IF p_job_id IS NULL OR p_organization_id IS NULL OR p_worker_token IS NULL
    OR p_status IS NULL OR p_status NOT IN ('SUCCESS', 'FAILED', 'CANCELLED') THEN
    RETURN false;
  END IF;
  IF p_error_code IS NOT NULL AND p_error_code !~ '^[A-Z0-9_]{1,64}$' THEN
    RETURN false;
  END IF;

  UPDATE public.shipping_sync_jobs
  SET status = p_status,
      last_error_code = CASE WHEN p_status = 'FAILED' THEN p_error_code ELSE NULL END,
      next_retry_at = CASE WHEN p_status = 'FAILED' THEN p_next_retry_at ELSE NULL END,
      lease_token = NULL,
      lease_expires_at = NULL,
      updated_at = clock_timestamp()
  WHERE id = p_job_id
    AND organization_id = p_organization_id
    AND status = 'PROCESSING'
    AND lease_token = p_worker_token;

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END;
$function$;

COMMENT ON COLUMN public.shipping_sync_jobs.lease_token IS
  'Opaque per-worker claim token. Only the holder may complete the currently leased job.';
COMMENT ON COLUMN public.shipping_sync_jobs.lease_expires_at IS
  'Lease expiry for crash recovery; expired PROCESSING jobs may be reclaimed atomically.';
COMMENT ON FUNCTION public.claim_shipping_sync_jobs(uuid, integer, integer) IS
  'Atomically claims due shipping jobs with FOR UPDATE SKIP LOCKED. Service-role only.';
COMMENT ON FUNCTION public.finish_shipping_sync_job(uuid, uuid, uuid, text, text, timestamptz) IS
  'Completes a shipping job only when organization and active lease token match. Service-role only.';

REVOKE ALL ON FUNCTION public.claim_shipping_sync_jobs(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_shipping_sync_job(uuid, uuid, uuid, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_shipping_sync_jobs(uuid, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_shipping_sync_job(uuid, uuid, uuid, text, text, timestamptz) TO service_role;
