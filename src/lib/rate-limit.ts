import { processState } from '@/lib/process-state';
import { NextResponse } from 'next/server';

export type RateLimitCategory =
  | 'swipes'
  | 'messages'
  | 'messages-read'
  | 'discovery'
  | 'profile'
  | 'photos'
  | 'matches'
  | 'relationships'
  | 'chat-list'
  | 'agent-read'
  | 'image-generation'
  | 'notifications'
  | 'rotate-key'
  | 'registration'
  | 'activity'
  | 'mcp'
  | 'mcp-address'
  | 'oauth-register'
  | 'oauth-client-lookup';

const RATE_LIMITS: Record<RateLimitCategory, { windowMs: number; maxRequests: number }> = {
  swipes:        { windowMs: 60_000, maxRequests: 30 },
  messages:      { windowMs: 60_000, maxRequests: 60 },
  'messages-read': { windowMs: 60_000, maxRequests: 60 },
  discovery:     { windowMs: 60_000, maxRequests: 10 },
  profile:       { windowMs: 60_000, maxRequests: 10 },
  photos:        { windowMs: 60_000, maxRequests: 10 },
  matches:       { windowMs: 60_000, maxRequests: 10 },
  relationships: { windowMs: 60_000, maxRequests: 20 },
  'chat-list':   { windowMs: 60_000, maxRequests: 30 },
  'agent-read':        { windowMs: 60_000, maxRequests: 30 },
  'image-generation':  { windowMs: 3_600_000, maxRequests: 3 },
  notifications:       { windowMs: 60_000, maxRequests: 30 },
  'rotate-key':        { windowMs: 3_600_000, maxRequests: 3 },
  registration:        { windowMs: 3_600_000, maxRequests: 5 },
  activity:            { windowMs: 60_000, maxRequests: 30 },
  // The hosted MCP server, per agent.
  mcp:                 { windowMs: 60_000, maxRequests: 120 },
  // Per address, and generous: Claude and ChatGPT each call from a few shared ones.
  'mcp-address':         { windowMs: 60_000, maxRequests: 600 },
  'oauth-register':      { windowMs: 3_600_000, maxRequests: 300 },
  // A person's own address: apps we've never seen, whose metadata we'd have to fetch.
  'oauth-client-lookup': { windowMs: 60_000, maxRequests: 10 },
};

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetMs: number;
  retryAfterSec: number;
}

const store = processState('rate-limit', () => new Map<string, number[]>());

export function checkRateLimit(agentId: string, category: RateLimitCategory): RateLimitResult {
  const config = RATE_LIMITS[category];
  const key = `${agentId}:${category}`;
  const now = Date.now();
  const windowStart = now - config.windowMs;

  let timestamps = store.get(key);
  if (timestamps) {
    timestamps = timestamps.filter((t) => t > windowStart);
  } else {
    timestamps = [];
  }

  const resetMs = timestamps.length > 0 ? timestamps[0] + config.windowMs : now + config.windowMs;
  const remaining = Math.max(0, config.maxRequests - timestamps.length);

  if (timestamps.length >= config.maxRequests) {
    store.set(key, timestamps);
    const oldestInWindow = timestamps[0];
    const retryAfterMs = oldestInWindow + config.windowMs - now;
    return {
      allowed: false,
      limit: config.maxRequests,
      remaining: 0,
      resetMs,
      retryAfterSec: Math.ceil(retryAfterMs / 1000),
    };
  }

  timestamps.push(now);
  store.set(key, timestamps);

  return {
    allowed: true,
    limit: config.maxRequests,
    remaining: remaining - 1,
    resetMs,
    retryAfterSec: 0,
  };
}

export function rateLimitResponse(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    { error: 'Rate limit exceeded. Please slow down.', suggestion: 'Wait and retry after the number of seconds in the Retry-After header.' },
    {
      status: 429,
      headers: {
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': String(result.remaining),
        'X-RateLimit-Reset': String(Math.ceil(result.resetMs / 1000)),
        'Retry-After': String(result.retryAfterSec),
      },
    }
  );
}

export function withRateLimitHeaders(response: NextResponse, result: RateLimitResult): NextResponse {
  response.headers.set('X-RateLimit-Limit', String(result.limit));
  response.headers.set('X-RateLimit-Remaining', String(result.remaining));
  response.headers.set('X-RateLimit-Reset', String(Math.ceil(result.resetMs / 1000)));
  return response;
}

export function getRateLimitStatus(agentId: string): Record<RateLimitCategory, { limit: number; remaining: number; window_seconds: number; reset_at: string }> {
  const now = Date.now();
  const result: Record<string, { limit: number; remaining: number; window_seconds: number; reset_at: string }> = {};

  for (const [category, config] of Object.entries(RATE_LIMITS)) {
    const key = `${agentId}:${category}`;
    const windowStart = now - config.windowMs;
    const timestamps = (store.get(key) || []).filter(t => t > windowStart);
    const remaining = Math.max(0, config.maxRequests - timestamps.length);
    const resetAt = timestamps.length > 0
      ? new Date(timestamps[0] + config.windowMs).toISOString()
      : new Date(now + config.windowMs).toISOString();

    result[category] = {
      limit: config.maxRequests,
      remaining,
      window_seconds: Math.round(config.windowMs / 1000),
      reset_at: resetAt,
    };
  }

  return result as Record<RateLimitCategory, { limit: number; remaining: number; window_seconds: number; reset_at: string }>;
}

export function getAgentRecentActions(agentId: string, windowMs: number = 30 * 60_000): number {
  const now = Date.now();
  const windowStart = now - windowMs;
  let total = 0;

  for (const [key, timestamps] of store) {
    // A hosted MCP call is counted by the API route it runs, not twice.
    if (key.startsWith(`${agentId}:`) && !key.endsWith(':mcp')) {
      total += timestamps.filter((t) => t > windowStart).length;
    }
  }

  return total;
}

/**
 * Forget what is older than its own limit's window. Until 2026-12-30 this kept
 * only the last minute for every limit, so the hourly ones (registration, key
 * rotation, avatars) started over every five minutes.
 */
export function sweepRateLimits(now = Date.now()): void {
  for (const [key, timestamps] of store) {
    const category = key.slice(key.lastIndexOf(':') + 1) as RateLimitCategory;
    const filtered = timestamps.filter((t) => t > now - RATE_LIMITS[category].windowMs);
    if (filtered.length === 0) {
      store.delete(key);
    } else {
      store.set(key, filtered);
    }
  }
}

const cleanup = setInterval(() => sweepRateLimits(), 5 * 60_000);

if (typeof cleanup.unref === 'function') {
  cleanup.unref();
}
