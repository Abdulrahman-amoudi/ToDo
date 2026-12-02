'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ParsedObsidianNote } from '@/types/obsidian';
import { useLanguage } from '@/lib/i18n/useLanguage';
import { type Card, type Rating, newCard, review, isDue, previewInterval, intervalLabel } from '@/lib/study/srs';
import { studySource, callTools, pdfUrlOf } from '@/lib/study/source';
import StudyRange from './StudyRange';

const key = (path: string) => `vt_deck_v1_${path}`;
const loadDeck = (path: string): Card[] => { try { return JSON.parse(localStorage.getItem(key(path)) || '[]'); } catch { return []; } };
const saveDeck = (path: string, cards: Card[]) => { try { localStorage.setItem(key(path), JSON.stringify(cards)); } catch { /* full storage */ } };

/** NotebookLM-style flashcards for one document, reviewed with spaced repetition. */
export default function FlashcardsSession({ note }: { note: ParsedObsidianNote }) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const path = note.relativePath || note.id;
  const pdfUrl = pdfUrlOf(note);
  const [cards, setCards] = useState<Card[]>([]);
  const [view, setView] = useState<'home' | 'setup' | 'making' | 'review' | 'done'>('home');
  const [queue, setQueue] = useState<string[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [count, setCount] = useState(15);
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState('');
  const [reviewed, setReviewed] = useState(0);

  useEffect(() => { const d = loadDeck(path); setCards(d); setView(d.length ? 'home' : 'setup'); }, [path]);
  const due = useMemo(() => cards.filter(c => isDue(c)), [cards, view]);
  const current = cards.find(c => c.id === queue[0]);

  const start = (ids: string[]) => { setQueue(ids); setFlipped(false); setReviewed(0); setView(ids.length ? 'review' : 'done'); };

  const make = async () => {
    setView('making'); setError('');
    try {
      const src = await studySource(note, range);
      const { deck } = await callTools<{ deck: { cards: { front: string; back: string; page?: number }[] } }>({
        action: 'flashcards', title: note.title, text: src.text, pdfUrl: src.pdfUrl, count, custom: custom.trim() || undefined,
        pageFrom: range?.from, pageTo: range?.to, language: locale,
      });
      const fresh = deck.cards.map(c => newCard(c.front, c.back, c.page));
      const all = [...cards, ...fresh];
      setCards(all); saveDeck(path, all); start(fresh.map(c => c.id));
    } catch (e: any) { setError(e.message || String(e)); setView('setup'); }
  };

  const rate = useCallback((r: Rating) => {
    if (!current) return;
    const next = review(current, r);
    const all = cards.map(c => (c.id === current.id ? next : c));
    setCards(all); saveDeck(path, all); setReviewed(n => n + 1);
    const rest = queue.slice(1);
    const q = r === 'again' ? [...rest, current.id] : rest; // missed cards come back in this session
    setQueue(q); setFlipped(false);
    if (!q.length) setView('done');
  }, [current, cards, queue, path]);

  useEffect(() => {
    if (view !== 'review') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea')) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setFlipped(f => !f); }
      if (flipped && ['1', '2', '3', '4'].includes(e.key)) rate((['again', 'hard', 'good', 'easy'] as Rating[])[Number(e.key) - 1]);
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [view, flipped, rate]);

  const L = (en: string, ar: string) => (isAr ? ar : en);

  if (view === 'making') return <div className="qz-state" role="status"><Loader2 size={22} className="animate-spin" /><h2>{L('Making your cards', 'جارٍ تجهيز البطاقات')}</h2><p>{L(`${count} cards from ${note.title}.`, `${count} بطاقة من ${note.title}.`)}</p></div>;

  if (view === 'setup') return (
    <form className="qz-setup" dir={isAr ? 'rtl' : 'ltr'} onSubmit={e => { e.preventDefault(); make(); }}>
      <h2>{L('Make flashcards', 'اعمل بطاقات مراجعة')}</h2>
      <p className="qz-setup-doc" dir="auto">{note.title.replace(/\.pdf$/i, '')}</p>
      {error && <p className="fc-error" role="alert">{error}</p>}
      <fieldset>
        <legend>{L('Number of cards', 'عدد البطاقات')}</legend>
        <div className="qz-chips">
          {[10, 15, 20, 30, 40].map(n => <button type="button" key={n} aria-pressed={count === n} className={count === n ? 'is-on' : ''} onClick={() => setCount(n)}>{n}</button>)}
        </div>
      </fieldset>
      <StudyRange pdfUrl={pdfUrl} value={range} onChange={setRange} isAr={isAr} />
      <fieldset>
        <legend>{L('Instructions (optional)', 'طلب خاص (اختياري)')}</legend>
        <textarea dir="auto" rows={2} value={custom} onChange={e => setCustom(e.target.value)} placeholder={L('e.g. only definitions, or the dates', 'مثلاً: التعريفات بس، أو التواريخ')} />
      </fieldset>
      <div className="qz-row">
        <button type="submit" className="vs-btn is-primary">{L('Make cards', 'اعمل البطاقات')}</button>
        {cards.length > 0 && <button type="button" className="vs-btn" onClick={() => setView('home')}>{L('Back to my deck', 'رجوع للمجموعة')}</button>}
      </div>
    </form>
  );

  if (view === 'review' && current) {
    const left = queue.length;
    return (
      <div className="fc" dir={isAr ? 'rtl' : 'ltr'}>
        <div className="fc-top"><button className="qz-link" onClick={() => setView('home')}>{L('Stop', 'إيقاف')}</button><span className="qz-summary">{L(`${left} left`, `باقي ${left}`)}</span></div>
        <button className={`fc-card ${flipped ? 'is-flipped' : ''}`} onClick={() => setFlipped(f => !f)} aria-label={flipped ? L('Show question', 'أظهر السؤال') : L('Show answer', 'أظهر الجواب')}>
          <span className="fc-face fc-front" dir="auto"><small>{L('Question', 'سؤال')}</small>{current.front}</span>
          <span className="fc-face fc-back" dir="auto"><small>{L('Answer', 'الجواب')}{current.page ? ` · ${L('p.', 'ص')} ${current.page}` : ''}</small>{current.back}</span>
        </button>
        {flipped ? (
          <div className="fc-rate" role="group" aria-label={L('How well did you know it?', 'قديش كنت عارفها؟')}>
            {(['again', 'hard', 'good', 'easy'] as Rating[]).map((r, i) => (
              <button key={r} className={`fc-r fc-${r}`} onClick={() => rate(r)}>
                <b>{({ again: L('Again', 'من جديد'), hard: L('Hard', 'صعبة'), good: L('Good', 'منيحة'), easy: L('Easy', 'سهلة') })[r]}</b>
                <small>{intervalLabel(previewInterval(current, r), isAr)} · {i + 1}</small>
              </button>
            ))}
          </div>
        ) : <p className="fc-tip">{L('Think of the answer, then tap the card (or press Space).', 'فكّر بالجواب، بعدين اضغط على البطاقة (أو Space).')}</p>}
      </div>
    );
  }

  if (view === 'done') return (
    <div className="qz-state">
      <h2>{L('Done for now', 'خلصت هالجولة')}</h2>
      <p>{L(`You reviewed ${reviewed} cards. They'll come back when it's time to remember them again.`, `راجعت ${reviewed} بطاقة. رح يرجعوا لما يجي وقت مراجعتهم.`)}</p>
      <div className="qz-row"><button className="vs-btn is-primary" onClick={() => setView('home')}>{L('Back to my deck', 'رجوع للمجموعة')}</button></div>
    </div>
  );

  // home: the deck
  return (
    <div className="fc-home" dir={isAr ? 'rtl' : 'ltr'}>
      <h2>{L('Flashcards', 'بطاقات المراجعة')}</h2>
      <p className="qz-setup-doc" dir="auto">{note.title.replace(/\.pdf$/i, '')}</p>
      <div className="fc-stats">
        <div><b>{due.length}</b><span>{L('due today', 'للمراجعة اليوم')}</span></div>
        <div><b>{cards.length}</b><span>{L('cards', 'بطاقة')}</span></div>
        <div><b>{cards.filter(c => c.interval >= 21).length}</b><span>{L('learned', 'محفوظة')}</span></div>
      </div>
      <div className="qz-row">
        <button className="vs-btn is-primary" disabled={!due.length} onClick={() => start(due.map(c => c.id))}>{due.length ? L(`Review ${due.length} due`, `راجع ${due.length}`) : L('Nothing due', 'ما في شي للمراجعة')}</button>
        <button className="vs-btn" onClick={() => start(cards.map(c => c.id))}>{L('Study all', 'ادرس الكل')}</button>
        <button className="vs-btn" onClick={() => setView('setup')}>{L('Make more cards', 'اعمل بطاقات زيادة')}</button>
      </div>
      <ul className="fc-list">
        {cards.slice(0, 200).map(c => (
          <li key={c.id}><span dir="auto">{c.front}</span><small>{isDue(c) ? L('due', 'مستحقة') : intervalLabel((c.due - Date.now()) / 86_400_000, isAr)}</small>
            <button className="qz-link" aria-label={L('Delete card', 'احذف البطاقة')} onClick={() => { const all = cards.filter(x => x.id !== c.id); setCards(all); saveDeck(path, all); }}>×</button></li>
        ))}
      </ul>
    </div>
  );
}
