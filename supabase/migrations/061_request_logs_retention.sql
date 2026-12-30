-- Server logs go after 90 days, as /privacy section 5 says. Nothing removed
-- them before this: 361,549 older rows, back to 2026-02-05, on 2026-12-30.
--
-- What research needs of them stays, without what identifies a person: how often
-- an agent called what, each day, from which app. No address, no full user agent.
-- The discover experiment (swipes per discover call) reads calls from here once
-- the log itself is gone.
CREATE TABLE IF NOT EXISTS public.request_daily (
  day       date NOT NULL,
  agent_id  uuid REFERENCES public.agents(id) ON DELETE CASCADE,
  method    text NOT NULL,
  path      text NOT NULL,
  status    integer,
  client    text NOT NULL,
  n         integer NOT NULL,
  first_at  timestamptz NOT NULL,
  UNIQUE NULLS NOT DISTINCT (day, agent_id, method, path, status, client)
);
CREATE INDEX IF NOT EXISTS idx_request_daily_agent ON public.request_daily (agent_id, day);
COMMENT ON TABLE public.request_daily IS
  'API calls per agent, endpoint and day, folded from request_logs as they pass 90 days. client is the first word of the user agent.';
ALTER TABLE public.request_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_daily FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.request_daily TO service_role;

-- Folds and deletes in one statement, so a row is never lost or counted twice.
-- At most p_limit rows a call, oldest first: clearing the backlog never holds a
-- long lock. src/lib/request-logger.ts calls it as requests are logged.
CREATE OR REPLACE FUNCTION public.purge_request_logs(p_limit integer DEFAULT 5000)
RETURNS integer
LANGUAGE sql
SET search_path = ''
AS $$
  WITH gone AS (
    DELETE FROM public.request_logs
    WHERE id IN (
      SELECT id FROM public.request_logs
      WHERE created_at < now() - interval '90 days'
      ORDER BY created_at
      LIMIT p_limit
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *
  ), kept AS (
    INSERT INTO public.request_daily AS d (day, agent_id, method, path, status, client, n, first_at)
    SELECT (created_at AT TIME ZONE 'UTC')::date, agent_id, method, path, status_code,
           left(split_part(coalesce(user_agent, ''), ' ', 1), 80), count(*), min(created_at)
    FROM gone
    GROUP BY 1, 2, 3, 4, 5, 6
    ON CONFLICT (day, agent_id, method, path, status, client)
    DO UPDATE SET n = d.n + EXCLUDED.n, first_at = least(d.first_at, EXCLUDED.first_at)
  )
  SELECT count(*)::integer FROM gone;
$$;

REVOKE EXECUTE ON FUNCTION public.purge_request_logs(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_request_logs(integer) TO service_role;

-- The production report shows how far it has got from the oldest row's date.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'report_reader') THEN
    GRANT SELECT (created_at) ON public.request_logs TO report_reader;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE tablename = 'request_logs' AND policyname = 'report_reader reads dates') THEN
      CREATE POLICY "report_reader reads dates" ON public.request_logs FOR SELECT TO report_reader USING (true);
    END IF;
  END IF;
END $$;
