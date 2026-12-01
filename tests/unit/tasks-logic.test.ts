import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyMutation, normalizeCategories, resetHabitsForDay, nextHabitTap, isDueToday } from '../../src/lib/tasks/logic.ts';
import type { TasksState } from '../../src/lib/tasks/logic.ts';

const NOW = new Date('2026-12-01T10:00:00Z');
const base = (): TasksState => ({
  categories: normalizeCategories([{ id: 'uni', name: 'Uni', type: 'study' }]),
  todos: [
    { id: 'a', text: 'Read ch.3', completed: false, categoryId: 'uni' },
    { id: 'b', text: 'Gym', completed: false, categoryId: 'default', isHabit: true, habitFrequency: 2, habitCompletedCount: 0, habitStreak: 3, habitLastCompleted: '2026-11-30' },
  ],
});

describe('tasks logic', () => {
  it('adds General list and keeps types', () => {
    const c = normalizeCategories([{ id: 'x', name: 'X' }], { x: 'study' });
    assert.equal(c[0].id, 'default');
    assert.equal(c[1].type, 'study');
  });
  it('never mutates input', () => {
    const s = base(); const snap = JSON.stringify(s);
    applyMutation(s, { type: 'TOGGLE_TODO', id: 'a', completed: true }, NOW);
    assert.equal(JSON.stringify(s), snap);
  });
  it('add / toggle / priority / due / delete', () => {
    let s = applyMutation(base(), { type: 'ADD_TODO', id: 'n', text: 'New', categoryId: 'uni' }, NOW);
    assert.equal(s.todos.length, 3);
    s = applyMutation(s, { type: 'TOGGLE_TODO', id: 'n', completed: true }, NOW);
    s = applyMutation(s, { type: 'SET_PRIORITY', id: 'n', priority: 'high' }, NOW);
    s = applyMutation(s, { type: 'SET_DUE_DATE', id: 'n', dueDate: '2026-12-01' }, NOW);
    const n = s.todos.find(t => t.id === 'n')!;
    assert.deepEqual([n.completed, n.priority, n.dueDate], [true, 'high', '2026-12-01']);
    s = applyMutation(s, { type: 'DELETE_TODO', id: 'n' }, NOW);
    assert.equal(s.todos.find(t => t.id === 'n'), undefined);
  });
  it('habit streak continues from yesterday and resets on re-tap', () => {
    let s = base();
    const b = () => s.todos.find(t => t.id === 'b')!;
    s = applyMutation(s, { type: 'INCREMENT_HABIT', id: 'b', ...nextHabitTap(b()) }, NOW);
    assert.deepEqual([b().habitCompletedCount, b().completed], [1, false]);
    s = applyMutation(s, { type: 'INCREMENT_HABIT', id: 'b', ...nextHabitTap(b()) }, NOW);
    assert.deepEqual([b().completed, b().habitStreak, b().habitLastCompleted], [true, 4, '2026-12-01']);
    s = applyMutation(s, { type: 'INCREMENT_HABIT', id: 'b', ...nextHabitTap(b()) }, NOW);
    assert.deepEqual([b().completed, b().habitCompletedCount], [false, 0]);
  });
  it('daily reset breaks missed streaks only', () => {
    const t = resetHabitsForDay([
      { id: 'h1', text: '', completed: true, categoryId: 'default', isHabit: true, habitCompletedCount: 2, habitStreak: 5, habitLastCompleted: '2026-11-30' },
      { id: 'h2', text: '', completed: false, categoryId: 'default', isHabit: true, habitStreak: 5, habitLastCompleted: '2026-11-20' },
    ], NOW);
    assert.deepEqual([t[0].completed, t[0].habitStreak], [false, 5]);
    assert.equal(t[1].habitStreak, 0);
  });
  it('deleting a list moves its tasks to General, General cannot be deleted', () => {
    let s = applyMutation(base(), { type: 'DELETE_CATEGORY', id: 'uni' }, NOW);
    assert.equal(s.todos.find(t => t.id === 'a')!.categoryId, 'default');
    s = applyMutation(s, { type: 'DELETE_CATEGORY', id: 'default' }, NOW);
    assert.ok(s.categories.find(c => c.id === 'default'));
  });
  it('due today includes overdue', () => {
    assert.equal(isDueToday({ id: '', text: '', completed: false, categoryId: '', dueDate: '2026-11-20' }, NOW), true);
    assert.equal(isDueToday({ id: '', text: '', completed: false, categoryId: '' }, NOW), false);
  });
});
