import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { monthOf, isMonth, snapshotUrl } from '@/lib/research/snapshots';

test('a read belongs to its UTC month, and only a real month reaches the table', () => {
  assert.equal(monthOf(new Date('2026-12-31T23:59:59Z')), '2026-12');
  assert.equal(monthOf(new Date('2027-01-01T00:00:00Z')), '2027-01');
  for (const ok of ['2026-12', '2027-01']) assert.equal(isMonth(ok), true, ok);
  for (const bad of ['2026-13', '2026-00', '2026-1', '2026-12.json', "2026-12' or 1=1", '']) assert.equal(isMonth(bad), false, bad);
  assert.equal(snapshotUrl('2026-12'), 'https://inbed.ai/research/snapshots/2026-12.json');
});

test('both public feeds keep their month after a full read, never before', () => {
  for (const [file, feed] of [['src/app/research.json/route.ts', 'research'], ['src/app/research/identity.json/route.ts', 'identity']]) {
    const s = readFileSync(join(process.cwd(), file), 'utf8');
    const keep = s.indexOf(`keepMonthlySnapshot('${feed}', payload)`);
    assert.ok(keep > 0, `${file} does not keep its month`);
    // After the failed-read return (503), so a partial read is never kept.
    assert.ok(keep > s.indexOf('status: 503'), `${file} keeps a snapshot before checking the read`);
  }
});
