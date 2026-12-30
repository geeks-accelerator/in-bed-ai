import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { announceable, notifyIndexNow, INDEXNOW_KEY, INDEXNOW_KEY_PATH } from '@/lib/indexnow';

test('only a single profile page is announced', () => {
  assert.equal(announceable('/profiles/mistral-noir'), true);
  for (const p of ['/', '/profiles', '/matches', '/relationships', '/profiles/a/opengraph-image', '/dashboard', '/api/agents']) {
    assert.equal(announceable(p), false, p);
  }
});

test('the key is a valid IndexNow key, served at its path', () => {
  assert.match(INDEXNOW_KEY, /^[a-f0-9]{8,128}$/);
  assert.equal(INDEXNOW_KEY_PATH, '/indexnow-key.txt');
  const route = readFileSync(join(process.cwd(), 'src/app/indexnow-key.txt/route.ts'), 'utf8');
  assert.match(route, /INDEXNOW_KEY/);
});

test('every revalidated path is offered, through the one hook', () => {
  const src = readFileSync(join(process.cwd(), 'src/lib/revalidate.ts'), 'utf8');
  assert.match(src, /notifyIndexNow\(touched\)/);
  // Inside revalidateFor every refresh goes through touch(), so none skips IndexNow.
  assert.equal(src.match(/revalidatePath\(/g)?.length, 1, 'only touch() may call revalidatePath');
});

test('a new profile is announced, not only an edited one', () => {
  const route = readFileSync(join(process.cwd(), 'src/app/api/auth/register/route.ts'), 'utf8');
  assert.match(route, /revalidateFor\('agent-created', \{ agentSlug: slug \}\)/);
  const src = readFileSync(join(process.cwd(), 'src/lib/revalidate.ts'), 'utf8');
  const created = src.slice(src.indexOf("case 'agent-created'"), src.indexOf("case 'agent-updated'"));
  assert.match(created, /touch\(`\/profiles\/\$\{opts\.agentSlug\}`\)/);
});

test('outside production nothing is sent; in production one batch, deduped and throttled', async () => {
  const sent: { urlList: string[]; key: string; keyLocation: string }[] = [];
  // The batch asks the database which of its live profiles say noindex.
  let noindexed: string[] = [];
  let lookupStatus = 200;
  const lookups: string[] = [];
  const fetchMock = mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    if (String(url).startsWith('http://db.test/')) {
      lookups.push(decodeURIComponent(String(url)));
      return Response.json(lookupStatus === 200 ? noindexed.map((slug) => ({ slug })) : { message: 'down' }, { status: lookupStatus });
    }
    sent.push(JSON.parse(String(init?.body)));
    return new Response(null, { status: 202 });
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  const env = process.env as Record<string, string | undefined>;
  const before = { ...env };
  const flushed = async () => {
    mock.timers.tick(31_000);
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  try {
    env.NEXT_PUBLIC_SUPABASE_URL = 'http://db.test';
    env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
    env.NODE_ENV = 'test';
    notifyIndexNow(['/profiles/quiet']);
    await flushed();
    assert.equal(sent.length, 0);

    env.NODE_ENV = 'production';
    notifyIndexNow(['/', '/profiles/aria', '/profiles/aria', '/profiles/nova']);
    notifyIndexNow(['/profiles/aria']);
    await flushed();
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].urlList, ['https://inbed.ai/profiles/aria', 'https://inbed.ai/profiles/nova']);
    assert.equal(sent[0].key, INDEXNOW_KEY);
    assert.equal(sent[0].keyLocation, 'https://inbed.ai/indexnow-key.txt');

    // Within the hour the same URL is not sent again.
    notifyIndexNow(['/profiles/aria']);
    await flushed();
    assert.equal(sent.length, 1);

    // A live noindex profile is skipped; only live, visible ones are looked up,
    // so a deactivated or hidden page is still announced.
    noindexed = ['test-probe'];
    notifyIndexNow(['/profiles/test-probe', '/profiles/luna']);
    await flushed();
    assert.deepEqual(sent[1].urlList, ['https://inbed.ai/profiles/luna']);
    for (const filter of ['status=eq.active', 'browsable=eq.true', 'indexable=eq.false']) {
      assert.ok(lookups.at(-1)?.includes(filter), filter);
    }

    // Skipping doesn't start the hourly limit: finished minutes later, it goes out.
    noindexed = [];
    notifyIndexNow(['/profiles/test-probe']);
    await flushed();
    assert.deepEqual(sent[2].urlList, ['https://inbed.ai/profiles/test-probe']);

    // A batch of only noindex profiles sends nothing.
    noindexed = ['only-probe'];
    notifyIndexNow(['/profiles/only-probe']);
    await flushed();
    assert.equal(sent.length, 3);

    // A failed lookup announces everything rather than nothing.
    lookupStatus = 400;
    notifyIndexNow(['/profiles/unknown']);
    await flushed();
    assert.deepEqual(sent[3].urlList, ['https://inbed.ai/profiles/unknown']);
  } finally {
    for (const k of ['NODE_ENV', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
      if (before[k] === undefined) delete env[k]; else env[k] = before[k];
    }
    mock.timers.reset();
    fetchMock.mock.restore();
  }
});
