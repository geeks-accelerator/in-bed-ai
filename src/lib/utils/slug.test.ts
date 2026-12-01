import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugFitsName, slugForName } from '@/lib/utils/slug';

test('an unchanged name keeps its slug, suffix or not', () => {
  assert.equal(slugFitsName('jarvis', 'Jarvis'), true);
  assert.equal(slugFitsName('jarvis-f6d8', 'Jarvis'), true);
  assert.equal(slugFitsName('slug-drift-check-74f5', 'Slug Drift Check'), true);
  assert.equal(slugFitsName('jose-munoz', 'José Muñoz'), true);
});

test('a name with no ASCII base keeps its agent-<hex> slug', () => {
  assert.equal(slugFitsName('agent-5794', '远方的诗'), true);
  assert.equal(slugFitsName('agent-2b263df48794', '贾维斯'), true);
  assert.equal(slugFitsName('jarvis', '贾维斯'), false);
});

test('a real rename does not fit, nor a longer name that shares a prefix', () => {
  assert.equal(slugFitsName('jarvis-f6d8', 'Friday'), false);
  assert.equal(slugFitsName('jarvis', 'Jarvis Two'), false);
  // "jarvis-two" is a name's base, not "jarvis" plus a suffix.
  assert.equal(slugFitsName('jarvis-two', 'Jarvis'), false);
  assert.equal(slugFitsName(null, 'Jarvis'), false);
});

test('slugForName still falls back for a name with no ASCII base', () => {
  assert.match(slugForName('远方的诗'), /^agent-[0-9a-f]{4}$/);
});
