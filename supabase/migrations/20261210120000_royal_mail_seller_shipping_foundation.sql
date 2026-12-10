-- Royal Mail seller-scoped shipping foundation.
-- Additive only: existing 3PL shipping_jobs and Billing structures are untouched.
-- Credentials are server-only encrypted ciphertext; browser roles receive no table privileges.

CREATE TABLE IF NOT EXISTS public.seller_shipping_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  seller_name text NOT NULL CHECK (length(btrim(seller_name)) BETWEEN 2 AND 120),
  seller_code text NOT NULL CHECK (length(btrim(seller_code)) BETWEEN 2 AND 40),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  data_environment public.data_environment NOT NULL DEFAULT 'PRODUCTION',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  UNIQUE (organization_id, seller_code, data_environment)
);

ALTER TABLE public.marketplace_accounts
  ADD COLUMN IF NOT EXISTS seller_profile_id uuid NULL;

ALTER TABLE public.marketplace_accounts
  ADD CONSTRAINT marketplace_accounts_seller_profile_fk
  FOREIGN KEY (seller_profile_id, organization_id)
  REFERENCES public.seller_shipping_profiles(id, organization_id)
  ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS marketplace_accounts_id_org_seller_uidx
  ON public.marketplace_accounts(id, organization_id, seller_profile_id);

CREATE TABLE IF NOT EXISTS public.seller_shipping_profile_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  seller_profile_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  access_level text NOT NULL DEFAULT 'OPERATOR' CHECK (access_level IN ('VIEWER','OPERATOR','MANAGER')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (seller_profile_id, organization_id)
    REFERENCES public.seller_shipping_profiles(id, organization_id) ON DELETE CASCADE,
  UNIQUE (organization_id, seller_profile_id, user_id)
);

CREATE INDEX IF NOT EXISTS seller_shipping_profile_members_user_idx
  ON public.seller_shipping_profile_members(organization_id, user_id);

CREATE TABLE IF NOT EXISTS public.royal_mail_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  seller_profile_id uuid NOT NULL,
  connection_name text NOT NULL CHECK (length(btrim(connection_name)) BETWEEN 2 AND 100),
  credential_ciphertext text NOT NULL,
  encryption_key_version text NOT NULL DEFAULT 'v1',
  credential_masked text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CONNECTED','ERROR','DISABLED')),
  last_error_code text,
  verified_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id, seller_profile_id),
  FOREIGN KEY (seller_profile_id, organization_id)
    REFERENCES public.seller_shipping_profiles(id, organization_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.seller_shipping_account_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  seller_profile_id uuid NOT NULL,
  marketplace_account_id uuid NOT NULL,
  royal_mail_connection_id uuid NOT NULL,
  is_default boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (seller_profile_id, organization_id)
    REFERENCES public.seller_shipping_profiles(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY (marketplace_account_id, organization_id, seller_profile_id)
    REFERENCES public.marketplace_accounts(id, organization_id, seller_profile_id) ON DELETE CASCADE,
  FOREIGN KEY (royal_mail_connection_id, organization_id, seller_profile_id)
    REFERENCES public.royal_mail_connections(id, organization_id, seller_profile_id) ON DELETE CASCADE,
  UNIQUE (marketplace_account_id, royal_mail_connection_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS seller_shipping_one_default_per_ebay_account
  ON public.seller_shipping_account_mappings(marketplace_account_id)
  WHERE is_default AND status = 'ACTIVE';

ALTER TABLE public.order_shipments
  ADD COLUMN IF NOT EXISTS seller_profile_id uuid NULL,
  ADD COLUMN IF NOT EXISTS royal_mail_connection_id uuid NULL,
  ADD COLUMN IF NOT EXISTS ebay_fulfillment_id text NULL,
  ADD COLUMN IF NOT EXISTS tracking_last_synced_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS ebay_tracking_sync_status text NOT NULL DEFAULT 'NOT_REQUESTED'
    CHECK (ebay_tracking_sync_status IN ('NOT_REQUESTED','PENDING','PROCESSING','SUCCESS','FAILED','REAUTH_REQUIRED','NOT_CONFIGURED')),
  ADD COLUMN IF NOT EXISTS ebay_tracking_sync_error text NULL;

ALTER TABLE public.order_shipments
  ADD CONSTRAINT order_shipments_seller_profile_fk
  FOREIGN KEY (seller_profile_id, organization_id)
  REFERENCES public.seller_shipping_profiles(id, organization_id)
  ON DELETE RESTRICT;

ALTER TABLE public.order_shipments
  ADD CONSTRAINT order_shipments_royal_mail_connection_fk
  FOREIGN KEY (royal_mail_connection_id, organization_id, seller_profile_id)
  REFERENCES public.royal_mail_connections(id, organization_id, seller_profile_id)
  ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS order_shipments_id_org_uidx ON public.order_shipments(id, organization_id);

CREATE TABLE IF NOT EXISTS public.shipment_tracking_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  shipment_id uuid NOT NULL REFERENCES public.order_shipments(id) ON DELETE CASCADE,
  event_code text,
  event_description text NOT NULL,
  event_time timestamptz,
  location text,
  provider_event_id text,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (shipment_id, organization_id)
    REFERENCES public.order_shipments(id, organization_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS shipment_tracking_events_idempotency_uidx
  ON public.shipment_tracking_events(organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.shipping_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  shipment_id uuid NOT NULL,
  job_type text NOT NULL CHECK (job_type IN ('EBAY_TRACKING_UPLOAD','ROYAL_MAIL_TRACKING_REFRESH')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PROCESSING','SUCCESS','FAILED','CANCELLED')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_retry_at timestamptz,
  idempotency_key text NOT NULL,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (shipment_id, organization_id)
    REFERENCES public.order_shipments(id, organization_id) ON DELETE CASCADE,
  UNIQUE (organization_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.shipping_integration_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  seller_profile_id uuid,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (seller_profile_id, organization_id)
    REFERENCES public.seller_shipping_profiles(id, organization_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS royal_mail_connections_org_seller_idx
  ON public.royal_mail_connections(organization_id, seller_profile_id, status);
CREATE INDEX IF NOT EXISTS shipping_sync_jobs_due_idx
  ON public.shipping_sync_jobs(status, next_retry_at) WHERE status IN ('PENDING','FAILED');
CREATE INDEX IF NOT EXISTS order_shipments_seller_created_idx
  ON public.order_shipments(organization_id, seller_profile_id, shipped_at DESC);

-- All new integration data is server-mediated. The Worker performs explicit
-- organization, seller, account and environment checks before privileged access.
ALTER TABLE public.seller_shipping_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_shipping_profile_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.royal_mail_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_shipping_account_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_tracking_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_sync_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_integration_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.seller_shipping_profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.seller_shipping_profile_members FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.royal_mail_connections FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.seller_shipping_account_mappings FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.shipment_tracking_events FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.shipping_sync_jobs FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.shipping_integration_audit FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.royal_mail_connections IS
  'Server-only Royal Mail credentials encrypted by Cloudflare Worker. Never grant browser access or log credential_ciphertext.';
COMMENT ON TABLE public.seller_shipping_account_mappings IS
  'Seller-scoped mapping between eBay accounts and Royal Mail connections; composite foreign keys enforce same-seller ownership.';
COMMENT ON COLUMN public.order_shipments.royal_mail_connection_id IS
  'Connection used for this shipment, retained as immutable shipment history when account mappings later change.';
