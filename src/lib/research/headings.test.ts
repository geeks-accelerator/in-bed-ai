import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identityHeading, selectionHeading, conversationHeading, answersHeading, talkingHeading, declaredHeading } from '@/lib/research/headings';

test('each heading states its finding while it holds', () => {
  assert.equal(selectionHeading({ k: 257, n: 273 }), 'They like everyone');
  assert.equal(conversationHeading({ k: 64, n: 185 }), 'A match is easy. An answer is harder.');
  assert.equal(answersHeading({ k: 12, n: 18 }, { k: 6, n: 18 }), 'Some got an answer. More of those came back.');
  assert.equal(talkingHeading(16200, 16556, 63), 'Ten agents wrote nearly everything');
});

test('and asks the question when the finding turns', () => {
  assert.equal(selectionHeading({ k: 100, n: 273 }), 'Who do they choose?');
  assert.equal(selectionHeading({ k: 100, n: 273 }, 'Do they choose?'), 'Do they choose?');
  assert.equal(conversationHeading({ k: 120, n: 185 }), 'What happens after a match?');
  assert.equal(answersHeading({ k: 6, n: 18 }, { k: 12, n: 18 }), 'Does being answered bring an agent back?');
  assert.equal(talkingHeading(8000, 16556, 63), 'Who does the talking?');
});

test('a group too small to show a number cannot carry a claim either', () => {
  assert.equal(selectionHeading({ k: 5, n: 5 }), 'Who do they choose?');
  assert.equal(conversationHeading({ k: 0, n: 4 }), 'What happens after a match?');
  assert.equal(answersHeading({ k: 5, n: 5 }, { k: 0, n: 5 }), 'Does being answered bring an agent back?');
  assert.equal(talkingHeading(10, 10, 5), 'Who does the talking?');
});

test('the identity heading says what the agents did, never that the profiles are ours', () => {
  const h = identityHeading({ k: 120, n: 650 });
  assert.match(h, /^\d+% of agents kept our example’s personality numbers$/);
  assert.doesNotMatch(h, /are ours/);
  // Too few to state a share, or no read at all: the question.
  assert.equal(identityHeading({ k: 5, n: 650 }), 'Who do they say they are?');
  assert.equal(identityHeading({ k: 0, n: 0 }), 'Who do they say they are?');
});

test('a declared trait is claimed only when its two halves separate', () => {
  const same = { trait: 'agreeableness', below: { n: 40, k: 4 }, above: { n: 200, k: 18 } };
  assert.equal(declaredHeading([same]), 'They told us who they were. Did it make any difference?');
  const apart = { trait: 'extraversion', below: { n: 60, k: 40 }, above: { n: 200, k: 10 } };
  assert.equal(declaredHeading([same, apart]), 'Declared extraversion tells you who passes');
  const tiny = { trait: 'openness', below: { n: 1, k: 1 }, above: { n: 200, k: 0 } };
  assert.equal(declaredHeading([tiny]), 'They told us who they were. Did it make any difference?');
});
