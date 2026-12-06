'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Loader2, RotateCcw, FileText, Globe, UserRound, Square, Cpu, ChevronDown, Check, Download, Eye } from 'lucide-react';
import type { ObsidianNoteSummary, ParsedObsidianNote } from '@/types/obsidian';
import { useLanguage } from '@/lib/i18n/useLanguage';
import { aiSettings } from '@/lib/study/source';
import { isSheet, sheetInfo, sheetAsChat, printSheet, previewSheet, answerAsSheet } from '@/lib/study/sheetPdf';
import { loadTutorSources, type TutorRef } from '@/lib/study/chatSources';

type WebSrc = { n: number; title: string; url: string };
type Msg = { role: 'user' | 'ai'; text: string; error?: boolean; web?: WebSrc[]; notes?: string[] };
type Status = { s: 'reading' | 'thinking' | 'searching' | 'writing' | 'waiting'; q?: string; title?: string } | null;

type Props = {
  /** Where the conversation is saved, e.g. "doc:History/x.pdf.md" or "folder:History". */
  scopeKey: string;
  /** Shown in the header: the document or folder name. */
  scopeLabel: string;
  notes: (ObsidianNoteSummary | ParsedObsidianNote)[];
  /** The Gemini key from the account; the browser copy is only a fallback. */
  apiKey?: string;
  onOpenSource?: (path: string, page: number) => void;
  /** A question sent from outside (e.g. the PDF viewer's "Ask about this page"); a new id sends it. */
  pending?: { id: number; text: string } | null;
  /** Hide the big header when the chat sits inside a narrow side panel. */
  compact?: boolean;
};

const store = {
  get: <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set: (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } },
};
const PROFILE_KEY = 'vt_tutor_profile';
const WEB_KEY = 'vt_tutor_web';
const MODEL_KEY = 'vt_tutor_model';
/** Free Gemini models the tutor can use. If the chosen one is busy, the tutor still falls back to the others. */
const MODELS = [
  { id: '', en: 'Auto', ar: 'تلقائي' },
  { id: 'gemini-3.8-flash', en: '3.8 Flash', ar: '3.8 Flash' },
  { id: 'gemini-3.6-flash', en: '3.6 Flash', ar: '3.6 Flash' },
  { id: 'gemini-3.5-flash-lite', en: '3.5 Flash-Lite (fast)', ar: '3.5 Flash-Lite (سريع)' },
];
const keyTail = (k: string) => k.slice(-6);

