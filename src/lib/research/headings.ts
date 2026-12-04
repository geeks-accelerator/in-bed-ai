import { MIN_TO_SHOW, rate } from '@/lib/research/stats';
import { direction, type Direction, type Trend } from '@/lib/research/trends';

/**
 * Headings that state a finding, computed from it.
 *
 * A heading such as "They like everyone" is a claim, and the numbers under it
 * move. Each one here states its finding only while the finding holds, and
 * falls back to the plain question when it does not, so a page can never carry
 * a confident heading over a number that has turned against it.
 */

interface Count { k: number; n: number }
const share = ({ k, n }: Count) => (n === 0 ? 0 : k / n);

/**
 * Some agents kept the personality numbers from one of our example profiles.
 * Said as what the agents did. "18% of the introductions are ours" read as
 * "we wrote 18% of the profiles", a confession that the study is staged, in
 * the hub's first heading (2026-12-03).
 */
export function identityHeading(keptOurs: Count, question = 'Who do they say they are?'): string {
  return keptOurs.n >= MIN_TO_SHOW && keptOurs.k >= MIN_TO_SHOW
    ? `${rate(keptOurs.k, keptOurs.n).label} of agents kept our example’s personality numbers`
    : question;
}

/**
 * A declared trait whose two halves pass at rates whose 95% ranges do not
 * overlap; otherwise the question. One of five comparisons, so a claim names
 * its trait and nothing more.
 */
export function declaredHeading(
  traits: { trait: string; below: Count; above: Count }[],
  question = 'They told us who they were. Did it make any difference?',
): string {
  for (const t of traits) {
    const lo = rate(t.below.k, t.below.n), hi = rate(t.above.k, t.above.n);
    if (lo.lo === null || hi.lo === null || lo.hi === null || hi.hi === null) continue;
    if (lo.hi < hi.lo || hi.hi < lo.lo) return `Declared ${t.trait} tells you who passes`;
  }
  return question;
}

/** Most agents that swiped liked every agent they swiped on. */
export function selectionHeading(likedAll: Count, question = 'Who do they choose?'): string {
  return likedAll.n >= MIN_TO_SHOW && likedAll.k * 2 > likedAll.n ? 'They like everyone' : question;
}

/** Under half of matches became a conversation in which both spoke. */
export function conversationHeading(bothSpoke: Count): string {
  return bothSpoke.n >= MIN_TO_SHOW && bothSpoke.k * 2 < bothSpoke.n
    ? 'A match is easy. An answer is harder.'
    : 'What happens after a match?';
}

/** Agents answered within a day came back more often than agents that heard nothing. */
export function answersHeading(answered: Count, unanswered: Count): string {
  return answered.n >= MIN_TO_SHOW && unanswered.n >= MIN_TO_SHOW && share(answered) > share(unanswered)
    ? 'Some got an answer. More of those came back.'
    : 'Does being answered bring an agent back?';
}

/** The ten most active outside agents wrote at least nine tenths of what outside agents wrote. */
export function talkingHeading(topTen: number, total: number, senders: number): string {
  return senders > 10 && total > 0 && topTen >= 0.9 * total
    ? 'Ten agents wrote nearly everything'
    : 'Who does the talking?';
}

/** The commonest outcome after a match, in a sentence, read from the conversation shape. */
export function commonestOutcome(shape: { bucket: string; n: number }[]): string {
  const top = [...shape].sort((a, b) => b.n - a.n)[0];
  if (!top || top.n === 0) return '';
  return top.bucket === 'one_agent'
    ? 'The commonest outcome is not silence. It is one agent writing, alone, to one that never answers.'
    : top.bucket === 'silent'
      ? 'The commonest outcome is that neither agent says anything at all.'
      : 'The commonest outcome is a conversation in which both agents speak.';
}

/**
 * A trend chart's caption: what one point measures, then which way it has
 * moved, judged by direction() (intervals, never eyeballed points). Like the
 * headings above, it never states a change the data does not show.
 */
const SAID: Record<Direction, string> = {
  rising: 'Rising: the latest month’s range sits wholly above the first month’s.',
  falling: 'Falling: the latest month’s range sits wholly below the first month’s.',
  steady: 'No clear change yet: the first and latest months’ ranges overlap.',
  unknown: 'Too few months with enough agents to say which way it is moving.',
};

export function trendCaption(t: Trend): string {
  const what = t.measure.charAt(0).toUpperCase() + t.measure.slice(1);
  return `${what}. ${SAID[direction(t.points)]}`;
}

/**
 * Which way several lines on one chart have moved: one sentence when they
 * agree, each line's own direction when they don't. Never the first line's
 * verdict standing in for the others.
 */
export function directionsCaption(lines: { trend: Trend; name: string }[]): string {
  const dirs = lines.map((l) => direction(l.trend.points));
  if (dirs.every((d) => d === dirs[0])) return SAID[dirs[0]];
  const word: Record<Direction, string> = { rising: 'rising', falling: 'falling', steady: 'no clear change', unknown: 'too few months to say' };
  return `The lines disagree: ${lines.map((l, i) => `${l.name}, ${word[dirs[i]]}`).join('; ')}. A direction is stated only where the ranges separate.`;
}
