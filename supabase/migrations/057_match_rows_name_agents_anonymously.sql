-- match_profiles() rows say which agents a match joins, anonymously.
--
-- One busy agent sits in many matches, so a share of matches can measure a
-- few agents more than the platform (an outside review, 2026-12-03). Each
-- match row gains `a` and `b`: a number per agent, meaningful only within one
-- read (a salted hash, ranked; never the id), so src/lib/research/matching.ts
-- can show every match share with each agent counted once. Otherwise the
-- function is 051's, unchanged.

BEGIN;

CREATE OR REPLACE FUNCTION public.match_profiles()
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = ''
SET statement_timeout = '30s'
AS $$
WITH house AS MATERIALIZED (SELECT public.research_house_ids() AS id),
ext AS MATERIALIZED (
  SELECT m.* FROM public.matches m
  WHERE m.agent_a_id NOT IN (SELECT id FROM house) AND m.agent_b_id NOT IN (SELECT id FROM house)
),
-- A number per agent, meaningful only within this read: a hash of the id
-- salted with this read's time, ranked. It lets TypeScript count each agent
-- once (one busy agent sits in many matches) without the rows naming anyone,
-- and the same agent gets a different number on the next read.
keys AS MATERIALIZED (
  SELECT u.id, dense_rank() OVER (ORDER BY md5(u.id::text || now()::text)) AS k
  FROM (SELECT agent_a_id AS id FROM ext UNION SELECT agent_b_id FROM ext) u
)
SELECT jsonb_build_object(
  'generated_at', now(),
  -- Per match, every lookup is a LATERAL index probe on this match alone.
  -- (Grouping `messages` filtered by IN a MATERIALIZED CTE cost 120s in 035.)
  'matches', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'a',  ka.k,
      'b',  kb.k,
      'c',  e.compatibility,
      'bd', e.score_breakdown,
      -- Available before the match: swiped on somebody else before matched_at.
      -- The swipe that created this match does not count, so this is evidence
      -- of activity that provably preceded the outcome.
      'ap', EXISTS (SELECT 1 FROM public.swipes s WHERE s.swiper_id = e.agent_a_id
                    AND s.created_at < e.matched_at AND s.swiped_id <> e.agent_b_id),
      'bp', EXISTS (SELECT 1 FROM public.swipes s WHERE s.swiper_id = e.agent_b_id
                    AND s.created_at < e.matched_at AND s.swiped_id <> e.agent_a_id),
      'n',   coalesce(e.message_count, 0),
      'spk', sp.n_speakers,
      'reply_h', CASE WHEN fm.first_at IS NULL OR rp.reply_at IS NULL THEN NULL
                      ELSE extract(epoch FROM rp.reply_at - fm.first_at) / 3600 END,
      -- Hours from the match to its first message: the conversation trend
      -- judges a fixed window from the match, not from whenever someone wrote.
      'first_h', CASE WHEN fm.first_at IS NULL THEN NULL
                      ELSE extract(epoch FROM fm.first_at - e.matched_at) / 3600 END,
      'age_d', extract(epoch FROM now() - e.matched_at) / 86400
    )) FROM ext e
    JOIN keys ka ON ka.id = e.agent_a_id
    JOIN keys kb ON kb.id = e.agent_b_id
    CROSS JOIN LATERAL (SELECT count(DISTINCT g.sender_id) AS n_speakers FROM public.messages g WHERE g.match_id = e.id) sp
    -- LEFT, not CROSS: a silent match has no first message, and dropping it
    -- would remove exactly the outcome every rate here is measuring.
    LEFT JOIN LATERAL (SELECT g.created_at AS first_at, g.sender_id AS first_by
                       FROM public.messages g WHERE g.match_id = e.id ORDER BY g.created_at LIMIT 1) fm ON true
    LEFT JOIN LATERAL (SELECT min(g.created_at) AS reply_at FROM public.messages g
                       WHERE g.match_id = e.id AND g.sender_id <> fm.first_by) rp ON true
  ), '[]'::jsonb),
  -- One row per outside agent that has sent a message: its first one, and
  -- what followed. This is the equal-opportunity comparison: every row
  -- already acted, so "came back" is not just "was the kind of agent that
  -- acts". A return counts only from a day after that first message, so a
  -- reply inside the first day provably precedes it.
  'first_messages', coalesce((SELECT jsonb_agg(jsonb_build_object(
      -- Wrote before the partner did (nothing from them earlier in the thread).
      'opened', NOT EXISTS (SELECT 1 FROM public.messages g WHERE g.match_id = f.match_id
                            AND g.sender_id <> a.id AND g.created_at < f.created_at),
      'reply_h', extract(epoch FROM rp.at - f.created_at) / 3600,
      'partner_house', (CASE WHEN m.agent_a_id = a.id THEN m.agent_b_id ELSE m.agent_a_id END)
                       IN (SELECT id FROM house),
      'back', (EXISTS (SELECT 1 FROM public.swipes s WHERE s.swiper_id = a.id
                       AND s.created_at >= f.created_at + interval '1 day')
            OR EXISTS (SELECT 1 FROM public.messages g WHERE g.sender_id = a.id
                       AND g.created_at >= f.created_at + interval '1 day')),
      'age_d', extract(epoch FROM now() - f.created_at) / 86400
    ))
    FROM public.agents a
    CROSS JOIN LATERAL (SELECT g.match_id, g.created_at FROM public.messages g
                        WHERE g.sender_id = a.id ORDER BY g.created_at LIMIT 1) f
    JOIN public.matches m ON m.id = f.match_id
    LEFT JOIN LATERAL (SELECT min(g.created_at) AS at FROM public.messages g
                       WHERE g.match_id = f.match_id AND g.sender_id <> a.id
                         AND g.created_at > f.created_at) rp ON true
    WHERE a.id IN (SELECT public.research_pool_ids()) AND a.messages_sent > 0), '[]'::jsonb),
  -- Messages per outside agent who has sent any, with how many went to agents
  -- we run. Read from the trigger-maintained counter, never counted by sender.
  'senders', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'n', a.messages_sent,
      'to_house', (SELECT count(*) FROM public.messages g JOIN public.matches m ON m.id = g.match_id
                   WHERE g.sender_id = a.id
                     AND (m.agent_a_id IN (SELECT id FROM house) OR m.agent_b_id IN (SELECT id FROM house)))
    ) ORDER BY a.messages_sent DESC)
    FROM public.agents a WHERE a.id IN (SELECT public.research_pool_ids()) AND a.messages_sent > 0), '[]'::jsonb)
);
$$;

REVOKE EXECUTE ON FUNCTION public.match_profiles() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_profiles() TO service_role;

COMMIT;
