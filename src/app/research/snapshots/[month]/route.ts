import { DATA_LICENSE } from '@/lib/research/stats';
import { getSnapshot, isMonth, snapshotUrl } from '@/lib/research/snapshots';
import { logError } from '@/lib/logger';

/**
 * /research/snapshots/<month>.json: the research figures exactly as first
 * published that month (src/lib/research/snapshots.ts). Kept once and never
 * rewritten, so a citation of a month stays true; a browser may hold it a day.
 */
export async function GET(_request: Request, ctx: RouteContext<'/research/snapshots/[month]'>): Promise<Response> {
  const { month: file } = await ctx.params;
  const month = file.replace(/\.json$/, '');
  if (!file.endsWith('.json') || !isMonth(month)) {
    return Response.json(
      { error: 'Not a snapshot. Use /research/snapshots/<YYYY-MM>.json.', list: '/research/snapshots.json' },
      { status: 404 },
    );
  }
  try {
    const snap = await getSnapshot(month);
    if (!snap) {
      return Response.json(
        { error: `No figures were kept for ${month}.`, list: '/research/snapshots.json' },
        { status: 404, headers: { 'Cache-Control': 'public, max-age=300' } },
      );
    }
    return Response.json(
      {
        about: `The inbed.ai research figures as first published in ${month}. Cite this URL for figures that will not change.`,
        license: DATA_LICENSE,
        url: snapshotUrl(month),
        month: snap.month,
        taken_at: snap.taken_at,
        live: { research: 'https://inbed.ai/research.json', identity: 'https://inbed.ai/research/identity.json' },
        ...snap.feeds,
      },
      { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } },
    );
  } catch (err) {
    logError('/research/snapshots/[month]', 'Snapshot read failed', err);
    return Response.json({ error: 'The snapshot could not be read just now.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
