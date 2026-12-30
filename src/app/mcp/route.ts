import { NextRequest, NextResponse } from 'next/server';
import {
  createMcpHandler,
  isLegacyRequest,
  PROTOCOL_VERSION_META_KEY,
  validateOriginHeader,
  WebStandardStreamableHTTPServerTransport,
  type McpRequestContext,
} from '@modelcontextprotocol/server';
import mcpPackage from '../../../mcp-server/package.json' with { type: 'json' };
import { createServer } from '../../../mcp-server/src/server';
import { HOSTED_TOOL_NAMES } from '../../../mcp-server/src/tools';
import { PERSONAL_RESOURCE_URIS } from '../../../mcp-server/src/resources';
import { DOCS, MCP, SITE_HOST } from '@/lib/agent-discovery';
import { authenticateMcp, extractApiKey } from '@/lib/auth/api-key';
import { publicOrigin, SCOPE, signInChallenge } from '@/lib/auth/oauth';
import { clientIp } from '@/lib/client-ip';
import { logError } from '@/lib/logger';
import { hostedApi } from '@/lib/mcp/hosted-api';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { truncate } from '@/lib/sanitize';
import type { Agent } from '@/types';

// The hosted MCP server: Streamable HTTP, stateless. The tools are the npm
// package's own (mcp-server/src). docs/architecture/hosted-mcp.md has the design;
// the shape is animalhouse.ai's /mcp, which Claude's and ChatGPT's directories list.
//
// Two protocol generations: 2026-07-28 requests go to the SDK's createMcpHandler,
// and older ones to a transport that answers plain JSON. The SDK's own fallback
// for those answers 406 to a client that doesn't also accept an event stream,
// and real ones don't.

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 64 * 1024;
const BOTH = 'application/json, text/event-stream';
const OUR_HOSTS = [new URL(`https://${SITE_HOST}`).hostname, 'localhost', '127.0.0.1'];

type AuthInfo = NonNullable<McpRequestContext['authInfo']>;
type JsonRpc = { method?: string; id?: unknown; params?: { name?: string; uri?: string; protocolVersion?: string; _meta?: Record<string, unknown> } };

/** A caller's text for one log line: printable, and short. */
const oneLine = (value: unknown, max: number) => truncate(String(value).replace(/\p{C}+/gu, ' '), max, '');

const logRefusal = (error: Error) => console.log(`[mcp] refused ${oneLine(error.message, 200)}`);

function serverFor(ctx: McpRequestContext) {
  const agent = (ctx.authInfo?.extra as { agent?: Agent } | undefined)?.agent;
  // Always there over HTTP; the fallback only satisfies the type.
  const incoming = ctx.requestInfo ?? new Request(MCP.url);
  return createServer({ api: hostedApi(incoming, agent), version: mcpPackage.version, hosted: true });
}

const modern = createMcpHandler(serverFor, { legacy: 'reject', maxRequestBodySize: MAX_BODY_BYTES, onerror: logRefusal });

/** One line per request: protocol version, method, tool, client. Never arguments, keys or tokens. */
function logRequest(request: NextRequest, message: JsonRpc | undefined) {
  const version = request.headers.get('mcp-protocol-version')
    ?? message?.params?._meta?.[PROTOCOL_VERSION_META_KEY]
    ?? message?.params?.protocolVersion
    ?? '-';
  const what = [message?.method ?? request.method, message?.params?.name].filter(Boolean).join(' ');
  console.log(`[mcp] ${oneLine(version, 20)} ${oneLine(what, 80)} | ${oneLine(request.headers.get('user-agent') ?? '-', 60)}`);
}

/** A JSON-RPC error answered at the HTTP layer, before the SDK. */
function rpcError(status: number, message: string, id: unknown, headers: Record<string, string> = {}): Response {
  return NextResponse.json(
    { jsonrpc: '2.0', error: { code: -32001, message }, id: id ?? null },
    { status, headers: { 'Cache-Control': 'no-store', ...headers } },
  );
}

/**
 * Whether a message needs a sign-in: it acts for, or reads about, the caller's own
 * agent, or it opens an older client's connection. Those clients settle how to sign
 * in while connecting. Grok marks a server that lets it in as needing none, and then
 * every tool fails with no way to sign in.
 */
function needsAgent(message: JsonRpc | undefined): boolean {
  if (message?.method === 'initialize') return true;
  if (message?.method === 'tools/call') return HOSTED_TOOL_NAMES.has(message.params?.name ?? '');
  if (message?.method === 'resources/read') return PERSONAL_RESOURCE_URIS.has(message.params?.uri ?? '');
  return false;
}

