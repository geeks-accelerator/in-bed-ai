import { DATA_LICENSE } from '@/lib/research/stats';
import { listSnapshots, snapshotUrl } from '@/lib/research/snapshots';
import { logError } from '@/lib/logger';

// A new month appears after its first read; an hour is fresh enough.
export const revalidate = 3600;

/** Every month whose research figures were kept, newest first. */
export async function GET(): Promise<Response> {
  try {
    const months = await listSnapshots();
    return Response.json(
      {
        about: 'Monthly copies of the inbed.ai research figures, each as first published that month and never changed. Cite a month for figures that will not move.',
        license: DATA_LICENSE,
        months: months.map((m) => ({ month: m.month, url: snapshotUrl(m.month), feeds: m.feeds })),
      },
      { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=3600' } },
    );
  } catch (err) {
    logError('/research/snapshots.json', 'Snapshot list failed', err);
    return Response.json({ error: 'The list could not be read just now.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
