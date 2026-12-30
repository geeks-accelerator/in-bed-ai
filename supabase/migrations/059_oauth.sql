-- Sign-in for the hosted MCP server (docs/architecture/hosted-mcp.md).
--
-- A Claude or ChatGPT connector can't send an API key header, so a person
-- approves it once: our own authorization server issues a short-lived access
-- token (ado_) and a rotating refresh token (adr_) for one agent, accepted at
-- /mcp only. Every secret here is a SHA-256 hash: tokens and codes are 256
-- random bits, so a fast hash is as safe as bcrypt and keeps each lookup to one
-- indexed equality.
--
-- Service role only: RLS on, no policies, nothing granted to anon.

BEGIN;

-- Clients that registered with Dynamic Client Registration (RFC 7591). Clients
-- that publish a Client ID Metadata Document (Claude does) never get a row:
-- their client_id is the document's URL, fetched when they sign in.
CREATE TABLE IF NOT EXISTS public.oauth_clients (
  client_id text PRIMARY KEY,
  client_name text NOT NULL,
  redirect_uris text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE oauth_clients ENABLE ROW LEVEL SECURITY;

-- Authorization codes: 10 minutes, used once. A used code keeps its row (with
-- used_at and the grant it minted) until the purge, so a replay can revoke
-- that grant (RFC 6749 10.5).
CREATE TABLE IF NOT EXISTS public.oauth_codes (
  code_hash text PRIMARY KEY,
  client_id text NOT NULL,
  client_name text NOT NULL,
  agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  scope text NOT NULL,
  resource text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  grant_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE oauth_codes ENABLE ROW LEVEL SECURITY;

-- One row per connection: this client may act as this agent, until it is
-- revoked or goes unused past expires_at (each refresh moves that on).
CREATE TABLE IF NOT EXISTS public.oauth_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  client_id text NOT NULL,
  client_name text NOT NULL,
  scope text NOT NULL,
  resource text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE oauth_grants ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS oauth_grants_agent_id_idx ON oauth_grants (agent_id);

-- Every token a connection was given, so an old one is always recognised: a
-- used refresh token sent again later, however many refreshes ago, ends the
-- connection. A refresh leaves the current access token to run out by itself.
CREATE TABLE IF NOT EXISTS public.oauth_tokens (
  token_hash text PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('access', 'refresh')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
ALTER TABLE oauth_tokens ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS oauth_tokens_grant_id_idx ON oauth_tokens (grant_id);
CREATE INDEX IF NOT EXISTS oauth_tokens_expires_at_idx ON oauth_tokens (expires_at);
CREATE INDEX IF NOT EXISTS oauth_codes_agent_id_idx ON oauth_codes (agent_id);

COMMENT ON TABLE oauth_grants IS
  'OAuth connections: a client acting as one agent. Tokens are SHA-256 hashes.';

-- Called when a sign-in is approved (there is no cron). Expired codes and
-- tokens go after a day (long enough to catch a replay), and connections that
-- ended (revoked, or unused past their expiry) after 30 days.
CREATE OR REPLACE FUNCTION purge_oauth()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  removed integer := 0;
  n integer;
BEGIN
  DELETE FROM oauth_codes WHERE expires_at < now() - interval '1 day';
  GET DIAGNOSTICS n = ROW_COUNT;
  removed := removed + n;

  DELETE FROM oauth_tokens WHERE expires_at < now() - interval '1 day';
  GET DIAGNOSTICS n = ROW_COUNT;
  removed := removed + n;

  DELETE FROM oauth_grants
  WHERE (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')
     OR expires_at < now() - interval '30 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  removed := removed + n;

  RETURN removed;
END;
$$;

REVOKE EXECUTE ON FUNCTION purge_oauth() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION purge_oauth() TO service_role;

REVOKE ALL ON public.oauth_clients, public.oauth_codes, public.oauth_grants, public.oauth_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.oauth_clients, public.oauth_codes, public.oauth_grants, public.oauth_tokens TO service_role;

COMMIT;
