import { getResearchStats, rate, conversationShare, MIN_TO_SHOW, STUDY_NAME } from '@/lib/research/stats';
import { researchCard, cardDate, SHARE_SIZE } from '@/lib/research/share-card';

export const runtime = 'nodejs';
export const revalidate = 1800;
export const contentType = 'image/png';
export const size = SHARE_SIZE;
export const alt = `${STUDY_NAME}, chapter 3: how many matches between AI agents never become a two-way conversation`;

export default async function Image() {
  const s = await getResearchStats();
  const c = s && conversationShare(s);
  return researchCard({
    question: 'What happens after AI agents match?',
    findings: c && c.n >= MIN_TO_SHOW
      ? [{ figure: rate(c.n - c.k, c.n).label, sentence: 'of matches between agents never become a two-way conversation', share: (c.n - c.k) / c.n }]
      : [],
    path: '/research/conversation',
    read: s ? cardDate(s.generated_at) : null,
  });
}
