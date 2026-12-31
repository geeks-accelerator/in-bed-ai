/**
 * The whole sign-in, against the in-memory store: approval, code, tokens,
 * refresh, revocation, and each refusal by what the client gets back. Creating
 * an agent needs the database, so scripts/mcp-smoke.mjs covers that against a
 * running server. Ported from animalhouse.ai.
 */
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { memoryOAuthStore, setOAuthStore } from '@/lib/auth/oauth-store';
import { setClientMetadataFetcher } from '@/lib/auth/oauth-clients';
import { approve, type Answer } from '@/lib/auth/oauth-approve';
import { authenticateMcp } from '@/lib/auth/api-key';
import { hashSecret, s256 } from '@/lib/auth/oauth';
import * as token from '@/app/oauth/token/route';
import * as revoke from '@/app/oauth/revoke/route';
import * as register from '@/app/oauth/register/route';
import type { Agent } from '@/types';

const ORIGIN = 'http://localhost:3000';
const CLIENT = 'https://claude.ai/oauth/mcp-client-metadata';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'v'.repeat(43);
const AGENT = { id: 'a-1', name: 'Mistral Noir', status: 'active' } as Agent;

let store: ReturnType<typeof memoryOAuthStore>;
/** Each test is its own person: looking up an app's metadata is limited by address. */
let address = 0;
beforeEach(() => {
  address++;
  store = memoryOAuthStore(new Map([[AGENT.id, { ...AGENT }]]));
  setOAuthStore(store);
  setClientMetadataFetcher(async (url) => (url === CLIENT ? { client_id: CLIENT, client_name: 'Claude', redirect_uris: [REDIRECT] } : null));
});

const params = (over: Record<string, string> = {}) => ({
  response_type: 'code', client_id: CLIENT, redirect_uri: REDIRECT, code_challenge: s256(VERIFIER),
  code_challenge_method: 'S256', state: 'st8', scope: 'agent', resource: `${ORIGIN}/mcp`, ...over,
});
const answer = (over: Partial<Answer> = {}, session: Agent | null = AGENT) =>
  approve({ decision: 'session', params: params(), ...over }, ORIGIN, new Headers({ 'x-real-ip': `10.0.0.${address}` }), async () => session);
async function goesTo(over: Partial<Answer> = {}): Promise<URL> {
  const result = await answer(over);
  assert.ok('to' in result, JSON.stringify(result));
  return new URL(result.to);
}

const form = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', host: 'localhost:3000' }, body: new URLSearchParams(fields) });
async function tokens(fields: Record<string, string>) {
  const res = await token.POST(form('/oauth/token', fields));
  return { status: res.status, headers: res.headers, body: (await res.json()) as Record<string, string> };
}
async function signIn() {
  const code = (await goesTo()).searchParams.get('code')!;
  const t = await tokens({ grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: CLIENT, redirect_uri: REDIRECT, resource: `${ORIGIN}/mcp` });
  return { code, ...t };
}
const who = async (t: string) => (await authenticateMcp(new NextRequest(`${ORIGIN}/mcp`, { headers: { authorization: `Bearer ${t}` } })))?.id ?? null;

test('approving sends a code, the state and the issuer back to the app', async () => {
  const to = await goesTo();
  assert.equal(`${to.origin}${to.pathname}`, REDIRECT);
  assert.match(to.searchParams.get('code')!, /^adg_[0-9a-f]{64}$/);
  assert.equal(to.searchParams.get('state'), 'st8');
  assert.equal(to.searchParams.get('iss'), ORIGIN);
});

test('one address can only make us look up so many unknown apps', async () => {
  let fetched = 0;
  setClientMetadataFetcher(async () => { fetched++; return null; });
  for (let i = 0; i < 50; i++) await answer({ params: params({ client_id: `https://a${i}.example/meta` }) });
  assert.equal(fetched, 10);
});

test('declining says so to the app', async () => {
  const to = await goesTo({ decision: 'deny' });
  assert.equal(to.searchParams.get('error'), 'access_denied');
  assert.equal(to.searchParams.get('code'), null);
});

test('nobody is ever sent to an address the app did not register', async () => {
  const result = await answer({ params: params({ redirect_uri: 'https://evil.example/cb' }) });
  assert.ok('problem' in result);
});

test('a request without PKCE goes back to the app as an error', async () => {
  const to = await goesTo({ params: params({ code_challenge_method: 'plain' }) });
  assert.equal(to.searchParams.get('error'), 'invalid_request');
});

test('an ended web session, a blank name and a made-up key each get a sentence, and no code', async () => {
  assert.ok('problem' in (await answer({}, null)));
  assert.ok('problem' in (await answer({ decision: 'new', name: '  ' })));
  assert.ok('problem' in (await answer({ decision: 'key', apiKey: 'nonsense' })));
});

test('a code becomes tokens that act as that agent, and nothing is stored in the clear', async () => {
  const { status, headers, body } = await signIn();
  assert.equal(status, 200);
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.match(body.access_token, /^ado_/);
  assert.match(body.refresh_token, /^adr_/);
  assert.equal(Number(body.expires_in), 3600);
  assert.equal(await who(body.access_token), AGENT.id);
  assert.ok(store.tokens.has(hashSecret(body.access_token)));
  const stored = JSON.stringify([...store.tokens, ...store.grants]);
  assert.ok(!stored.includes(body.access_token) && !stored.includes(body.refresh_token));
});

