// POST /oauth/register: Dynamic Client Registration (RFC 7591).
//
// For clients that don't publish a Client ID Metadata Document. Claude uses a
// document when our metadata allows it (it does), so this is mostly for other
// MCP clients. Public clients only (PKCE, no secret). Per address, 300 an hour
// counted as made: Claude.ai and ChatGPT register from a few shared addresses.


import { randomBytes } from 'node:crypto';
import { CLIENT_PREFIX, cleanClientName, redirectAllowed } from '@/lib/auth/oauth';
import { oauthStore } from '@/lib/auth/oauth-store';
import { oauthError, oauthJson } from '@/lib/auth/oauth-http';
import { checkRateLimit } from '@/lib/rate-limit';
import { clientIp } from '@/lib/client-ip';
import { logError } from '@/lib/logger';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 16 * 1024;

export async function POST(request: Request) {
  const rate = checkRateLimit(`ip:${clientIp(request.headers) ?? 'unknown'}`, 'oauth-register');
  if (!rate.allowed) {
    return oauthError('too_many_requests', `Too many registrations from this address. Try again in ${Math.ceil(rate.retryAfterSec / 60)} minutes.`, 429, { 'Retry-After': String(rate.retryAfterSec) });
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return oauthError('invalid_request', 'Request too large.');
  let body: { client_name?: unknown; redirect_uris?: unknown; token_endpoint_auth_method?: unknown } | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    return oauthError('invalid_client_metadata', 'Send the client metadata as a JSON object.');
  }
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter((x): x is string => typeof x === 'string') : [];
  if (!uris.length || uris.length > 10 || !uris.every(redirectAllowed)) {
    return oauthError('invalid_redirect_uri', 'Give one to ten redirect URIs: HTTPS with a domain name, a loopback address (http://127.0.0.1 or localhost), or an app\'s own scheme.');
  }
  if (body?.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== 'none') {
    return oauthError('invalid_client_metadata', 'Only public clients: token_endpoint_auth_method "none", with PKCE.');
  }
  const clientName = cleanClientName(body?.client_name) || new URL(uris[0]).hostname || 'An MCP client';
  const clientId = `${CLIENT_PREFIX}${randomBytes(16).toString('hex')}`;
  try {
    await oauthStore().saveClient({ clientId, clientName, redirectUris: uris });
  } catch (err) {
    logError('oauth', "Couldn't save a client registration", err);
    return oauthError('server_error', "We couldn't register this client just now. Try again shortly.", 500);
  }
  return oauthJson({
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: clientName,
    redirect_uris: uris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  }, 201);
}
