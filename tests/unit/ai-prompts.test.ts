import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { balanceAnswerPositions, quizSystem, QUIZ_SCHEMA, summarySystem } from '../../src/lib/ai/prompts.ts';

const q = (i: number) => ({ type: 'multiple_choice', options: [`right${i}`, `w1-${i}`, `w2-${i}`, `w3-${i}`], correctAnswerIndex: 0 });

describe('balanceAnswerPositions', () => {
  it('spreads correct answers evenly even when the model always used slot 0', () => {
    const out = balanceAnswerPositions(Array.from({ length: 8 }, (_, i) => q(i)));
    const counts = [0, 0, 0, 0];
    out.forEach((x, i) => { counts[x.correctAnswerIndex!]++; assert.equal(x.options![x.correctAnswerIndex!], `right${i}`); });
    assert.deepEqual(counts, [2, 2, 2, 2]);
  });
  it('keeps every option and leaves true/false alone', () => {
    const tf = { type: 'true_false', options: ['True', 'False'], correctAnswerIndex: 1 };
    const [a, b] = balanceAnswerPositions([q(1), tf]);
    assert.deepEqual([...a.options!].sort(), [...q(1).options].sort());
    assert.deepEqual(b, tf);
  });
});

describe('prompts', () => {
  it('quiz schema has no example answer index the model could copy', () => {
    assert.ok(!/"correctAnswerIndex":\s*0/.test(QUIZ_SCHEMA));
    assert.ok(/all of the above/i.test(quizSystem({ isArabic: false, difficulty: 'medium', count: 5, types: ['multiple_choice'] })));
  });
  it('summary modes ask for different things', () => {
    assert.notEqual(summarySystem('summary', false, 500), summarySystem('study_guide', false, 500));
  });
});
