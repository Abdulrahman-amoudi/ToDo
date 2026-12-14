'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Search, Layers, ChevronLeft, ChevronRight } from 'lucide-react';
import type { ObsidianNoteSummary } from '@/types/obsidian';
import { useLanguage } from '@/lib/i18n/useLanguage';
import { isDue, type Card } from '@/lib/study/srs';

type Last = { score: number; total: number; at: number };
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };

/** The Study tab's file picker: search, subjects, cards due and the last quiz result per file. */
export default function StudyHome({ notes, isPdf, onOpen }: {
  notes: ObsidianNoteSummary[]; isPdf: (n: ObsidianNoteSummary) => boolean;
  onOpen: (n: ObsidianNoteSummary, tool?: 'quiz' | 'cards') => void;
}) {
  const { locale } = useLanguage();
  const ar = locale === 'ar';
  const L = (en: string, a: string) => (ar ? a : en);
  const [q, setQ] = useState('');
  const [subject, setSubject] = useState('all');
  const [info, setInfo] = useState<Record<string, { due: number; cards: number; last?: Last }>>({});

  useEffect(() => {
    const now = Date.now(), out: typeof info = {};
    for (const n of notes) {
      const path = n.relativePath || n.id;
      const deck = read<Card[]>(`vt_deck_v1_${path}`, []);
      out[n.id] = { cards: deck.length, due: deck.filter(c => isDue(c, now)).length, last: read<Last | undefined>(`vt_quizlast_${path}`, undefined) };
    }
    setInfo(out);
  }, [notes]);

  const subjects = useMemo(() => Array.from(new Set(notes.map(n => n.folder || 'Root'))).sort(), [notes]);
  const short = (f: string) => f.split('/').pop() || f;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return [...notes]
      .filter(n => subject === 'all' || (n.folder || 'Root') === subject)
      .filter(n => !s || n.title.toLowerCase().includes(s) || (n.folder || '').toLowerCase().includes(s))
      .sort((a, b) => (b.lastModifiedMs || 0) - (a.lastModifiedMs || 0));
  }, [notes, q, subject]);
  const dueFiles = notes.filter(n => (info[n.id]?.due || 0) > 0);
  const dueTotal = dueFiles.reduce((t, n) => t + (info[n.id]?.due || 0), 0);
  const Arrow = ar ? ChevronLeft : ChevronRight;

  return (
    <div className="sh">
      {dueTotal > 0 && (
        <button type="button" className="sh-due" onClick={() => onOpen(dueFiles.sort((a, b) => (info[b.id]?.due || 0) - (info[a.id]?.due || 0))[0], 'cards')}>
          <Layers size={18} />
          <span><b>{L(`${dueTotal} flashcards due`, `${dueTotal} بطاقة لازم تراجعها`)}</b><small>{L(`in ${dueFiles.length} ${dueFiles.length === 1 ? 'file' : 'files'} · start with the most`, `بـ ${dueFiles.length} ملف · ابدأ بالأكثر`)}</small></span>
          <Arrow size={16} />
        </button>
      )}
      <div className="sh-tools">
        <label className="sh-search"><Search size={15} /><input dir="auto" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Search files', 'دوّر على ملف')} /></label>
        {subjects.length > 1 && (
          <div className="sh-subjects" role="tablist">
            <button role="tab" aria-selected={subject === 'all'} className={subject === 'all' ? 'is-on' : ''} onClick={() => setSubject('all')}>{L('All', 'الكل')}</button>
            {subjects.map(f => <button key={f} role="tab" aria-selected={subject === f} className={subject === f ? 'is-on' : ''} onClick={() => setSubject(f)} dir="auto">{short(f)}</button>)}
          </div>
        )}
      </div>
      <div className="vs-panel sh-list">
        {shown.length === 0 && <div className="vs-empty">{L('No files match.', 'ما في ملف هيك.')}</div>}
        {shown.map(n => {
          const i = info[n.id], last = i?.last;
          const pct = last && last.total ? Math.round((last.score / last.total) * 100) : null;
          return (
            <div key={n.id} className="sh-row">
              <button type="button" className="sh-main" onClick={() => onOpen(n)}>
                <FileText size={22} strokeWidth={1.6} className={`vs-doc-line ${isPdf(n) ? 'is-pdf' : ''}`} />
                <span className="sh-text">
                  <span className="sh-title" dir="auto">{n.title}</span>
                  <span className="sh-meta">
                    <bdi>{short(n.folder || 'Root')}</bdi>
                    {pct !== null && <span className={`sh-score ${pct >= 80 ? 'is-good' : pct < 50 ? 'is-low' : ''}`}>{L('Last quiz', 'آخر اختبار')} {last!.score}/{last!.total}</span>}
                    {!!i?.cards && <span>{i.due ? L(`${i.due} cards due`, `${i.due} بطاقة مستحقة`) : L(`${i.cards} cards`, `${i.cards} بطاقة`)}</span>}
                  </span>
                </span>
              </button>
              <div className="sh-acts">
                <button type="button" onClick={() => onOpen(n, 'quiz')}>{L('Quiz', 'اختبار')}</button>
                <button type="button" className={i?.due ? 'is-due' : ''} onClick={() => onOpen(n, 'cards')}>{L('Cards', 'بطاقات')}{i?.due ? <b>{i.due}</b> : null}</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
