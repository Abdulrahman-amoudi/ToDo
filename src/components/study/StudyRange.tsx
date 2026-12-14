'use client';
import React, { useEffect, useState } from 'react';
import { pdfPageCount } from '@/lib/library/actions';

/** Page range picker for a PDF. `null` means the whole document. */
export default function StudyRange({ pdfUrl, value, onChange, isAr }: {
  pdfUrl?: string; value: { from: number; to: number } | null; onChange: (v: { from: number; to: number } | null) => void; isAr: boolean;
}) {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => { if (pdfUrl) pdfPageCount(pdfUrl).then(setCount).catch(() => setCount(0)); }, [pdfUrl]);
  if (!pdfUrl) return null;
  const from = value?.from ?? 1, to = value?.to ?? (count || 1);
  const clamp = (n: number) => Math.max(1, Math.min(count || 1, Math.round(n) || 1));
  const set = (a: number, b: number) => onChange(count && a <= 1 && b >= count ? null : { from: a, to: b });
  return (
    <fieldset>
      <legend>{isAr ? 'الصفحات' : 'Pages'}</legend>
      {count ? (
        <div className="qz-range">
          <label>{isAr ? 'من' : 'From'} <input type="number" min={1} max={count} value={from} onChange={e => { const a = clamp(Number(e.target.value)); set(a, Math.max(a, to)); }} /></label>
          <label>{isAr ? 'إلى' : 'To'} <input type="number" min={1} max={count} value={to} onChange={e => { const b = clamp(Number(e.target.value)); set(Math.min(from, b), b); }} /></label>
          <span className="qz-note">{isAr ? `من أصل ${count} ${count === 1 ? 'صفحة' : 'صفحات'}` : `of ${count} ${count === 1 ? 'page' : 'pages'}`}</span>
          {value && <button type="button" className="qz-link" onClick={() => onChange(null)}>{isAr ? 'كل الملف' : 'Whole document'}</button>}
        </div>
      ) : <p className="qz-note">{count === null ? (isAr ? 'جارٍ عدّ الصفحات…' : 'Counting pages…') : (isAr ? 'رح نستخدم كل الملف.' : 'The whole document will be used.')}</p>}
    </fieldset>
  );
}