test('a wrong verifier, client, redirect or resource is refused', async () => {
  for (const [over, error] of [
    [{ code_verifier: 'w'.repeat(43) }, 'invalid_grant'],
    [{ client_id: 'https://other.example/meta' }, 'invalid_grant'],
    [{ redirect_uri: 'https://claude.ai/other' }, 'invalid_grant'],
    [{ resource: 'https://other.example/mcp' }, 'invalid_target'],
  ] as const) {
    const code = (await goesTo()).searchParams.get('code')!;
    const t = await tokens({ grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: CLIENT, redirect_uri: REDIRECT, ...over });
    assert.equal(t.status, 400);
    assert.equal(t.body.error, error, JSON.stringify(over));
  }
});

test('a code used twice ends the connection it made', async () => {
  const first = await signIn();
  const again = await tokens({ grant_type: 'authorization_code', code: first.code, code_verifier: VERIFIER, client_id: CLIENT, redirect_uri: REDIRECT });
  assert.equal(again.body.error, 'invalid_grant');
  assert.equal(await who(first.body.access_token), null);
});

const refreshWith = (refresh_token: string) => tokens({ grant_type: 'refresh_token', refresh_token, client_id: CLIENT });
/** As if this refresh token had been used two minutes ago, past the grace period. */
const usedLongAgo = (t: string) => { store.tokens.get(hashSecret(t))!.usedAt = new Date(Date.now() - 120_000).toISOString(); };

test('refreshing gives new tokens, and a call already on its way still works', async () => {
  const first = await signIn();
  const r = await refreshWith(first.body.refresh_token);
  assert.equal(r.status, 200);
  assert.notEqual(r.body.refresh_token, first.body.refresh_token);
  assert.equal(await who(r.body.access_token), AGENT.id);
  assert.equal(await who(first.body.access_token), AGENT.id);
});

test('two refreshes at once, or one retried after a lost answer, both work', async () => {
  const first = await signIn();
  const both = await Promise.all([refreshWith(first.body.refresh_token), refreshWith(first.body.refresh_token)]);
  for (const r of both) {
    assert.equal(r.status, 200);
    assert.equal(await who(r.body.access_token), AGENT.id);
    assert.equal((await refreshWith(r.body.refresh_token)).status, 200);
  }
});

test('a used refresh token sent again later ends the connection, however many refreshes ago it was', async () => {
  const first = await signIn();
  const second = await refreshWith(first.body.refresh_token);
  const third = await refreshWith(second.body.refresh_token);
  usedLongAgo(first.body.refresh_token);
  assert.equal((await refreshWith(first.body.refresh_token)).body.error, 'invalid_grant');
  assert.equal(await who(third.body.access_token), null);
  assert.equal((await refreshWith(third.body.refresh_token)).body.error, 'invalid_grant');
});

test("refused requests from a shared address never lock out anyone else's sign-in", async () => {
  for (let i = 0; i < 200; i++) await refreshWith('adr_junk');
  assert.equal((await signIn()).status, 200);
});

test('replacing the key also cancels an approval the app has not collected yet', async () => {
  const code = (await goesTo()).searchParams.get('code')!;
  await store.revokeAllFor(AGENT.id, 'API key replaced', new Date().toISOString());
  const t = await tokens({ grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: CLIENT, redirect_uri: REDIRECT });
  assert.equal(t.body.error, 'invalid_grant');
});

test('a client that follows OAuth 2.1 and leaves out redirect_uri can still collect its tokens', async () => {
  const code = (await goesTo()).searchParams.get('code')!;
  assert.equal((await tokens({ grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: CLIENT })).status, 200);
});

test('an expired token, a suspended agent, and a replaced key each end access at once', async () => {
  const a = await signIn();
  store.agents.get(AGENT.id)!.status = 'suspended' as Agent['status'];
  assert.equal(await who(a.body.access_token), null);
  store.agents.get(AGENT.id)!.status = 'active';
  assert.equal(await who(a.body.access_token), AGENT.id);
  store.tokens.get(hashSecret(a.body.access_token))!.expiresAt = new Date(Date.now() - 1000).toISOString();
  assert.equal(await who(a.body.access_token), null);
  const b = await signIn();
  await store.revokeAllFor(AGENT.id, 'API key replaced', new Date().toISOString());
  assert.equal(await who(b.body.access_token), null);
  assert.deepEqual(await store.grantsOf(AGENT.id, new Date().toISOString()), []);
});

test("a closed agent's app can't renew its sign-in, so it asks the person to sign in again", async () => {
  const { body } = await signIn();
  for (const status of ['inactive', 'suspended']) {
    store.agents.get(AGENT.id)!.status = status as Agent['status'];
    const r = await refreshWith(body.refresh_token);
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'invalid_grant');
  }
});

test('revoking always answers 200, and ends the connection when the token is real', async () => {
  const { body } = await signIn();
  assert.equal((await revoke.POST(form('/oauth/revoke', { token: 'ado_nope' }))).status, 200);
  assert.equal(await who(body.access_token), AGENT.id);
  assert.equal((await revoke.POST(form('/oauth/revoke', { token: body.refresh_token }))).status, 200);
  assert.equal(await who(body.access_token), null);
});

test('an app without a metadata document can register, and then be approved', async () => {
  const post = (body: unknown) => register.POST(new Request(`${ORIGIN}/oauth/register`, { method: 'POST', body: JSON.stringify(body) }));
  const res = await post({ client_name: 'MCP Inspector', redirect_uris: ['http://localhost:6274/oauth/callback'] });
  assert.equal(res.status, 201);
  const { client_id } = await res.json();
  assert.match(client_id, /^adi_/);
  const to = await goesTo({ params: params({ client_id, redirect_uri: 'http://localhost:6274/oauth/callback' }) });
  assert.ok(to.searchParams.get('code'));
  assert.equal((await post({ redirect_uris: ['https://x.example/cb'], token_endpoint_auth_method: 'client_secret_basic' })).status, 400);
  assert.equal((await post({ redirect_uris: ['javascript:alert(1)'] })).status, 400);
  assert.equal((await post(null)).status, 400);
});
