import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { rate, conversationShare, MIN_TO_SHOW, MIN_TO_RANK, aboutDuration, timesAs, usableResearchStats } from '@/lib/research/stats';

/**
 * The published figures have to survive their own rounding.
 */

test('rounding never turns an observed return into "nobody came back"', () => {
  // The bug this guards: 1 of 50 is 2%, which rounded to the nearest 5 printed
  // "0%" on the live page for two cohorts. It said nobody returned when
  // somebody did.
  const r = rate(1, 50);
  assert.notEqual(r.label, '0%');
  assert.equal(r.label, 'under 5%');
  assert.ok(r.pct! > 0);
});

test('"none of them" is reserved for an actual zero', () => {
  assert.equal(rate(0, 50).label, 'none of them');
  assert.equal(rate(0, 493).label, 'none of them');
  assert.equal(rate(0, 23).label, 'none of them');
});

test('no rate ever prints a negative interval bound', () => {
  for (const [k, n] of [[0, 493], [0, 50], [1, 500], [0, 10]] as const) {
    const r = rate(k, n);
    if (r.lo !== null) assert.ok(r.lo >= 0, `lo=${r.lo} for ${k}/${n}`);
  }
});

test('a group under the threshold gets no number at all', () => {
  const r = rate(3, MIN_TO_SHOW - 1);
  assert.equal(r.pct, null);
  assert.equal(r.label, 'too few to say');
});

test('a small group gets a ratio rather than false precision', () => {
  const r = rate(1, MIN_TO_RANK - 10);
  assert.ok(r.small);
  assert.match(r.label, /^about 1 in \d+$/);
});

test('every rate carries its n and a bounded interval', () => {
  const r = rate(35, 103);
  assert.equal(r.n, 103);
  assert.ok(r.lo! >= 0 && r.hi! <= 100 && r.lo! < r.hi!);
});

test('research pages use real characters, never \\u escapes', () => {
  // JSX processes escapes inside {expressions} but NOT in attribute strings or
  // text content, so "\u2014" shipped to production as the literal six
  // characters on a live chart label. One rule with no exceptions is easier to
  // follow than remembering which context decodes.
  const dirs = ['src/app/research', 'src/components/features/research'];
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.tsx?$/.test(e.name)) files.push(f);
    }
  };
  for (const d of dirs) walk(path.join(process.cwd(), d));
  assert.ok(files.length > 0, 'found no research page files to check');
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf-8');
    const hit = /\\u[0-9a-fA-F]{4}/.exec(src);
    assert.equal(hit, null,
      `${path.relative(process.cwd(), f)} contains ${hit?.[0]} — write the character itself`);
  }
});

test('a small-group ratio never understates a common outcome', () => {
  assert.equal(rate(12, 18).label, 'about 2 in 3');
  assert.equal(rate(6, 18).label, 'about 1 in 3');
  assert.equal(rate(9, 26).label, 'about 1 in 3');
  assert.equal(rate(34, 34).label, 'all of them');
  assert.equal(rate(1, 13).label, 'about 1 in 13');
  assert.equal(rate(13, 26).label, 'about 1 in 2');
  assert.equal(rate(0, 20).label, 'none of them');
});

test('the conversation share is matches where both spoke, of every match between outside agents', () => {
  // One function for the hub, the conversation chapter and the home page.
  const shape = [
    { bucket: 'silent' as const, n: 37, median_messages: 0 },
    { bucket: 'one_agent' as const, n: 83, median_messages: 1 },
    { bucket: 'both_spoke' as const, n: 65, median_messages: 7 },
  ];
  assert.deepEqual(conversationShare({ shape }), { k: 65, n: 185 });
  assert.deepEqual(conversationShare({ shape: [] }), { k: 0, n: 0 });
});

test('a near-universal small group counts its exceptions, never falls back to a coin flip', () => {
  assert.equal(rate(37, 38).label, 'all but 1');
  assert.equal(rate(19, 20).label, 'all but 1');
  assert.equal(rate(44, 48).label, 'all but 4');
  // Every k/n from 10 to 49: the label's implied share is within 15 points of the truth.
  for (let n = 10; n < 50; n++) for (let k = 1; k < n; k++) {
    const label = rate(k, n).label;
    const m = /^about (\d+) in (\d+)$/.exec(label);
    if (m) assert.ok(Math.abs(Number(m[1]) / Number(m[2]) - k / n) <= 0.15, `${k}/${n} read as ${label}`);
  }
});

test('durations and ratios are rounded like every other figure', () => {
  assert.equal(aboutDuration(8.4), 'about 8 hours');
  assert.equal(aboutDuration(0.9), 'about 55 minutes');
  assert.equal(aboutDuration(1.2), 'about an hour');
  assert.equal(aboutDuration(0.3), 'about 20 minutes');
  assert.equal(aboutDuration(0.02), 'a few minutes');
  assert.equal(aboutDuration(60), 'about 3 days');
  assert.equal(timesAs(21.3, 3), 'about 7 times as likely');
  assert.equal(timesAs(6, 3), 'about 2 times as likely');
  assert.equal(timesAs(4.4, 2), 'about 2 times as likely');
  assert.equal(timesAs(5.2, 2), 'about 2.5 times as likely');
  assert.equal(timesAs(10, 9), 'about as likely');
  assert.equal(timesAs(1, 2), 'about half as likely');
  assert.equal(timesAs(1, 0), null);
});

test('research stats without probe counts are a failed read, never "nothing excluded"', () => {
  // Before migration 044 research_stats() sent no totals.probes; the method note
  // would have rendered "undefined agents" or, worse, read as zero.
  const base = { generated_at: 'x', shape: [], cohorts: [], dimensions: [], effort: [] };
  const probes = { catalog_walk: 94, automated_client: 3, test_name: 76 };
  assert.equal(usableResearchStats({ ...base, totals: { probes } }), true);
  assert.equal(usableResearchStats({ ...base, totals: {} }), false);
  assert.equal(usableResearchStats({ ...base, totals: { probes: { catalog_walk: 94, test_name: 76 } } }), false);
  assert.equal(usableResearchStats({ ...base, totals: { probes: { ...probes, automated_client: null } } }), false);
  assert.equal(usableResearchStats({ totals: { probes } }), false);
});

test('rounding never claims more than was seen, at either end (2026-12-03, both live)', () => {
  // 1 in 40 is 2.5%: to the nearest 5 that is "5%", double the truth.
  assert.equal(rate(2, 80).label, 'under 5%');
  // 50 of 51 is 98%: to the nearest 5 that is "100%", which says no exception.
  assert.equal(rate(50, 51).label, 'over 95%');
  assert.equal(rate(51, 51).label, '100%');
  assert.equal(rate(0, 51).label, 'none of them');
  // From 200 the step is 1.
  assert.equal(rate(1, 300).label, 'under 1%');
  assert.equal(rate(299, 300).label, 'over 99%');
  assert.equal(rate(300, 300).label, '100%');
  // In between, nothing changes.
  assert.equal(rate(35, 103).label, '35%');
  assert.equal(rate(55, 300).label, '18%');
});
