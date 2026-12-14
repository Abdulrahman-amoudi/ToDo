// Pure task/list logic shared by optimistic UI updates, the demo backend and tests.
// Mirrors the semantics of src/app/api/data/route.ts so the client can update
// instantly and then reconcile with what the server returns.
import type { Category, ListType, Todo } from '@/types/todo';

export interface TasksState {
  todos: Todo[];
  categories: Category[];
}

export type Mutation =
  | { type: 'ADD_TODO'; id?: string; text: string; categoryId?: string; isHabit?: boolean; habitFrequency?: number; habitDays?: string[]; attachments?: Todo['attachments']; priority?: Todo['priority']; dueDate?: string }
  | { type: 'TOGGLE_TODO'; id: string; completed: boolean }
  | { type: 'INCREMENT_HABIT'; id: string; newCount: number; isCompleted: boolean }
  | { type: 'DELETE_TODO'; id: string }
  | { type: 'CLEAR_COMPLETED' }
  | { type: 'ADD_CATEGORY'; id?: string; name: string; categoryType?: ListType; listType?: ListType }
  | { type: 'DELETE_CATEGORY'; id: string }
  | { type: 'UPDATE_CATEGORY'; id: string; name?: string; categoryType?: ListType; listType?: ListType }
  | { type: 'SET_PRIORITY'; id: string; priority: Todo['priority'] }
  | { type: 'SET_DUE_DATE'; id: string; dueDate: string | undefined }
  | { type: 'UPDATE_TODO'; id: string; text?: string; notes?: string; subtasks?: Todo['subtasks']; categoryId?: string };

export const DEFAULT_CATEGORY: Category = { id: 'default', name: 'General', type: 'todo' };

export const isoDay = (d: Date) => d.toISOString().split('T')[0];

const listType = (raw: unknown): ListType => (raw === 'study' ? 'study' : 'todo');

/** Ensures the General list exists and every list has a type (DB first, then the local fallback map). */
export function normalizeCategories(cats: Category[] | undefined, storedTypes: Record<string, ListType> = {}): Category[] {
  let out = cats && cats.length ? [...cats] : [];
  if (!out.find(c => c.id === 'default')) out = [DEFAULT_CATEGORY, ...out];
  return out.map(c => ({ ...c, type: c.type === 'study' ? 'study' : (storedTypes[c.id] || 'todo') }));
}

/** Applies one mutation to state without touching the input (same rules as the API route). */
export function applyMutation(state: TasksState, m: Mutation, now = new Date()): TasksState {
  const today = isoDay(now);
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const yesterday = isoDay(y);
  const mapTodo = (id: string, f: (t: Todo) => Todo) => state.todos.map(t => (t.id === id ? f(t) : t));

  switch (m.type) {
    case 'ADD_TODO': {
      const todo: Todo = {
        id: m.id || Date.now().toString(),
        text: m.text,
        completed: false,
        categoryId: m.categoryId || 'default',
        isHabit: m.isHabit || false,
        habitFrequency: m.habitFrequency || 1,
        habitDays: m.habitDays || [],
        habitCompletedCount: 0,
        habitStreak: 0,
        attachments: m.attachments || [],
        ...(m.priority ? { priority: m.priority } : {}),
        ...(m.dueDate ? { dueDate: m.dueDate } : {}),
        created_at: now.toISOString(),
      };
      return { ...state, todos: [...state.todos, todo] };
    }
    case 'TOGGLE_TODO':
      return { ...state, todos: mapTodo(m.id, t => ({ ...t, completed: m.completed })) };
    case 'INCREMENT_HABIT':
      return {
        ...state,
        todos: mapTodo(m.id, t => {
          if (!t.isHabit) return t;
          if (m.newCount === 0 && !m.isCompleted) return { ...t, habitCompletedCount: 0, completed: false };
          let streak = t.habitStreak || 0;
          let last = t.habitLastCompleted;
          if (m.isCompleted) {
            if (last === yesterday) streak += 1;
            else if (last !== today) streak = 1;
            last = today;
          }
          return { ...t, habitCompletedCount: m.newCount, completed: m.isCompleted, habitStreak: streak, habitLastCompleted: last };
        }),
      };
    case 'DELETE_TODO':
      return { ...state, todos: state.todos.filter(t => t.id !== m.id) };
    case 'CLEAR_COMPLETED':
      return { ...state, todos: state.todos.filter(t => !t.completed || t.isHabit) };
    case 'ADD_CATEGORY':
      return { ...state, categories: [...state.categories, { id: m.id || Date.now().toString(), name: m.name, type: listType(m.categoryType || m.listType) }] };
    case 'DELETE_CATEGORY':
      if (m.id === 'default') return state;
      return {
        categories: state.categories.filter(c => c.id !== m.id),
        todos: state.todos.map(t => (t.categoryId === m.id ? { ...t, categoryId: 'default' } : t)),
      };
    case 'UPDATE_CATEGORY': {
      const raw = m.categoryType || m.listType;
      return {
        ...state,
        categories: state.categories.map(c =>
          c.id === m.id ? { ...c, ...(m.name !== undefined ? { name: m.name } : {}), ...(raw !== undefined ? { type: listType(raw) } : {}) } : c,
        ),
      };
    }
    case 'SET_PRIORITY':
      return { ...state, todos: mapTodo(m.id, t => ({ ...t, priority: m.priority })) };
    case 'SET_DUE_DATE':
      return { ...state, todos: mapTodo(m.id, t => ({ ...t, dueDate: m.dueDate })) };
    case 'UPDATE_TODO':
      return {
        ...state,
        todos: mapTodo(m.id, t => ({
          ...t,
          ...(m.text !== undefined ? { text: m.text } : {}),
          ...(m.notes !== undefined ? { notes: m.notes } : {}),
          ...(m.subtasks !== undefined ? { subtasks: m.subtasks } : {}),
          ...(m.categoryId !== undefined ? { categoryId: m.categoryId } : {}),
        })),
      };
  }
}

/** Daily habit reset the server runs on load: un-complete habits not done today, break missed streaks. */
export function resetHabitsForDay(todos: Todo[], now = new Date()): Todo[] {
  const today = isoDay(now);
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const yesterday = isoDay(y);
  return todos.map(t => {
    if (!t.isHabit || t.habitLastCompleted === today) return t;
    const next = { ...t };
    if (next.habitCompletedCount !== 0 || next.completed) { next.habitCompletedCount = 0; next.completed = false; }
    if (next.habitLastCompleted !== yesterday && (next.habitStreak || 0) > 0) next.habitStreak = 0;
    return next;
  });
}

/** Habit tap → the counts the server expects (tapping a finished habit resets it). */
export function nextHabitTap(t: Todo): { newCount: number; isCompleted: boolean } {
  const count = t.habitCompletedCount || 0;
  const freq = t.habitFrequency || 1;
  if (t.completed) return { newCount: 0, isCompleted: false };
  return { newCount: count + 1, isCompleted: count + 1 >= freq };
}

/** Tasks due today or overdue. */
export function isDueToday(t: Todo, now = new Date()): boolean {
  if (!t.dueDate) return false;
  const due = new Date(t.dueDate);
  return due.toDateString() === now.toDateString() || due < now;
}