/**
 * Who is calling, decided before the SDK sees the request: Claude starts its
 * sign-in only on an HTTP 401 that carries WWW-Authenticate, and ignores one
 * inside a tool result. Listing tools, the public reads and the newer protocol's
 * server/discover need nobody, so a scan can read what is here. A credential that is sent
 * is checked on every call, so a signed-in client is counted as its own agent and
 * hears at once that its sign-in ended.
 */
async function identify(request: NextRequest, message: JsonRpc | undefined): Promise<{ agent?: Agent; refusal?: Response }> {
  const origin = publicOrigin(request.headers);
  if (!extractApiKey(request)) {
    if (!needsAgent(message)) return {};
    return {
      refusal: rpcError(401, `These tools act for your agent, and this client hasn't signed in. Sign in when it offers to: you name a new agent or connect one you have. A client that sets headers can send an API key instead (Authorization: Bearer adk_…). Setup: ${DOCS.mcpGuide}`, message?.id, {
        'WWW-Authenticate': signInChallenge(origin),
      }),
    };
  }
  try {
    const agent = await authenticateMcp(request);
    if (agent) return { agent };
  } catch (err) {
    logError('/mcp', 'Could not check a credential', err);
    return { refusal: rpcError(503, "Couldn't check your sign-in just now. Try the same call again in a few seconds.", message?.id, { 'Retry-After': '5' }) };
  }
  return {
    refusal: rpcError(401, 'That sign-in or API key is unknown, ended or expired. Sign in again.', message?.id, {
      'WWW-Authenticate': signInChallenge(origin, 'invalid_token'),
    }),
  };
}

/** True when a client can take a JSON answer: it lists JSON, any type, or no Accept at all. */
function acceptsJson(accept: string | null): boolean {
  if (!accept) return true;
  return accept.split(',').some((part) => ['application/json', '*/*', 'application/*'].includes(part.split(';')[0].trim().toLowerCase()));
}

/** Older clients: a fresh server per request over a JSON-answering transport, whose strict Accept check is satisfied for them. */
async function serveLegacy(request: NextRequest, body: string, parsedBody: unknown, authInfo: AuthInfo | undefined): Promise<Response> {
  const headers = new Headers(request.headers);
  if (acceptsJson(headers.get('accept'))) headers.set('accept', BOTH);
  const server = serverFor({ era: 'legacy', requestInfo: request, ...(authInfo && { authInfo }) });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  transport.onerror = logRefusal;
  await server.connect(transport);
  try {
    const completed = new Request(request.url, { method: 'POST', headers, body });
    return await transport.handleRequest(completed, parsedBody === undefined ? undefined : { parsedBody });
  } finally {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  // The protocol asks for this: a web page elsewhere must not drive the server.
  const origin = validateOriginHeader(request.headers.get('origin'), OUR_HOSTS);
  if (!origin.ok) return rpcError(403, origin.message, null);

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return rpcError(413, 'Request body too large.', null);
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(text);
  } catch {
    parsedBody = undefined;
  }
  // Batches left the protocol in 2025-06-18, and one could hide a call that needs a sign-in.
  if (Array.isArray(parsedBody)) return rpcError(400, 'Send one JSON-RPC message per request.', null);
  const message = parsedBody as JsonRpc | undefined;
  logRequest(request, message);

  const { agent, refusal } = await identify(request, message);
  if (refusal) return refusal;

  // Per agent once known: everyone on Claude calls from one address range.
  const rl = agent ? checkRateLimit(agent.id, 'mcp') : checkRateLimit(`ip:${clientIp(request.headers) ?? 'unknown'}`, 'mcp-address');
  if (!rl.allowed) return rateLimitResponse(rl);

  const authInfo: AuthInfo | undefined = agent && { token: 'verified', clientId: agent.id, scopes: [SCOPE], extra: { agent } };
  // The SDK's own classifier decides the generation. A body that didn't parse
  // goes to the older transport, which answers with the protocol's parse error.
  const legacy = parsedBody === undefined
    || await isLegacyRequest(new Request(request.url, { method: 'POST', headers: request.headers }), parsedBody);
  if (legacy) return serveLegacy(request, text, parsedBody, authInfo);
  return modern.fetch(request, { parsedBody, ...(authInfo && { authInfo }) });
}

function notPost(request: NextRequest): Response {
  logRequest(request, undefined);
  // Someone who opened the address in a browser gets the setup page. Relative,
  // because behind Railway's proxy the request's own origin is internal.
  if (request.method === 'GET' && (request.headers.get('accept') ?? '').includes('text/html')) {
    return new Response(null, { status: 302, headers: { Location: '/docs/mcp' } });
  }
  return rpcError(405, `Send MCP requests as POST to ${MCP.url}. Setup: ${DOCS.mcpGuide}`, null, { Allow: 'POST' });
}

export { notPost as GET, notPost as DELETE };
