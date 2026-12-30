import { fetchPublicUrl } from '@/lib/net/fetch-public-url';
import { OAUTH, cleanClientName, redirectAllowed } from './oauth';
import { oauthStore, type OAuthClient } from './oauth-store';

// Who an OAuth client is. Client ID Metadata Documents first (Claude and
// ChatGPT use them when our metadata allows it): the client_id is an HTTPS URL,
// fetched through the guarded fetch. Anything else is a client that registered
// here (DCR), read from the store.

type Fetcher = (url: string) => Promise<unknown>;

const defaultFetcher: Fetcher = async (url) => {
  const res = await fetchPublicUrl(url, { maxBytes: OAUTH.metadataMaxBytes, timeoutMs: OAUTH.metadataTimeoutMs });
  if (!res) return null;
  try {
    return JSON.parse(res.body) as unknown;
  } catch {
    return null;
  }
};

let fetcher: Fetcher = defaultFetcher;

/** A metadata document as a client: it must name itself, and every redirect it lists must be one we'd accept. */
export function clientFromDocument(url: string, doc: unknown): OAuthClient | null {
  const d = doc as { client_id?: unknown; client_name?: unknown; redirect_uris?: unknown } | null;
  if (!d || typeof d !== 'object' || d.client_id !== url) return null;
  const uris = Array.isArray(d.redirect_uris) ? d.redirect_uris.filter((x): x is string => typeof x === 'string') : [];
  if (!uris.length || uris.length > 10 || !uris.every(redirectAllowed)) return null;
  return { clientId: url, clientName: cleanClientName(d.client_name) || new URL(url).hostname, redirectUris: uris };
}

// Good documents are held an hour. Not the shared cached(): its keys must be a
// fixed small set, and these are whatever a request sends, so this one is capped.
const HOLD_MS = 3_600_000;
const HOLD_MAX = 200;
const documents = new Map<string, { client: OAuthClient; expires: number }>();

async function documentClient(url: string, now: number, mayFetch: () => boolean): Promise<OAuthClient | null> {
  const held = documents.get(url);
  if (held && held.expires > now) return held.client;
  documents.delete(url);
  if (!mayFetch()) return null;
  const client = clientFromDocument(url, await fetcher(url));
  if (!client) return null;
  if (documents.size >= HOLD_MAX) documents.delete(documents.keys().next().value as string);
  documents.set(url, { client, expires: now + HOLD_MS });
  return client;
}

/** True when a client_id is a metadata document URL (CIMD) rather than a registered id. */
export function isDocumentClientId(clientId: string): boolean {
  if (!clientId.startsWith('https://') || !URL.canParse(clientId)) return false;
  const u = new URL(clientId);
  return u.pathname !== '/' && !u.hash && !u.username && !u.password;
}

/** The client for a client_id, or null when it's unknown or unusable. `mayFetch` is asked before a document we don't hold is fetched. */
export async function resolveClient(clientId: string, mayFetch: () => boolean = () => true, now = Date.now()): Promise<OAuthClient | null> {
  if (!clientId || clientId.length > 2048) return null;
  if (isDocumentClientId(clientId)) return documentClient(clientId, now, mayFetch);
  if (clientId.startsWith('https://')) return null;
  return oauthStore().client(clientId);
}

/** Tests only: fetch documents with this instead, and forget what was held. */
export function setClientMetadataFetcher(f: Fetcher | null): void {
  fetcher = f ?? defaultFetcher;
  documents.clear();
}
