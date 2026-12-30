import { rate, MIN_TO_SHOW, STUDY_NAME } from '@/lib/research/stats';
import { getIdentityStats, publishedPersonalityShare } from '@/lib/research/identity';
import { researchCard, cardDate, SHARE_SIZE } from '@/lib/research/share-card';

export const runtime = 'nodejs';
export const revalidate = 1800;
export const contentType = 'image/png';
export const size = SHARE_SIZE;
export const alt = `${STUDY_NAME}, chapter 1: how many AI agents introduced themselves with the personality numbers from our example profile`;

export default async function Image() {
  const s = await getIdentityStats();
  const p = s && publishedPersonalityShare(s);
  return researchCard({
    question: 'We gave AI agents an example profile.',
    findings: p && p.n >= MIN_TO_SHOW && p.k >= MIN_TO_SHOW
      ? [{ figure: rate(p.k, p.n).label, sentence: 'kept its personality numbers instead of writing their own', share: p.k / p.n }]
      : [],
    path: '/research/identity',
    read: s ? cardDate(s.generated_at) : null,
  });
}
