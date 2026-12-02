'use client';
import React, { useMemo, useState } from 'react';
import { allHighlights, type HighlightItem } from '@/lib/library/highlights';

type Props = {
  folder: string; // 'all' or folder name
  query: string;
  onOpen: (item: HighlightItem) => void;
  onRebuild?: () => void;
  busy?: boolean;
};

/** Every highlight and note across all PDFs, grouped by document. */
export default function HighlightsView({ folder, query, onOpen, onRebuild, busy }: Props) {
  const [kind, setKind] = useState<'all' | 'text' | 'note'>('all');
  const [color, setColor] = useState<string>('all');
  const [doc, setDoc] = useState<string>('all');
  const items = useMemo(() => allHighlights(), [busy]);
  const colors = useMemo(() => Array.from(new Set(items.filter(i => i.kind !== 'note').map(i => i.color))), [items]);
  // Books in the chosen folder that have highlights, for the sliding picker.
  const books = useMemo(() => {
    const m = new Map<string, { path: string; title: string; n: number }>();
    for (const i of items) if (folder === 'all' || i.folder === folder) { const b = m.get(i.path) || { path: i.path, title: i.title.replace(/\.pdf(\.md)?$/i, ''), n: 0 }; b.n++; m.set(i.path, b); }
    return [...m.values()].sort((a, b) => a.title.localeCompare(b.title));
  }, [items, folder]);
  const activeDoc = doc !== 'all' && books.some(b => b.path === doc) ? doc : 'all';
  const q = query.trim().toLowerCase();
  const shown = items.filter(i =>
    (folder === 'all' || i.folder === folder) &&
    (activeDoc === 'all' || i.path === activeDoc) &&
    (kind === 'all' || (kind === 'note' ? i.kind === 'note' : i.kind !== 'note')) &&
    (color === 'all' || i.color === color) &&
    (!q || i.text.toLowerCase().includes(q) || i.title.toLowerCase().includes(q)));
  const groups = shown.reduce<Record<string, HighlightItem[]>>((g, i) => { (g[i.path] ||= []).push(i); return g; }, {});

  return (
    <div className="hl-view">
      {books.length > 1 && (
        <div className="hl-books" role="radiogroup" aria-label="Book">
          <button role="radio" aria-checked={activeDoc === 'all'} className={activeDoc === 'all' ? 'is-on' : ''} onClick={() => setDoc('all')}>All books <small>{books.reduce((t, b) => t + b.n, 0)}</small></button>
          {books.map(b => <button key={b.path} role="radio" aria-checked={activeDoc === b.path} className={activeDoc === b.path ? 'is-on' : ''} onClick={() => setDoc(b.path)} dir="auto" title={b.title}><span>{b.title}</span> <small>{b.n}</small></button>)}
        </div>
      )}
      <div className="hl-filters">
        <div className="vs-seg" role="tablist" aria-label="Show">
          {(['all', 'text', 'note'] as const).map(k => <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'is-on' : ''} onClick={() => setKind(k)}>{k === 'all' ? 'All' : k === 'text' ? 'Highlights' : 'Notes'}</button>)}
        </div>
        {colors.length > 1 && (
          <div className="hl-colors" role="radiogroup" aria-label="Colour">
            <button role="radio" aria-checked={color === 'all'} className={`hl-color-all ${color === 'all' ? 'is-on' : ''}`} onClick={() => setColor('all')}>Any colour</button>
            {colors.map(c => <button key={c} role="radio" aria-checked={color === c} aria-label={`Colour ${c}`} className={`hl-swatch ${color === c ? 'is-on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />)}
          </div>
        )}
        {onRebuild && <button className="vs-btn hl-rebuild" onClick={onRebuild} disabled={busy} title="Read highlights saved on your other devices">{busy ? 'Reading…' : 'Refresh from cloud'}</button>}
      </div>
      {Object.keys(groups).length === 0 ? (
        <div className="vs-empty">{items.length ? 'No highlights match these filters.' : 'No highlights yet. Open a PDF, pick the highlighter and select some text — it shows up here.'}</div>
      ) : Object.entries(groups).map(([path, list]) => (
        <section key={path} className="hl-doc">
          <h3 dir="auto">{list[0].title.replace(/\.pdf(\.md)?$/i, '')} <small>{list.length}</small></h3>
          <ul>
            {list.sort((a, b) => a.page - b.page || a.at - b.at).map((i, k) => (
              <li key={k}>
                <button className="hl-item" onClick={() => onOpen(i)}>
                  <span className="hl-bar" style={{ background: i.kind === 'note' ? 'transparent' : i.color, borderColor: i.kind === 'note' ? i.color : 'transparent' }} />
                  <span className={`hl-text ${i.kind === 'note' ? 'is-note' : ''}`} dir="auto">{i.kind === 'box' ? 'Area highlight' : i.text}</span>
                  <span className="hl-page">p. {i.page}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
