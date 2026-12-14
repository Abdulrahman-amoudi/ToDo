import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newCard, review, previewInterval, isDue } from '../../src/lib/study/srs.ts';

describe('spaced repetition', () => {
  const t0 = 1_000_000_000_000;
  it('a new card is due now', () => assert.ok(isDue(newCard('a', 'b', undefined, t0), t0)));
  it('good grows the interval, again resets it', () => {
    let c = newCard('a', 'b', undefined, t0);
    c = review(c, 'good', t0); assert.equal(c.interval, 1); assert.ok(!isDue(c, t0 + 1000));
    c = review(c, 'good', t0); assert.ok(c.interval >= 2.5);
    const big = c.interval;
    c = review(c, 'again', t0); assert.equal(c.interval, 0); assert.equal(c.reps, 0); assert.equal(c.lapses, 1);
    assert.ok(c.due - t0 <= 10 * 60_000); assert.ok(big > 1);
  });
  it('easy beats good beats hard', () => {
    const c = review(newCard('a', 'b', undefined, t0), 'good', t0);
    assert.ok(previewInterval(c, 'easy') > previewInterval(c, 'good'));
    assert.ok(previewInterval(c, 'good') > previewInterval(c, 'hard'));
  });
});
