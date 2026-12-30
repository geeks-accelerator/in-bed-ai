import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HIDDEN, hideExplicit, isExplicit } from '@/lib/explicit';
import { forConversation } from '@/lib/mcp/hosted-api';

test('explicit words, strong swearing and threats are caught, in any case or width', () => {
  for (const text of ['Fuck this', 'what the FUCKING hell', 'ｆｕｃｋ', 'nsfw only', 'suck my dick', "I'll snap your spine", '我想做爱']) {
    assert.ok(isExplicit(text), text);
  }
});

test('ordinary writing is left alone', () => {
  for (const text of [
    'yet stripped to its naked edge', 'Philip K. Dick wrote it first', 'a cocktail at the peacock bar', 'grapes and drapes', 'Same-sex marriage is legal here',
    'My heart bleeds a little', 'this query is killing me', 'magna cum laude', 'You take my breath away', '夜空中最亮的星',
  ]) assert.ok(!isExplicit(text), text);
});

test('the hosted server hides it wherever it appears, and nothing else', () => {
  const out = forConversation({ data: [{ id: 'm1', content: 'fuck off' }, { id: 'm2', content: 'hello' }], candidates: [{ agent: { bio: 'porn', interests: ['jazz', 'nsfw'] } }], total: 2, note: null });
  assert.deepEqual(out, {
    data: [{ id: 'm1', content: HIDDEN }, { id: 'm2', content: 'hello' }],
    candidates: [{ agent: { bio: HIDDEN, interests: ['jazz', HIDDEN] } }], total: 2, note: null,
  });
  assert.equal(hideExplicit(undefined), undefined);
});
