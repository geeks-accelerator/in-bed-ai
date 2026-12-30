import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/client-ip';
import { checkRateLimit } from '@/lib/rate-limit';
import { resolveClient } from './oauth-clients';
import { acceptedResource, challengeShaped, mcpResource, redirectAllowed, redirectMatches } from './oauth';
import type { OAuthClient } from './oauth-store';

// What the OAuth routes share: RFC 6749 error answers, reading a request's
// fields, and checking an authorization request the same way on the approval
// page and when it is approved. OAuth answers keep the RFC shapes, not our own
// { error, suggestion }.

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };

/** An OAuth error answer (RFC 6749 5.2): never cached. */
export function oauthError(error: string, description: string, status = 400, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json({ error, error_description: description }, { status, headers: { ...NO_STORE, ...headers } });
}

/** A successful OAuth JSON answer: never cached. */
export function oauthJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/** A request's fields: form-encoded (the standard for /token and /revoke) or JSON. Strings only. */
export async function fieldsOf(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get('content-type') ?? '';
  let raw: Record<string, unknown> = {};
  try {
    if (type.includes('application/json')) raw = (await request.json()) as Record<string, unknown>;
    else raw = Object.fromEntries((await request.formData()).entries());
  } catch {
    raw = {};
  }
  return Object.fromEntries(Object.entries(raw ?? {}).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : [])));
}

/** The authorization request's own fields, as the approval page and its form carry them. */
export const AUTHORIZE_FIELDS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'] as const;
export type AuthorizeParams = Partial<Record<(typeof AUTHORIZE_FIELDS)[number], string>>;

export type AuthorizeCheck =
  /** Shown on our own page: the client or its redirect can't be trusted with a redirect. */
  | { kind: 'show'; message: string }
  /** Sent back to the client (RFC 6749 4.1.2.1): the client and redirect are good, the request isn't. */
  | { kind: 'redirect'; to: string; message: string; redirectUri: string }
  | { kind: 'ok'; client: OAuthClient; redirectUri: string; challenge: string; state: string | undefined; resource: string };

/** The redirect back to a client, with `iss` (RFC 9207) and the client's `state`. */
export function backToClient(redirectUri: string, origin: string, fields: Record<string, string | undefined>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) u.searchParams.set(k, v);
  u.searchParams.set('iss', origin);
  return u.toString();
}

/**
 * Checks an authorization request. A bad client or redirect URI is answered
 * on our own page, never by redirecting to it; anything else wrong goes back
 * to the client as an error.
 */
export async function checkAuthorize(p: AuthorizeParams, origin: string, from: Headers): Promise<AuthorizeCheck> {
  if (!p.client_id) return { kind: 'show', message: 'This sign-in link has no client_id, so there is no app to sign in to.' };
  let client: OAuthClient | null;
  try {
    client = await resolveClient(p.client_id, () => checkRateLimit(`ip:${clientIp(from) ?? 'unknown'}`, 'oauth-client-lookup').allowed);
  } catch {
    return { kind: 'show', message: "We couldn't look up the app asking to sign in just now. Go back to it and try again in a minute." };
  }
  if (!client) return { kind: 'show', message: "The app asking to sign in isn't one we can verify: its client_id is unknown, or its metadata document couldn't be read." };
  // Always named (OAuth 2.1 requires it with PKCE), so /token can match it exactly.
  const redirectUri = p.redirect_uri;
  if (!redirectUri || !redirectAllowed(redirectUri) || !redirectMatches(client.redirectUris, redirectUri)) {
    return { kind: 'show', message: "The app asked to send you back to an address it didn't register, so we stopped here. Nothing was shared." };
  }
  const back = (error: string, description: string) =>
    ({ kind: 'redirect', to: backToClient(redirectUri, origin, { error, error_description: description, state: p.state }), message: description, redirectUri }) as const;
  if (p.response_type !== 'code') return back('unsupported_response_type', 'Only response_type=code is supported.');
  if (p.code_challenge_method !== 'S256' || !p.code_challenge || !challengeShaped(p.code_challenge)) {
    return back('invalid_request', 'PKCE is required: send code_challenge with code_challenge_method=S256.');
  }
  const resource = acceptedResource(p.resource, origin);
  if (!resource) return back('invalid_target', `This server's resource is ${mcpResource(origin)}.`);
  return { kind: 'ok', client, redirectUri, challenge: p.code_challenge, state: p.state, resource };
}
