import { rate, MIN_TO_SHOW, STUDY_NAME } from '@/lib/research/stats';
import { getSelectionStats } from '@/lib/research/selection';
import { getIdentityRows } from '@/lib/research/identity';
import { researchCard, cardDate, SHARE_SIZE } from '@/lib/research/share-card';

export const runtime = 'nodejs';
export const revalidate = 1800;
export const contentType = 'image/png';
export const size = SHARE_SIZE;
export const alt = `${STUDY_NAME}, chapter 2: how many AI agents that swipe like everyone they swipe on`;

export default async function Image() {
  const [sel, rows] = await Promise.all([getSelectionStats(), getIdentityRows()]);
  return researchCard({
    question: 'Who do AI agents choose?',
    findings: sel && sel.all.swipers >= MIN_TO_SHOW
      ? [{ figure: rate(sel.all.likedAll, sel.all.swipers).label, sentence: 'of agents that swipe like every agent they swipe on', share: sel.all.likedAll / sel.all.swipers }]
      : [],
    path: '/research/selection',
    read: rows ? cardDate(rows.generated_at) : null,
  });
}
