// OAuth for the hosted MCP server at /mcp: the pure half. The database half is
// oauth-store.ts, and docs/architecture/hosted-mcp.md has the whole design.
//
// A client that can't send an API key header (a Claude or ChatGPT connector)
// acts as an agent after a person approves it on /oauth/authorize: it gets a
// short-lived access token (ado_) and a rotating refresh token (adr_).
//
// Ported from animalhouse.ai (src/lib/auth/oauth.ts), which took the redirect
// rules and metadata shapes from sitesinthewoods.com. A fix here likely belongs
// there too. One difference on purpose: a token works at /mcp only, never on the
// REST API, where it could rotate the agent's key or set a login password.

import { createHash, randomBytes } from 'node:crypto';
import { sanitizeText, truncate } from '@/lib/sanitize';
import { SITE_NAME, SITE_URL } from '@/lib/agent-discovery';

/** Every number OAuth uses, in one place. */
export const OAUTH = {
  /** An access token: an hour, then the client refreshes it. */
  accessSeconds: 3600,
  /** A refresh token: replaced at each use; unused this long, the connection ends. */
  refreshDays: 90,
  /** An authorization code: minutes, used once. */
  codeMinutes: 10,
  /** A used refresh token sent again within this many seconds is a client racing itself, and still gets tokens; later, a replay that ends the connection. */
  refreshReuseGraceSeconds: 60,
  /** Client metadata documents: the most we read, and how long we wait. */
  metadataMaxBytes: 8192,
  metadataTimeoutMs: 5000,
} as const;

/** The one scope: act as this agent with the tools /mcp offers. */
export const SCOPE = 'agent';

export const ACCESS_PREFIX = 'ado_';
export const REFRESH_PREFIX = 'adr_';
export const CODE_PREFIX = 'adg_';
export const CLIENT_PREFIX = 'adi_';

/**
 * The origin clients see: production, or the local dev server a request came
 * to. Never the container's own address (behind Railway's proxy
 * request.nextUrl.origin is internal), and never an arbitrary Host header.
 */
export function publicOrigin(headers: { get(name: string): string | null }): string {
  const host = headers.get('host') ?? '';
  if (/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host)) return `http://${host}`;
  return SITE_URL;
}

/** The MCP server's canonical URL: what Claude sends as `resource` (RFC 8707) and what /mcp's metadata names. */
export const mcpResource = (origin: string) => `${origin}/mcp`;

// ─── Secrets ────────────────────────────────────────────────────────────

/** A new secret: the prefix and 256 random bits as hex, like an adk_ key. */
export function newSecret(prefix: string): string {
  return `${prefix}${randomBytes(32).toString('hex')}`;
}

/** How a token, refresh token or code is stored: SHA-256. They are random, so a slow hash adds nothing. */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/** PKCE S256 (RFC 7636): the challenge a verifier must hash to. */
export function s256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

/** A PKCE verifier as RFC 7636 4.1 defines it: 43 to 128 unreserved characters. */
export function verifierShaped(verifier: string): boolean {
  return /^[A-Za-z0-9\-._~]{43,128}$/.test(verifier);
}

/** A PKCE challenge: a base64url SHA-256, 43 characters. */
export function challengeShaped(challenge: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(challenge);
}

// ─── Scope and resource ─────────────────────────────────────────────────

/** The scope we grant, whatever was asked: there is one. A client asking for others (openid, offline_access) still gets this one. */
export function grantedScope(): string {
  return SCOPE;
}

/**
 * A `resource` parameter in its canonical form (lowercase scheme and host, no
 * default port, no trailing slash, no fragment), or null if it isn't a URL.
 * Claude's docs ask servers to compare canonical forms, not bytes.
 */
export function canonicalResource(raw: string): string | null {
  if (!raw || raw.length > 2048 || !URL.canParse(raw)) return null;
  const u = new URL(raw);
  if (u.hash || u.username || u.password) return null;
  const path = u.pathname.replace(/\/+$/, '');
  return `${u.protocol}//${u.host}${path}${u.search}`;
}

/** The resource a token is for: this server's /mcp, the only place a token works. Null for anything else. */
export function acceptedResource(raw: string | undefined, origin: string): string | null {
  if (raw === undefined || raw === '') return mcpResource(origin);
  const canonical = canonicalResource(raw);
  return canonical === mcpResource(origin) ? canonical : null;
}

// ─── Metadata ───────────────────────────────────────────────────────────

