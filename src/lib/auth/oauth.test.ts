/** The rules of the hosted MCP server's sign-in, each named for the client behaviour it protects. Ported from animalhouse.ai. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptedResource, canonicalResource, challengeShaped, cleanClientName, hashSecret, newSecret, oauthSurface, publicOrigin,
  redirectAllowed, redirectMatches, resourceMetadata, s256, serverMetadata, signInChallenge, verifierShaped,
} from '@/lib/auth/oauth';
import { SURFACES } from '@/lib/attribution';
import { SITE_URL } from '@/lib/agent-discovery';
import { clientFromDocument, isDocumentClientId, resolveClient, setClientMetadataFetcher } from '@/lib/auth/oauth-clients';
import { isInternalAddress, publicUrlAllowed } from '@/lib/net/fetch-public-url';

const O = 'https://inbed.ai';

test('Claude can use a client metadata document: both fields it requires are there', () => {
  const m = serverMetadata(O);
  assert.equal(m.client_id_metadata_document_supported, true);
  assert.ok(m.token_endpoint_auth_methods_supported.includes('none'));
  assert.deepEqual(m.code_challenge_methods_supported, ['S256']);
  assert.equal(m.authorization_response_iss_parameter_supported, true);
});

test('the resource document and the challenge name /mcp exactly', () => {
  assert.equal(resourceMetadata(O).resource, 'https://inbed.ai/mcp');
  assert.deepEqual(resourceMetadata(O).authorization_servers, [O]);
  assert.equal(signInChallenge(O), 'Bearer resource_metadata="https://inbed.ai/.well-known/oauth-protected-resource/mcp", scope="agent"');
  assert.match(signInChallenge(O, 'invalid_token'), /^Bearer error="invalid_token", resource_metadata=/);
});

test('publicOrigin never trusts a Host header, except a local dev server', () => {
  const of = (host: string) => publicOrigin(new Headers({ host }));
  assert.equal(of('evil.example'), SITE_URL);
  assert.equal(of('localhost.evil.example'), SITE_URL);
  assert.equal(of('localhost:3002'), 'http://localhost:3002');
});

test('a token is for /mcp and nothing else', () => {
  assert.equal(canonicalResource('HTTPS://inbed.ai:443/mcp/'), 'https://inbed.ai/mcp');
  assert.equal(acceptedResource(undefined, O), `${O}/mcp`);
  assert.equal(acceptedResource('https://inbed.ai/mcp/', O), `${O}/mcp`);
  assert.equal(acceptedResource('https://inbed.ai', O), null);
  assert.equal(acceptedResource('https://other.example/mcp', O), null);
});

test('secrets are random, and stored only as their hash', () => {
  const t = newSecret('ado_');
  assert.match(t, /^ado_[0-9a-f]{64}$/);
  assert.match(hashSecret(t), /^[0-9a-f]{64}$/);
});

test('PKCE S256, as RFC 7636 appendix B has it', () => {
  assert.equal(s256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  assert.equal(verifierShaped('a'.repeat(43)), true);
  assert.equal(verifierShaped('a'.repeat(42)), false);
  assert.equal(challengeShaped('plain-text'), false);
});

test("redirects: a web callback, a loopback address, an app's own scheme, and nothing the browser would run", () => {
  for (const good of ['https://claude.ai/api/mcp/auth_callback', 'http://localhost:3118/callback', 'http://127.0.0.1/callback', 'cursor://anysphere.cursor-mcp/oauth/callback', 'com.example.app:/oauth']) {
    assert.equal(redirectAllowed(good), true, good);
  }
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'http://evil.example/cb', 'https://10.0.0.1/cb', 'https://claude.ai/cb#frag', 'https://user:pw@claude.ai/cb', 'https://localhost-only/cb',
    // Schemes that open a web page in a browser, which would hand the code to it.
    'microsoft-edge:https://evil.example/cb', 'x-safari-https://evil.example/cb', 'googlechromes://evil.example/cb', 'intent://evil.example/cb', 'unknown-app://cb']) {
    assert.equal(redirectAllowed(bad), false, bad);
  }
});

test('a redirect matches exactly, except a loopback port, which Claude Code picks at runtime', () => {
  const registered = ['https://claude.ai/api/mcp/auth_callback', 'http://localhost/callback'];
  assert.equal(redirectMatches(registered, 'https://claude.ai/api/mcp/auth_callback'), true);
  assert.equal(redirectMatches(registered, 'https://claude.ai/api/mcp/auth_callback/'), false);
  assert.equal(redirectMatches(registered, 'http://localhost:3118/callback'), true);
  assert.equal(redirectMatches(registered, 'http://localhost:3118/other'), false);
  assert.equal(redirectMatches(registered, 'http://127.0.0.1:3118/callback'), false);
});

test('every sign-up through an app is credited to a surface we publish', () => {
  const cases = {
    'https://claude.ai/api/mcp/auth_callback': 'oauth:claude.ai',
    'https://chatgpt.com/connector/oauth/x': 'oauth:chatgpt.com',
    'http://localhost:3118/callback': 'oauth:local',
    'cursor://x/cb': 'oauth:local',
    'https://someone.example/cb': 'oauth:other',
  };
  for (const [redirect, surface] of Object.entries(cases)) {
    assert.equal(oauthSurface(redirect), surface);
    assert.ok(SURFACES.has(surface), surface);
  }
});

test("an app's name is cleaned before a person reads it", () => {
  assert.equal(cleanClientName('<b>Claude</b>\u202e\u0000'), 'Claude');
  assert.equal(cleanClientName(42), '');
  assert.equal(cleanClientName('x'.repeat(500)).length, 100);
});

const DOC = 'https://claude.ai/oauth/mcp-client-metadata';

test('a client document must name itself and list only redirects we accept', () => {
  const good = { client_id: DOC, client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] };
  assert.deepEqual(clientFromDocument(DOC, good), { clientId: DOC, clientName: 'Claude', redirectUris: good.redirect_uris });
  assert.equal(clientFromDocument(DOC, { ...good, client_id: 'https://evil.example/meta' }), null);
  assert.equal(clientFromDocument(DOC, { ...good, redirect_uris: ['javascript:alert(1)'] }), null);
  assert.equal(clientFromDocument(DOC, { ...good, redirect_uris: [] }), null);
  assert.equal(clientFromDocument(DOC, null), null);
  assert.equal(isDocumentClientId('https://claude.ai/'), false);
  assert.equal(isDocumentClientId('adi_123'), false);
});

test('a good client document is fetched once; an unusable one is asked for again', async () => {
  let calls = 0;
  setClientMetadataFetcher(async () => { calls++; return { client_id: DOC, redirect_uris: ['https://claude.ai/cb'] }; });
  await resolveClient(DOC); await resolveClient(DOC);
  assert.equal(calls, 1);
  setClientMetadataFetcher(async () => { calls++; return null; });
  assert.equal(await resolveClient(DOC), null); await resolveClient(DOC);
  assert.equal(calls, 3);
  setClientMetadataFetcher(null);
});

test('the fetch for a client document never reaches an internal address', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.1', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', 'not-an-ip']) assert.equal(isInternalAddress(a), true, a);
  assert.equal(isInternalAddress('8.8.8.8'), false);
  for (const u of ['http://claude.ai/x', 'https://claude.ai:8443/x', 'https://localhost/x', 'https://db.internal/x', 'https://10.0.0.1/x', 'https://[::1]/x', 'https://u:p@claude.ai/x']) assert.equal(publicUrlAllowed(u), false, u);
  assert.equal(publicUrlAllowed(DOC), true);
});
