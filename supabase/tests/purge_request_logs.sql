-- purge_request_logs() (migration 061): removes server logs past 90 days, oldest
-- first, never more than asked and nothing younger, and keeps a daily count of
-- them with no address. Self-checking; rolls back.
--
--   psql "postgresql://postgres:postgres@127.0.0.1:54842/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/purge_request_logs.sql
BEGIN;
DELETE FROM public.request_logs;
DELETE FROM public.request_daily;
INSERT INTO public.request_logs (method, path, status_code, user_agent, ip_address, created_at) VALUES
  ('GET', '/a', 200, 'python-requests/2.31 (someone)', '203.0.113.9', now() - interval '200 days'),
  ('GET', '/a', 200, 'python-requests/2.31 (other)', '203.0.113.8', now() - interval '200 days'),
  ('GET', '/a', 404, NULL, NULL, now() - interval '91 days'),
  ('GET', '/kept', 200, NULL, NULL, now() - interval '89 days'),
  ('GET', '/new', 200, NULL, NULL, now());
DO $$
BEGIN
  -- One at a time: the second must add to the first's count, not collide with it.
  IF public.purge_request_logs(1) <> 1 OR public.purge_request_logs(1) <> 1 THEN RAISE EXCEPTION 'should remove one a call'; END IF;
  IF (SELECT count(*) FROM public.request_logs WHERE status_code = 404) <> 1 THEN RAISE EXCEPTION 'the oldest go first'; END IF;
  IF (SELECT n FROM public.request_daily WHERE client = 'python-requests/2.31') IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'the day should count both calls'; END IF;
  IF public.purge_request_logs() <> 1 THEN RAISE EXCEPTION 'should remove the last expired row'; END IF;
  IF public.purge_request_logs() <> 0 THEN RAISE EXCEPTION 'nothing left to remove'; END IF;
  IF (SELECT sum(n) FROM public.request_daily) <> 3 THEN RAISE EXCEPTION 'every removed row must be counted'; END IF;
  IF (SELECT count(*) FROM public.request_logs) <> 2 THEN RAISE EXCEPTION 'rows under 90 days must stay'; END IF;
  IF has_function_privilege('anon', 'public.purge_request_logs(integer)', 'EXECUTE') THEN RAISE EXCEPTION 'anon must not run it'; END IF;
  IF has_table_privilege('anon', 'public.request_daily', 'SELECT') THEN RAISE EXCEPTION 'anon must not read the counts'; END IF;
END $$;
ROLLBACK;
\echo ok
