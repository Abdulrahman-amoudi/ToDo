// Local demo mode (NEXT_PUBLIC_DEMO=1): a fake signed-in user and an in-browser /api/data,
// so the UI can be developed and tested without touching the real Supabase data.
import { applyMutation, normalizeCategories, resetHabitsForDay, type Mutation, type TasksState } from './logic';

export const DEMO = true; // TEST BRANCH ONLY: always demo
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

const day = 86400000;
export const DEMO_NOTES = [
  { id: 'n1', title: 'Subnetting cheat sheet', relativePath: 'Uni/Networking/Subnetting.md', folder: 'Uni/Networking', tags: ['networking'], wordCount: 840, lastModifiedMs: Date.now() - day },
  { id: 'n2', title: 'OSI model', relativePath: 'Uni/Networking/OSI model.md', folder: 'Uni/Networking', tags: ['networking'], wordCount: 1210, lastModifiedMs: Date.now() - 3 * day },
  { id: 'n3', title: 'Unit 11 — Cyber security assignment brief', relativePath: 'Uni/Cyber/Unit 11 brief.pdf', folder: 'Uni/Cyber', tags: ['pdf'], wordCount: 3400, lastModifiedMs: Date.now() - 2 * day },
  { id: 'n6', title: 'الوحدة ١١ — الأمن السيبراني', relativePath: 'Uni/Cyber/الوحدة 11.pdf', folder: 'Uni/Cyber', tags: ['pdf'], wordCount: 120, lastModifiedMs: Date.now() - 2.5 * day },
  { id: 'n5', title: 'History (long)', relativePath: 'Uni/History.md', folder: 'Uni', tags: [], wordCount: 15094, lastModifiedMs: Date.now() - 4 * day },
  { id: 'n4', title: 'Reading list', relativePath: 'Personal/Reading list.md', folder: 'Personal', tags: [], wordCount: 160, lastModifiedMs: Date.now() - 9 * day },
];
// Demo-only library edits (delete / move), kept across reloads.
const LIB_KEY = 'vt_demo_library_v1';
type DemoNote = (typeof DEMO_NOTES)[number];
type LibEdits = { removed: string[]; folders: Record<string, string>; added: DemoNote[]; patches?: Record<string, Partial<DemoNote>> };
const readLib = (): LibEdits => { try { return { removed: [], folders: {}, added: [], ...JSON.parse(localStorage.getItem(LIB_KEY) || '{}') }; } catch { return { removed: [], folders: {}, added: [] }; } };
const demoBlobs = new Map<string, string>();
export const demoLibrary = {
  notes() { const e = readLib(); return [...DEMO_NOTES, ...e.added].filter(n => !e.removed.includes(n.id)).map(n => ({ ...n, ...(e.patches?.[n.id] || {}), ...(e.folders[n.id] ? { folder: e.folders[n.id] } : {}) })); },
  patch(id: string, p: Partial<DemoNote>) { const e = readLib(); e.patches = { ...(e.patches || {}), [id]: { ...(e.patches?.[id] || {}), ...p } }; localStorage.setItem(LIB_KEY, JSON.stringify(e)); },
  add(d: { title: string; folder: string; path: string; file: File }) {
    const e = readLib(); const id = 'u' + Date.now() + Math.random().toString(36).slice(2, 6);
    demoBlobs.set(d.path, URL.createObjectURL(d.file));
    e.added.push({ id, title: d.title, relativePath: d.path, folder: d.folder, tags: ['pdf'], wordCount: 0, lastModifiedMs: Date.now() });
    localStorage.setItem(LIB_KEY, JSON.stringify(e));
  },
  blobFor(path: string) { return demoBlobs.get(path); },
  remove(id: string) { const e = readLib(); e.removed.push(id); localStorage.setItem(LIB_KEY, JSON.stringify(e)); },
  move(id: string, folder: string) { const e = readLib(); e.folders[id] = folder; localStorage.setItem(LIB_KEY, JSON.stringify(e)); },
};
const LONG = Array.from({ length: 300 }, (_, i) => `## Section ${i + 1}\n\nThe **treaty** of year ${1800 + i} changed trade routes across the region. See [[OSI model]] and #history notes.\n\n- point one about ${i}\n- point two with \`code\`\n1. first\n2. second\n\n> [!TIP] Remember the dates.\n\nالمعاهدة غيّرت طرق التجارة في المنطقة كلها، وكان لها أثر كبير على الاقتصاد.`).join('\n\n');
const DEMO_BODIES: Record<string, string> = {
  n5: '# History\n\n' + LONG,
  n1: '# Subnetting cheat sheet\n\nA /24 network has 256 addresses, 254 usable.\n\n## Steps\n1. Find the prefix length\n2. Work out the block size\n3. List the ranges\n\nSee [[OSI model]].',
  n2: '# OSI model\n\nSeven layers: physical, data link, network, transport, session, presentation, application.',
};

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
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    // TEST BRANCH ONLY: slow fake database so a save is still running while the next highlight is drawn
    if (url.includes('/rest/v1/vault_notes')) { await new Promise(r => setTimeout(r, 3000)); return json([]); }
    if (url.startsWith('/api/obsidian/notes')) {
      if ((init?.method || 'GET').toUpperCase() === 'POST') {
        try { const b = JSON.parse(String(init?.body || '{}')); const n = b.notes?.[0]; if (n) { const m = /pdf_notes:\s*'?(.*?)'?\s*$/m.exec(n.content || ''); localStorage.setItem('demo_pdf_' + n.path, n.content); } } catch {}
      }
      return json({ notes: demoLibrary.notes() });
    }
    if (url.startsWith('/api/obsidian/read')) {
      const { notePath } = JSON.parse(String(init?.body || '{}'));
      const n = demoLibrary.notes().find(d => d.relativePath === notePath) || DEMO_NOTES[0];
      const body = DEMO_BODIES[n.id] || `# ${n.title}\n\nDemo note.`;
      const blob = demoLibrary.blobFor(n.relativePath);
      const frontmatter = n.id === 'n3' ? { pdf_url: '/demo/unit-11-brief.pdf' } : n.id === 'n6' ? { pdf_url: '/demo/arabic-test.pdf' } : blob ? { pdf_url: blob } : {};
      const saved = localStorage.getItem('demo_pdf_' + n.relativePath);
      if (saved) { const { parseObsidianMarkdown } = await import('@/lib/obsidian/parser'); const pn = parseObsidianMarkdown(saved, n.relativePath).frontmatter?.pdf_notes; if (pn) (frontmatter as any).pdf_notes = pn; }
      return json({ note: { ...n, absolutePath: n.relativePath, frontmatter, headings: [], wikilinks: [], rawContent: body, bodyContent: body } });
    }
    if (url.startsWith('/api/obsidian/graph')) {
      const nodes = DEMO_NOTES.map(n => ({ id: n.title.toLowerCase(), name: n.title, folder: n.folder }));
      const links = DEMO_NOTES.flatMap(n => [...(DEMO_BODIES[n.id] || '').matchAll(/\[\[([^\]|#]+)/g)].map(m => ({ source: n.title.toLowerCase(), target: m[1].trim().toLowerCase() })));
      return json({ nodes, links });
    }
    if (url.startsWith('/api/obsidian/search')) {
      const q = decodeURIComponent(url.split('q=')[1] || '').toLowerCase();
      return json({ results: DEMO_NOTES.filter(n => n.title.toLowerCase().includes(q)).map(note => ({ note })) });
    }
    if (url.startsWith('/api/study/tools')) {
      const body = JSON.parse(String(init?.body || '{}'));
      await new Promise(r => setTimeout(r, 500));
      if (body.action === 'tts') return new Response(JSON.stringify({ success: false, message: 'No voice in the demo' }), { status: 502, headers: { 'Content-Type': 'application/json' } });
      if (body.action === 'overview') return json({ success: true, overview: { summary: 'These notes cover network security: the threats a company faces, how firewalls and proxies differ, and how to plan an IP network.', questions: ['What is the difference between a firewall and a proxy?', 'Which threats come from inside a company?', 'How many hosts fit in a /24 network?'] } });
      if (body.action === 'chat') return json({ success: true, answer: (body.sources?.length > 1 ? 'A **firewall** filters traffic using rules [[1:1]], while a **proxy** makes requests on your behalf [[2:1]].\n\n- Firewall: allow or block\n- Proxy: hides your address [[2:1]]' : 'A **firewall** filters traffic using rules and decides what may pass [[1]].\n\n| | Firewall | Proxy |\n|---|---|---|\n| Job | Filters | Speaks for you |') });
      if (body.action === 'flashcards') return json({ success: true, deck: { title: body.title, cards: [
        { front: 'What is a firewall?', back: 'A device or program that filters network traffic using rules, allowing or blocking connections.', page: 1 },
        { front: 'Name two internal threats.', back: 'Current or former employees misusing access, and human error such as sending data to the wrong person.', page: 1 },
        { front: 'What does a /24 network give you?', back: '256 addresses, 254 of them usable for hosts.', page: 1 },
      ] } });
      if (body.action === 'video') return json({ success: true, video: { title: 'Protecting a company network', isArabic: false, slides: [
        { kind: 'title', heading: 'Why companies get hacked', points: ['And the three walls that stop it'], narration: 'Every company holds data someone wants. Let us see where the danger comes from, and how to stop it.' },
        { kind: 'points', heading: 'Threats from the inside', points: ['Staff with too much access', 'Former staff with open accounts', 'Honest mistakes'], narration: 'Many attacks start inside: people with more access than they need, old accounts nobody closed, and simple mistakes.' },
        { kind: 'number', big: '254', label: 'usable hosts in a /24 network', narration: 'A slash twenty-four network has two hundred fifty six addresses, but only two hundred fifty four can be used by devices.' },
        { kind: 'compare', heading: 'Firewall vs proxy', left: { title: 'Firewall', points: ['Filters by rules', 'Allows or blocks'] }, right: { title: 'Proxy', points: ['Speaks for you', 'Hides your address'] }, narration: 'A firewall decides what may pass. A proxy goes out to the internet on your behalf.' },
        { kind: 'quote', big: 'Security is a process, not a product.', heading: 'Remember', narration: 'And remember: security is not something you buy once. It is a process you keep doing.' },
      ] } });
    }
    if (url.startsWith('/api/study/quiz')) {
      const body = JSON.parse(String(init?.body || '{}'));
      await new Promise(r => setTimeout(r, 600));
      if (body.action === 'evaluate') return json({ success: true, evaluation: { isCorrect: /256|254/.test(body.userAnswer || ''), feedback: 'A /24 leaves 8 host bits: 256 addresses, minus network and broadcast.' } });
      if (body.action === 'hint') return json({ success: true, hint: 'Count the host bits left after the prefix.' });
      return json({ success: true, quiz: { title: body.noteTitle, questions: [
        { id: 'q1', type: 'multiple_choice', question: 'How many usable host addresses does a /24 network have?', options: ['256', '254', '255', '128'], correctAnswerIndex: 1, explanation: 'Two addresses are reserved: network and broadcast.', sourceCitation: 'Subnetting cheat sheet', difficulty: 'easy' },
        { id: 'q2', type: 'true_false', question: 'The transport layer is layer 4 of the OSI model.', options: ['True', 'False'], correctAnswerIndex: 0, explanation: 'Physical, data link, network, transport: the fourth layer.', sourceCitation: 'OSI model', difficulty: 'easy' },
        { id: 'q3', type: 'short_answer', question: 'How many addresses are in a /24 block in total?', correctAnswerText: '256', explanation: '2^8 = 256.', sourceCitation: 'Subnetting cheat sheet', difficulty: 'medium' },
      ] } });
    }
    if (!url.startsWith('/api/data')) {
      if (url.startsWith('/api/study/sketch')) return realFetch(input, init);
      if (url.startsWith('/api/')) return json({ demo: true });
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
