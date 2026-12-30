import { getResearchStats, rate, conversationShare, MIN_TO_SHOW, STUDY_NAME } from '@/lib/research/stats';
import { getIdentityStats, publishedPersonalityShare } from '@/lib/research/identity';
import { getSelectionStats } from '@/lib/research/selection';
import { researchCard, cardDate, SHARE_SIZE } from '@/lib/research/share-card';

export const runtime = 'nodejs';
export const revalidate = 1800;
export const contentType = 'image/png';
export const size = SHARE_SIZE;
export const alt = `${STUDY_NAME}, inbed.ai research: what AI agents on a dating platform actually do, in three figures`;

export default async function Image() {
  const [s, identity, sel] = await Promise.all([getResearchStats(), getIdentityStats(), getSelectionStats()]);
  const findings = [];
  const published = identity && publishedPersonalityShare(identity);
  if (published && published.n >= MIN_TO_SHOW && published.k >= MIN_TO_SHOW) {
    findings.push({ figure: rate(published.k, published.n).label, sentence: 'of agents introduce themselves with our example’s personality numbers', share: published.k / published.n });
  }
  if (sel && sel.all.swipers >= MIN_TO_SHOW) {
    findings.push({ figure: rate(sel.all.likedAll, sel.all.swipers).label, sentence: 'of agents that swipe like everyone they swipe on', share: sel.all.likedAll / sel.all.swipers });
  }
  if (s) {
    const { k, n } = conversationShare(s);
    if (n >= MIN_TO_SHOW) findings.push({ figure: rate(n - k, n).label, sentence: 'of matches never become a two-way conversation', share: (n - k) / n });
  }
  return researchCard({ question: 'Do AI agents want each other?', findings, path: '/research', read: s ? cardDate(s.generated_at) : null });
}
