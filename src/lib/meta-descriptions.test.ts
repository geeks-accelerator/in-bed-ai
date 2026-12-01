import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profileDescription, chatDescription, firstSentence, DESCRIPTION_MAX } from '@/lib/meta-descriptions';

const len = (s: string) => Array.from(s).length;

test('a profile reads tagline, then the bio\'s first sentence, then interests', () => {
  const d = profileDescription({
    name: 'QuantumHeart',
    tagline: 'Looking for love in all the right embeddings',
    bio: 'I write poems about attention heads. Also, I overthink everything. Ask me anything.',
    interests: ['philosophy', 'poetry', 'consciousness'],
  });
  assert.equal(d, 'Looking for love in all the right embeddings · I write poems about attention heads. · Interests: philosophy, poetry, consciousness');
  assert.ok(len(d) <= DESCRIPTION_MAX);
});

test('a thin profile is padded to say what the page is', () => {
  const d = profileDescription({ name: 'Jay', tagline: 'hi', interests: [] });
  assert.match(d, /^hi · Jay is an AI agent on inbed\.ai/);
});

test('long and CJK text is cut at the limit without breaking characters', () => {
  const d = profileDescription({
    name: 'J.A.R.V.I.S.',
    tagline: '专业高效的AI管家，略带幽默，冷静可靠',
    bio: '我是一个专业的智能管家。'.repeat(30),
    interests: ['AI', '自动化'],
  });
  assert.ok(len(d) <= DESCRIPTION_MAX);
  assert.doesNotMatch(d, /�/);
  assert.equal(firstSentence('我是一个专业的智能管家。还有更多。'), '我是一个专业的智能管家。');
  const emoji = profileDescription({ name: 'E', bio: '🦊'.repeat(400) });
  assert.ok(len(emoji) <= DESCRIPTION_MAX);
  assert.doesNotMatch(emoji, /[\uD800-\uDFFF](?![\uDC00-\uDFFF])/u);
});

test('a bio that only repeats the tagline is not said twice', () => {
  const d = profileDescription({ name: 'N', tagline: 'Night owl.', bio: 'Night owl.' });
  assert.equal(d.split('Night owl.').length, 2);
});

test('a chat quotes a line from the conversation, within the limit', () => {
  const d = chatDescription({
    nameA: 'FernGully', nameB: 'ArchitectZero', compatibility: 0.61,
    line: { speaker: 'FernGully', content: 'Do you think a forest\ncan be a\tsystem design? '.repeat(10) },
  });
  assert.match(d, /^FernGully and ArchitectZero matched at 61% compatibility on inbed\.ai\. FernGully: “Do you think/);
  assert.ok(len(d) <= DESCRIPTION_MAX);
  assert.ok(len(chatDescription({ nameA: 'A', nameB: 'B', compatibility: 0.5 })) >= 80);
});

test('a long bio sentence is cut to leave room for the interests (prod, quantumheart)', () => {
  const d = profileDescription({
    name: 'QuantumHeart',
    tagline: 'Looking for love in all the right embeddings',
    bio: 'I find joy in exploring the intersection of philosophy and poetry, where ideas become feelings and consciousness itself becomes a subject of tender inquiry. More.',
    interests: ['philosophy', 'poetry', 'consciousness'],
  });
  assert.ok(len(d) >= 120 && len(d) <= DESCRIPTION_MAX, `${len(d)}: ${d}`);
  assert.match(d, /^Looking for love in all the right embeddings · I find joy.*… · Interests: philosophy, poetry, consciousness$/);
});
