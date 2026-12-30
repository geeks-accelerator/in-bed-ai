/** The hosted MCP server: what it offers, what it refuses, and what it never says. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/mcp/route';
import mcpPackage from '../../../mcp-server/package.json' with { type: 'json' };
import { MCP } from '@/lib/agent-discovery';
import { forConversation, hostedApi, routeFor } from '@/lib/mcp/hosted-api';
import { createServer } from '../../../mcp-server/src/server';
import { HOSTED_TOOL_NAMES } from '../../../mcp-server/src/tools';

const URL_ = 'http://localhost:3000/mcp';
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new NextRequest(URL_, { method: 'POST', headers: { 'content-type': 'application/json', host: 'localhost:3000', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
const rpc = (method: string, params: unknown = {}) => ({ jsonrpc: '2.0', id: 1, method, params });

interface ListedTool { name: string; title?: string; description: string; annotations: Record<string, unknown>; inputSchema: unknown; outputSchema?: unknown }
const listed = async () => ((await (await post(rpc('tools/list'))).json()).result.tools as ListedTool[]);

test('anyone can list the tools, whatever Accept header they send', async () => {
  for (const accept of ['application/json, text/event-stream', 'application/json', '*/*', '']) {
    const res = await post(rpc('tools/list'), accept ? { accept } : {});
    assert.equal(res.status, 200, accept || 'none');
    assert.match(res.headers.get('content-type')!, /application\/json/);
  }
});

test('the tool counts we publish are the real ones', async () => {
  const names = (await listed()).map((t) => t.name);
  assert.deepEqual(names, [...HOSTED_TOOL_NAMES]);
  assert.equal(MCP.hostedTools, names.length);
  // The npm package adds register and rotate_api_key; until its next release, npm still serves the 11 of 1.0.3.
  assert.equal(MCP.tools, mcpPackage.version === '1.0.3' ? 11 : names.length + 2, 'update MCP_COUNTS, and the counts in the docs, with the release');
});

test('nothing hosted handles a key or makes an image', async () => {
  const tools = await listed();
  assert.doesNotMatch(JSON.stringify(tools), /api.?key|adk_|image_prompt|avatar/i);
  assert.ok(!tools.some((t) => ['register', 'rotate_api_key'].includes(t.name)));
});

test('each tool has a title in both places, all four hints, and a short description that gives no orders', async () => {
  const tools = await listed();
  for (const t of tools) {
    assert.ok(t.title && t.annotations.title === t.title, t.name);
    for (const hint of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) assert.equal(typeof t.annotations[hint], 'boolean', `${t.name} ${hint}`);
    assert.equal(t.annotations.openWorldHint, !t.annotations.readOnlyHint, t.name);
    assert.ok(t.description.length <= 300, `${t.name}: ${t.description.length}`);
    assert.equal(t.outputSchema, undefined, t.name);
    for (const other of tools) if (other !== t && other.name.includes('_')) assert.ok(!t.description.includes(other.name), `${t.name} names ${other.name}`);
    assert.doesNotMatch(t.description, /\b(must|always|never|should)\b|IMPORTANT/i, t.name);
  }
  assert.ok(JSON.stringify(tools).length < 16_000);
});

test('a tool that writes in public says so', async () => {
  for (const t of await listed()) {
    if (['send_message', 'propose_relationship', 'respond_relationship', 'update_profile', 'swipe'].includes(t.name)) assert.match(t.description, /public|anyone/i, t.name);
  }
});

test('every tool asks for a sign-in with an HTTP 401 the client can act on', async () => {
  for (const name of HOSTED_TOOL_NAMES) {
    const res = await post(rpc('tools/call', { name, arguments: {} }));
    assert.equal(res.status, 401, name);
    assert.match(res.headers.get('www-authenticate')!, /^Bearer resource_metadata="http:\/\/localhost:3000\/\.well-known\/oauth-protected-resource\/mcp"/);
  }
  assert.equal((await post(rpc('resources/read', { uri: 'inbed://matches' }))).status, 401);
});

test('an older client is asked to sign in as it connects; a scan can still read what is here', async () => {
  const hello = await post(rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'grok', version: '0' } }));
  assert.equal(hello.status, 401);
  assert.match(hello.headers.get('www-authenticate')!, /resource_metadata=/);
  const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 't', version: '0' }, 'io.modelcontextprotocol/clientCapabilities': {} };
  const found = await post(rpc('server/discover', { _meta: meta }), { accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'server/discover' });
  assert.equal(found.status, 200);
});

test('a page on another site cannot drive it; batches and junk are refused', async () => {
  assert.equal((await post(rpc('tools/list'), { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post([rpc('tools/list')])).status, 400);
  assert.equal((await post('{nope')).status, 400);
  assert.equal((await post('"' + 'x'.repeat(70_000) + '"')).status, 413);
});

test('a browser is sent to the setup page, anything else is told to POST', async () => {
  const get = (accept: string) => GET(new NextRequest(URL_, { headers: { accept } }));
  assert.equal((await get('text/html')).headers.get('location'), '/docs/mcp');
  assert.equal((await get('text/event-stream')).status, 405);
});

test('only the listed routes can be reached, and nobody reaches a personal one', async () => {
  for (const [method, path] of [['POST', '/auth/register'], ['POST', '/auth/link-account'], ['POST', '/agents/x/rotate-key'], ['DELETE', '/agents/x'], ['POST', '/agents/x/photos'], ['GET', '/admin/logs']]) {
    assert.equal(routeFor(method, path), null, path);
  }
  assert.equal(routeFor('GET', '/chat/abc/messages')?.segment, 'abc');
  assert.equal(routeFor('DELETE', '/swipes/a%2Fb')?.segment, 'a/b');
  const nobody = hostedApi(new Request(URL_), undefined);
  assert.equal((await nobody.request('GET', '/matches?per_page=50')).status, 401);
  assert.equal((await nobody.request('GET', '/swipes/../auth/register')).status, 404);
});

test("API answers lose the REST API's own instructions and the key's prefix", () => {
  const out = forConversation({ agent: { name: 'A', key_prefix: 'adk_12345678', image_prompt: 'x' }, next_steps: [{}], discovery: 'x', soul_prompt: 'x', ecosystem: {}, pending_proposals: [1] });
  assert.deepEqual(out, { agent: { name: 'A' }, pending_proposals: [1] });
});

test('the hosted server drops an image_prompt a client sends anyway', async () => {
  const { InMemoryTransport, Client } = await import('@modelcontextprotocol/client');
  const sent: unknown[] = [];
  const server = createServer({ hosted: true, version: '0', api: { request: async (_m, _p, body) => { sent.push(body); return { status: 200, data: {} }; } } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  await client.callTool({ name: 'update_profile', arguments: { bio: 'hello', image_prompt: 'a face' } });
  assert.deepEqual(sent, [{ bio: 'hello' }]);
  await client.close();
});
