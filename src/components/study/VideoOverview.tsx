'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Play, Pause, SkipBack, SkipForward, Maximize2, Captions } from 'lucide-react';
import type { ParsedObsidianNote } from '@/types/obsidian';
import { useLanguage } from '@/lib/i18n/useLanguage';
import { studySource, callTools, pdfUrlOf, pcmToWavUrl, idbGet, idbSet } from '@/lib/study/source';
import { renderPdfPage } from '@/lib/library/actions';
import StudyRange from './StudyRange';

type Slide = {
  kind: 'title' | 'points' | 'number' | 'quote' | 'figure' | 'compare';
  heading?: string; points?: string[]; big?: string; label?: string; page?: number | null; narration: string;
  left?: { title?: string; points?: string[] }; right?: { title?: string; points?: string[] };
};
type Video = { title: string; slides: Slide[]; isArabic: boolean; voice: string };
type Saved = Video & { audio: ({ pcm: string; rate: number } | null)[] };

const VOICES = [
  { id: 'Charon', en: 'Calm male', ar: 'رجالي هادي' },
  { id: 'Kore', en: 'Clear female', ar: 'نسائي واضح' },
  { id: 'Puck', en: 'Lively male', ar: 'رجالي حيوي' },
  { id: 'Aoede', en: 'Warm female', ar: 'نسائي دافي' },
];

