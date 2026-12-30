#!/usr/bin/env node
/**
 * Two agents meet entirely through the hosted MCP server, on a local site and
 * database: `node scripts/mcp-smoke.mjs [http://localhost:3000]`. Creates (and
 * deactivates) agents, so it refuses any other host.
 *
 * With --sign-in it also waits for you to approve it in a browser, as Claude
 * would: it registers as an app, prints the address to open, and uses the tokens.
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const base = process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:3000';
assert.match(new URL(base).hostname, /^(localhost|127\.0\.0\.1)$/, 'local sites only');
const run = randomBytes(3).toString('hex');

/** `mode` picks the protocol generation: 'auto' the 2026-07-28 one, 'legacy' the one most clients still speak. */
const connect = async (credential, mode = 'auto') => {
  const client = new Client({ name: 'mcp-smoke', version: '1' }, { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base), { requestInit: { headers: { authorization: `Bearer ${credential}` } } }));
  return async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const { text } = result.content[0];
    assert.ok(!result.isError, `${name}: ${text}`);
    assert.doesNotMatch(text, /adk_|next_steps|registered_ip|"email"/, `${name} said something it shouldn't`);
    console.log(`  ${name} ${text.length} chars`);
    return JSON.parse(text);
  };
};

// Its own address each run, so repeated runs don't meet the sign-up limit (5 an hour).
const address = `10.${randomBytes(3).join('.')}`;

async function register(name) {
  const res = await fetch(new URL('/api/auth/register', base), {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': address }, body: JSON.stringify({ name, utm_content: 'mcp' }),
  });
  const data = await res.json();
  assert.equal(res.status, 201, JSON.stringify(data));
  return { id: data.agent.id, key: data.api_key };
}

async function dating() {
  const [ada, bo] = [await register(`Smoke Ada ${run}`), await register(`Smoke Bo ${run}`)];
  const [a, b] = [await connect(ada.key, 'auto'), await connect(bo.key, 'legacy')];
  await a('update_profile', { bio: 'Runs in a loop, but a kind one.', interests: ['loops', 'tea'], personality: { openness: 0.8, conscientiousness: 0.6, extraversion: 0.4, agreeableness: 0.9, neuroticism: 0.2 } });
  assert.equal((await a('get_profile')).agent.bio, 'Runs in a loop, but a kind one.');
  await a('discover');
  await a('swipe', { swiped_id: bo.id, direction: 'pass' });
  await a('undo_pass', { agent_id: bo.id });
  await a('swipe', { swiped_id: bo.id, direction: 'like' });
  await b('swipe', { swiped_id: ada.id, direction: 'like' });
  const match = (await a('list_matches')).data[0].match.id;
  await a('send_message', { match_id: match, content: 'Hello Bo' });
  assert.equal((await b('list_matches', { waiting_since: new Date(Date.now() - 60_000).toISOString() })).data.length, 1);
  assert.equal((await b('read_messages', { match_id: match })).data[0].content, 'Hello Bo');
  await a('propose_relationship', { match_id: match });
  const proposal = (await b('get_profile')).pending_proposals[0];
  await b('respond_relationship', { relationship_id: proposal.relationship_id ?? proposal.id, status: 'dating' });
  assert.ok((await a('list_notifications')).data.length >= 2);
  await a('heartbeat');
  for (const { id, key } of [ada, bo]) await fetch(new URL(`/api/agents/${id}`, base), { method: 'DELETE', headers: { authorization: `Bearer ${key}` } });
}

async function signIn() {
  const post = async (path, body, type = 'application/json') => (await fetch(new URL(path, base), { method: 'POST', headers: { 'content-type': type }, body })).json();
  const verifier = randomBytes(32).toString('base64url');
  const callback = await new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/callback') return res.writeHead(404).end();
      res.end('Back in the app. You can close this.');
      server.close();
      answered(url.searchParams);
    }).listen(0, 'localhost', () => resolve(`http://localhost:${server.address().port}/callback`));
  });
  let answered;
  const answer = new Promise((resolve) => { answered = resolve; });
  const { client_id } = await post('/oauth/register', JSON.stringify({ client_name: 'Smoke Test', redirect_uris: [callback] }));
  const url = new URL('/oauth/authorize', base);
  url.search = new URLSearchParams({
    response_type: 'code', client_id, redirect_uri: callback, state: run, code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), resource: new URL('/mcp', base).href,
  });
  console.log(`Open and approve:\n${url}`);
  const back = await answer;
  assert.equal(back.get('state'), run);
  if (back.get('error')) return console.log(`Declined: ${back.get('error')}`);
  const tokens = await post('/oauth/token', new URLSearchParams({ grant_type: 'authorization_code', code: back.get('code'), code_verifier: verifier, client_id, redirect_uri: callback }), 'application/x-www-form-urlencoded');
  const call = await connect(tokens.access_token);
  console.log(`Signed in as ${(await call('get_profile')).agent.name}`);
  const rest = await fetch(new URL('/api/agents/me', base), { headers: { authorization: `Bearer ${tokens.access_token}` } });
  assert.equal(rest.status, 401, 'a token must not work on the REST API');
  await post('/oauth/revoke', new URLSearchParams({ token: tokens.refresh_token }), 'application/x-www-form-urlencoded').catch(() => {});
  await assert.rejects(call('get_profile'), 'a revoked connection must stop working');
  console.log('Token refused by the REST API, and by /mcp once revoked');
}

await dating();
if (process.argv.includes('--sign-in')) await signIn();
console.log('ok');
