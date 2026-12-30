import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRateLimit, sweepRateLimits } from '@/lib/rate-limit';

test('the cleanup keeps an hourly limit for its hour', () => {
  // It once dropped everything older than a minute, so 5 sign-ups an hour was 5 every five minutes.
  for (let i = 0; i < 5; i++) assert.equal(checkRateLimit('ip:a', 'registration').allowed, true);
  sweepRateLimits(Date.now() + 5 * 60_000);
  assert.equal(checkRateLimit('ip:a', 'registration').allowed, false);
});

test('the cleanup forgets what is past its own window', () => {
  for (let i = 0; i < 5; i++) checkRateLimit('ip:b', 'registration');
  sweepRateLimits(Date.now() + 61 * 60_000);
  assert.equal(checkRateLimit('ip:b', 'registration').allowed, true);
});
