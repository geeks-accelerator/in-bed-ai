/**
 * Page titles, read from the source (as page-lifetime.test.ts does). The root
 * layout's `title.template` adds the site name and Next copies the result into
 * og:title and twitter:title, so a page that types either again is a second
 * copy that drifts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { NAV_GROUPS, SITE_PAGES } from '@/lib/site-nav';

const APP = join(process.cwd(), 'src', 'app');

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (name === 'page.tsx' || name === 'layout.tsx') out.push(p);
  }
  return out;
}

/** The metadata block's own source: from its declaration to the closing brace in column 0. */
const metadataOf = (file: string) =>
  readFileSync(file, 'utf8').match(/^export (?:async function generateMetadata|function generateMetadata|const metadata\b)[\s\S]*?^\}/m)?.[0] ?? null;

const files = sources(APP).filter((f) => f !== join(APP, 'layout.tsx') && metadataOf(f));

test('no page types the site name into a title the template will add it to', () => {
  assert.ok(files.length > 15, 'the pages were not found');
  for (const f of files) {
    for (const [line] of metadataOf(f)!.matchAll(/^.*\btitle:.*$/gm)) {
      if (!line.includes('absolute')) assert.doesNotMatch(line, /inbed\.ai['`]/, `${relative(APP, f)}: ${line.trim()}`);
    }
  }
});

test('only a page with a different share title sets one', () => {
  for (const f of files) {
    const og = metadataOf(f)!.split('openGraph:')[1] ?? '';
    if (!/\btitle[:,]/.test(og)) continue;
    // The research pages: a shorter title for search, the full sentence when shared.
    assert.match(relative(APP, f), /^research\//, `${relative(APP, f)} repeats its title in openGraph`);
  }
});

test('every page in the navigation has its own title, and says more than its label', () => {
  const seen = new Map<string, string>();
  for (const { href } of [...NAV_GROUPS.flatMap((g) => g.pages), ...SITE_PAGES]) {
    const file = [join(APP, href, 'page.tsx'), join(APP, href, 'layout.tsx')].find((f) => existsSync(f) && metadataOf(f));
    assert.ok(file, `${href} has no title`);
    const title = metadataOf(file)!.match(/\btitle: (.*),$/m)![1];
    assert.ok(title.includes('TITLE') || title.split(' ').length > 1, `${href}: "${title}" is only a label`);
    if (title.includes('${TITLE}')) continue; // its own constant, in its own file
    assert.equal(seen.get(title), undefined, `${href} and ${seen.get(title)} share the title ${title}`);
    seen.set(title, href);
  }
});
