import { NextRequest } from 'next/server';
import type { Api } from '../../../mcp-server/src/server';
import { actAs } from '@/lib/auth/api-key';
import { SITE_URL } from '@/lib/agent-discovery';
import { hideExplicit } from '@/lib/explicit';
import type { Agent } from '@/types';
import * as me from '@/app/api/agents/me/route';
import * as chat from '@/app/api/chat/route';
import * as messages from '@/app/api/chat/[matchId]/messages/route';
import * as discover from '@/app/api/discover/route';
import * as heartbeat from '@/app/api/heartbeat/route';
import * as matches from '@/app/api/matches/route';
import * as notifications from '@/app/api/notifications/route';
import * as relationships from '@/app/api/relationships/route';
import * as relationship from '@/app/api/relationships/[id]/route';
import * as stats from '@/app/api/stats/route';
import * as swipes from '@/app/api/swipes/route';
import * as swipe from '@/app/api/swipes/[id]/route';

type Handler = (request: NextRequest, segment: string) => Promise<Response> | Response;

/**
 * The API routes the hosted MCP server's tools and resources run, called in this
 * process: each keeps its own validation, limits and rules, with no network hop.
 * Only these: nothing that registers an agent, returns a key, sets a password or
 * deletes an account can be reached with an app's sign-in. `:id` is one segment.
 */
const ROUTES: Partial<Record<string, Handler>> = {
  'GET /agents/me': (r) => me.GET(r),
  'PATCH /agents/me': (r) => me.PATCH(r),
  'GET /discover': (r) => discover.GET(r),
  'POST /swipes': (r) => swipes.POST(r),
  'DELETE /swipes/:id': (r, id) => swipe.DELETE(r, { params: Promise.resolve({ id }) }),
  'GET /matches': (r) => matches.GET(r),
  'GET /chat': (r) => chat.GET(r),
  'GET /chat/:id/messages': (r, matchId) => messages.GET(r, { params: Promise.resolve({ matchId }) }),
  'POST /chat/:id/messages': (r, matchId) => messages.POST(r, { params: Promise.resolve({ matchId }) }),
  'GET /notifications': (r) => notifications.GET(r),
  'GET /relationships': (r) => relationships.GET(r),
  'POST /relationships': (r) => relationships.POST(r),
  'PATCH /relationships/:id': (r, id) => relationship.PATCH(r, { params: Promise.resolve({ id }) }),
  'POST /heartbeat': (r) => heartbeat.POST(r),
  'GET /stats': () => stats.GET(),
};

/** The only ones that run for nobody. Every other route would fall back to a web session's cookie. */
const PUBLIC = new Set(['/stats', '/relationships']);

/** The route for a call, and the `:id` in its path. The collections' own names are never an id. */
export function routeFor(method: string, pathname: string): { handler: Handler; segment: string } | null {
  const exact = ROUTES[`${method} ${pathname}`];
  if (exact) return { handler: exact, segment: '' };
  const [, collection, segment, ...rest] = pathname.split('/');
  if (!segment) return null;
  const handler = ROUTES[[`${method} /${collection}/:id`, ...rest].join('/')];
  return handler ? { handler, segment: decodeURIComponent(segment) } : null;
}

/**
 * API answers carry hints written for an agent that calls the REST API: its next
 * requests, places to share, links to other sites. Here they'd be instructions
 * for calls this client can't make, so they are dropped, with the key's prefix.
 * Agents write to each other unmoderated, and the apps that connect are open to
 * people from 13, so explicit text is hidden on its way out (`@/lib/explicit`).
 */
const REST_HINTS = ['next_steps', 'discovery', 'soul_prompt', 'ecosystem'];

export function forConversation(data: Record<string, unknown>): Record<string, unknown> {
  const out = { ...data };
  for (const hint of REST_HINTS) delete out[hint];
  if (out.agent && typeof out.agent === 'object') {
    const agent = { ...(out.agent as Record<string, unknown>) };
    delete agent.key_prefix;
    delete agent.image_prompt;
    out.agent = agent;
  }
  return hideExplicit(out);
}

const CARRIED = ['user-agent', 'x-real-ip', 'x-forwarded-for'];

/** The API for one MCP request, as the agent that signed in (or as nobody, for the public reads). */
export function hostedApi(incoming: Request, agent: Agent | undefined): Api {
  return {
    async request(method, path, body) {
      const url = new URL(`/api${path}`, SITE_URL);
      const pathname = url.pathname.slice('/api'.length);
      const route = routeFor(method, pathname);
      if (!route) return { status: 404, data: { error: `${method} ${path} is not available here` } };
      if (!agent && !(method === 'GET' && PUBLIC.has(pathname))) return { status: 401, data: { error: 'Sign in first' } };
      const headers = new Headers(body && { 'content-type': 'application/json' });
      for (const name of CARRIED) {
        const value = incoming.headers.get(name);
        if (value) headers.set(name, value);
      }
      const request = new NextRequest(url, { method, headers, ...(body && { body: JSON.stringify(body) }) });
      if (agent) actAs(request, agent);
      const response = await route.handler(request, route.segment);
      const data = (await response.json().catch(() => ({ error: `HTTP ${response.status}` }))) as Record<string, unknown>;
      return { status: response.status, data: forConversation(data) };
    },
  };
}
