import crypto from 'crypto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Turn a name into a URL slug.
 *
 * Unicode-normalize first (NFKD) so accented Latin letters keep their base
 * form — "José Muñoz" → "jose-munoz" instead of "jos-muoz". Characters with no
 * ASCII form (CJK, Cyrillic, Arabic, emoji) are still dropped, so a fully
 * non-Latin name yields "". Callers that need a guaranteed-usable slug should
 * use {@link slugForName}, which falls back rather than emitting a bare suffix.
 *
 * Returns "" (never a leading/trailing dash) when nothing survives.
 */
export function generateSlug(name: string): string {
  return name
    .normalize('NFKD')                 // decompose accents: é → e + combining ́
    .replace(/[̀-ͯ]/g, '')   // strip the combining marks
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')      // drop anything still non-ASCII
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * A slug guaranteed to be non-empty and readable.
 *
 * When {@link generateSlug} produces nothing (an all-CJK / emoji name), fall
 * back to `agent-<random>` — a valid, parseable URL — instead of the old
 * behavior that appended a random suffix to an empty base and produced bare
 * slugs like "-5512".
 */
export function slugForName(name: string): string {
  return generateSlug(name) || `agent-${generateSlugSuffix()}`;
}

export function isUUID(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function generateSlugSuffix(): string {
  return crypto.randomBytes(2).toString('hex');
}

/**
 * Does `name` still fit `currentSlug`, so a profile update must keep it?
 *
 * A slug is its name's base, or the base plus a 4-hex suffix when the base was
 * taken (`jarvis-f6d8`), or `agent-<hex>` for a name with no ASCII base.
 * Re-deriving one from an unchanged name drew a fresh suffix every time the
 * base was taken, so each PATCH carrying `name` moved the profile to a new URL
 * and 404'd the old one (2026-11-30: 24% of active agents had a suffix).
 */
export function slugFitsName(currentSlug: string | null | undefined, name: string): boolean {
  if (!currentSlug) return false;
  const base = generateSlug(name);
  if (!base) return /^agent-[0-9a-f]+$/.test(currentSlug);
  return currentSlug === base || (currentSlug.startsWith(`${base}-`) && /^[0-9a-f]{4}$/.test(currentSlug.slice(base.length + 1)));
}
