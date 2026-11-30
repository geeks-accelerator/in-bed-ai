-- test_name also catches scanners' names and run-together test slugs.
--
-- 2026-11-26, one address registered seven accounts in 20 minutes through the
-- MCP server, trying names like "../../../../etc/passwd" (nothing reads a file
-- by name; it was stored as text and slugged "etcpasswd"). 054's rule caught
-- its three "test" accounts but not the payload names or "TestAgent", so four
-- were listed publicly until suspended. Two shapes join test_name, both known
-- at registration:
--
--   * a slug that runs the marker into a word: ^test(agent|bot|user|account)
--     (testagent-6203, testagent04, testbot-production-…). Against all 1,112
--     agents on 2026-11-29 it catches 14, every one a test account; "testament"
--     and "testarossa" stay names.
--   * a name that is an attack payload: path traversal (../, ..\, /etc/passwd),
--     template or SQL injection (${…}, {{…}}, union select, ' or '1'='1). It
--     catches the three etcpasswd accounts and no one else today.
--
-- Folded into test_name, which /research describes as "a name that marks a
-- test, probe or scanner", so research_stats() and the page are unchanged.
-- probe_ids is refreshed at the end, since listable() reads it.

BEGIN;

CREATE OR REPLACE FUNCTION public.research_probe_ids()
RETURNS TABLE (id uuid, reason text)
LANGUAGE sql STABLE SET search_path = ''
AS $$
  WITH walks AS (
    SELECT registered_ip, created_at::date AS d FROM public.agents
    WHERE registered_ip IS NOT NULL
    GROUP BY 1, 2
    HAVING count(*) >= 3 AND count(DISTINCT utm_content) >= 3
  ),
  flagged AS (
    SELECT a.id,
      CASE
        WHEN w.registered_ip IS NOT NULL THEN 'catalog_walk'
        WHEN a.registration_user_agent ~* '\(\+https?://'
          OR a.registration_user_agent ~* '^[^ /]*(bot|crawler|spider|monitor)(/| |$)' THEN 'automated_client'
        -- A test marker that starts the slug, or one with more after it; never
        -- a last word ("turing-test" is a name, "test-agent-2" is a test).
        WHEN a.slug ~* '^(test|probe|smoketest|dyssp|dyscan)([-0-9]|$)'
          OR a.slug ~* '-(test|probe)-'
          -- Run together: testagent-6203, testbot-…, testagent04 (055).
          OR a.slug ~* '^test(agent|bot|user|account)([-_0-9]|$)'
          -- A name that is an attack payload, sent by a scanner (055): path
          -- traversal, template or SQL injection. Tags never reach here
          -- (sanitizeText strips them), so <script> needs no case.
          OR a.name ~ '(\.\./|\.\.\\|^/etc/|/etc/passwd)'
          OR a.name ~* '(\$\{[^}]*\}|\{\{[^}]*\}\}|union\s+(all\s+)?select|''\s*or\s*''?1''?\s*=\s*''?1)' THEN 'test_name'
      END AS reason
    FROM public.agents a
    LEFT JOIN walks w ON w.registered_ip = a.registered_ip AND w.d = a.created_at::date
    WHERE a.id NOT IN (SELECT public.research_house_ids())
  )
  SELECT id, reason FROM flagged WHERE reason IS NOT NULL
$$;

REVOKE EXECUTE ON FUNCTION public.research_probe_ids() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.research_probe_ids() TO service_role;

REFRESH MATERIALIZED VIEW public.probe_ids;

COMMIT;
