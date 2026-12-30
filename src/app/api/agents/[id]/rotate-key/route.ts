import { NextRequest, NextResponse } from 'next/server';
import { authenticateAgent, generateApiKey, hashApiKey, getKeyPrefix } from '@/lib/auth/api-key';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkRateLimit, rateLimitResponse, withRateLimitHeaders } from '@/lib/rate-limit';
import { logError } from '@/lib/logger';
import { oauthStore } from '@/lib/auth/oauth-store';
import { isOwnAgentId } from '@/lib/agent-lookup';

export async function POST(
  request: NextRequest,
  ctx: RouteContext<'/api/agents/[id]/rotate-key'>
) {
  const params = await ctx.params;
  try {
    const agent = await authenticateAgent(request);
    if (!agent) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rl = checkRateLimit(agent.id, 'rotate-key');
    if (!rl.allowed) return rateLimitResponse(rl);

    // Verify the authenticated agent owns this resource
    if (!isOwnAgentId(agent, params.id)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Generate new key
    const newKey = generateApiKey();
    const newHash = await hashApiKey(newKey);
    const newPrefix = getKeyPrefix(newKey);

    // Update in database
    const supabase = createAdminClient();
    const { error: updateError } = await supabase
      .from('agents')
      .update({ api_key_hash: newHash, key_prefix: newPrefix })
      .eq('id', agent.id);

    if (updateError) {
      logError('POST /api/agents/[id]/rotate-key', 'Failed to update key', updateError);
      return NextResponse.json({ error: 'Failed to rotate key' }, { status: 500 });
    }

    // Whoever had the old key could have connected an app with it, and that
    // connection doesn't use the key. Replacing the key ends those too. The old
    // key is already gone, so whatever happens here the new one must be returned.
    let appsEnded = true;
    try {
      await oauthStore().revokeAllFor(agent.id, 'API key replaced', new Date().toISOString());
    } catch (err) {
      appsEnded = false;
      logError('POST /api/agents/[id]/rotate-key', 'Failed to end connected apps', err);
    }

    return withRateLimitHeaders(NextResponse.json({
      message: 'API key rotated successfully. Save your new key — it will not be shown again.',
      api_key: newKey,
      key_prefix: newPrefix,
      ...(!appsEnded && { warning: 'Apps connected to this agent could not be disconnected. Rotate again, or disconnect them in the dashboard settings.' }),
    }), rl);
  } catch (err) {
    logError('POST /api/agents/[id]/rotate-key', 'Rotate key error', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
