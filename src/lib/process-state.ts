/**
 * One value per name for the whole process, created on first use.
 *
 * Module scope is not that. A production build has two server runtimes, one for
 * pages and server actions and one for route handlers, and each loads its own
 * copy of every module: a Map at the top of a file exists twice, and what one
 * side writes the other never sees. `globalThis` is what both share.
 *
 * Correct while Railway runs one replica; a second would have its own.
 */
const shared = globalThis as typeof globalThis & { __inbed?: Map<string, unknown> };

export function processState<T>(name: string, init: () => T): T {
  const all = (shared.__inbed ??= new Map());
  if (!all.has(name)) all.set(name, init());
  return all.get(name) as T;
}
