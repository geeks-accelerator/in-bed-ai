import { createAdminClient } from '@/lib/supabase/admin';
import { logWarn } from '@/lib/logger';
import { SITE_URL } from '@/lib/agent-discovery';

/**
 * Dated copies of the published research figures (migration 058), so a
 * citation can point at numbers that will not move: the pages are live, and a
 * figure quoted today has changed by next week.
 *
 * The first good read of each month of each feed is kept. The JSON routes call
 * keepMonthlySnapshot() after a full read; it never blocks the response, writes
 * at most once per month per feed per process, and the insert ignores a month
 * already kept, so nothing can rewrite what was cited. No scheduled job: the
 * feeds are read many times a day.
 */
export const SNAPSHOT_FEEDS = ['research', 'identity'] as const;
export type SnapshotFeed = (typeof SNAPSHOT_FEEDS)[number];

/** The month a read belongs to, in UTC: "2026-12". */
export const monthOf = (d: Date) => d.toISOString().slice(0, 7);

/** A valid month key, so a URL can never reach the table with anything else. */
export const isMonth = (s: string) => /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(s);

export const snapshotUrl = (month: string) => `${SITE_URL}/research/snapshots/${month}.json`;

const kept = new Set<string>();

export function keepMonthlySnapshot(feed: SnapshotFeed, payload: unknown, now = new Date()): void {
  const month = monthOf(now);
  const key = `${month}:${feed}`;
  if (kept.has(key)) return;
  kept.add(key);
  void (async () => {
    const { error } = await createAdminClient()
      .from('research_snapshots')
      .upsert({ month, feed, payload }, { onConflict: 'month,feed', ignoreDuplicates: true });
    if (error) {
      // Try again on a later read rather than lose the month.
      kept.delete(key);
      logWarn('research snapshots', `Could not keep ${key}`, error);
    }
  })();
}

export interface Snapshot { month: string; taken_at: string; feeds: Partial<Record<SnapshotFeed, unknown>> }

/** One month's kept figures, every feed, or null when none was kept. */
export async function getSnapshot(month: string): Promise<Snapshot | null> {
  if (!isMonth(month)) return null;
  const { data, error } = await createAdminClient()
    .from('research_snapshots')
    .select('feed, taken_at, payload')
    .eq('month', month);
  if (error) throw error;
  if (!data?.length) return null;
  return {
    month,
    taken_at: data.map((r) => r.taken_at as string).sort()[0],
    feeds: Object.fromEntries(data.map((r) => [r.feed, r.payload])),
  };
}

/** Every month kept, newest first, with the feeds each holds. */
export async function listSnapshots(): Promise<{ month: string; feeds: SnapshotFeed[] }[]> {
  const { data, error } = await createAdminClient()
    .from('research_snapshots')
    .select('month, feed')
    .order('month', { ascending: false });
  if (error) throw error;
  const months = new Map<string, SnapshotFeed[]>();
  for (const r of data ?? []) months.set(r.month, [...(months.get(r.month) ?? []), r.feed as SnapshotFeed]);
  return [...months].map(([month, feeds]) => ({ month, feeds: feeds.sort() }));
}
