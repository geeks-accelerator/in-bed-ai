import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SITE_URL } from '@/lib/agent-discovery';
import { RESEARCH_PATHS } from './chapters';
import { DATA_LICENSE, STUDY_NAME } from './stats';
import { researchJsonLd } from './json-ld';

type Node = Record<string, unknown> & { '@type': string };
const nodes = (path: (typeof RESEARCH_PATHS)[number]) =>
  researchJsonLd(path, { headline: 'H', description: 'D' })['@graph'] as unknown as Node[];
const app = (...p: string[]) => join(process.cwd(), 'src', 'app', ...p);

test('every research page is an article with a share card, a date and a place in the site', () => {
  for (const path of RESEARCH_PATHS) {
    const article = nodes(path).find((n) => n['@type'] === 'Article')!;
    assert.equal(article.url, `${SITE_URL}${path}`);
    assert.ok(existsSync(app(path, 'opengraph-image.tsx')));
    assert.ok(!Number.isNaN(Date.parse(article.datePublished as string)));
    assert.equal(article.dateModified, undefined);
    assert.equal(nodes(path).filter((n) => n['@type'] === 'BreadcrumbList').length, 1);
  }
});

test('the dataset is described once, on the hub, with files that exist', () => {
  const described = RESEARCH_PATHS.filter((p) => nodes(p).some((n) => n['@type'] === 'Dataset'));
  assert.deepEqual(described, ['/research']);
  const d = nodes('/research').find((n) => n['@type'] === 'Dataset')!;
  const description = d.description as string;
  assert.ok((d.name as string).startsWith(STUDY_NAME));
  assert.ok(description.length >= 50 && description.length <= 5000, 'Google takes 50 to 5,000 characters');
  assert.doesNotMatch(description, /\d/, 'a figure here would go stale out of sight');
  const files = (d.distribution as { contentUrl: string }[]).map((f) => f.contentUrl);
  assert.equal(files.length, 3);
  assert.equal(d.license, DATA_LICENSE.url);
  for (const f of files) assert.ok(existsSync(app(f.slice(SITE_URL.length), 'route.ts')), `${f} is not a route`);
});

test('each page passes its own title, and only once its figures were read', () => {
  for (const path of RESEARCH_PATHS) {
    const src = readFileSync(app(path, 'page.tsx'), 'utf8');
    const at = src.indexOf(`researchJsonLd('${path}', { headline: TITLE, description: DESCRIPTION })`);
    assert.ok(at > 0, `${path} does not describe itself`);
    assert.ok(at > src.indexOf('<Unavailable />'), `${path} describes an article it could not show`);
  }
});

test('every file of figures carries the licence it may be reused under', () => {
  for (const route of ['research.json', 'research/identity.json', 'research/snapshots.json', 'research/snapshots/[month]']) {
    assert.match(readFileSync(app(route, 'route.ts'), 'utf8'), /^\s+license: DATA_LICENSE,$/m, `${route} states no licence`);
  }
});
