// Local demo mode (NEXT_PUBLIC_DEMO=1): a fake signed-in user and an in-browser /api/data,
// so the UI can be developed and tested without touching the real Supabase data.
import { applyMutation, normalizeCategories, resetHabitsForDay, type Mutation, type TasksState } from './logic';

export const DEMO = process.env.NEXT_PUBLIC_DEMO === '1';
const KEY = 'demo_tasks_v1';

export const demoSession = {
  access_token: 'demo',
  user: { id: 'demo-user', email: 'demo@vibe.local', user_metadata: {} },
};

const seed = (): TasksState => ({
  categories: normalizeCategories([
    { id: 'uni', name: 'University', type: 'study' },
    { id: 'home', name: 'Home', type: 'todo' },
  ]),
  todos: [
    { id: '1', text: 'Finish networking assignment draft', completed: false, categoryId: 'uni', priority: 'high', dueDate: new Date().toISOString().split('T')[0] },
    { id: '2', text: 'Read chapter 4 — subnetting', completed: true, categoryId: 'uni' },
    { id: '3', text: 'Buy groceries', completed: false, categoryId: 'home' },
    { id: '4', text: 'Drink water', completed: false, categoryId: 'default', isHabit: true, habitFrequency: 8, habitCompletedCount: 3, habitStreak: 6 },
    { id: '5', text: 'Reply to client emails', completed: false, categoryId: 'default', priority: 'medium' },
  ],
});

const load = (): TasksState => {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch {}
  return seed();
};
const save = (s: TasksState) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };

export function installDemoBackend() {
  if (!DEMO || typeof window === 'undefined' || (window as any).__demoBackend) return;
  (window as any).__demoBackend = true;
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith('/api/data')) {
      if (url.startsWith('/api/')) return new Response(JSON.stringify({ demo: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return realFetch(input, init);
    }
    let s = load();
    if ((init?.method || 'GET').toUpperCase() === 'POST') {
      s = applyMutation(s, JSON.parse(String(init?.body || '{}')) as Mutation);
    } else {
      s = { ...s, todos: resetHabitsForDay(s.todos) };
    }
    save(s);
    await new Promise(r => setTimeout(r, 250)); // feel a real network round-trip
    return new Response(JSON.stringify(s), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}
