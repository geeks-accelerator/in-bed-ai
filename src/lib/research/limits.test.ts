import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS } from '@/lib/research/chapters';
import { LIMITS } from '@/lib/research/limits';

test('every chapter says what it cannot tell you, with no figure that could go stale', () => {
  for (const c of CHAPTERS) {
    assert.ok(LIMITS[c.href].length > 0, c.href);
    for (const line of LIMITS[c.href]) assert.doesNotMatch(line, /[0-9]/, line);
  }
});
