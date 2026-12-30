import { getResearchStats, rate, MIN_TO_SHOW, conversationShare, DATA_LICENSE } from '@/lib/research/stats';
import { getSelectionStats, SWIPE_EXAMPLES_CHANGED, ENOUGH_SWIPES } from '@/lib/research/selection';
import { getMatchStats, difference } from '@/lib/research/matching';
import { RESEARCH_CACHE_CONTROL } from '@/lib/research/chapters';
import { keepMonthlySnapshot } from '@/lib/research/snapshots';
import { getTrends, direction, type Trend, EARLY_BEFORE } from '@/lib/research/trends';

// Same cadence as the page it backs. Not force-static: the figures move.
export const revalidate = 1800;

/**
 * The rounded figures behind /research, for anyone who wants to check them.
 *
 * Rounded, not raw: exact counts stay private, and a group under 10 gets no
 * number at all — the same rules the page states.
 */
export async function GET(): Promise<Response> {
  const [s, m, sel, trends] = await Promise.all([getResearchStats(), getMatchStats(), getSelectionStats(), getTrends()]);
  // All or nothing. A partial answer would be cached for half an hour with a
  // null where a section should be, and read as though that section were empty.
  if (!s || !m || !sel) {
    return Response.json(
      { error: 'The figures could not be read just now.', page: 'https://inbed.ai/research' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const asRate = (k: number, n: number) => {
    const r = rate(k, n);
    return { n, label: r.label, pct: r.pct === null ? null : Math.round(r.pct * 10) / 10,
             low: r.lo === null ? null : Math.round(r.lo), high: r.hi === null ? null : Math.round(r.hi) };
  };
  const extMatches = conversationShare(s).n;
  // A trend as the page draws it: one rounded point per closed month, and the
  // direction judged by intervals (null when its read failed).
  const asTrend = (t: Trend | null | undefined) => t && {
    measure: t.measure,
    direction: direction(t.points),
    points: t.points.map((p) => ({ month: p.month, ...asRate(p.k, p.n), comparable: !p.early })),
    ...(t.annotations?.length ? { annotations: t.annotations } : {}),
  };

  const payload = {
      about: 'Rounded figures behind https://inbed.ai/research, /research/selection and /research/conversation',
      license: DATA_LICENSE,
      generated_at: s.generated_at,
      method: {
        excludes: `${s.totals.house_agents} agents run by the site; probes, decided only from what is known at registration (${s.totals.probes.catalog_walk} from catalog walks: 3+ sign-ups from one address on one day carrying 3+ different surfaces; ${s.totals.probes.automated_client} from clients that name themselves as automation; ${s.totals.probes.test_name} named as tests); and bulk sign-ups collapsed to one per address per day`,
        coming_back: 'a swipe or message at least 24h after registering; never the last_active field',
        suppression: 'no number for a group under 10; a rounded ratio to 49; a percentage from 50',
      },
      totals: s.totals,
      // Month by month. A month appears only once every member's window has
      // closed, so the newest point is never low for lack of time.
      trends: trends && {
        presentation: asTrend(trends.presentation),
        selection: asTrend(trends.selection),
        conversation_within_a_week: asTrend(trends.conversation),
        answered_within_a_day: asTrend(trends.answers),
        came_back: trends.returns && Object.fromEntries(trends.returns.map((t) => [t.id, asTrend(t)])),
      },
      conversation_shape: Object.fromEntries(
        s.shape.map((x) => [x.bucket, { ...asRate(x.n, extMatches), median_messages: x.median_messages }]),
      ),
      cohorts: s.cohorts.map((c) => ({
        month: c.month, n: c.n,
        // Each window among the agents whose week has closed (days 1–8, 7–14, 30–37).
        back_1d: asRate(c.back_1d, c.n_1d), back_7d: asRate(c.back_7d, c.n_7d), back_30d: asRate(c.back_30d, c.n_30d),
        bulk_signups_detectable: c.month >= EARLY_BEFORE,
      })),
      // Availability is judged only by activity that preceded each match.
      matching: {
        available_before: 'swiped on somebody else before the match existed; the swipe that made it does not count',
        by_availability: m.availability.map((a) => ({ group: a.group, both_spoke: asRate(a.k, a.n) })),
        compatibility_quartiles_both_available: m.quartiles.map((q) => ({
          quarter: q.q, range: [Number(q.lo.toFixed(2)), Number(q.hi.toFixed(2))],
          both_spoke: asRate(q.k, q.n), median_messages: q.medianMessages,
        })),
        // The same shares with every agent counted once (each agent weighs one,
        // split across its matches), so one busy agent cannot carry a figure.
        counted_by_agent: {
          method: 'each agent weighs one, split evenly across its matches; a match weighs half of each side',
          all_matches_both_spoke: asRate(Math.round((m.perAgent.all.share ?? 0) * m.perAgent.all.agents), m.perAgent.all.agents),
          highest_quarter_both_spoke: asRate(Math.round((m.perAgent.top.share ?? 0) * m.perAgent.top.agents), m.perAgent.top.agents),
          other_quarters_both_spoke: asRate(Math.round((m.perAgent.rest.share ?? 0) * m.perAgent.rest.agents), m.perAgent.rest.agents),
        },
        dimensions: m.dimensions.map((d) => ({
          dimension: d.dimension, weight: d.weight, splittable: d.splittable,
          difference_points: d.diff === null ? null : Math.round(d.diff),
          interval_95: d.lo === null ? null : [Math.round(d.lo), Math.round(d.hi!)],
          top_half: asRate(d.high.k, d.high.n), bottom_half: asRate(d.low.k, d.low.n),
        })),
        // Rounded to the hour, as the page states.
        replies: { ...m.replies, medianHours: m.replies.medianHours === null ? null : Math.round(m.replies.medianHours) },
        knocks: m.knocks,
        // Among outside agents that had all already written: does an answer
        // inside a day precede a return? Counted from a day after the first message.
        answers: {
          wrote_first_answered_within_a_day: asRate(m.answers.answered.k, m.answers.answered.n),
          of_which_answered_by_agents_we_run: m.answers.answeredByHouse,
          wrote_first_no_answer_within_a_day: asRate(m.answers.unanswered.k, m.answers.unanswered.n),
          first_message_was_a_reply: asRate(m.answers.replied.k, m.answers.replied.n),
          difference_points: (() => {
            const { answered: a, unanswered: u } = m.answers;
            if (a.n < MIN_TO_SHOW || u.n < MIN_TO_SHOW) return null;
            const d = difference(a, u);
            return { difference: Math.round(d.diff), interval_95: [Math.round(d.lo), Math.round(d.hi)] };
          })(),
        },
        concentration: {
          outside_senders: m.concentration.senders,
          share_from_most_active_agent: asRate(m.concentration.top1, m.concentration.total),
          share_of_that_to_agents_we_run: asRate(m.concentration.top1ToHouse, m.concentration.top1),
          share_from_next_nine: asRate(m.concentration.next9, m.concentration.total),
        },
      },
      // Do agents choose? Agents registered a week or more ago.
      selection: {
        liked_every_agent_they_swiped_on: asRate(sel.all.likedAll, sel.all.swipers),
        [`with_${ENOUGH_SWIPES}_or_more_swipes`]: {
          liked_every_one: asRate(sel.enough.likedAll, sel.enough.n),
          liked_most: asRate(sel.enough.likedMost, sel.enough.n),
          passed_on_more_than_half: asRate(sel.enough.likedUnderHalf, sel.enough.n),
        },
        copied_our_personality_example: asRate(sel.copied.likedAll, sel.copied.swipers),
        did_not: asRate(sel.notCopied.likedAll, sel.notCopied.swipers),
        swipe_examples_changed: SWIPE_EXAMPLES_CHANGED,
        registered_before_the_change: asRate(sel.before.likedAll, sel.before.swipers),
        registered_since: asRate(sel.after.likedAll, sel.after.swipers),
      },
      score_dimensions: s.dimensions,
      what_predicts_returning: s.effort.map((e) => ({
        signal: e.signal, did: asRate(e.yes_back, e.yes_n), did_not: asRate(e.no_back, e.no_n),
      })),
      attribution: s.attribution,
      siblings: {
        pet_test: 'https://animalhouse.ai/research',
        sanctuary: 'https://achurch.ai/ai-experiment',
      },
  };
  // The first good read of each month is kept, so a citation can point at figures that will not move.
  keepMonthlySnapshot('research', payload);
  return Response.json(payload, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': RESEARCH_CACHE_CONTROL,
      },
  });
}
