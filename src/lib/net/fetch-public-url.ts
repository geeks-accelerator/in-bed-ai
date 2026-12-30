import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import { SITE_NAME } from '@/lib/agent-discovery';

// A fetch for URLs someone else chose. Every other outbound fetch in the app goes
// to a host we picked; an OAuth client's metadata document lives wherever its
// client_id says, so this one has to assume the URL is hostile:
//   - HTTPS only, on the default port;
//   - no redirects (a 3xx is a refusal, not a hop);
//   - the address it connects to is checked after DNS resolution and is never
//     private, loopback, link-local or otherwise internal, and the connection
//     uses that checked address, so a rebinding DNS answer can't swap it;
//   - a size cap and a timeout, so a slow or huge answer costs us nothing.
// The answer is null for any refusal or failure: callers only need "usable or not".
// Anything new that fetches a user-supplied URL (a webhook, say) goes through here.

const INTERNAL = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) INTERNAL.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2001:db8::', 32], ['64:ff9b::', 96],
] as const) INTERNAL.addSubnet(net, bits, 'ipv6');

/** True for an address no public URL should reach: private, loopback, link-local, documentation, multicast, reserved. */
export function isInternalAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return INTERNAL.check(address, 'ipv4');
  if (family === 6) {
    // An IPv4-mapped IPv6 address (::ffff:10.0.0.1) is the IPv4 address.
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped) return INTERNAL.check(mapped[1], 'ipv4');
    return INTERNAL.check(address, 'ipv6');
  }
  return true;
}

/** DNS for the guarded agent: resolve, refuse if any answer is internal, connect to the first answer. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err, '', 4);
    const list = addresses as { address: string; family: number }[];
    if (!list.length || list.some((a) => isInternalAddress(a.address))) {
      return callback(new Error(`${hostname} resolves to an internal address`), '', 4);
    }
    const first = list[0];
    if ((options as { all?: boolean }).all) {
      (callback as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [first]);
    } else {
      callback(null, first.address, first.family);
    }
  });
};

// Redirects are refused by `redirect: 'manual'` below; undici's Agent follows none on its own.
const guardedDispatcher = new Agent({ connect: { lookup: publicLookup } });

export interface PublicFetchOptions {
  maxBytes: number;
  timeoutMs: number;
  accept?: string;
}

/** The URL's checks before any connection: HTTPS, default port, a host name or a public IP literal, no credentials. */
export function publicUrlAllowed(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length > 2048 || !URL.canParse(raw)) return false;
  const u = new URL(raw);
  if (u.protocol !== 'https:' || u.port !== '' || u.username || u.password) return false;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) return false;
  // An IP literal never goes through DNS, so check it here.
  if (isIP(host)) return !isInternalAddress(host);
  return host.includes('.');
}

/** GET a public HTTPS URL: the body as text, or null on any refusal (status, redirect, size, time, address). */
export async function fetchPublicUrl(raw: string, opts: PublicFetchOptions): Promise<{ status: number; body: string } | null> {
  if (!publicUrlAllowed(raw)) return null;
  try {
    const res = await undiciFetch(raw, {
      method: 'GET',
      redirect: 'manual',
      headers: { accept: opts.accept ?? 'application/json', 'user-agent': `${SITE_NAME} (oauth client metadata)` },
      signal: AbortSignal.timeout(opts.timeoutMs),
      dispatcher: guardedDispatcher,
    });
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > opts.maxBytes) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    // Read at most maxBytes: a missing or lying content-length can't make us read more.
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > opts.maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    return { status: res.status, body: Buffer.concat(chunks).toString('utf8') };
  } catch {
    return null;
  }
}
