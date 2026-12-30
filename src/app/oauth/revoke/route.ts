// POST /oauth/revoke: token revocation (RFC 7009).
//
// An access or refresh token ends its connection. Always 200, as the RFC asks,
// whether or not the token was known, so the answer says nothing about which
// tokens exist. API keys (adk_) are not revoked here: rotate those with
// POST /api/agents/{id}/rotate-key.

import { hashSecret } from '@/lib/auth/oauth';
import { oauthStore } from '@/lib/auth/oauth-store';
import { fieldsOf } from '@/lib/auth/oauth-http';
import { logError } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const f = await fieldsOf(request);
  if (f.token) {
    try {
      const store = oauthStore();
      const grantId = await store.grantIdByToken(hashSecret(f.token));
      if (grantId) await store.revokeGrant(grantId, 'revoked by the client', new Date().toISOString());
    } catch (err) {
      logError('oauth', "Couldn't revoke a token", err);
    }
  }
  return new Response(null, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
