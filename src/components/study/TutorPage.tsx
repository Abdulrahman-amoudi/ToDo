'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, ChevronDown } from 'lucide-react';
import type { ObsidianNoteSummary } from '@/types/obsidian';
import { useLanguage } from '@/lib/i18n/useLanguage';
import StudyChat from './StudyChat';

type Props = {
  notes: ObsidianNoteSummary[];
  apiKey?: string;
  onOpenSource?: (path: string, page: number) => void;
  onOpenSettings?: () => void;
};

const SCOPE_KEY = 'vt_tutor_scope_v1';
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };

/** The tutor as its own tab: pick a subject folder, switch files on or off, and study with it. */
export default function TutorPage({ notes, apiKey, onOpenSource, onOpenSettings }: Props) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);

  const folders = useMemo(() => Array.from(new Set(notes.map(n => n.folder || 'Root'))).sort((a, b) => a.localeCompare(b)), [notes]);
  const [folder, setFolder] = useState<string>('');
  const [off, setOff] = useState<string[]>([]);

  useEffect(() => {
    const saved = read<{ folder?: string; off?: string[] }>(SCOPE_KEY, {});
    setFolder(saved.folder && (saved.folder === 'none' || folders.includes(saved.folder)) ? saved.folder : (folders[0] || 'none'));
    setOff(saved.off || []);
  }, [folders.join('|')]);
  useEffect(() => { if (folder) try { localStorage.setItem(SCOPE_KEY, JSON.stringify({ folder, off })); } catch { /* ignore */ } }, [folder, off]);

  const inFolder = folder === 'none' ? [] : notes.filter(n => (n.folder || 'Root') === folder);
  const chosen = inFolder;
  const toggle = (p: string) => setOff(o => o.includes(p) ? o.filter(x => x !== p) : [...o, p]);

  const [pick, setPick] = useState(false);
  const pickRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pick) return;
    const close = (e: Event) => { if (!pickRef.current?.contains(e.target as Node)) setPick(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [pick]);
  const short = (f: string) => f === 'none' ? L('No files', 'بدون ملفات') : f.split('/').pop() || f;
  const count = (f: string) => notes.filter(n => (n.folder || 'Root') === f).length;

  return (
    <div className="vs-page tp">
      <header className="tp-head">
        <h1 className="vs-h1">{L('Tutor', 'المدرّس')}</h1>
        <div className="tp-pick" ref={pickRef}>
          <button type="button" className="tp-pick-btn" onClick={() => setPick(v => !v)} aria-haspopup="listbox" aria-expanded={pick}>
            <FileText size={14} /><span dir="auto">{folder ? short(folder) : '…'}</span>{folder && folder !== 'none' && <small>{count(folder)}</small>}<ChevronDown size={14} />
          </button>
          {pick && (
            <div className="ch-menu tp-pick-menu" role="listbox" aria-label={L('Subject', 'المادة')}>
              <p className="ch-menu-h">{L('Pick a subject. The tutor reads its files.', 'اختار المادة. المدرّس بيقرأ ملفاتها.')}</p>
              {folders.map(f => (
                <button key={f} type="button" role="option" aria-selected={folder === f} onClick={() => { setFolder(f); setPick(false); }}>
                  <span className={`ch-radio ${folder === f ? 'is-on' : ''}`} /><span dir="auto" className="ch-menu-t">{short(f)}{f.includes('/') && <small className="tp-path"> · {f}</small>}</span><small>{count(f)}</small>
                </button>
              ))}
              <button type="button" role="option" aria-selected={folder === 'none'} onClick={() => { setFolder('none'); setPick(false); }}>
                <span className={`ch-radio ${folder === 'none' ? 'is-on' : ''}`} /><span className="ch-menu-t">{L('No files, just chat', 'بدون ملفات، دردشة بس')}</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {!apiKey && <div className="vs-panel"><div className="vs-empty">{L('Add your Gemini API key in ', 'ضيف مفتاح Gemini من ')}<button onClick={onOpenSettings}>{L('Settings', 'الإعدادات')}</button>{L(' first. It is free.', ' أول. ببلاش.')}</div></div>}

      {folder && (
        <div className="tp-chat">
          <StudyChat key={folder}
            scopeKey={`tutor:${folder}`} scopeLabel={folder === 'none' ? L('General', 'عام') : short(folder)}
            notes={chosen} apiKey={apiKey} onOpenSource={onOpenSource} />
        </div>
      )}
    </div>
  );
}
