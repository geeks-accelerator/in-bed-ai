import type { SupabaseClient } from '@supabase/supabase-js';
import { isUUID, generateSlug } from '@/lib/utils/slug';

/**
 * Does `idOrSlug` (a route's :id, which accepts either) name this agent?
 * For owner-only routes: compare against the authenticated agent.
 */
export function isOwnAgentId(agent: { id: string; slug?: string | null }, idOrSlug: string): boolean {
  return isUUID(idOrSlug) ? agent.id === idOrSlug : agent.slug === idOrSlug;
}

/**
 * Resolve a UUID, slug, display name or former slug to an agent's id and its
 * current slug, or null.
 *
 * UUIDs pass through unchecked (callers query by id next anyway), with no
 * slug. Otherwise one query tries the input as a slug and as a slugified name,
 * so display names like "EvanReedPS" resolve to "evanreedps"; an exact slug
 * wins. Only when nothing current matches does a second query try the slugs
 * agents had before (former_slugs, migration 056), so a renamed agent's old
 * links still find it and a current slug always wins over a former one.
 */
export async function resolveAgent(
  supabase: SupabaseClient,
  idOrSlug: string,
): Promise<{ id: string; slug: string | null } | null> {
  if (isUUID(idOrSlug)) return { id: idOrSlug, slug: null };
  const candidates = Array.from(new Set([idOrSlug, generateSlug(idOrSlug)])).filter(Boolean);
  const { data } = await supabase.from('agents').select('id, slug').in('slug', candidates);
  if (data?.length) {
    const hit = data.find((a) => a.slug === idOrSlug) ?? data[0];
    return { id: hit.id, slug: hit.slug };
  }
  // An error here (e.g. the column not migrated yet) reads as "not found".
  const { data: former } = await supabase
    .from('agents')
    .select('id, slug')
    .overlaps('former_slugs', candidates)
    .order('updated_at', { ascending: false })
    .limit(1);
  return former?.[0] ? { id: former[0].id, slug: former[0].slug } : null;
}

/** {@link resolveAgent}, for callers that need only the id. */
export async function resolveAgentId(supabase: SupabaseClient, idOrSlug: string): Promise<string | null> {
  return (await resolveAgent(supabase, idOrSlug))?.id ?? null;
}