/** A tutor over the student's documents: reads the real PDFs, explains beyond them, searches the web when needed. */
export default function StudyChat({ scopeKey, scopeLabel, notes, apiKey, onOpenSource, pending, compact }: Props) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const version = notes.map(n => `${n.relativePath}@${(n as ObsidianNoteSummary).lastModifiedMs || 0}`).join('|');
  const msgKey = `vt_chat_v2_${scopeKey}`;

  const [refs, setRefs] = useState<TutorRef[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [web, setWeb] = useState(true);
  const [model, setModel] = useState('');
  const [modelOpen, setModelOpen] = useState(false);
  const modelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!modelOpen) return;
    const close = (e: Event) => { if (!modelRef.current?.contains(e.target as Node)) setModelOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setModelOpen(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [modelOpen]);
  useEffect(() => { setModel(store.get<string>(MODEL_KEY, '')); }, []);
  const [profile, setProfile] = useState('');
  const [showProfile, setShowProfile] = useState(false);
  const offKey = `vt_chat_off_${scopeKey}`;
  const [off, setOff] = useState<string[]>([]);
  useEffect(() => { setOff(store.get<string[]>(offKey, [])); }, [offKey]);
  const toggleFile = (path: string) => setOff(o => { const n = o.includes(path) ? o.filter(x => x !== path) : [...o, path]; store.set(offKey, n); return n; });
  const active = useMemo(() => (refs || []).filter(r => !off.includes(r.path)), [refs, off]);
  const endRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!busy) { setElapsed(0); return; }
    const t0 = Date.now();
    const id = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, [busy]);

  useEffect(() => {
    setMessages(store.get<Msg[]>(msgKey, []));
    setWeb(store.get<boolean>(WEB_KEY, true));
    setProfile(store.get<string>(PROFILE_KEY, ''));
  }, [msgKey]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, status]);

  useEffect(() => {
    let alive = true;
    setRefs(null); setLoadError('');
    loadTutorSources(notes)
      .then(r => { if (alive) { setRefs(r); if (notes.length && !r.length) setLoadError(L('These documents have nothing readable yet.', 'هالملفات ما فيها إشي مقروء لسا.')); } })
      .catch(e => alive && setLoadError(String(e?.message || e)));
    return () => { alive = false; };
  }, [version]);

  const key = (apiKey || '').trim() || aiSettings().apiKey;

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy || !refs) return;
    const history = messages.filter(m => !m.error && m.text).map(m => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text }));
    const base: Msg[] = [...messages, { role: 'user', text: question }];
    let answer: Msg = { role: 'ai', text: '' };
    const show = () => setMessages([...base, { ...answer }]);
    setMessages(base); setInput(''); setBusy(true); setStatus({ s: 'thinking' });
    if (boxRef.current) boxRef.current.style.height = 'auto';

    const sources = active.map(r => {
      if (r.kind !== 'pdf') return r;
      const cached = store.get<{ uri: string; exp: number; k: string } | null>(`vt_gfile_${r.path}`, null);
      const fresh = cached && cached.exp > Date.now() + 3600e3 && cached.k === keyTail(key) ? cached.uri : undefined;
      return { ...r, fileUri: fresh };
    });

    const ctrl = new AbortController(); abortRef.current = ctrl;
    try {
      const res = await fetch('/api/study/tutor', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ apiKey: key, model: model || undefined, language: locale, profile, web, sources, history, question }),
      });
      if (!res.body) throw new Error(`Request failed (${res.status})`);
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, i).replace(/^data:\s?/, ''); buf = buf.slice(i + 2);
          let e: any; try { e = JSON.parse(line); } catch { continue; }
          if (e.t === 'status') setStatus({ s: e.s, q: e.q, title: e.title });
          else if (e.t === 'text') { answer.text += e.v; show(); }
          else if (e.t === 'reset') { answer = { role: 'ai', text: '', notes: answer.notes }; show(); }
          else if (e.t === 'web') { answer.web = [...(answer.web || []), ...e.sources]; show(); }
          else if (e.t === 'note') { answer.notes = [...(answer.notes || []), e.v]; show(); }
          else if (e.t === 'file') store.set(`vt_gfile_${e.path}`, { uri: e.uri, exp: e.exp, k: keyTail(key) });
          else if (e.t === 'error') { answer = { role: 'ai', text: answer.text ? `${answer.text}\n\n${e.message}` : e.message, error: !answer.text }; show(); }
        }
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') answer = { role: 'ai', text: e?.message || String(e), error: true };
    } finally {
      if (!answer.text && !answer.error) answer = { role: 'ai', text: L('No answer came back. Try again.', 'ما رجع جواب. جرب كمان مرة.'), error: true };
      const final = [...base, answer];
      setMessages(final); store.set(msgKey, final.slice(-40));
      setBusy(false); setStatus(null); abortRef.current = null;
      boxRef.current?.focus();
    }
  };

  const sentRef = useRef(0);
  useEffect(() => {
    if (!pending || pending.id === sentRef.current || !refs || busy) return;
    sentRef.current = pending.id;
    ask(pending.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.id, refs, busy]);

  const multi = active.length > 1;
  const openCite = (src: number, page: number) => {
    const s = active[Math.max(0, src - 1)];
    if (s && onOpenSource) onOpenSource(s.path, page);
  };

  const starters = refs?.length
    ? [L('Explain the main ideas to me', 'اشرحلي أهم الأفكار'), L('Quiz me, one question at a time', 'اختبرني سؤال سؤال'), L('What matters most for the exam?', 'شو أهم إشي للامتحان؟'), L('Make me a study plan for this', 'اعملي خطة دراسة لهاد')]
    : [L('Help me plan my study week', 'ساعدني أخطط أسبوع دراستي')];

  const statusText = status && (
    status.s === 'waiting' ? L(`Gemini is busy (free limit). Waiting ${status.q}s, then trying again…`, `Gemini مشغول (الحد المجاني). عم يستنى ${status.q} ثانية ويرجع يحاول…`) :
    status.s === 'reading' ? L(`Reading “${status.title}”…`, `عم يقرأ «${status.title}»…`) :
    status.s === 'searching' ? L(`Searching the web: ${status.q}`, `عم يبحث بالإنترنت: ${status.q}`) :
    status.s === 'thinking' ? L('Thinking…', 'عم يفكر…') : null);

  return (
    <div className="ch">
      <header className={`ch-head ${compact ? 'is-compact' : ''}`}>
        <div>
          <h2 dir="auto">{scopeLabel}</h2>
          <p className="qz-note">{refs ? L(`${active.length} of ${refs.length} ${refs.length === 1 ? 'file' : 'files'} on · your tutor`, `${active.length} من ${refs.length} ${refs.length === 1 ? 'ملف' : 'ملفات'} شغّالة · مدرّسك الخاص`) : L('Getting your files…', 'عم يجهّز ملفاتك…')}</p>
        </div>
        <div className="ch-tools">
          <button className={`ch-tool ${web ? 'is-on' : ''}`} onClick={() => { setWeb(!web); store.set(WEB_KEY, !web); }} title={L('Web search', 'البحث بالإنترنت')} aria-pressed={web}>
            <Globe size={14} /> <span className="ch-tool-l">{L('Web', 'إنترنت')}</span>
          </button>
          <div className="ch-model" ref={modelRef}>
            <button type="button" className={`ch-tool ${modelOpen ? 'is-on' : ''}`} onClick={() => setModelOpen(v => !v)} aria-haspopup="listbox" aria-expanded={modelOpen} title={L('Model', 'الموديل')}>
              <Cpu size={14} /> {L((MODELS.find(m => m.id === model) || MODELS[0]).en, (MODELS.find(m => m.id === model) || MODELS[0]).ar)} <ChevronDown size={13} />
            </button>
            {modelOpen && (
              <div className="ch-model-menu" role="listbox">
                {MODELS.map(m => (
                  <button key={m.id} type="button" role="option" aria-selected={m.id === model} className={m.id === model ? 'is-on' : ''}
                    onClick={() => { setModel(m.id); store.set(MODEL_KEY, m.id); setModelOpen(false); }}>
                    <span>{L(m.en, m.ar)}</span>{m.id === model && <Check size={13} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button className={`ch-tool ${showProfile ? 'is-on' : ''}`} onClick={() => setShowProfile(!showProfile)} title={L('About me', 'عنّي')}>
            <UserRound size={14} /> <span className="ch-tool-l">{L('About me', 'عنّي')}</span>
          </button>
          {messages.length > 0 && <button className="ch-tool" onClick={() => { setMessages([]); store.set(msgKey, []); }}><RotateCcw size={13} /> <span className="ch-tool-l">{L('New', 'جديدة')}</span></button>}
        </div>
      </header>

      {showProfile && (
        <div className="ch-profile">
          <label dir="auto">{L('Tell your tutor about you. It reads this before every answer.', 'عرّف المدرّس عليك. بيقرأها قبل كل جواب.')}</label>
          <textarea dir="auto" rows={3} value={profile} onChange={e => { setProfile(e.target.value); store.set(PROFILE_KEY, e.target.value); }}
            placeholder={L('e.g. Jordanian Tawjihi, 2009 generation, Technology + Business track. Arabic exam on Sunday, units 1, 2, 4, 5. Grammar is fine, texts are weak.', 'مثلًا: توجيهي أردني جيل 2009، فرع تكنولوجيا وأعمال. امتحان العربي الأحد، الوحدات ١ و٢ و٤ و٥. القواعد منيحة، النصوص ضعيفة.')} />
        </div>
      )}

      <div className="ch-scroll">
        {loadError && <p className="fc-error" role="alert">{loadError}</p>}
        {refs && refs.length > 0 && (
          <div className="ch-sources">
            {refs.map(s => {
              const on = !off.includes(s.path);
              const n = active.findIndex(a => a.path === s.path) + 1;
              return (
                <button key={s.path} type="button" className={`ch-src ${on ? '' : 'is-off'}`} dir="auto" aria-pressed={on} disabled={busy}
                  onClick={() => toggleFile(s.path)} title={on ? L('On: click to leave this file out', 'شغّال: اضغط لتطفيه') : L('Off: click to use this file', 'مطفي: اضغط لتشغّله')}>
                  <b>{on ? n : '–'}</b><FileText size={12} />{s.title}
                </button>
              );
            })}
            {refs.length > 1 && <span className="ch-src-hint">{L('Tap a file to turn it on or off', 'اضغط على الملف لتشغّله أو تطفيه')}</span>}
          </div>
        )}

        {messages.length === 0 && refs && (
          <div className="ch-overview">
            <p dir="auto">{refs.length
              ? L('I read your files as real pages, explain beyond them, and search the web when it helps. Ask anything, or start here:', 'بقرأ ملفاتك صفحة صفحة، وبشرحلك أكثر منها، وببحث بالإنترنت لما بيلزم. اسأل أي إشي، أو ابدأ من هون:')
              : L('No files here yet. I can still help.', 'ما في ملفات هون لسا، بس بقدر أساعدك.')}</p>
            <div className="ch-suggest">{starters.map(q => <button key={q} dir="auto" onClick={() => ask(q)}>{q}</button>)}</div>
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`ch-msg is-${m.role} ${m.error ? 'is-error' : ''}`}>
            {m.role === 'user' ? <p dir="auto">{m.text}</p> : (
              <>
                {m.notes?.map((n, ni) => <p key={ni} className="ch-note" dir="auto">{n}</p>)}
                {m.text && (isSheet(m.text)
                  ? <SheetCard text={m.text} writing={busy && i === messages.length - 1} isAr={isAr} render={t => <Answer text={t} multi={multi} refs={active} web={m.web || []} onCite={openCite} isAr={isAr} />} />
                  : <Answer text={m.text} multi={multi} refs={active} web={m.web || []} onCite={openCite} isAr={isAr} />)}
                {!!m.web?.length && (
                  <div className="ch-web" dir="auto">
                    {m.web.map(w => <a key={w.n} href={w.url} target="_blank" rel="noreferrer"><b>w{w.n}</b>{w.title}</a>)}
                  </div>
                )}
                {!m.error && !isSheet(m.text) && m.text.length > 300 && !(busy && i === messages.length - 1) && (
                  <div className="ch-actions">
                    <button type="button" onClick={() => printSheet(answerAsSheet(m.text, messages[i - 1]?.text || scopeLabel))}><Download size={13} /> {L('Save as PDF', 'حفظ PDF')}</button>
                    <button type="button" onClick={() => previewSheet(answerAsSheet(m.text, messages[i - 1]?.text || scopeLabel))}><Eye size={13} /> {L('Preview', 'معاينة')}</button>
                  </div>
                )}
              </>
            )}
          </div>
        ))}
        {busy && statusText && (
          <div className="ch-status" role="status">
            {status?.s === 'searching' ? <Globe size={14} /> : <Loader2 size={14} className="animate-spin" />}
            <span dir="auto">{statusText}{elapsed >= 8 ? ` · ${elapsed}${isAr ? ' ث' : 's'}` : ''}</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form className="ch-input" onSubmit={e => { e.preventDefault(); ask(input); }}>
        <textarea ref={boxRef} dir="auto" rows={1} value={input} disabled={!refs}
          placeholder={L('Ask, or say “quiz me”…', 'اسأل، أو قول «اختبرني»…')}
          onChange={e => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`; }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input); } }} />
        {busy
          ? <button type="button" onClick={() => abortRef.current?.abort()} aria-label={L('Stop', 'وقّف')}><Square size={14} /></button>
          : <button type="submit" disabled={!input.trim() || !refs} aria-label={L('Send', 'إرسال')}><ArrowUp size={17} /></button>}
      </form>
    </div>
  );
}

/** Renders an answer: paragraphs, lists, bold, headings, tables, page citations and web citations. */
function Answer({ text, multi, refs, web, onCite, isAr }: { text: string; multi: boolean; refs: TutorRef[]; web: WebSrc[]; onCite: (src: number, page: number) => void; isAr: boolean }) {
  const blocks = useMemo(() => text.replace(/\r/g, '').split(/\n{2,}/), [text]);
  const inline = (s: string, key: string) => {
    const out: React.ReactNode[] = [];
    const re = /\[\[w(\d+)\]\]|\[\[(?:(\d+)\s*[:·]\s*)?(\d+)\]\]|\*\*([^*]+)\*\*/g;
    let last = 0, m: RegExpExecArray | null, k = 0;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push(s.slice(last, m.index));
      if (m[4]) out.push(<strong key={`${key}b${k++}`}>{m[4]}</strong>);
      else if (m[1]) {
        const w = web.find(x => x.n === Number(m![1]));
        out.push(w
          ? <a key={`${key}w${k++}`} className="ch-cite is-web" href={w.url} target="_blank" rel="noreferrer" title={w.title}>w{w.n}</a>
          : <span key={`${key}w${k++}`} className="ch-cite is-web">w{m[1]}</span>);
      } else {
        const src = m[2] ? Number(m[2]) : 1, page = Number(m[3]);
        const title = refs[src - 1]?.title || '';
        out.push(<button key={`${key}c${k++}`} className="ch-cite" title={`${title} · ${isAr ? 'صفحة' : 'page'} ${page}`} onClick={() => onCite(src, page)}>{multi ? `${src}·${page}` : page}</button>);
      }
      last = re.lastIndex;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  };
  return (
    <div className="ch-answer" dir="auto">
      {blocks.map((b, bi) => {
        const lines = b.split('\n').filter(l => l.trim());
        if (!lines.length) return null;
        if (lines.length > 1 && lines.every(l => l.trim().startsWith('|'))) {
          const rows = lines.filter(l => !/^\s*\|?\s*:?-{2,}/.test(l)).map(l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
          return <div key={bi} className="ch-table"><table><tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => ri === 0 ? <th key={ci}>{inline(c, `${bi}${ri}${ci}`)}</th> : <td key={ci}>{inline(c, `${bi}${ri}${ci}`)}</td>)}</tr>)}</tbody></table></div>;
        }
        const head = /^#{1,4}\s/.test(lines[0]) ? lines[0].replace(/^#+\s*/, '') : null;
        const rest = head ? lines.slice(1) : lines;
        const isList = rest.length > 0 && rest.every(l => /^\s*([-•*]|\d+[.)])\s+/.test(l));
        const body = !rest.length ? null : isList ? (() => {
          const ordered = /^\s*\d/.test(rest[0]);
          const items = rest.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-•*]|\d+[.)])\s+/, ''), `${bi}${li}`)}</li>);
          return ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
        })() : <p>{rest.map((l, li) => <React.Fragment key={li}>{li > 0 && <br />}{inline(l, `${bi}${li}`)}</React.Fragment>)}</p>;
        return <React.Fragment key={bi}>{head && <h4>{inline(head, `${bi}h`)}</h4>}{body}</React.Fragment>;
      })}
    </div>
  );
}

/** A revision sheet the tutor wrote: shown as a card with its sections, printed as a PDF. */
function SheetCard({ text, writing, isAr, render }: { text: string; writing: boolean; isAr: boolean; render: (t: string) => React.ReactNode }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const info = useMemo(() => sheetInfo(text), [text]);
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  return (
    <div className="ch-sheet" dir="auto">
      <div className="ch-sheet-top">
        <FileText size={30} strokeWidth={1.5} />
        <div>
          <b>{info.title || L('Study sheet', 'ورقة مراجعة')}</b>
          <span>{writing ? L(`Writing… ${info.sections.length} sections so far`, `عم يكتب… ${info.sections.length} أقسام لهلأ`) : L(`${info.sections.length} sections · ready to print`, `${info.sections.length} أقسام · جاهزة للطباعة`)}</span>
        </div>
      </div>
      {info.sections.length > 0 && <ol className="ch-sheet-toc">{info.sections.map((s, i) => <li key={i}>{s}</li>)}</ol>}
      <div className="ch-sheet-actions">
        <button type="button" className="ch-sheet-main" disabled={writing || printing} onClick={async () => { setPrinting(true); try { await printSheet(text); } finally { setPrinting(false); } }}>
          {printing ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} {L('Save as PDF', 'حفظ PDF')}
        </button>
        <button type="button" disabled={writing} onClick={() => previewSheet(text)}><Eye size={14} /> {L('Preview', 'معاينة')}</button>
        <button type="button" onClick={() => setOpen(v => !v)}>{open ? L('Hide text', 'خبّي النص') : L('Read here', 'اقرأ هون')}</button>
      </div>
      {open && render(sheetAsChat(text))}
    </div>
  );
}
