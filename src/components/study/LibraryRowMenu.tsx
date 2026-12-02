'use client';
import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, FolderInput, Trash2, Check, FolderPlus } from 'lucide-react';

type Props = {
  title: string;
  folder: string;
  folders: string[];
  onMove: (folder: string) => void;
  onDelete: () => void;
};

/** The "…" menu on a library row: move to a folder (or a new one) and delete. */
export default function LibraryRowMenu({ title, folder, folders, onMove, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'main' | 'move'>('main');
  const [draft, setDraft] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const choose = (f: string) => { setOpen(false); if (f && f !== folder) onMove(f); };

  return (
    <div className="lb-menu-wrap" ref={ref} onClick={stop} onKeyDown={stop}>
      <button type="button" className="ls-menu-btn lb-menu-btn" aria-label={`Options for ${title}`} aria-expanded={open}
        onClick={() => { setOpen(v => !v); setView('main'); setDraft(''); }}>
        <MoreHorizontal size={17} />
      </button>
      {open && (
        <div className="ls-menu lb-menu" role="menu">
          {view === 'main' ? (
            <>
              <button role="menuitem" onClick={() => setView('move')}><FolderInput size={14} /> Move to folder</button>
              <button role="menuitem" className="is-danger" onClick={() => { setOpen(false); onDelete(); }}><Trash2 size={14} /> Delete</button>
            </>
          ) : (
            <>
              <div className="lb-menu-label">Move “{title}” to</div>
              <div className="lb-menu-list">
                {folders.map(f => (
                  <button key={f} role="menuitemradio" aria-checked={f === folder} onClick={() => choose(f)}>
                    <span>{f}</span>{f === folder && <Check size={14} />}
                  </button>
                ))}
              </div>
              <form className="lb-newfolder" onSubmit={e => { e.preventDefault(); choose(draft.trim()); }}>
                <FolderPlus size={14} />
                <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} placeholder="New folder" aria-label="New folder name" maxLength={80} />
                <button type="submit" disabled={!draft.trim()}>Move</button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
