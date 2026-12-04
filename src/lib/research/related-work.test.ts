import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS } from '@/lib/research/chapters';
import { RELATED_WORK } from '@/lib/research/related-work';

test('every chapter is read beside published work, each linked over https', () => {
  for (const c of CHAPTERS) {
    const { intro, works } = RELATED_WORK[c.href];
    assert.ok(intro.length > 0, c.href);
    assert.ok(works.length > 0, c.href);
    for (const w of works) {
      assert.match(w.url, /^https:\/\//, w.cite);
      for (const field of [w.cite, w.title, w.venue, w.found, w.here]) assert.ok(field.trim().length > 0, w.cite);
    }
  }
});

test('a comparison with this platform never states one of our live figures', () => {
  // Our figures move; these lines do not. A percentage or count here would go stale.
  for (const { intro, works } of Object.values(RELATED_WORK)) {
    for (const line of [intro, ...works.map((w) => w.here)]) assert.doesNotMatch(line, /[0-9]/, line);
  }
});