/** A narrated, animated slide video of a document, like NotebookLM's video overview. */
export default function VideoOverview({ note }: { note: ParsedObsidianNote }) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const path = note.relativePath || note.id;
  const pdfUrl = pdfUrlOf(note);
  const storeKey = `video_v1_${path}`;

  const [view, setView] = useState<'setup' | 'making' | 'player'>('setup');
  const [lang, setLang] = useState<'auto' | 'ar' | 'en'>('auto');
  const [slidesN, setSlidesN] = useState(8);
  const [voice, setVoice] = useState('Charon');
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState({ step: '', done: 0, total: 0 });
  const [video, setVideo] = useState<Video | null>(null);
  const [audioUrls, setAudioUrls] = useState<(string | null)[]>([]);
  const [hasSaved, setHasSaved] = useState(false);

  useEffect(() => { idbGet<Saved>(storeKey).then(s => setHasSaved(!!s)); }, [storeKey]);

  const openSaved = async () => {
    const s = await idbGet<Saved>(storeKey); if (!s) return;
    setVideo(s); setAudioUrls(s.audio.map(a => (a ? pcmToWavUrl(a.pcm, a.rate) : null))); setView('player');
  };

  const make = async () => {
    setView('making'); setError('');
    try {
      setProgress({ step: L('Reading the document', 'جارٍ قراءة الملف'), done: 0, total: 0 });
      const src = await studySource(note, range);
      setProgress({ step: L('Writing the script', 'جارٍ كتابة السكربت'), done: 0, total: 0 });
      const { video: v } = await callTools<{ video: { title: string; slides: Slide[]; isArabic: boolean } }>({
        action: 'video', title: note.title, text: src.text, pdfUrl: src.pdfUrl, slides: slidesN, custom: custom.trim() || undefined,
        pageFrom: range?.from, pageTo: range?.to, language: lang === 'auto' ? undefined : lang,
      });
      const audio: Saved['audio'] = [];
      for (let i = 0; i < v.slides.length; i++) {
        setProgress({ step: L('Recording the narration', 'جارٍ تسجيل الصوت'), done: i, total: v.slides.length });
        try {
          const a = await callTools<{ pcmBase64: string; sampleRate: number }>({
            action: 'tts', text: v.slides[i].narration, voice,
            style: v.isArabic ? 'اقرأ هذا بصوت معلّم دافئ وواضح يشرح لطالب، بسرعة طبيعية' : undefined,
          });
          audio.push({ pcm: a.pcmBase64, rate: a.sampleRate });
        } catch { audio.push(null); } // that slide falls back to the browser voice
      }
      const saved: Saved = { ...v, voice, audio };
      await idbSet(storeKey, saved); setHasSaved(true);
      setVideo(saved); setAudioUrls(audio.map(a => (a ? pcmToWavUrl(a.pcm, a.rate) : null))); setView('player');
    } catch (e: any) { setError(e.message || String(e)); setView('setup'); }
  };

  if (view === 'making') return (
    <div className="qz-state" role="status">
      <Loader2 size={22} className="animate-spin" />
      <h2>{progress.step}</h2>
      {progress.total > 0 && <><div className="vo-bar"><i style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div><p>{L(`Slide ${progress.done + 1} of ${progress.total}`, `الشريحة ${progress.done + 1} من ${progress.total}`)}</p></>}
    </div>
  );

  if (view === 'player' && video) return <VideoPlayer video={video} audioUrls={audioUrls} pdfUrl={pdfUrl} isAr={isAr} onBack={() => setView('setup')} />;

  return (
    <form className="qz-setup" dir={isAr ? 'rtl' : 'ltr'} onSubmit={e => { e.preventDefault(); make(); }}>
      <h2>{L('Video overview', 'فيديو شرح')}</h2>
      <p className="qz-setup-doc" dir="auto">{note.title.replace(/\.pdf$/i, '')}</p>
      <p className="qz-note">{L('A short narrated video with animated slides that explains the document. Uses your Gemini key.', 'فيديو قصير بصوت يشرح الملف مع شرائح متحركة. بيستخدم مفتاح Gemini تبعك.')}</p>
      {error && <p className="fc-error" role="alert">{error}</p>}
      {hasSaved && <div className="qz-row" style={{ justifyContent: 'flex-start' }}><button type="button" className="vs-btn" onClick={openSaved}><Play size={14} /> {L('Watch the last video', 'شغّل آخر فيديو')}</button></div>}
      <fieldset>
        <legend>{L('Language', 'اللغة')}</legend>
        <div className="tk-seg" role="radiogroup">
          {([['auto', L("Document's language", 'لغة الملف')], ['ar', 'العربية'], ['en', 'English']] as const).map(([k, l]) => (
            <button type="button" key={k} role="radio" aria-checked={lang === k} className={lang === k ? 'is-on is-plain' : ''} onClick={() => setLang(k)}>{l}</button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{L('Length', 'الطول')}</legend>
        <div className="qz-chips">
          {[[5, L('Short', 'قصير')], [8, L('Medium', 'متوسط')], [12, L('Long', 'طويل')]].map(([n, l]) => (
            <button type="button" key={n as number} aria-pressed={slidesN === n} className={`qz-chip-wide ${slidesN === n ? 'is-on' : ''}`} onClick={() => setSlidesN(n as number)}>{l as string} · {n} {L('slides', 'شرائح')}</button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{L('Voice', 'الصوت')}</legend>
        <div className="qz-chips">{VOICES.map(v => <button type="button" key={v.id} aria-pressed={voice === v.id} className={`qz-chip-wide ${voice === v.id ? 'is-on' : ''}`} onClick={() => setVoice(v.id)}>{isAr ? v.ar : v.en}</button>)}</div>
      </fieldset>
      <StudyRange pdfUrl={pdfUrl} value={range} onChange={setRange} isAr={isAr} />
      <fieldset>
        <legend>{L('Instructions (optional)', 'طلب خاص (اختياري)')}</legend>
        <textarea dir="auto" rows={2} value={custom} onChange={e => setCustom(e.target.value)} placeholder={L('e.g. explain it like I am revising the night before', 'مثلاً: اشرحلي كأني بدرس ليلة الامتحان')} />
      </fieldset>
      <div className="qz-row"><button type="submit" className="vs-btn is-primary">{L('Make the video', 'اعمل الفيديو')}</button></div>
    </form>
  );
}

function VideoPlayer({ video, audioUrls, pdfUrl, isAr, onBack }: { video: Video; audioUrls: (string | null)[]; pdfUrl?: string; isAr: boolean; onBack: () => void }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [pageImg, setPageImg] = useState<Record<number, string>>({});
  const audio = useRef<HTMLAudioElement | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slide = video.slides[i];
  const rtl = video.isArabic;

  // Pictures for "figure" slides.
  useEffect(() => {
    if (!pdfUrl) return;
    video.slides.forEach(s => { const p = Number(s.page); if (s.kind === 'figure' && p > 0 && !pageImg[p]) renderPdfPage(pdfUrl, p, 1100).then(d => setPageImg(m => ({ ...m, [p]: d }))).catch(() => {}); });
  }, [pdfUrl, video]);

  const stopAll = () => { audio.current?.pause(); if (timer.current) clearTimeout(timer.current); if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); };
  const next = useCallback(() => setI(n => { if (n + 1 >= video.slides.length) { setPlaying(false); return n; } return n + 1; }), [video.slides.length]);

  // Play this slide's narration; move on when it ends.
  useEffect(() => {
    stopAll();
    if (!playing) return;
    const url = audioUrls[i];
    if (url) {
      const a = new Audio(url); audio.current = a;
      a.onended = () => { timer.current = setTimeout(next, 450); };
      a.play().catch(() => setPlaying(false));
    } else if (typeof speechSynthesis !== 'undefined') {
      const u = new SpeechSynthesisUtterance(slide.narration); u.lang = rtl ? 'ar' : 'en';
      u.onend = () => { timer.current = setTimeout(next, 450); };
      speechSynthesis.speak(u);
    } else {
      timer.current = setTimeout(next, Math.max(4000, slide.narration.split(/\s+/).length * 380));
    }
    return stopAll;
  }, [i, playing]);

  useEffect(() => () => stopAll(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea')) return;
      if (e.key === ' ') { e.preventDefault(); setPlaying(p => !p); }
      const fwd = (e.key === 'ArrowRight') !== rtl; // in Arabic, left arrow goes forward
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') setI(n => Math.max(0, Math.min(video.slides.length - 1, n + (fwd ? 1 : -1))));
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [rtl, video.slides.length]);

  const list = (pts?: string[]) => <ul className="vo-points">{(pts || []).map((p, k) => <li key={k} style={{ animationDelay: `${0.35 + k * 0.45}s` }}>{p}</li>)}</ul>;

  return (
    <div className="vo">
      <div className="vo-top"><button className="qz-link" onClick={() => { stopAll(); onBack(); }}>{L('New video', 'فيديو جديد')}</button><span className="qz-summary" dir="auto">{video.title}</span></div>
      <div ref={stage} className={`vo-stage kind-${slide.kind}`} dir={rtl ? 'rtl' : 'ltr'} onClick={() => setPlaying(p => !p)}>
        <div key={i} className="vo-slide">
          <span className="vo-count">{i + 1} / {video.slides.length}</span>
          {slide.kind === 'title' && <><h1 className="vo-title">{slide.heading || video.title}</h1>{slide.points?.[0] && <p className="vo-sub">{slide.points[0]}</p>}</>}
          {slide.kind === 'points' && <><h2 className="vo-h">{slide.heading}</h2>{list(slide.points)}</>}
          {slide.kind === 'number' && <><div className="vo-big">{slide.big}</div><p className="vo-label">{slide.label || slide.heading}</p></>}
          {slide.kind === 'quote' && <><blockquote className="vo-quote">{slide.big || slide.points?.[0] || slide.heading}</blockquote>{slide.heading && slide.big && <p className="vo-label">{slide.heading}</p>}</>}
          {slide.kind === 'figure' && <><h2 className="vo-h">{slide.heading}</h2>{pageImg[Number(slide.page)] ? <img className="vo-fig" src={pageImg[Number(slide.page)]} alt={slide.heading || ''} /> : list(slide.points)}</>}
          {slide.kind === 'compare' && <><h2 className="vo-h">{slide.heading}</h2><div className="vo-compare"><div><h3>{slide.left?.title}</h3>{list(slide.left?.points)}</div><div><h3>{slide.right?.title}</h3>{list(slide.right?.points)}</div></div></>}
        </div>
        {captions && playing && <p className="vo-cap" dir="auto">{slide.narration}</p>}
        {!playing && <span className="vo-playhint"><Play size={34} /></span>}
        <div className="vo-progress"><i style={{ width: `${((i + 1) / video.slides.length) * 100}%` }} /></div>
      </div>
      <div className="vo-controls">
        <button className="vs-btn" onClick={() => setI(n => Math.max(0, n - 1))} aria-label={L('Previous slide', 'الشريحة السابقة')}><SkipBack size={15} /></button>
        <button className="vs-btn is-primary" onClick={() => setPlaying(p => !p)}>{playing ? <><Pause size={15} /> {L('Pause', 'إيقاف')}</> : <><Play size={15} /> {L('Play', 'تشغيل')}</>}</button>
        <button className="vs-btn" onClick={() => setI(n => Math.min(video.slides.length - 1, n + 1))} aria-label={L('Next slide', 'الشريحة التالية')}><SkipForward size={15} /></button>
        <button className={`vs-btn ${captions ? 'is-on' : ''}`} onClick={() => setCaptions(c => !c)} aria-pressed={captions} aria-label={L('Captions', 'الترجمة')}><Captions size={15} /></button>
        <button className="vs-btn" onClick={() => stage.current?.requestFullscreen?.()} aria-label={L('Full screen', 'ملء الشاشة')}><Maximize2 size={15} /></button>
        {audioUrls.some(u => !u) && <span className="qz-note">{L('Some slides use your browser voice.', 'بعض الشرائح بصوت المتصفح.')}</span>}
      </div>
    </div>
  );
}
