'use client';
import React, { useEffect, useRef, useState } from 'react';
import { useTr } from '@/lib/i18n/useLanguage';
import { DOC_ICONS, DOC_COLORS, parseDocIcon, colorHex } from './DocIcon';
import { MoreHorizontal, FolderInput, Trash2, Check, FolderPlus, Pencil, Smile, Pin, PinOff } from 'lucide-react';


type Props = {
  title: string;
  folder: string;
  folders: string[];
  icon: string;
  pinned?: boolean;
  onPin?: () => void;
  onMove: (folder: string) => void;
  onRename: (title: string) => void;
  onIcon: (icon: string) => void;
  onDelete: () => void;
};

/** The "…" menu on a library row: rename, icon, move to a folder, delete. */
export default function LibraryRowMenu({ title, folder, folders, icon, pinned, onPin, onMove, onRename, onIcon, onDelete }: Props) {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'main' | 'move' | 'rename' | 'icon'>('main');
  const [draft, setDraft] = useState('');
  const [tint, setTint] = useState(parseDocIcon(icon)?.color || 'blue');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (!ref.current || ref.current.contains(e.target as Node)) return;
      setOpen(false);
      // The click that dismisses the menu must not also open the document underneath it.
      const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 500);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const go = (v: typeof view, d = '') => { setView(v); setDraft(d); };
  const choose = (f: string) => { setOpen(false); if (f && f !== folder) onMove(f); };

  return (
    <div className="lb-menu-wrap" ref={ref} onClick={stop} onKeyDown={stop} onPointerDown={stop} onMouseDown={stop} onTouchStart={stop} onDoubleClick={stop}>
      <button type="button" className="ls-menu-btn lb-menu-btn" aria-label={`Options for ${title}`} aria-expanded={open}
        onClick={() => { setOpen(v => !v); go('main'); }}>
        <MoreHorizontal size={17} />
      </button>
      {open && (
        <div className="ls-menu lb-menu" role="menu">
          {view === 'main' && (
            <>
              {onPin && <button role="menuitem" onClick={() => { setOpen(false); onPin(); }}>{pinned ? <><PinOff size={14} /> {tr('Unpin', 'إلغاء التثبيت')}</> : <><Pin size={14} /> {tr('Pin to top', 'ثبّت فوق')}</>}</button>}
              <button role="menuitem" onClick={() => go('rename', title)}><Pencil size={14} /> {tr('Rename', 'إعادة تسمية')}</button>
              <button role="menuitem" onClick={() => go('icon')}><Smile size={14} /> {tr('Change icon', 'غيّر الأيقونة')}</button>
              <button role="menuitem" onClick={() => go('move')}><FolderInput size={14} /> {tr('Move to folder', 'انقل لمجلد')}</button>
              <div className="lb-menu-sep" />
              <button role="menuitem" className="is-danger" onClick={() => { setOpen(false); onDelete(); }}><Trash2 size={14} /> {tr('Delete', 'حذف')}</button>
            </>
          )}
          {view === 'rename' && (
            <form className="lb-newfolder lb-rename" onSubmit={e => { e.preventDefault(); const v = draft.trim(); setOpen(false); if (v && v !== title) onRename(v); }}>
              <input autoFocus dir="auto" value={draft} onChange={e => setDraft(e.target.value)} onFocus={e => e.currentTarget.select()} aria-label="New name" maxLength={160} />
              <button type="submit" disabled={!draft.trim()}>{tr('Save', 'حفظ')}</button>
            </form>
          )}
          {view === 'icon' && (
            <>
              <div className="lb-menu-label">{tr('Icon for', 'أيقونة')} “{title}”</div>
              <div className="lb-tints" role="radiogroup" aria-label="Colour">
                {DOC_COLORS.map(c => (
                  <button key={c.key} type="button" role="radio" aria-checked={tint === c.key} aria-label={c.label} title={c.label}
                    className={tint === c.key ? 'is-on' : ''} style={{ ['--c' as string]: c.hex }} onClick={() => setTint(c.key)} />
                ))}
              </div>
              <div className="lb-icons" style={{ ['--c' as string]: colorHex(tint) }}>
                {DOC_ICONS.map(({ key, label, Icon }) => {
                  const on = parseDocIcon(icon)?.key === key && parseDocIcon(icon)?.color === tint;
                  return (
                    <button key={key} type="button" className={on ? 'is-on' : ''} aria-label={label} title={label}
                      onClick={() => { setOpen(false); onIcon(`${key}:${tint}`); }}>
                      <Icon size={17} strokeWidth={1.9} />
                    </button>
                  );
                })}
              </div>
              {icon && <button role="menuitem" className="lb-icon-reset" onClick={() => { setOpen(false); onIcon(''); }}>{tr('Use the default icon', 'الأيقونة الافتراضية')}</button>}
            </>
          )}
          {view === 'move' && (
            <>
              <div className="lb-menu-label">{tr('Move', 'انقل')} “{title}” {tr('to', 'إلى')}</div>
              <div className="lb-menu-list">
                {folders.map(f => (
                  <button key={f} role="menuitemradio" aria-checked={f === folder} onClick={() => choose(f)}>
                    <span>{f}</span>{f === folder && <Check size={14} />}
                  </button>
                ))}
              </div>
              <form className="lb-newfolder" onSubmit={e => { e.preventDefault(); choose(draft.trim()); }}>
                <FolderPlus size={14} />
                <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} placeholder={tr('New folder', 'مجلد جديد')} aria-label="New folder name" maxLength={80} />
                <button type="submit" disabled={!draft.trim()}>{tr('Move', 'انقل')}</button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
