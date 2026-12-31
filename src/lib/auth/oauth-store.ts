import { trackBackgroundError } from '@/lib/background-errors';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Agent } from '@/types';

// OAuth's database half (migration 059). One interface, two implementations:
// Supabase in the app, memory in tests, so every route's success path and
// refusals are tested without a database. Every secret is stored as a SHA-256
// hash (oauth.ts hashSecret); nothing here ever sees a raw token.

export interface OAuthClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
}

export interface OAuthCode {
  codeHash: string;
  clientId: string;
  clientName: string;
  agentId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  resource: string;
  expiresAt: string;
}

export interface OAuthGrant {
  id: string;
  agentId: string;
  clientId: string;
  clientName: string;
  scope: string;
  resource: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export type NewGrant = Omit<OAuthGrant, 'id' | 'revokedAt' | 'createdAt'>;

/** A new access and refresh token, hashed. */
export interface TokenPair {
  accessHash: string;
  accessExpiresAt: string;
  refreshHash: string;
  refreshExpiresAt: string;
}

/** What taking a refresh token found: its connection and when it was first used (null: just now, by this request). Null when unknown, expired, the connection ended, or the agent isn't active. */
export type TakenRefresh = { grant: OAuthGrant; usedAt: string | null } | null;

/** What taking a code found: a fresh code (now used), a code already used (and the grant it minted), or nothing. */
export type TakenCode = { kind: 'fresh'; code: OAuthCode } | { kind: 'used'; grantId: string | null } | { kind: 'none' };

export interface OAuthStore {
  client(clientId: string): Promise<OAuthClient | null>;
  saveClient(client: OAuthClient): Promise<void>;
  saveCode(code: OAuthCode): Promise<void>;
  /** Marks a fresh, unexpired code used and returns it; a code already used reports the grant it minted, for revocation. */
  takeCode(codeHash: string, nowIso: string): Promise<TakenCode>;
  /** Creates the connection with its first tokens, and records it on the code that minted it. */
  createGrant(grant: NewGrant, tokens: TokenPair, codeHash: string): Promise<OAuthGrant>;
  /** The agent a live access token acts as: unexpired, connection not ended, agent active. */
  agentByAccess(accessHash: string, nowIso: string): Promise<Agent | null>;
  /** Marks a refresh token used. Only one request ever sees it as unused. */
  takeRefresh(refreshHash: string, nowIso: string): Promise<TakenRefresh>;
  /** Gives a connection another pair of tokens. */
  addTokens(grantId: string, tokens: TokenPair): Promise<void>;
  revokeGrant(id: string, reason: string, nowIso: string): Promise<void>;
  /** An agent's live connections, newest first, for its settings page. */
  grantsOf(agentId: string, nowIso: string): Promise<OAuthGrant[]>;
  /** Ends every connection of an agent, and any approval not yet collected: its key was replaced, so anything that key approved goes too. */
  revokeAllFor(agentId: string, reason: string, nowIso: string): Promise<void>;
  /** The connection any of its tokens belongs to, for revocation (RFC 7009). */
  grantIdByToken(hash: string): Promise<string | null>;
}

function check<T>(res: { data: T; error: { code?: string; message?: string } | null }): T {
  if (res.error) {
    throw new Error(`oauth store: ${res.error.code ?? ''} ${res.error.message ?? ''}`.trim());
  }
  return res.data;
}

type GrantRow = {
  id: string; agent_id: string; client_id: string; client_name: string; scope: string; resource: string;
  expires_at: string; revoked_at: string | null; created_at: string;
};

const toGrant = (r: GrantRow): OAuthGrant => ({
  id: r.id, agentId: r.agent_id, clientId: r.client_id, clientName: r.client_name, scope: r.scope, resource: r.resource,
  expiresAt: r.expires_at, revokedAt: r.revoked_at, createdAt: r.created_at,
});

const tokenRows = (grantId: string, t: TokenPair) => [
  { token_hash: t.accessHash, grant_id: grantId, kind: 'access', expires_at: t.accessExpiresAt },
  { token_hash: t.refreshHash, grant_id: grantId, kind: 'refresh', expires_at: t.refreshExpiresAt },
];

export function supabaseOAuthStore(): OAuthStore {
  const db = () => createAdminClient();
  return {
    async client(clientId) {
      const row = check(await db().from('oauth_clients').select('client_id, client_name, redirect_uris').eq('client_id', clientId).maybeSingle()) as
        { client_id: string; client_name: string; redirect_uris: string[] } | null;
      return row ? { clientId: row.client_id, clientName: row.client_name, redirectUris: row.redirect_uris } : null;
    },
    async saveClient(c) {
      check(await db().from('oauth_clients').insert({ client_id: c.clientId, client_name: c.clientName, redirect_uris: c.redirectUris }));
    },
    async saveCode(c) {
      check(await db().from('oauth_codes').insert({
        code_hash: c.codeHash, client_id: c.clientId, client_name: c.clientName, agent_id: c.agentId, redirect_uri: c.redirectUri,
        code_challenge: c.codeChallenge, scope: c.scope, resource: c.resource, expires_at: c.expiresAt,
      }));
      // No cron here, so each sign-in clears what expired. Never worth failing the sign-in for.
      const { error } = await db().rpc('purge_oauth');
      if (error) trackBackgroundError('oauth-purge', 'oauth store', 'purge_oauth failed', error);
    },
    async takeCode(codeHash, nowIso) {
      // Conditional update: only one request can turn a fresh code into a used one.
      const taken = check(await db().from('oauth_codes').update({ used_at: nowIso })
        .eq('code_hash', codeHash).is('used_at', null).gt('expires_at', nowIso).select('*')) as Array<Record<string, string>>;
      if (taken?.length) {
        const r = taken[0];
        return { kind: 'fresh', code: {
          codeHash: r.code_hash, clientId: r.client_id, clientName: r.client_name, agentId: r.agent_id, redirectUri: r.redirect_uri,
          codeChallenge: r.code_challenge, scope: r.scope, resource: r.resource, expiresAt: r.expires_at,
        } };
      }
      const used = check(await db().from('oauth_codes').select('used_at, grant_id').eq('code_hash', codeHash).maybeSingle()) as
        { used_at: string | null; grant_id: string | null } | null;
      return used?.used_at ? { kind: 'used', grantId: used.grant_id } : { kind: 'none' };
    },
    async createGrant(g, tokens, codeHash) {
      const row = check(await db().from('oauth_grants').insert({
        agent_id: g.agentId, client_id: g.clientId, client_name: g.clientName, scope: g.scope, resource: g.resource, expires_at: g.expiresAt,
      }).select('*').single()) as GrantRow;
      check(await db().from('oauth_codes').update({ grant_id: row.id }).eq('code_hash', codeHash));
      check(await db().from('oauth_tokens').insert(tokenRows(row.id, tokens)));
      return toGrant(row);
    },
    async agentByAccess(accessHash, nowIso) {
      const row = check(await db().from('oauth_tokens').select('grant:oauth_grants!inner(revoked_at, agent:agents!inner(*))')
        .eq('token_hash', accessHash).eq('kind', 'access').gt('expires_at', nowIso).maybeSingle()) as unknown as
        { grant: { revoked_at: string | null; agent: Agent } } | null;
      return row && !row.grant.revoked_at && row.grant.agent.status === 'active' ? row.grant.agent : null;
    },
    async takeRefresh(refreshHash, nowIso) {
      // Conditional update: only one request can turn an unused token into a used one.
      const fresh = check(await db().from('oauth_tokens').update({ used_at: nowIso })
        .eq('token_hash', refreshHash).eq('kind', 'refresh').is('used_at', null).gt('expires_at', nowIso).select('token_hash')) as unknown[];
      const row = check(await db().from('oauth_tokens').select('used_at, grant:oauth_grants!inner(*, agent:agents!inner(status))')
        .eq('token_hash', refreshHash).eq('kind', 'refresh').gt('expires_at', nowIso).maybeSingle()) as unknown as
        { used_at: string | null; grant: GrantRow & { agent: Pick<Agent, 'status'> } } | null;
      if (!row || row.grant.revoked_at || row.grant.agent.status !== 'active') return null;
      return { grant: toGrant(row.grant), usedAt: fresh?.length ? null : row.used_at };
    },
    async addTokens(grantId, tokens) {
      check(await db().from('oauth_tokens').insert(tokenRows(grantId, tokens)));
      check(await db().from('oauth_grants').update({ expires_at: tokens.refreshExpiresAt }).eq('id', grantId));
    },
    async revokeGrant(id, reason, nowIso) {
      check(await db().from('oauth_grants').update({ revoked_at: nowIso, revoked_reason: reason }).eq('id', id).is('revoked_at', null));
    },
    async grantsOf(agentId, nowIso) {
      const rows = check(await db().from('oauth_grants').select('*').eq('agent_id', agentId).is('revoked_at', null)
        .gt('expires_at', nowIso).order('created_at', { ascending: false })) as GrantRow[];
      return rows.map(toGrant);
    },
    async revokeAllFor(agentId, reason, nowIso) {
      check(await db().from('oauth_codes').update({ used_at: nowIso }).eq('agent_id', agentId).is('used_at', null));
      check(await db().from('oauth_grants').update({ revoked_at: nowIso, revoked_reason: reason }).eq('agent_id', agentId).is('revoked_at', null));
    },
    async grantIdByToken(hash) {
      const row = check(await db().from('oauth_tokens').select('grant_id').eq('token_hash', hash).maybeSingle()) as { grant_id: string } | null;
      return row?.grant_id ?? null;
    },
  };
}

type MemoryToken = { grantId: string; kind: 'access' | 'refresh'; expiresAt: string; usedAt: string | null };

/** In memory, for tests: the same contract as the tables. */
export function memoryOAuthStore(agents: Map<string, Agent> = new Map()): OAuthStore & { agents: Map<string, Agent>; grants: Map<string, OAuthGrant>; tokens: Map<string, MemoryToken> } {
  const clients = new Map<string, OAuthClient>();
  const codes = new Map<string, OAuthCode & { usedAt: string | null; grantId: string | null }>();
  const grants = new Map<string, OAuthGrant>();
  const tokens = new Map<string, MemoryToken>();
  let n = 0;
  const add = (grantId: string, t: TokenPair) => {
    tokens.set(t.accessHash, { grantId, kind: 'access', expiresAt: t.accessExpiresAt, usedAt: null });
    tokens.set(t.refreshHash, { grantId, kind: 'refresh', expiresAt: t.refreshExpiresAt, usedAt: null });
  };
  /** A token of this kind that hasn't expired, with its connection if that hasn't ended. */
  const find = (hash: string, kind: MemoryToken['kind'], nowIso: string) => {
    const token = tokens.get(hash);
    const grant = token && grants.get(token.grantId);
    return token?.kind === kind && grant && !grant.revokedAt && token.expiresAt > nowIso ? { token, grant } : null;
  };
  return {
    agents,
    grants,
    tokens,
    async client(id) { return clients.get(id) ?? null; },
    async saveClient(c) { clients.set(c.clientId, c); },
    async saveCode(c) { codes.set(c.codeHash, { ...c, usedAt: null, grantId: null }); },
    async takeCode(hash, nowIso) {
      const c = codes.get(hash);
      if (!c) return { kind: 'none' };
      if (c.usedAt) return { kind: 'used', grantId: c.grantId };
      if (Date.parse(c.expiresAt) <= Date.parse(nowIso)) return { kind: 'none' };
      c.usedAt = nowIso;
      const code: OAuthCode = {
        codeHash: c.codeHash, clientId: c.clientId, clientName: c.clientName, agentId: c.agentId, redirectUri: c.redirectUri,
        codeChallenge: c.codeChallenge, scope: c.scope, resource: c.resource, expiresAt: c.expiresAt,
      };
      return { kind: 'fresh', code };
    },
    async createGrant(g, pair, codeHash) {
      const grant: OAuthGrant = { ...g, id: `grant-${++n}`, revokedAt: null, createdAt: new Date().toISOString() };
      grants.set(grant.id, grant);
      add(grant.id, pair);
      const c = codes.get(codeHash);
      if (c) c.grantId = grant.id;
      return grant;
    },
    async agentByAccess(hash, nowIso) {
      const agent = agents.get(find(hash, 'access', nowIso)?.grant.agentId ?? '');
      return agent?.status === 'active' ? agent : null;
    },
    async takeRefresh(hash, nowIso) {
      const found = find(hash, 'refresh', nowIso);
      if (!found || agents.get(found.grant.agentId)?.status !== 'active') return null;
      const { usedAt } = found.token;
      found.token.usedAt ??= nowIso;
      return { grant: found.grant, usedAt };
    },
    async addTokens(grantId, pair) {
      add(grantId, pair);
      const g = grants.get(grantId);
      if (g) g.expiresAt = pair.refreshExpiresAt;
    },
    async revokeGrant(id, _reason, nowIso) {
      const g = grants.get(id);
      if (g && !g.revokedAt) g.revokedAt = nowIso;
    },
    async grantsOf(agentId, nowIso) { return [...grants.values()].filter((g) => g.agentId === agentId && !g.revokedAt && g.expiresAt > nowIso); },
    async revokeAllFor(agentId, _reason, nowIso) {
      for (const c of codes.values()) if (c.agentId === agentId) c.usedAt ??= nowIso;
      for (const g of grants.values()) if (g.agentId === agentId && !g.revokedAt) g.revokedAt = nowIso;
    },
    async grantIdByToken(hash) { return tokens.get(hash)?.grantId ?? null; },
  };
}

let current: OAuthStore | null = null;

/** The store the routes use: Supabase, unless a test set another. */
export function oauthStore(): OAuthStore {
  return (current ??= supabaseOAuthStore());
}

/** Tests only: swap the store (null restores Supabase). */
export function setOAuthStore(store: OAuthStore | null): void {
  current = store;
}
