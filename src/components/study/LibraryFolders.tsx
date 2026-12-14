'use client';
import React, { useEffect, useRef, useState } from 'react';
import { useTr } from '@/lib/i18n/useLanguage';
import { FolderPlus, MoreHorizontal, Folder } from 'lucide-react';

type Props = {
  folders: { name: string; count: number }[];
  total: number;
  active: string; // 'all' or a folder name
  onSelect: (f: string) => void;
  onCreate: (name: string) => void;
  onRename: (from: string, to: string) => void;
  onRemove: (name: string) => void; // only offered for empty folders
};

/** Small pop-up anchored under a button. Closes on outside click or Escape. */
function Popover({ open, onClose, children, className = '' }: { open: boolean; onClose: () => void; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-pop-anchor]')) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open, onClose]);
  if (!open) return null;
  return <div ref={ref} className={`lb-pop ${className}`} role="dialog">{children}</div>;
}

function NameForm({ initial = '', cta, onSubmit, onCancel }: { initial?: string; cta: string; onSubmit: (v: string) => void; onCancel: () => void }) {
  const tr = useTr();
  const [v, setV] = useState(initial);
  return (
    <form className="lb-pop-form" onSubmit={e => { e.preventDefault(); if (v.trim()) onSubmit(v.trim()); }}>
      <input autoFocus value={v} onChange={e => setV(e.target.value)} placeholder={tr('Folder name, e.g. Uni/Cyber', 'اسم المجلد، مثلًا: عربي')} aria-label="Folder name" maxLength={80}
        onKeyDown={e => { if (e.key === 'Escape') onCancel(); }} />
      <div className="lb-pop-actions">
        <button type="button" className="vs-btn" onClick={onCancel}>{tr('Cancel', 'إلغاء')}</button>
        <button type="submit" className="vs-btn is-primary" disabled={!v.trim()}>{cta}</button>
      </div>
    </form>
  );
}

export default function LibraryFolders({ folders, total, active, onSelect, onCreate, onRename, onRemove }: Props) {
  const tr = useTr();
  const [creating, setCreating] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  return (
    <div className="lb-folders" role="tablist" aria-label="Folders">
      <button role="tab" aria-selected={active === 'all'} className={`lb-chip ${active === 'all' ? 'is-on' : ''}`} onClick={() => onSelect('all')}>{tr('All', 'الكل')} <small>{total}</small></button>
      {folders.map(f => (
        <span key={f.name} className={`lb-chip-wrap ${active === f.name ? 'is-on' : ''}`}>
          <button role="tab" aria-selected={active === f.name} className={`lb-chip ${active === f.name ? 'is-on' : ''}`} onClick={() => onSelect(f.name)}>
            <Folder size={13} /> {f.name} <small>{f.count}</small>
          </button>
          <button className="lb-chip-more" data-pop-anchor aria-label={`Folder options for ${f.name}`} aria-expanded={menuFor === f.name}
            onClick={() => { setMenuFor(m => (m === f.name ? null : f.name)); setRenaming(null); }}>
            <MoreHorizontal size={14} />
          </button>
          <Popover open={menuFor === f.name} onClose={() => { setMenuFor(null); setRenaming(null); }}>
            {renaming === f.name ? (
              <NameForm initial={f.name} cta={tr('Rename', 'إعادة تسمية')} onCancel={() => setRenaming(null)} onSubmit={v => { onRename(f.name, v); setMenuFor(null); setRenaming(null); }} />
            ) : (
              <div className="lb-pop-menu" role="menu">
                <button role="menuitem" onClick={() => setRenaming(f.name)}>{tr('Rename folder', 'غيّر اسم المجلد')}</button>
                {f.count === 0
                  ? <button role="menuitem" className="is-danger" onClick={() => { onRemove(f.name); setMenuFor(null); }}>{tr('Remove empty folder', 'احذف المجلد الفاضي')}</button>
                  : <p className="lb-pop-hint">To remove this folder, move or delete its {f.count} document{f.count === 1 ? '' : 's'} first.</p>}
              </div>
            )}
          </Popover>
        </span>
      ))}
      <span className="lb-chip-wrap">
        <button className="lb-chip lb-chip-new" data-pop-anchor aria-expanded={creating} onClick={() => setCreating(v => !v)}><FolderPlus size={14} /> {tr('New folder', 'مجلد جديد')}</button>
        <Popover open={creating} onClose={() => setCreating(false)}>
          <NameForm cta={tr('Create', 'إنشاء')} onCancel={() => setCreating(false)} onSubmit={v => { onCreate(v); setCreating(false); }} />
        </Popover>
      </span>
    </div>
  );
}
