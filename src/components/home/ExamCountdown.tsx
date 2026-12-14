'use client';
import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useTr } from '@/lib/i18n/useLanguage';

type Exam = { id: string; name: string; date: string };
const KEY = 'vt_exams_v1';
const DAY = 86_400_000;

const load = (): Exam[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const save = (x: Exam[]) => { try { localStorage.setItem(KEY, JSON.stringify(x)); } catch { /* full */ } };
const daysTo = (d: string) => Math.round((new Date(d + 'T00:00:00').getTime() - new Date(new Date().toDateString()).getTime()) / DAY);

/** Upcoming exams with a day count, kept on this device. */
export default function ExamCountdown() {
  const tr = useTr();
  const [exams, setExams] = useState<Exam[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  useEffect(() => { setExams(load()); }, []);

  const upcoming = exams.filter(e => daysTo(e.date) >= 0).sort((a, b) => a.date.localeCompare(b.date));
  const update = (x: Exam[]) => { setExams(x); save(x); };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !date) return;
    update([...exams.filter(x => daysTo(x.date) >= 0), { id: Date.now().toString(36), name: name.trim(), date }]);
    setName(''); setDate(''); setAdding(false);
  };
  const label = (n: number) => n === 0 ? tr('today', 'اليوم') : n === 1 ? tr('tomorrow', 'بكرا') : tr(`in ${n} days`, `بعد ${n} يوم`);

  return (
    <section>
      <div className="vs-sec"><h2>{tr('Exams', 'الامتحانات')}</h2><button onClick={() => setAdding(v => !v)}>{adding ? tr('Cancel', 'إلغاء') : tr('Add', 'أضف')}</button></div>
      <div className="vs-panel ex-list">
        {adding && (
          <form className="ex-add" onSubmit={add}>
            <input dir="auto" autoFocus value={name} onChange={e => setName(e.target.value)} placeholder={tr('Subject, e.g. Arabic', 'المادة، مثلاً عربي')} />
            <input type="date" value={date} min={new Date().toISOString().slice(0, 10)} onChange={e => setDate(e.target.value)} />
            <button type="submit" className="vs-btn is-primary" disabled={!name.trim() || !date}><Plus size={14} /> {tr('Save', 'احفظ')}</button>
          </form>
        )}
        {upcoming.length === 0 && !adding && <p className="ex-empty">{tr('Add your next exam to see how many days you have left.', 'أضف امتحانك الجاي لتشوف كم يوم ضايل.')}</p>}
        {upcoming.map((e, i) => {
          const n = daysTo(e.date);
          return (
            <div key={e.id} className={`ex-row ${i === 0 ? 'is-next' : ''} ${n <= 3 ? 'is-soon' : ''}`}>
              <b className="ex-days">{n}</b>
              <div className="ex-info"><span dir="auto">{e.name}</span><small>{label(n)} · {new Date(e.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</small></div>
              <button className="ex-del" onClick={() => update(exams.filter(x => x.id !== e.id))} aria-label={tr('Remove exam', 'احذف الامتحان')}><X size={14} /></button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
