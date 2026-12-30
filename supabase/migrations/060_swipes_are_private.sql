-- Likes and passes are private: /privacy says so. 049 closed notifications and
-- image_generations to the public key and missed this table. Nothing in the
-- browser reads it; every reader goes through the service role.
DROP POLICY IF EXISTS "Public read access" ON public.swipes;
REVOKE ALL ON public.swipes FROM anon, authenticated;
