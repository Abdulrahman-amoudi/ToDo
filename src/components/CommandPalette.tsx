'use client';
// Ctrl/Cmd+K quick switcher: jump to any page, list or document, or add a task, from the keyboard.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';

export interface Command { id: string; label: string; group: string; hint?: string; keywords?: string; run: () => void }

const score = (text: string, q: string) => {
  const t = text.toLowerCase();
  if (!q) return 1;
  if (t.startsWith(q)) return 3;
  if (t.includes(q)) return 2;
  let i = 0; for (const ch of t) if (ch === q[i]) i++;
  return i === q.length ? 1 : 0; // in-order letters, e.g. "sbnt" → "Subnetting"
};

export default function CommandPalette({ commands, onAddTask }: { commands: Command[]; onAddTask?: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(v => { if (!v) { setQ(''); setSel(0); } return !v; }); }
      else if (e.key === 'Escape') setOpen(false);
    };
    const onOpen = () => { setQ(''); setSel(0); setOpen(true); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('vs:palette', onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('vs:palette', onOpen); };
  }, []);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    const found = commands
      .map(c => ({ c, s: Math.max(score(c.label, query), c.keywords ? score(c.keywords, query) - 1 : 0) }))
      .filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 40)
      .map(x => x.c);
    if (query && onAddTask) found.push({ id: 'add', label: `Add task “${q.trim()}”`, group: 'Create', run: () => onAddTask(q.trim()) });
    return found;
  }, [commands, q, onAddTask]);

  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector('[data-sel]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  if (!open) return null;
  const run = (c: Command) => { setOpen(false); c.run(); };
  let lastGroup = '';

  return (
    <div className="cp-scrim" onPointerDown={e => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="cp" role="dialog" aria-modal="true" aria-label="Quick switcher">
        <div className="cp-input">
          <Search size={17} aria-hidden="true" />
          <input ref={inputRef} autoFocus className="tk-in" value={q} onChange={e => setQ(e.target.value)} placeholder="Go to a page, list or document…" dir="auto"
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, results.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
              else if (e.key === 'Enter' && results[sel]) { e.preventDefault(); run(results[sel]); }
            }}
            role="combobox" aria-expanded="true" aria-controls="cp-list" aria-activedescendant={results[sel] ? `cp-${results[sel].id}` : undefined} />
          <kbd>Esc</kbd>
        </div>
        <div className="cp-list" id="cp-list" role="listbox" ref={listRef}>
          {results.length === 0 && <p className="cp-empty">No matches.</p>}
          {results.map((c, i) => {
            const head = c.group !== lastGroup ? (lastGroup = c.group) : null;
            return (
              <div key={c.id}>
                {head && <div className="cp-group">{head}</div>}
                <button id={`cp-${c.id}`} role="option" aria-selected={i === sel} data-sel={i === sel ? '' : undefined} className="cp-item" onMouseMove={() => setSel(i)} onClick={() => run(c)}>
                  <span dir="auto">{c.label}</span>{c.hint && <em>{c.hint}</em>}
                </button>
              </div>
            );
          })}
        </div>
        <div className="cp-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Ctrl</kbd><kbd>K</kbd> toggle</span></div>
      </div>
    </div>
  );
}
