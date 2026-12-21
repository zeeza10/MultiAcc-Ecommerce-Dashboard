/**
 * Cloudflare Worker entry point for the OriaFuture E-commerce Operations Platform.
 * Authenticated business API requests are handled at the edge and use the
 * caller's Supabase JWT so database RLS remains the tenant isolation boundary.
 */
import { handleApiRequest } from './api';
import { runScheduledMarketplaceSync } from './routes/marketplace';
import { runScheduledRoyalMailReadOnlySync } from './royal-mail-readonly-sync';
import { runScheduledRoyalMailTrackingSync } from './royal-mail-tracking-sync';
import type { RateLimitBinding } from './types';
import { exceedsApiRequestBodyLimit, MAX_API_REQUEST_BODY_BYTES } from './request-limits';
import { withBrowserSecurityHeaders } from './security-headers';


const APP_ROUTES = new Set([
  '/', '/forgot-password', '/accept-invitation',
  '/dashboard', '/orders', '/ebay-accounts', '/ebay-active-listings',
  '/ebay-returns', '/ebay-analytics', '/ebay-finances', '/customers', '/returns',
  '/products', '/inventory', '/adjustments', '/dropshipping', '/warehouse',
  '/locations', '/warehouse-services', '/suppliers', '/purchase-orders',
  '/3pl-clients', '/fulfilment', '/shipping', '/seller-shipping', '/storage', '/invoices',
  '/payments', '/expenses', '/payouts', '/reconciliation', '/profitability',
  '/reports', '/notifications', '/audit-log', '/settings', '/employee-access',
]);

const STATIC_ASSETS = new Set([
  '/robots.txt', '/site.webmanifest', '/sw.js', '/oria-icon.svg', '/report-export.css',
]);

const notFoundPage = () => new Response(
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page not found | Oria Future</title></head><body><main><h1>404 — Page not found</h1><p>The page you requested does not exist.</p><a href="/">Return to Oria Future dashboard</a></main></body></html>',
  { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
);

export interface Env {
  ASSETS?: {
    fetch: (request: Request | string) => Promise<Response>;
  };
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  EBAY_TOKEN_ENCRYPTION_KEY?: string;
  EBAY_PRODUCTION_OAUTH_ENABLED?: string;
  ROYAL_MAIL_READONLY_SYNC_ENABLED?: string;
  ROYAL_MAIL_TRACKING_SYNC_ENABLED?: string;
  ROYAL_MAIL_TRACKING_SYNC_ACCOUNT_ID?: string;
  EBAY_ACCOUNT_DELETION_VERIFICATION_TOKEN?: string;
  PLATFORM_SUPER_ADMIN_USER_IDS?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  ALLOWED_ORIGIN?: string;
  API_IP_RATE_LIMITER?: RateLimitBinding;
  API_READ_RATE_LIMITER?: RateLimitBinding;
  API_WRITE_RATE_LIMITER?: RateLimitBinding;
  INVITATION_RATE_LIMITER?: RateLimitBinding;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export default {
  async scheduled(_controller: { cron: string; scheduledTime: number }, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runScheduledMarketplaceSync(env));
    if (env.ROYAL_MAIL_TRACKING_SYNC_ENABLED === 'true') {
      // The full sync supersedes the diagnostic-only scan; do not fetch the same
      // Royal Mail pages twice in one scheduled invocation.
      ctx.waitUntil(runScheduledRoyalMailTrackingSync(env));
    } else if (env.ROYAL_MAIL_READONLY_SYNC_ENABLED === 'true') {
      ctx.waitUntil(runScheduledRoyalMailReadOnlySync(env));
    }
  },

  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const secure = (response: Response) => withBrowserSecurityHeaders(response, url.protocol === 'https:');
    const requestOrigin = request.headers.get('Origin');
    const configuredOrigin = env.ALLOWED_ORIGIN;
    const sameOrigin = requestOrigin === url.origin;
    const allowedOrigin = configuredOrigin && requestOrigin === configuredOrigin
      ? configuredOrigin
      : sameOrigin ? url.origin : null;

    const corsHeaders = new Headers({
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Organization-Id, Idempotency-Key',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    });
    if (allowedOrigin) corsHeaders.set('Access-Control-Allow-Origin', allowedOrigin);

    if (request.method === 'OPTIONS') {
      if (requestOrigin && !allowedOrigin) {
        return secure(new Response(null, { status: 403, headers: corsHeaders }));
      }
      return secure(new Response(null, { status: 204, headers: corsHeaders }));
    }

    if (url.pathname.startsWith('/api/')) {
      const tooLarge = await exceedsApiRequestBodyLimit(request);
      const response = tooLarge
        ? Response.json({ error: `Request body exceeds the maximum allowed size of ${MAX_API_REQUEST_BODY_BYTES} bytes.` }, { status: 413 })
        : await handleApiRequest(request, env);
      const headers = new Headers(response.headers);
      for (const [key, value] of corsHeaders.entries()) headers.set(key, value);
      return secure(new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      }));
    }

    if (STATIC_ASSETS.has(url.pathname) || url.pathname.startsWith('/assets/')) {
      if (env.ASSETS) return secure(await env.ASSETS.fetch(request));
    }
    if (!APP_ROUTES.has(url.pathname)) return secure(notFoundPage());
    if (env.ASSETS) return secure(await env.ASSETS.fetch(request));
    return secure(new Response('Not Found', { status: 404 }));
  },
};
