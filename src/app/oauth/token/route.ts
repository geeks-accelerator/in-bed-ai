// POST /oauth/token: codes for tokens, and refresh.
//
// - authorization_code: PKCE S256 required, the code used once. A code sent a
//   second time revokes the connection it minted (RFC 6749 10.5).
// - refresh_token: a new pair on every use. The same one sent again within a
//   minute is a client racing itself, or one that lost our answer, and gets a
//   working pair too; later, someone else may hold it, so the connection ends
//   (OAuth 2.1 4.3.1). The current access token runs out by itself, so a call
//   already on its way isn't cut off.
// Form-encoded, as Claude sends it. A dead refresh token gets invalid_grant,
// which is what tells Claude to sign in again.
//
// No rate limit, on purpose. Codes and tokens are 256 random bits, so there is
// nothing to guess, and everyone on Claude or ChatGPT arrives from a few shared
// addresses: a limit there lets one person lock out the rest.

import { NextResponse } from 'next/server';
import {
  ACCESS_PREFIX, OAUTH, REFRESH_PREFIX, acceptedResource, hashSecret, newSecret, publicOrigin, s256, verifierShaped,
} from '@/lib/auth/oauth';
import { oauthStore } from '@/lib/auth/oauth-store';
import { fieldsOf, oauthError, oauthJson } from '@/lib/auth/oauth-http';
import { logError } from '@/lib/logger';

export const dynamic = 'force-dynamic';

const DEAD_REFRESH = 'The refresh token is unknown, used, revoked or expired. Sign in again.';

function newTokens(now: number) {
  const access = newSecret(ACCESS_PREFIX);
  const refresh = newSecret(REFRESH_PREFIX);
  return {
    access,
    refresh,
    stored: {
      accessHash: hashSecret(access),
      accessExpiresAt: new Date(now + OAUTH.accessSeconds * 1000).toISOString(),
      refreshHash: hashSecret(refresh),
      refreshExpiresAt: new Date(now + OAUTH.refreshDays * 86_400_000).toISOString(),
    },
  };
}

function answer(t: ReturnType<typeof newTokens>, scope: string): NextResponse {
  return oauthJson({ access_token: t.access, token_type: 'Bearer', expires_in: OAUTH.accessSeconds, refresh_token: t.refresh, scope });
}

async function exchangeCode(f: Record<string, string>, origin: string, now: number): Promise<NextResponse> {
  if (!f.code || !f.code_verifier || !f.client_id) {
    return oauthError('invalid_request', 'Send code, code_verifier and client_id.');
  }
  if (!verifierShaped(f.code_verifier)) return oauthError('invalid_grant', 'The code_verifier must be 43 to 128 unreserved characters (RFC 7636).');
  const store = oauthStore();
  const nowIso = new Date(now).toISOString();
  const codeHash = hashSecret(f.code);
  const taken = await store.takeCode(codeHash, nowIso);
  if (taken.kind === 'used') {
    // The same code twice: whoever sent it second may have stolen it, so the connection it made ends.
    if (taken.grantId) await store.revokeGrant(taken.grantId, 'authorization code reused', nowIso);
    return oauthError('invalid_grant', 'That code was already used. Sign in again.');
  }
  if (taken.kind === 'none') return oauthError('invalid_grant', 'The code is unknown or expired. Sign in again.');
  const code = taken.code;
  // OAuth 2.1 clients no longer send redirect_uri here (PKCE binds the code); 2.0 ones do, and then it must match.
  if (code.clientId !== f.client_id || (f.redirect_uri !== undefined && code.redirectUri !== f.redirect_uri) || s256(f.code_verifier) !== code.codeChallenge) {
    return oauthError('invalid_grant', 'The code was issued to another client, redirect or verifier.');
  }
  if (f.resource !== undefined && acceptedResource(f.resource, origin) !== code.resource) {
    return oauthError('invalid_target', 'The resource differs from the one this code was issued for.');
  }
  const t = newTokens(now);
  await store.createGrant({
    agentId: code.agentId, clientId: code.clientId, clientName: code.clientName, scope: code.scope, resource: code.resource,
    expiresAt: t.stored.refreshExpiresAt,
  }, t.stored, codeHash);
  return answer(t, code.scope);
}

async function refresh(f: Record<string, string>, now: number): Promise<NextResponse> {
  if (!f.refresh_token) return oauthError('invalid_request', 'Send refresh_token.');
  const store = oauthStore();
  const nowIso = new Date(now).toISOString();
  const taken = await store.takeRefresh(hashSecret(f.refresh_token), nowIso);
  if (!taken || (f.client_id && f.client_id !== taken.grant.clientId)) return oauthError('invalid_grant', DEAD_REFRESH);
  if (taken.usedAt && now - Date.parse(taken.usedAt) > OAUTH.refreshReuseGraceSeconds * 1000) {
    await store.revokeGrant(taken.grant.id, 'refresh token reused', nowIso);
    return oauthError('invalid_grant', DEAD_REFRESH);
  }
  const t = newTokens(now);
  await store.addTokens(taken.grant.id, t.stored);
  return answer(t, taken.grant.scope);
}

export async function POST(request: Request) {
  const f = await fieldsOf(request);
  const now = Date.now();
  try {
    if (f.grant_type === 'authorization_code') return await exchangeCode(f, publicOrigin(request.headers), now);
    if (f.grant_type === 'refresh_token') return await refresh(f, now);
    return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  } catch (err) {
    logError('oauth', 'Token request failed', err);
    return oauthError('server_error', "We couldn't finish this token request. Try again shortly.", 500);
  }
}
