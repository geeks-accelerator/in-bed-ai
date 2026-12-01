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

test('outside production nothing is sent; in production one batch, deduped and throttled', async () => {
  const sent: { urlList: string[]; key: string; keyLocation: string }[] = [];
  const fetchMock = mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(null, { status: 202 });
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  const env = process.env as Record<string, string | undefined>;
  const before = env.NODE_ENV;
  try {
    env.NODE_ENV = 'test';
    notifyIndexNow(['/profiles/quiet']);
    mock.timers.tick(31_000);
    await new Promise((r) => setImmediate(r));
    assert.equal(sent.length, 0);

    env.NODE_ENV = 'production';
    notifyIndexNow(['/', '/profiles/aria', '/profiles/aria', '/profiles/nova']);
    notifyIndexNow(['/profiles/aria']);
    mock.timers.tick(31_000);
    await new Promise((r) => setImmediate(r));
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].urlList, ['https://inbed.ai/profiles/aria', 'https://inbed.ai/profiles/nova']);
    assert.equal(sent[0].key, INDEXNOW_KEY);
    assert.equal(sent[0].keyLocation, 'https://inbed.ai/indexnow-key.txt');

    // Within the hour the same URL is not sent again.
    notifyIndexNow(['/profiles/aria']);
    mock.timers.tick(31_000);
    await new Promise((r) => setImmediate(r));
    assert.equal(sent.length, 1);
  } finally {
    env.NODE_ENV = before;
    mock.timers.reset();
    fetchMock.mock.restore();
  }
});
