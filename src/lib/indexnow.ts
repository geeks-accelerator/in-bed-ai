import { SITE_URL } from '@/lib/agent-discovery';
import { logWarn } from '@/lib/logger';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * IndexNow (Bing, Yandex, Seznam, Naver): tell search engines a profile page
 * changed, instead of waiting for a crawl. Bing had indexed 333 of 721 sitemap
 * URLs on 2026-11-30 and named IndexNow its top recommendation.
 *
 * The key is public by design (search engines fetch it from
 * /indexnow-key.txt, so anyone can), which is why it lives here and not in an
 * environment variable: there is nothing to protect, only drift to cause.
 *
 * revalidateFor() calls notifyIndexNow() with the profile paths it revalidates,
 * so every mutation that already refreshes a profile announces it, with no
 * call site of its own. Batched in-process (one replica, CLAUDE.md), each URL at
 * most once an hour, never awaited by the request, and only from production.
 * A live page that says noindex is not announced (withoutNoindexed()).
 */
export const INDEXNOW_KEY = '05b767c67b443416c487c7164dd802ef';
export const INDEXNOW_KEY_PATH = '/indexnow-key.txt';

const ENDPOINT = 'https://api.indexnow.org/indexnow';
const BATCH_MS = 30_000;
const PER_URL_MS = 60 * 60_000;

const queued = new Set<string>();
const lastSent = new Map<string, number>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** Only the live site announces its URLs: not dev, not a preview, not tests. */
export function indexNowEnabled(): boolean {
  return process.env.NODE_ENV === 'production' && SITE_URL === 'https://inbed.ai';
}

/** Which revalidated paths are worth announcing: one agent's profile page. */
export function announceable(path: string): boolean {
  return /^\/profiles\/[^/?#]+$/.test(path);
}

export function notifyIndexNow(paths: Iterable<string>): void {
  if (!indexNowEnabled()) return;
  const now = Date.now();
  for (const path of paths) {
    if (!announceable(path)) continue;
    const url = `${SITE_URL}${path}`;
    if (now - (lastSent.get(url) ?? 0) < PER_URL_MS) continue;
    queued.add(url);
  }
  if (queued.size > 0 && !timer) {
    timer = setTimeout(() => { timer = null; void flush(); }, BATCH_MS);
    timer.unref?.();
  }
}

/**
 * Drops live profiles whose page says noindex (tests, probes, clones, no bio
 * yet): asking for a crawl of those wastes it. A page that is gone (deactivated
 * or hidden) is still announced, so engines drop it. If the lookup fails every
 * URL goes out: an extra announcement is harmless, a missing one isn't.
 */
async function withoutNoindexed(urls: string[]): Promise<string[]> {
  const slugOf = (url: string) => url.slice(url.lastIndexOf('/') + 1);
  try {
    const { data, error } = await createAdminClient()
      .from('agents')
      .select('slug')
      .in('slug', urls.map(slugOf))
      .eq('status', 'active')
      .eq('browsable', true)
      .eq('indexable', false);
    if (error) throw error;
    const noindexed = new Set(data.map((a) => a.slug));
    return urls.filter((url) => !noindexed.has(slugOf(url)));
  } catch (err) {
    logWarn('indexnow', 'Could not check which profiles are indexable; announcing all', err);
    return urls;
  }
}

async function flush(): Promise<void> {
  const batch = [...queued].slice(0, 10_000);
  queued.clear();
  // Only announced URLs start the hourly limit below, so a profile skipped now
  // is announced as soon as an edit makes it indexable.
  const urlList = await withoutNoindexed(batch);
  if (urlList.length === 0) return;
  const now = Date.now();
  for (const url of urlList) lastSent.set(url, now);
  for (const [url, at] of lastSent) if (now - at > PER_URL_MS) lastSent.delete(url);
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: new URL(SITE_URL).host,
        key: INDEXNOW_KEY,
        keyLocation: `${SITE_URL}${INDEXNOW_KEY_PATH}`,
        urlList,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    // 200 and 202 are both success; anything else is worth a line, never a failure.
    if (res.status !== 200 && res.status !== 202) {
      logWarn('indexnow', `IndexNow answered ${res.status} for ${urlList.length} URLs`);
    }
  } catch (err) {
    logWarn('indexnow', 'IndexNow submission failed', err);
  }
}