/** What /mcp says about itself as a protected resource (RFC 9728). Claude checks that `resource` is exactly the MCP URL. */
export function resourceMetadata(origin: string) {
  return {
    resource: mcpResource(origin),
    resource_name: SITE_NAME,
    authorization_servers: [origin],
    scopes_supported: [SCOPE],
    // Keys and tokens go in the Authorization header only, never a URL or a body.
    bearer_methods_supported: ['header'],
    resource_documentation: `${origin}/auth.md`,
    resource_policy_uri: `${origin}/privacy`,
    resource_tos_uri: `${origin}/terms`,
  };
}

/**
 * What the authorization server says about itself (RFC 8414). Claude uses a
 * Client ID Metadata Document only when both `client_id_metadata_document_supported`
 * and `none` in `token_endpoint_auth_methods_supported` are here; otherwise it
 * falls back to registration. `offline_access` is deliberately absent: every
 * code exchange returns a refresh token anyway.
 */
export function serverMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    scopes_supported: [SCOPE],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origin}/auth.md`,
  };
}

/**
 * The sign-in challenge on a 401 (RFC 6750, RFC 9728): where /mcp's metadata
 * is and the scope to ask for, plus `error` when a credential was sent and
 * refused. Claude starts sign-in only on an HTTP 401 that carries this.
 */
export function signInChallenge(origin: string, error?: 'invalid_token'): string {
  return `Bearer ${error ? `error="${error}", ` : ''}resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`;
}

// ─── Redirect URIs ──────────────────────────────────────────────────────

const isLoopback = (u: URL) =>
  u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]');

/** The apps we know that open their own scheme and don't name it after a domain. */
const APP_SCHEMES = new Set(['cursor:', 'vscode:', 'vscode-insiders:', 'windsurf:', 'claude:', 'chatgpt:', 'codex:', 'zed:', 'goose:', 'kiro:', 'trae:']);

/**
 * A native app's own scheme: one above, or one named after a domain, as
 * RFC 8252 7.1 asks (`com.example.app:`). A list of what is allowed, not of
 * what isn't: browsers register schemes that open any web page
 * (`microsoft-edge:https://…`), and would carry the code there.
 */
const isAppScheme = (u: URL) => APP_SCHEMES.has(u.protocol) || /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:$/.test(u.protocol);

/**
 * A redirect URI a client may use: HTTPS with a host name, a loopback address,
 * or an app's own scheme (RFC 8252). Never a fragment or user info, never an
 * IP literal over HTTPS, never the browser's own schemes.
 */
export function redirectAllowed(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length > 2048 || !URL.canParse(raw)) return false;
  const u = new URL(raw);
  if (u.hash || u.username || u.password) return false;
  return isLoopback(u) || isAppScheme(u) || (u.protocol === 'https:' && u.hostname.includes('.') && !/^[\d.]+$/.test(u.hostname));
}

/**
 * The requested redirect against the registered ones: exact, except a loopback
 * address's port, which a native app picks at runtime (RFC 8252 7.3). Claude
 * Code declares http://localhost/callback and http://127.0.0.1/callback and
 * listens on any port.
 */
export function redirectMatches(registered: string[], asked: string): boolean {
  if (registered.includes(asked)) return true;
  if (!URL.canParse(asked)) return false;
  const a = new URL(asked);
  if (!isLoopback(a)) return false;
  return registered.some((r) => {
    if (!URL.canParse(r)) return false;
    const u = new URL(r);
    return isLoopback(u) && u.hostname === a.hostname && u.pathname === a.pathname && u.search === a.search;
  });
}

/** Where the consent page says the client sends you back: a host, an app on this computer, or an app's scheme. */
export function returnsTo(redirect: string): string {
  const u = new URL(redirect);
  if (isLoopback(u)) return `an app on this computer (${u.host})`;
  if (isAppScheme(u)) return `the app that opens ${truncate(`${u.protocol}//${u.host}${u.pathname}`, 120)}`;
  return u.host;
}

/** A display name from a client: printable, at most 100 characters. */
export function cleanClientName(s: unknown): string {
  return typeof s === 'string' ? truncate(sanitizeText(s), 100, '') : '';
}

/** Where a sign-up through an app is credited (utm_content, src/lib/attribution.ts), from the host the app sends people back to. */
export function oauthSurface(redirect: string): string {
  const u = new URL(redirect);
  if (isLoopback(u) || isAppScheme(u)) return 'oauth:local';
  if (['claude.ai', 'claude.com'].includes(u.hostname)) return 'oauth:claude.ai';
  if (['chatgpt.com', 'chat.openai.com', 'platform.openai.com'].includes(u.hostname)) return 'oauth:chatgpt.com';
  return 'oauth:other';
}
