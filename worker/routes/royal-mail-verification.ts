import type { AuthContext, WorkerEnv } from '../types';
import { json } from '../http';
import { createServiceClient, decryptEbayValue } from '../ebay-security';
import { verifyRoyalMailApiKey } from '../royal-mail-client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function handleRoyalMailVerificationRoute(
  path: string, request: Request, auth: AuthContext, env: WorkerEnv,
): Promise<Response | null> {
  const match = path.match(/^\/shipping\/royal-mail-connections\/([^/]+)\/verify$/);
  if (!match || request.method !== 'POST') return null;
  if (auth.user.role === 'CLIENT_USER') return json({ error: 'Client users cannot manage seller shipping integrations.' }, 403);
  if (!UUID.test(match[1])) return json({ error: 'A valid Royal Mail connection is required.' }, 400);
  if (!env.SUPABASE_SECRET_KEY || !env.EBAY_TOKEN_ENCRYPTION_KEY) {
    return json({ error: 'Secure server-side shipping verification is not configured.' }, 503);
  }

  const admin = createServiceClient(env);
  const { data: connection, error: connectionError } = await admin.from('royal_mail_connections')
    .select('id,organization_id,seller_profile_id,credential_ciphertext,status')
    .eq('id', match[1]).eq('organization_id', auth.organizationId).maybeSingle();
  if (connectionError || !connection) return json({ error: 'Royal Mail connection was not found in this workspace.' }, 404);
  if (connection.status === 'DISABLED') return json({ error: 'This Royal Mail connection is disabled.' }, 409);

  const { data: seller, error: sellerError } = await admin.from('seller_shipping_profiles')
    .select('id,status').eq('id', connection.seller_profile_id)
    .eq('organization_id', auth.organizationId).eq('status', 'ACTIVE').maybeSingle();
  if (sellerError || !seller) return json({ error: 'The linked seller profile is not active or accessible.' }, 403);

  if (auth.user.role !== 'SUPER_ADMIN' && auth.user.role !== 'OPS_MANAGER') {
    const { data: membership, error: membershipError } = await admin.from('seller_shipping_profile_members')
      .select('access_level').eq('organization_id', auth.organizationId)
      .eq('seller_profile_id', connection.seller_profile_id).eq('user_id', auth.user.id).maybeSingle();
    if (membershipError) return json({ error: 'Seller shipping permissions could not be verified.' }, 503);
    if (!membership || !['OPERATOR', 'MANAGER'].includes(membership.access_level)) {
      return json({ error: 'You do not have permission to verify this seller connection.' }, 403);
    }
  }

  let apiKey: string;
  try {
    apiKey = await decryptEbayValue(connection.credential_ciphertext, env);
  } catch {
    return json({ error: 'The stored Royal Mail credential could not be decrypted. No credential was changed.' }, 503);
  }

  const verification = await verifyRoyalMailApiKey(apiKey);
  // Minimize the lifetime of the plaintext credential in this request scope.
  apiKey = '';
  if (!verification.ok) {
    const rejected = verification.kind === 'REJECTED';
    await admin.from('royal_mail_connections').update({
      status: rejected ? 'ERROR' : connection.status,
      last_error_code: rejected ? 'ROYAL_MAIL_AUTH_REJECTED' : 'ROYAL_MAIL_VERIFICATION_UNAVAILABLE',
    }).eq('id', connection.id).eq('organization_id', auth.organizationId);
    await admin.from('shipping_integration_audit').insert({
      organization_id: auth.organizationId, seller_profile_id: connection.seller_profile_id,
      actor_id: auth.user.id, action: rejected ? 'ROYAL_MAIL_VERIFICATION_REJECTED' : 'ROYAL_MAIL_VERIFICATION_UNAVAILABLE',
      metadata: { connectionId: connection.id },
    });
    return json({
      error: rejected
        ? 'Royal Mail rejected this API key. Check the Click & Drop API integration key and try again.'
        : 'Royal Mail verification is temporarily unavailable. The connection was not marked as connected; please retry.',
      code: rejected ? 'ROYAL_MAIL_AUTH_REJECTED' : 'ROYAL_MAIL_VERIFICATION_UNAVAILABLE',
    }, rejected ? 422 : 503);
  }

  const verifiedAt = new Date().toISOString();
  const { error: updateError } = await admin.from('royal_mail_connections').update({
    status: 'CONNECTED', verified_at: verifiedAt, last_error_code: null,
  }).eq('id', connection.id).eq('organization_id', auth.organizationId);
  if (updateError) return json({ error: 'Royal Mail verified, but the connection status could not be saved. Please retry.' }, 503);

  await admin.from('shipping_integration_audit').insert({
    organization_id: auth.organizationId, seller_profile_id: connection.seller_profile_id,
    actor_id: auth.user.id, action: 'ROYAL_MAIL_CONNECTION_VERIFIED',
    metadata: { connectionId: connection.id },
  });
  return json({ connection: { id: connection.id, status: 'CONNECTED', verifiedAt } });
}
