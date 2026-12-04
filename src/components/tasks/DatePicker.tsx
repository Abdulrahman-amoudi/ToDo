'use client';
// A date picker in the app's own style: quick picks (today, tomorrow, next week) and a month calendar.
// Values are plain days, "YYYY-MM-DD".
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

/** "Today", "Tomorrow", "Mon 8 Dec"… for a due chip. */
export function dueLabel(value: string, ar: boolean): string {
  const d = fromKey(value.split('T')[0]);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return ar ? 'اليوم' : 'Today';
  if (diff === 1) return ar ? 'بكرا' : 'Tomorrow';
  if (diff === -1) return ar ? 'مبارح' : 'Yesterday';
  const opts: Intl.DateTimeFormatOptions = diff > 1 && diff < 7 ? { weekday: 'long' } : { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) };
  return d.toLocaleDateString(ar ? 'ar-JO' : 'en-GB', opts);
}

export default function DatePicker({ value, onChange, onClose, ar, anchorClass = '' }: {
  value?: string; onChange: (v: string | undefined) => void; onClose: () => void; ar: boolean; anchorClass?: string;
}) {
  const selected = value ? value.split('T')[0] : undefined;
  const start = selected ? fromKey(selected) : new Date();
  const [month, setMonth] = useState(new Date(start.getFullYear(), start.getMonth(), 1));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [onClose]);

  const today = dayKey(new Date());
  const loc = ar ? 'ar-JO' : 'en-GB';
  // Week starts on Saturday in Arabic, Monday in English.
  const firstDow = ar ? 6 : 1;
  const days = useMemo(() => {
    const first = new Date(month);
    const lead = (first.getDay() - firstDow + 7) % 7;
    const gridStart = addDays(first, -lead);
    return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  }, [month, firstDow]);
  const weekdays = useMemo(() => days.slice(0, 7).map(d => d.toLocaleDateString(loc, { weekday: 'narrow' })), [days, loc]);

  const pick = (k: string | undefined) => { onChange(k); onClose(); };
  const now = new Date();
  const nextMonday = addDays(now, ((8 - now.getDay()) % 7) || 7);
  const quick: [string, string][] = [
    [ar ? 'اليوم' : 'Today', dayKey(now)],
    [ar ? 'بكرا' : 'Tomorrow', dayKey(addDays(now, 1))],
    [ar ? 'الأسبوع الجاي' : 'Next week', dayKey(nextMonday)],
  ];

  return (
    <div ref={ref} className={`dp ${anchorClass}`} role="dialog" aria-label={ar ? 'اختر تاريخ' : 'Pick a date'} dir={ar ? 'rtl' : 'ltr'}>
      <div className="dp-quick">
        {quick.map(([label, k]) => (
          <button key={label} type="button" className={selected === k ? 'is-on' : ''} onClick={() => pick(k)}>{label}</button>
        ))}
        {selected && <button type="button" className="dp-clear" onClick={() => pick(undefined)}>{ar ? 'بدون تاريخ' : 'No date'}</button>}
      </div>
      <div className="dp-head">
        <button type="button" aria-label={ar ? 'الشهر السابق' : 'Previous month'} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>{ar ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}</button>
        <b>{month.toLocaleDateString(loc, { month: 'long', year: 'numeric' })}</b>
        <button type="button" aria-label={ar ? 'الشهر الجاي' : 'Next month'} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>{ar ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}</button>
      </div>
      <div className="dp-grid" role="grid">
        {weekdays.map((w, i) => <span key={`w${i}`} className="dp-wd">{w}</span>)}
        {days.map(d => {
          const k = dayKey(d);
          const out = d.getMonth() !== month.getMonth();
          return (
            <button key={k} type="button" role="gridcell" aria-selected={selected === k}
              className={`${out ? 'is-out' : ''} ${k === today ? 'is-today' : ''} ${selected === k ? 'is-on' : ''}`}
              onClick={() => pick(k)}>{d.toLocaleDateString(loc, { day: 'numeric' })}</button>
          );
        })}
      </div>
    </div>
  );
}
