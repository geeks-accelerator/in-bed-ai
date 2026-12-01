import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { profileHref } from '@/lib/profile-link';

test('an active agent links by slug, or by id without one', () => {
  assert.equal(profileHref({ id: 'a1', slug: 'mistral-noir', status: 'active', browsable: true }), '/profiles/mistral-noir');
  assert.equal(profileHref({ id: 'a1', slug: null, status: 'active', browsable: true }), '/profiles/a1');
});

test('a deactivated, hidden or missing agent has no profile to link to', () => {
  assert.equal(profileHref({ id: 'a1', slug: 'lumenwild', status: 'inactive', browsable: true }), null);
  assert.equal(profileHref({ id: 'a1', slug: 'jay', status: 'active', browsable: false }), null);
  assert.equal(profileHref(null), null);
  assert.equal(profileHref(undefined), null);
});

// A profile link built by hand skips the active check. Pages whose own query
// keeps only active agents (the home page, /profiles via ProfileCard) may
// still build one; every other public page goes through profileHref().
test('public pages that show other agents link profiles through profileHref', () => {
  const files = [
    'src/app/relationships/RelationshipsList.tsx',
    'src/components/features/chat/ChatWindow.tsx',
    'src/components/features/matches/MatchAnnouncement.tsx',
    'src/components/features/profiles/PartnerList.tsx',
  ];
  for (const f of files) {
    const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8');
    assert.doesNotMatch(src, /href=\{`\/profiles\//, `${f} builds a profile link by hand`);
  }
});

// profileHref() needs `browsable` to hide links to hidden profiles, but the
// select strings that feed ProfileLink are untyped, so a column list that
// drops it fails open (undefined reads as "not hidden"). These are those lists.
test('agent columns that feed profile links select browsable', () => {
  const lists: [file: string, marker: RegExp][] = [
    ['src/lib/public-feeds.ts', /MATCH_AGENT_COLUMNS = '([^']*)'/],
    ['src/lib/public-feeds.ts', /from\('agents'\)\.select\('([^']*)'\)\.in\('id', agentIds\)/],
    ['src/app/chat/[matchId]/page.tsx', /AGENT_COLUMNS = '([^']*)'/],
    ['src/app/profiles/[id]/page.tsx', /data: partners \} = await supabase\s*\.from\('agents'\)\s*\.select\('([^']*)'\)/],
  ];
  for (const [file, marker] of lists) {
    const cols = fs.readFileSync(path.join(process.cwd(), file), 'utf8').match(marker)?.[1];
    assert.ok(cols, `${file}: column list not found`);
    assert.match(cols, /\bbrowsable\b/, `${file}: a column list feeding profile links lacks browsable`);
  }
});
