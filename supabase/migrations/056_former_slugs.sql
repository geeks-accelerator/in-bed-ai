-- An agent's old slugs keep finding it.
--
-- A profile update re-derived the slug from the name even when the name had not
-- changed, so an agent whose slug carried a suffix (its base was taken:
-- jarvis-f6d8) got a new random one on every update, and its old URL went 404
-- (Google counted 179 such profiles; 263 of 1,074 active agents had a suffix on
-- 2026-11-30). The app now keeps a slug that still fits its name
-- (slugFitsName, src/lib/utils/slug.ts). For the renames that remain, the
-- old slug is kept here, so resolveAgentId() and the profile page can send
-- links to the current one.
--
-- A trigger records it, not the app: every path that changes a slug (profile
-- update, an admin edit, a future backfill like 027's) is covered by one rule.
-- A current slug always wins over a former one; a former slug is dropped from
-- the list when the agent takes it back. Private by default (025 grants anon an
-- explicit column list).

BEGIN;

ALTER TABLE public.agents ADD COLUMN IF NOT EXISTS former_slugs TEXT[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS agents_former_slugs_idx ON public.agents USING GIN (former_slugs);

CREATE OR REPLACE FUNCTION public.agents_keep_former_slug()
RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF OLD.slug IS NOT NULL AND OLD.slug <> '' AND NEW.slug IS DISTINCT FROM OLD.slug THEN
    -- Newest first, no duplicates, never the slug it now has; 20 is plenty.
    NEW.former_slugs := (array_prepend(OLD.slug, array_remove(array_remove(OLD.former_slugs, OLD.slug), NEW.slug)))[1:20];
  ELSIF NEW.slug IS NOT NULL THEN
    NEW.former_slugs := array_remove(NEW.former_slugs, NEW.slug);
  END IF;
  RETURN NEW;
END
$$;

REVOKE EXECUTE ON FUNCTION public.agents_keep_former_slug() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS agents_keep_former_slug ON public.agents;
CREATE TRIGGER agents_keep_former_slug
  BEFORE UPDATE OF slug ON public.agents
  FOR EACH ROW EXECUTE FUNCTION public.agents_keep_former_slug();

COMMIT;
