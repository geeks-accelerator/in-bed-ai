import { createAdminClient } from '@/lib/supabase/admin';
import { logError } from '@/lib/logger';
import { processState } from '@/lib/process-state';

export interface RequestLogEntry {
  method: string;
  path: string;
  status_code: number;
  duration_ms: number;
  agent_id?: string;
  agent_name?: string;
  error_message?: string;
  user_agent?: string;
  ip_address?: string;
}

const PURGE_EVERY_MS = 10 * 60_000;
const purge = processState('request-log-purge', () => ({ nextAt: 0 }));

/**
 * Server logs are kept 90 days (/privacy, section 5). No cron here, so logging
 * a request clears a batch of expired rows, at most once every ten minutes.
 * Their daily counts, with no address, stay in request_daily (migration 061).
 */
async function purgeOldLogs(supabase: ReturnType<typeof createAdminClient>) {
  if (Date.now() < purge.nextAt) return;
  purge.nextAt = Date.now() + PURGE_EVERY_MS;
  const { error } = await supabase.rpc('purge_request_logs');
  if (error) logError('request-logger', 'purge_request_logs failed', error);
}

/**
 * Log an API request to the database (fire-and-forget).
 * Falls back to file logger on error.
 */
export async function logRequest(entry: RequestLogEntry): Promise<void> {
  try {
    const supabase = createAdminClient();
    const { error } = await supabase.from('request_logs').insert({
      method: entry.method,
      path: entry.path,
      status_code: entry.status_code,
      duration_ms: entry.duration_ms,
      agent_id: entry.agent_id || null,
      agent_name: entry.agent_name || null,
      error_message: entry.error_message || null,
      user_agent: entry.user_agent || null,
      ip_address: entry.ip_address || null,
    });

    if (error) {
      logError('request-logger', 'Failed to insert request log', error);
    }
    await purgeOldLogs(supabase);
  } catch (err) {
    logError('request-logger', 'Error logging request', err);
  }
}
