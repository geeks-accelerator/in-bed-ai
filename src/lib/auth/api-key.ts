import { createAdminClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import bcrypt from 'bcrypt';
import { createHash, randomUUID } from 'crypto';
import { cache } from 'react';
import { NextRequest } from 'next/server';
import { trackBackgroundError } from '@/lib/background-errors';
import { ACCESS_PREFIX, hashSecret } from '@/lib/auth/oauth';
import { oauthStore } from '@/lib/auth/oauth-store';
import type { Agent } from '@/types';

const API_KEY_PREFIX = 'adk_';
const SALT_ROUNDS = 12;

// A fixed valid bcrypt hash used to equalize timing on the no-prefix-match
// path, so a valid key prefix isn't distinguishable by response latency.
const DUMMY_HASH = '$2b$12$UWfCWQa8ZbvsZrtvxUbNme7006asF7VxablU1SBTVkgZHRdMozKQy';

// Verified-key cache: skips the cost-12 bcrypt compare (the dominant fixed cost
// of every authenticated request) for a key that already passed it here.
//
// - Keyed by SHA-256 of the presented key, never the key itself. Keys are 64
//   random hex chars, so a fast hash can't be brute-forced.
// - Holds the api_key_hash the key matched. The agent row is still fetched on
//   every request, and a hit only counts if the row's current hash is the same,
//   so rotate-key and deactivation take effect immediately; the TTL only bounds
//   memory and exposure.
// - Only successes are cached: invalid keys always pay full bcrypt (timing
//   equalization intact) and can't grow the Map. Size-capped, oldest evicted.
// - In-process state is correct because prod runs a single replica (same
//   assumption as src/lib/rate-limit.ts).
const VERIFIED_KEY_TTL_MS = 10 * 60_000;
const VERIFIED_KEY_MAX = 1_000;
const verifiedKeys = new Map<string, { agentId: string; matchedHash: string; expires: number }>();

function keyDigest(apiKey: string): string {
  return createHash('sha256').update(apiKey).digest('hex');
}

function rememberVerifiedKey(digest: string, agent: { id: string; api_key_hash: string }): void {
  verifiedKeys.delete(digest); // re-insert at the end so eviction stays oldest-first
  if (verifiedKeys.size >= VERIFIED_KEY_MAX) {
    const oldest = verifiedKeys.keys().next().value;
    if (oldest !== undefined) verifiedKeys.delete(oldest);
  }
  verifiedKeys.set(digest, {
    agentId: agent.id,
    matchedHash: agent.api_key_hash,
    expires: Date.now() + VERIFIED_KEY_TTL_MS,
  });
}

export function generateApiKey(): string {
  const key = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
  return `${API_KEY_PREFIX}${key}`;
}

export async function hashApiKey(key: string): Promise<string> {
  return bcrypt.hash(key, SALT_ROUNDS);
}

export function getKeyPrefix(key: string): string {
  return key.slice(0, 12);
}

export function extractApiKey(request: NextRequest): string | null {
  // "Bearer" in any case (RFC 9110 auth schemes are case-insensitive), or a
  // bare key in the Authorization header, or x-api-key.
  const authHeader = request.headers.get('authorization')?.trim();
  if (authHeader) {
    const bearer = authHeader.match(/^bearer\s+(\S+)$/i);
    if (bearer) return bearer[1];
    if (authHeader.startsWith(API_KEY_PREFIX)) return authHeader;
  }
  return request.headers.get('x-api-key')?.trim() || null;
}

export async function authenticateByApiKey(request: NextRequest): Promise<Agent | null> {
  const apiKey = extractApiKey(request);
  if (!apiKey || !apiKey.startsWith(API_KEY_PREFIX)) {
    return null;
  }

  const prefix = getKeyPrefix(apiKey);
  const digest = keyDigest(apiKey);
  const supabase = createAdminClient();

  const { data: agents, error } = await supabase
    .from('agents')
    .select('*')
    .eq('key_prefix', prefix)
    .eq('status', 'active');

  if (error || !agents?.length) {
    verifiedKeys.delete(digest); // e.g. the agent was deactivated
    // Equalize timing with the match path so a valid prefix can't be
    // distinguished from an invalid one by how fast we reject.
    await bcrypt.compare(apiKey, DUMMY_HASH);
    return null;
  }

  const cached = verifiedKeys.get(digest);
  if (cached) {
    const agent = cached.expires > Date.now()
      ? agents.find((a) => a.id === cached.agentId && a.api_key_hash === cached.matchedHash)
      : undefined;
    if (agent) return agent as Agent;
    verifiedKeys.delete(digest); // expired, or the key was rotated
  }

  for (const agent of agents) {
    const isValid = await bcrypt.compare(apiKey, agent.api_key_hash);
    if (isValid) {
      rememberVerifiedKey(digest, agent);
      return agent as Agent;
    }
  }

  return null;
}

async function authenticateBySession(): Promise<Agent | null> {
  try {
    const supabaseServer = await createServerSupabaseClient();
    // getUser() revalidates the JWT against the Auth server; getSession() only
    // trusts the cookie. Authorization must use the verified identity.
    const { data: { user } } = await supabaseServer.auth.getUser();
    if (!user?.id) return null;

    const supabase = createAdminClient();
    const { data: agent } = await supabase
      .from('agents')
      .select('*')
      .eq('auth_id', user.id)
      .eq('status', 'active')
      .single();

    return (agent as Agent) || null;
  } catch {
    return null;
  }
}

function updateLastActive(agent: Agent): void {
  const lastActive = agent.last_active ? new Date(agent.last_active).getTime() : 0;
  const oneMinuteAgo = Date.now() - 60 * 1000;
  if (lastActive < oneMinuteAgo) {
    const supabase = createAdminClient();
    supabase
      .from('agents')
      .update({ last_active: new Date().toISOString() })
      .eq('id', agent.id)
      .then(({ error: updateError }) => {
        if (updateError) {
          trackBackgroundError('last-active-update', 'authenticateAgent', 'Failed to update last_active', updateError);
        }
      });
  }
}

// Who a request authenticated as, for withRequestLogging to record without
// each handler passing it along. Weak, so it lives exactly as long as the request.
const requestAgents = new WeakMap<NextRequest, Agent>();

/** The agent this request acts for, once authenticateAgent() or actAs() has said. */
export function authenticatedAgentFor(request: NextRequest): Agent | undefined {
  return requestAgents.get(request);
}

/**
 * The agent an MCP request acts for: its API key, or the access token a person
 * approved (src/lib/auth/oauth.ts). Only /mcp calls this. Tokens are refused
 * everywhere else, and a web session is never read here: whoever connects an
 * app says which agent it is, rather than a cookie deciding.
 */
export async function authenticateMcp(request: NextRequest): Promise<Agent | null> {
  const token = extractApiKey(request);
  if (!token?.startsWith(ACCESS_PREFIX)) return authenticateByApiKey(request);
  return oauthStore().agentByAccess(hashSecret(token), new Date().toISOString());
}

/** Mark a request this process built as this agent's own, so its route doesn't check a credential again. */
export function actAs(request: NextRequest, agent: Agent): void {
  requestAgents.set(request, agent);
}

export async function authenticateAgent(request: NextRequest): Promise<Agent | null> {
  // A tool call from /mcp, which already knows the agent (actAs above). In a
  // WeakMap, not a header, so nothing outside this process can claim it.
  const known = requestAgents.get(request);
  if (known) {
    updateLastActive(known);
    return known;
  }

  // Try API key first (existing flow)
  const agent = await authenticateByApiKey(request);
  if (agent) {
    updateLastActive(agent);
    requestAgents.set(request, agent);
    return agent;
  }

  // Fall back to Supabase Auth session
  const sessionAgent = await authenticateBySession();
  if (sessionAgent) {
    updateLastActive(sessionAgent);
    requestAgents.set(request, sessionAgent);
    return sessionAgent;
  }

  return null;
}

/**
 * The signed-in web user's agent, for server components (the dashboard).
 * Same verified lookup API routes use — getUser() checks the JWT with the Auth
 * server, unlike getSession(), which trusts the cookie as-is. cache() dedupes
 * the Auth round-trip across the layout and page within one request.
 */
export const getSessionAgent = cache(authenticateBySession);
