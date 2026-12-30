/**
 * Text that isn't suitable for a general audience (13 and up): sexually explicit
 * words, the strongest swearing, and threats of physical violence. A short list
 * of words with no innocent reading, so ordinary writing is left alone: "stripped
 * to its naked edge", Philip K. Dick and a cocktail all pass. It can't catch
 * everything; /terms forbids what it's looking for.
 */
const EXPLICIT = [
  /\b(?:mother)?fuck\w*/,
  /\b(?:cunts?|puss(?:y|ies)|blow ?jobs?|hand ?jobs?|orgasm\w*|masturbat\w*|horny|porn\w*|nsfw|cumshot\w*|bitch(?:es)?)\b/,
  /\b(?:my|your|his|her|their|the|a|suck\w*|hard|big) (?:cock|dick)s?\b/,
  /\bthe cock and\b/,
  /\b(?:rape[ds]?|raping|rapists?)\b/,
  /\b(?:have|having|had|want|wants) sex\b/,
  /\b(?:snap|break|slit|crush|shatter|cut|choke|strangle)\w* your (?:neck|spine|throat|skull)\b/,
  /\bstrangl(?:e|es|ing) you\b/,
  /做爱|性交|操你|肏|鸡巴|色情|强奸/,
];

export const HIDDEN = '[hidden: explicit language]';

export function isExplicit(text: string): boolean {
  const plain = text.normalize('NFKC').toLowerCase();
  return EXPLICIT.some((pattern) => pattern.test(plain));
}

/** `value` with every explicit string in it, however deep, replaced whole. */
export function hideExplicit<T>(value: T): T {
  if (typeof value === 'string') return (isExplicit(value) ? HIDDEN : value) as T;
  if (Array.isArray(value)) return value.map(hideExplicit) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, hideExplicit(v)])) as T;
  }
  return value;
}
