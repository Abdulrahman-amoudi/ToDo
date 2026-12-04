'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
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
  const chosen = inFolder.filter(n => !off.includes(n.relativePath));
  const toggle = (p: string) => setOff(o => o.includes(p) ? o.filter(x => x !== p) : [...o, p]);

  return (
    <div className="vs-page tp" dir={isAr ? 'rtl' : 'ltr'}>
      <header className="vs-head">
        <div>
          <h1 className="vs-h1">{L('Tutor', 'المدرّس')}</h1>
          <p className="vs-lede">{L('Pick a subject. It reads those files as real pages, explains beyond them, quizzes you and searches the web when it needs to.', 'اختار المادة. بيقرأ ملفاتها صفحة صفحة، وبشرحلك أكثر منها، وبيختبرك، وبيبحث بالإنترنت لما بيلزم.')}</p>
        </div>
      </header>

      {!apiKey && <div className="vs-panel"><div className="vs-empty">{L('Add your Gemini API key in ', 'ضيف مفتاح Gemini من ')}<button onClick={onOpenSettings}>{L('Settings', 'الإعدادات')}</button>{L(' first. It is free.', ' أول. ببلاش.')}</div></div>}

      <div className="tp-scope">
        <div className="tp-folders" role="tablist" aria-label={L('Subject', 'المادة')}>
          {folders.map(f => (
            <button key={f} role="tab" aria-selected={folder === f} className={folder === f ? 'is-on' : ''} onClick={() => setFolder(f)} dir="auto">
              {f} <small>{notes.filter(n => (n.folder || 'Root') === f).length}</small>
            </button>
          ))}
          <button role="tab" aria-selected={folder === 'none'} className={folder === 'none' ? 'is-on' : ''} onClick={() => setFolder('none')}>{L('No files', 'بدون ملفات')}</button>
        </div>
        {inFolder.length > 1 && (
          <div className="tp-docs">
            {inFolder.map(n => {
              const on = !off.includes(n.relativePath);
              return (
                <button key={n.relativePath} className={on ? 'is-on' : ''} aria-pressed={on} onClick={() => toggle(n.relativePath)} dir="auto" title={on ? L('Click to leave this file out', 'اضغط لتشيل هالملف') : L('Click to include', 'اضغط لتضيفه')}>
                  <FileText size={12} />{n.title.replace(/\.pdf(\.md)?$/i, '')}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {folder && (
        <div className="tp-chat">
          <StudyChat key={`${folder}:${chosen.map(n => n.relativePath).join('|')}`}
            scopeKey={`tutor:${folder}`} scopeLabel={folder === 'none' ? L('General', 'عام') : folder}
            notes={chosen} apiKey={apiKey} onOpenSource={onOpenSource} />
        </div>
      )}
    </div>
  );
}
