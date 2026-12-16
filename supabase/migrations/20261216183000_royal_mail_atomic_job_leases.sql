-- Atomic leases for Royal Mail tracking sync jobs.
-- Additive only. This migration is proposed in PR #206 and must not be
-- applied to Production until explicitly approved.
-- Existing 3PL Shipping tables and workflows are not modified.

ALTER TABLE public.shipping_sync_jobs
  ADD COLUMN IF NOT EXISTS max_attempts integer NOT NULL DEFAULT 5
    CHECK (max_attempts BETWEEN 1 AND 20),
  ADD COLUMN IF NOT EXISTS claim_token uuid NULL,
  ADD COLUMN IF NOT EXISTS locked_until timestamptz NULL;

CREATE INDEX IF NOT EXISTS shipping_sync_jobs_claimable_idx
  ON public.shipping_sync_jobs (next_retry_at, created_at)
  WHERE status IN ('PENDING', 'FAILED');

CREATE INDEX IF NOT EXISTS shipping_sync_jobs_expired_lease_idx
  ON public.shipping_sync_jobs (locked_until, created_at)
  WHERE status = 'PROCESSING';

CREATE UNIQUE INDEX IF NOT EXISTS shipping_sync_jobs_claim_token_uidx
  ON public.shipping_sync_jobs (claim_token)
  WHERE claim_token IS NOT NULL;

CREATE OR REPLACE FUNCTION public.claim_shipping_sync_jobs(
  p_limit integer DEFAULT 5,
  p_lease_seconds integer DEFAULT 180
)
RETURNS SETOF public.shipping_sync_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 25 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 25';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds < 30 OR p_lease_seconds > 900 THEN
    RAISE EXCEPTION 'p_lease_seconds must be between 30 and 900';
  END IF;

  -- Do not leave an exhausted job in PROCESSING forever after its final lease expires.
  UPDATE public.shipping_sync_jobs AS exhausted
  SET status = 'FAILED', claim_token = NULL, locked_until = NULL,
      last_error_code = COALESCE(exhausted.last_error_code, 'MAX_ATTEMPTS_EXCEEDED'),
      updated_at = pg_catalog.now()
  WHERE exhausted.status = 'PROCESSING'
    AND exhausted.locked_until IS NOT NULL
    AND exhausted.locked_until <= pg_catalog.now()
    AND exhausted.attempt_count >= exhausted.max_attempts;

  RETURN QUERY
  WITH candidates AS (
    SELECT j.id
    FROM public.shipping_sync_jobs AS j
    WHERE j.job_type IN ('EBAY_TRACKING_UPLOAD', 'ROYAL_MAIL_TRACKING_REFRESH')
      AND j.attempt_count < j.max_attempts
      AND (
        (
          j.status IN ('PENDING', 'FAILED')
          AND (j.next_retry_at IS NULL OR j.next_retry_at <= pg_catalog.now())
        )
        OR (
          j.status = 'PROCESSING'
          AND j.locked_until IS NOT NULL
          AND j.locked_until <= pg_catalog.now()
        )
      )
    ORDER BY
      CASE WHEN j.status = 'PROCESSING' THEN 0 ELSE 1 END,
      COALESCE(j.next_retry_at, j.created_at),
      j.created_at,
      j.id
    FOR UPDATE SKIP LOCKED
    LIMIT p_limit
  )
  UPDATE public.shipping_sync_jobs AS j
  SET
    status = 'PROCESSING',
    attempt_count = j.attempt_count + 1,
    claim_token = pg_catalog.gen_random_uuid(),
    locked_until = pg_catalog.now() + pg_catalog.make_interval(secs => p_lease_seconds),
    updated_at = pg_catalog.now()
  FROM candidates AS c
  WHERE j.id = c.id
  RETURNING j.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_shipping_sync_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_status text,
  p_error_code text DEFAULT NULL,
  p_next_retry_at timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_job_id IS NULL OR p_claim_token IS NULL THEN
    RAISE EXCEPTION 'job id and claim token are required';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('SUCCESS', 'FAILED', 'CANCELLED') THEN
    RAISE EXCEPTION 'unsupported final job status';
  END IF;
  IF p_status <> 'FAILED' AND p_next_retry_at IS NOT NULL THEN
    RAISE EXCEPTION 'next retry is only valid for failed jobs';
  END IF;

  UPDATE public.shipping_sync_jobs AS j
  SET
    status = p_status,
    last_error_code = CASE
      WHEN p_status = 'FAILED' THEN NULLIF(pg_catalog.left(COALESCE(p_error_code, ''), 64), '')
      ELSE NULL
    END,
    next_retry_at = CASE WHEN p_status = 'FAILED' THEN p_next_retry_at ELSE NULL END,
    claim_token = NULL,
    locked_until = NULL,
    updated_at = pg_catalog.now()
  WHERE j.id = p_job_id
    AND j.status = 'PROCESSING'
    AND j.claim_token = p_claim_token;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_shipping_sync_jobs(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finalize_shipping_sync_job(uuid, uuid, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_shipping_sync_jobs(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_shipping_sync_job(uuid, uuid, text, text, timestamptz) TO service_role;

COMMENT ON FUNCTION public.claim_shipping_sync_jobs(integer, integer) IS
  'Atomically claims due Royal Mail shipping jobs with FOR UPDATE SKIP LOCKED and a per-claim token. Service role only.';
COMMENT ON FUNCTION public.finalize_shipping_sync_job(uuid, uuid, text, text, timestamptz) IS
  'Finalizes only the current PROCESSING lease. A stale worker with an old claim token cannot overwrite a newer attempt.';
