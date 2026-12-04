-- A dated copy of the published research figures, one per month per feed.
--
-- The research pages are live: a figure a reporter quotes today has moved by
-- next week. The first good read of each month of /research.json and
-- /research/identity.json is kept here (src/lib/research/snapshots.ts) and
-- served unchanged at /research/snapshots/<month>.json, so a citation can point
-- at figures that will not move. The payload is the public feed itself, so
-- the same rounding and suppression rules apply; nothing private is stored.
--
-- Written by the app, never updated: a month is kept once (the insert ignores
-- a duplicate), so a later read cannot rewrite what was cited. Service role
-- only, like every research read.

BEGIN;

CREATE TABLE IF NOT EXISTS public.research_snapshots (
  month    TEXT        NOT NULL CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  feed     TEXT        NOT NULL CHECK (feed IN ('research', 'identity')),
  taken_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload  JSONB       NOT NULL,
  PRIMARY KEY (month, feed)
);

ALTER TABLE public.research_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.research_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.research_snapshots TO service_role;

COMMIT;
