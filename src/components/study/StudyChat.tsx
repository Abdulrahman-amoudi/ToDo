'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Loader2, FileText, Globe, UserRound, Square, ChevronDown, Check, Download, Eye, Copy, RefreshCw, Paperclip, X, MessageSquarePlus, History, SlidersHorizontal, Trash2, Files, Pencil } from 'lucide-react';
import type { ObsidianNoteSummary, ParsedObsidianNote } from '@/types/obsidian';
import { useLanguage } from '@/lib/i18n/useLanguage';
import { aiSettings } from '@/lib/study/source';
import { isSheet, sheetInfo, sheetAsChat, printSheet, previewSheet, answerAsSheet, sheetStyle, setSheetKey } from '@/lib/study/sheetPdf';
import type { SheetStyle } from '@/lib/study/sheetPdf';
import { loadTutorSources, type TutorRef } from '@/lib/study/chatSources';

type WebSrc = { n: number; title: string; url: string };
type Msg = { role: 'user' | 'ai'; text: string; error?: boolean; web?: WebSrc[]; notes?: string[]; files?: string[]; thumbs?: Thumb[]; videos?: Yt[] };
type Yt = { id: string; title: string; channel: string; duration: string; views: string; published: string };
type Thumb = { name: string; src?: string; pdf?: boolean };
type Attach = { mime: string; data: string; name: string; thumb?: string };

/** A small JPEG of a photo or of a PDF's first page, small enough to keep with the chat. */
async function makeThumb(f: File): Promise<string | undefined> {
  try {
    let src: CanvasImageSource, w: number, h: number;
    if (f.type === 'application/pdf') {
      const { pdfjs } = await import('react-pdf');
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      const page = await pdf.getPage(1);
      const vp = page.getViewport({ scale: 360 / page.getViewport({ scale: 1 }).width });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d')!, viewport: vp } as any).promise;
      src = c; w = c.width; h = c.height;
    } else {
      const bmp = await createImageBitmap(f); src = bmp; w = bmp.width; h = bmp.height;
    }
    const k = Math.min(1, 360 / Math.max(w, h));
    const out = document.createElement('canvas'); out.width = Math.round(w * k); out.height = Math.round(h * k);
    const ctx = out.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0, out.width, out.height);
    return out.toDataURL('image/jpeg', 0.72);
  } catch { return undefined; }
}
type ChatMeta = { id: string; title: string; at: number; named?: boolean };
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
const STYLE_KEY = 'vt_sheet_style';
const STYLES: { id: SheetStyle; en: string; ar: string; dEn: string; dAr: string }[] = [
  { id: 'classic', en: 'Study notes', ar: 'شرح كامل', dEn: 'Full explanation, tables and boxes', dAr: 'شرح كامل مع جداول وصناديق' },
  { id: 'sketch', en: 'Sketch notes', ar: 'دفتر مرسوم', dEn: 'Notebook paper with hand-drawn diagrams', dAr: 'ورق دفتر ورسومات بخط اليد' },
  { id: 'qbank', en: 'Question bank', ar: 'بنك أسئلة', dEn: 'Exam paper, answer table after each topic', dAr: 'ورقة امتحان وجدول إجابات بعد كل درس' },
  { id: 'cheat', en: 'Cheat sheet', ar: 'ملخص مكثف', dEn: 'Two dense columns, 1–2 pages', dAr: 'عمودين مضغوطين، صفحة أو صفحتين' },
  { id: 'mindmap', en: 'Mind maps', ar: 'خرائط ذهنية', dEn: 'A map of the whole unit, then one per topic', dAr: 'خريطة للوحدة كاملة وخريطة لكل درس' },
];

export default function StudyChat({ scopeKey, scopeLabel, notes, apiKey, onOpenSource, pending, compact }: Props) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const version = notes.map(n => `${n.relativePath}@${(n as ObsidianNoteSummary).lastModifiedMs || 0}`).join('|');
  useEffect(() => { setSheetKey((apiKey || '').trim() || aiSettings().apiKey); }, [apiKey]);
  const idxKey = `vt_chatidx_${scopeKey}`;
  const [chatId, setChatId] = useState('main');
  const [chats, setChats] = useState<ChatMeta[]>([]);
  useEffect(() => { const list = store.get<ChatMeta[]>(idxKey, []); setChats(list); setChatId(list[0]?.id || 'main'); }, [idxKey]);
  const msgKey = chatId === 'main' ? `vt_chat_v2_${scopeKey}` : `vt_chat_v2_${scopeKey}#${chatId}`;
  const [menu, setMenu] = useState<'' | 'files' | 'chats' | 'settings'>('');
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(''); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(''); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [menu]);
  const [attach, setAttach] = useState<Attach[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(-1);
  const [pdfStyle, setPdfStyle] = useState<SheetStyle>(() => { const v = store.get<string>(STYLE_KEY, 'classic'); return (v === 'visual' ? 'sketch' : STYLES.some(x => x.id === v) ? v : 'classic') as SheetStyle; });
  const styleRef = useRef(pdfStyle);
  const pickStyle = (v: SheetStyle) => { setPdfStyle(v); styleRef.current = v; store.set(STYLE_KEY, v); };
  const [viewer, setViewer] = useState<Thumb | null>(null);

  const [refs, setRefs] = useState<TutorRef[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [web, setWeb] = useState(true);
  const [model, setModel] = useState('');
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

  /** Saves a chat and keeps the chats list (title = first question, newest first) in step. */
  const persist = (list: Msg[]) => {
    store.set(msgKey, list.slice(-40));
    const first = list.find(m => m.role === 'user')?.text || '';
    if (!first) return;
    setChats(cs => { const old = cs.find(c => c.id === chatId); const next = [{ id: chatId, title: old?.named ? old.title : first.slice(0, 60), named: old?.named, at: Date.now() }, ...cs.filter(c => c.id !== chatId)].slice(0, 30); store.set(idxKey, next); return next; });
  };
  const newChat = () => { if (busy) return; setChatId(Date.now().toString(36)); setMessages([]); setMenu(''); setAttach([]); };
  const [renaming, setRenaming] = useState<{ id: string; v: string } | null>(null);
  const renameChat = (id: string, title: string) => {
    const t = title.trim().slice(0, 80);
    setRenaming(null);
    if (!t) return;
    setChats(cs => { const next = cs.map(c => c.id === id ? { ...c, title: t, named: true } : c); store.set(idxKey, next); return next; });
  };
  const openChat = (id: string) => { if (busy) return; setChatId(id); setMenu(''); };
  const deleteChat = (id: string) => {
    const k = id === 'main' ? `vt_chat_v2_${scopeKey}` : `vt_chat_v2_${scopeKey}#${id}`;
    try { localStorage.removeItem(k); } catch { /* ignore */ }
    setChats(cs => { const next = cs.filter(c => c.id !== id); store.set(idxKey, next); return next; });
    if (id === chatId) { setChatId(Date.now().toString(36)); setMessages([]); }
  };
  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const read = (f: File) => new Promise<Attach | null>(res => {
      if (!/^(image\/|application\/pdf)/.test(f.type) || f.size > 3.5e6) { res(null); return; }
      const r = new FileReader();
      r.onload = async () => res({ mime: f.type, name: f.name || (f.type.startsWith('image/') ? 'photo' : 'file.pdf'), data: String(r.result).split(',')[1] || '', thumb: await makeThumb(f) });
      r.onerror = () => res(null); r.readAsDataURL(f);
    });
    const got = (await Promise.all(Array.from(list).slice(0, 4).map(read))).filter(Boolean) as Attach[];
    if (got.length < list.length) alert(L('Only images and PDFs up to 3.5 MB can be attached.', 'بتقدر ترفق صور أو PDF لحد 3.5 ميغا بس.'));
    setAttach(a => [...a, ...got].slice(0, 4));
    if (fileRef.current) fileRef.current.value = '';
  };
  const copyText = async (i: number, t: string) => { try { await navigator.clipboard.writeText(t); setCopied(i); setTimeout(() => setCopied(-1), 1500); } catch { /* blocked */ } };
  const retry = (i: number) => {
    const q = messages[i - 1];
    if (!q || q.role !== 'user' || busy) return;
    ask(q.text, messages.slice(0, i - 1));
  };

  const ask = async (q: string, before?: Msg[]) => {
    const question = q.trim();
    if (!question || busy || !refs) return;
    const prior = before ?? messages;
    const files = before ? [] : attach;
    const history = prior.filter(m => !m.error && m.text).map(m => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text }));
    const base: Msg[] = [...prior, { role: 'user', text: question, files: files.length ? files.map(f => f.name) : undefined, thumbs: files.length ? files.map(f => ({ name: f.name, src: f.thumb, pdf: f.mime === 'application/pdf' })) : undefined }];
    setAttach([]);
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
        body: JSON.stringify({ apiKey: key, model: model || undefined, language: locale, profile, web, sources, history, question, sheetStyle: styleRef.current, attachments: files.length ? files : undefined }),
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
          else if (e.t === 'videos') { const have = new Set((answer.videos || []).map(v => v.id)); answer.videos = [...(answer.videos || []), ...e.items.filter((v: Yt) => !have.has(v.id))].slice(-60); show(); }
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
      setMessages(final); persist(final);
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
      <header className={`ch-head ${compact ? 'is-compact' : ''}`} ref={menuRef as any}>
        <div className="ch-title">
          <h2 dir="auto">{scopeLabel}</h2>
          <p className="qz-note">{refs ? (refs.length ? L(`${active.length} of ${refs.length} ${refs.length === 1 ? 'file' : 'files'} on`, `${active.length} من ${refs.length} ${refs.length === 1 ? 'ملف' : 'ملفات'} شغّالة`) : L('No files', 'بدون ملفات')) : L('Getting your files…', 'عم يجهّز ملفاتك…')}</p>
        </div>
        <div className="ch-tools">
          {!!refs?.length && (
            <div className="ch-pop">
              <button type="button" className={`ch-tool ${menu === 'files' ? 'is-on' : ''}`} onClick={() => setMenu(m => m === 'files' ? '' : 'files')} aria-expanded={menu === 'files'} title={L('Files the tutor reads', 'الملفات اللي بيقرأها المدرّس')}>
                <Files size={14} /> <span className="ch-tool-l">{L('Files', 'الملفات')}</span> <b className="ch-count">{active.length}</b>
              </button>
              {menu === 'files' && (
                <div className="ch-menu" role="menu">
                  <p className="ch-menu-h">{L('The tutor only reads the files that are ticked.', 'المدرّس بيقرأ بس الملفات المعلّمة.')}</p>
                  {refs.map(r => { const on = !off.includes(r.path); return (
                    <button key={r.path} type="button" role="menuitemcheckbox" aria-checked={on} disabled={busy} onClick={() => toggleFile(r.path)}>
                      <span className={`ch-box ${on ? 'is-on' : ''}`}>{on && <Check size={12} />}</span><span dir="auto" className="ch-menu-t">{r.title}</span>
                    </button>); })}
                  {refs.length > 1 && <div className="ch-menu-row">
                    <button type="button" onClick={() => { setOff([]); store.set(offKey, []); }}>{L('All', 'الكل')}</button>
                    <button type="button" onClick={() => { const n = refs.map(r => r.path); setOff(n); store.set(offKey, n); }}>{L('None', 'ولا واحد')}</button>
                  </div>}
                </div>
              )}
            </div>
          )}
          <div className="ch-pop">
            <button type="button" className={`ch-tool ${menu === 'chats' ? 'is-on' : ''}`} onClick={() => setMenu(m => m === 'chats' ? '' : 'chats')} aria-expanded={menu === 'chats'} title={L('Past chats', 'المحادثات السابقة')}>
              <History size={14} /> <span className="ch-tool-l">{L('Chats', 'المحادثات')}</span>
            </button>
            {menu === 'chats' && (
              <div className="ch-menu" role="menu">
                <button type="button" className="ch-menu-new" onClick={newChat}><MessageSquarePlus size={14} /> {L('New chat', 'محادثة جديدة')}</button>
                {chats.length === 0 && <p className="ch-menu-h">{L('Your chats will show up here.', 'محادثاتك رح تبين هون.')}</p>}
                {chats.map(c => (
                  <div key={c.id} className={`ch-menu-chat ${c.id === chatId ? 'is-on' : ''}`}>
                    {renaming?.id === c.id
                      ? <form className="ch-rename" onSubmit={e => { e.preventDefault(); renameChat(c.id, renaming.v); }}>
                          <input dir="auto" autoFocus value={renaming.v} onChange={e => setRenaming({ id: c.id, v: e.target.value })} onBlur={() => renameChat(c.id, renaming.v)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); } }} aria-label={L('Chat name', 'اسم المحادثة')} />
                        </form>
                      : <>
                    <button type="button" onClick={() => openChat(c.id)}><span dir="auto" className="ch-menu-t">{c.title}</span><small>{new Date(c.at).toLocaleDateString(isAr ? 'ar' : undefined, { day: 'numeric', month: 'short' })}</small></button>
                    <button type="button" className="ch-menu-del is-edit" onClick={() => setRenaming({ id: c.id, v: c.title })} aria-label={L('Rename chat', 'غيّر الاسم')} title={L('Rename', 'غيّر الاسم')}><Pencil size={13} /></button>
                    <button type="button" className="ch-menu-del" onClick={() => deleteChat(c.id)} aria-label={L('Delete chat', 'احذف المحادثة')}><Trash2 size={13} /></button>
                      </>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="ch-pop">
            <button type="button" className={`ch-tool ${menu === 'settings' ? 'is-on' : ''}`} onClick={() => setMenu(m => m === 'settings' ? '' : 'settings')} aria-expanded={menu === 'settings'} title={L('Tutor settings', 'إعدادات المدرّس')} aria-label={L('Tutor settings', 'إعدادات المدرّس')}>
              <SlidersHorizontal size={14} />
            </button>
            {menu === 'settings' && (
              <div className="ch-menu" role="menu">
                <button type="button" role="menuitemcheckbox" aria-checked={web} onClick={() => { setWeb(!web); store.set(WEB_KEY, !web); }}>
                  <span className={`ch-box ${web ? 'is-on' : ''}`}>{web && <Check size={12} />}</span><Globe size={14} /> {L('Search the web when needed', 'يبحث بالإنترنت لما يلزم')}
                </button>
                <p className="ch-menu-h">{L('Model', 'الموديل')}</p>
                {MODELS.map(m => (
                  <button key={m.id} type="button" role="menuitemradio" aria-checked={m.id === model} onClick={() => { setModel(m.id); store.set(MODEL_KEY, m.id); }}>
                    <span className={`ch-radio ${m.id === model ? 'is-on' : ''}`} /> {L(m.en, m.ar)}
                  </button>
                ))}
                <p className="ch-menu-h">{L('PDF template (pick before asking)', 'قالب الـ PDF (اختاره قبل ما تطلب)')}</p>
                {STYLES.map(st => (
                  <button key={st.id} type="button" role="menuitemradio" aria-checked={pdfStyle === st.id} onClick={() => pickStyle(st.id)}>
                    <span className={`ch-radio ${pdfStyle === st.id ? 'is-on' : ''}`} /><span className="ch-menu-t">{L(st.en, st.ar)}<small className="ch-menu-d">{L(st.dEn, st.dAr)}</small></span>
                  </button>
                ))}
                <div className="ch-menu-sep" />
                <button type="button" onClick={() => { setShowProfile(v => !v); setMenu(''); }}><UserRound size={14} /> {L('About me (what the tutor knows)', 'عنّي (شو بيعرف المدرّس)')}</button>
              </div>
            )}
          </div>
          <button type="button" className="ch-tool" onClick={newChat} disabled={busy || !messages.length} title={L('New chat', 'محادثة جديدة')} aria-label={L('New chat', 'محادثة جديدة')}><MessageSquarePlus size={14} /></button>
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
        {messages.length === 0 && refs && (
          <div className="ch-overview">
            <p dir="auto">{refs.length
              ? L('I read your files as real pages, explain beyond them, and search the web when it helps. Ask anything, or start here:', 'بقرأ ملفاتك صفحة صفحة، وبشرحلك أكثر منها، وببحث بالإنترنت لما بيلزم. اسأل أي إشي، أو ابدأ من هون:')
              : L('No files here yet. I can still help.', 'ما في ملفات هون لسا، بس بقدر أساعدك.')}</p>
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`ch-msg is-${m.role} ${m.error ? 'is-error' : ''}`}>
            {m.role === 'user' ? <>{m.thumbs?.length ? <div className="ch-thumbs is-sent">{m.thumbs.map((t, ti) => (
                  <button key={ti} type="button" className="ch-thumb" onClick={() => t.src && setViewer(t)} title={t.name}>
                    {t.src ? <img src={t.src} alt={t.name} /> : <FileText size={20} />}{t.pdf && <span className="ch-thumb-tag">PDF</span>}
                  </button>))}</div>
                : m.files?.length ? <div className="ch-att-sent">{m.files.map(f => <span key={f}><Paperclip size={11} /> {f}</span>)}</div> : null}<p dir="auto">{m.text}</p></> : (
              <>
                {m.notes?.map((n, ni) => <p key={ni} className="ch-note" dir="auto">{n}</p>)}
                {m.text && (isSheet(m.text)
                  ? <><SheetCard text={m.text} writing={busy && i === messages.length - 1} isAr={isAr} render={t => <Answer text={t} multi={multi} refs={active} web={m.web || []} videos={m.videos || []} onCite={openCite} isAr={isAr} />} /></>
                  : (() => { const sp = splitAsk(m.text); return <>
                      {sp.body && <Answer text={sp.body} multi={multi} refs={active} web={m.web || []} videos={m.videos || []} onCite={openCite} isAr={isAr} />}
                      {sp.qs.length > 0 && <AskCard qs={sp.qs} isAr={isAr} done={i < messages.length - 1 || busy} onSend={t => ask(t)} />}
                    </>; })())}
                {!!m.web?.length && (
                  <div className="ch-web" dir="auto">
                    {m.web.map(w => <a key={w.n} href={w.url} target="_blank" rel="noreferrer"><b>w{w.n}</b>{w.title}</a>)}
                  </div>
                )}
                {!(busy && i === messages.length - 1) && (
                  <div className="ch-actions">
                    {!m.error && <button type="button" onClick={() => copyText(i, m.text)}>{copied === i ? <Check size={13} /> : <Copy size={13} />} {copied === i ? L('Copied', 'انسخ') : L('Copy', 'نسخ')}</button>}
                    {messages[i - 1]?.role === 'user' && <button type="button" onClick={() => retry(i)} disabled={busy}><RefreshCw size={13} /> {L('Retry', 'أعد')}</button>}
                    {!m.error && !isSheet(m.text) && m.text.length > 300 && <>
                      <button type="button" onClick={() => printSheet(answerAsSheet(m.text, messages[i - 1]?.text || scopeLabel))}><Download size={13} /> PDF</button>
                      <button type="button" onClick={() => previewSheet(answerAsSheet(m.text, messages[i - 1]?.text || scopeLabel))}><Eye size={13} /> {L('Preview', 'معاينة')}</button>
                    </>}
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

      {messages.length === 0 && refs && !busy && (
        <div className="ch-starters">{starters.map(q => <button key={q} type="button" dir="auto" onClick={() => ask(q)}>{q}</button>)}</div>
      )}
      {attach.length > 0 && (
        <div className="ch-thumbs">{attach.map((a, ai) => (
          <div key={ai} className="ch-thumb">
            <button type="button" className="ch-thumb-open" onClick={() => setViewer({ name: a.name, src: a.mime.startsWith('image/') ? `data:${a.mime};base64,${a.data}` : a.thumb, pdf: a.mime === 'application/pdf' })} title={a.name}>
              {a.thumb ? <img src={a.thumb} alt={a.name} /> : <FileText size={20} />}{a.mime === 'application/pdf' && <span className="ch-thumb-tag">PDF</span>}
            </button>
            <button type="button" className="ch-thumb-x" onClick={() => setAttach(x => x.filter((_, j) => j !== ai))} aria-label={L('Remove', 'شيل')}><X size={12} /></button>
          </div>))}</div>
      )}
      <form className="ch-input" onSubmit={e => { e.preventDefault(); ask(input); }}>
        <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={e => addFiles(e.target.files)} />
        <button type="button" className="ch-attach" onClick={() => fileRef.current?.click()} disabled={busy} aria-label={L('Attach a photo or PDF', 'أرفق صورة أو PDF')} title={L('Attach a photo or PDF', 'أرفق صورة أو PDF')}><Paperclip size={17} /></button>
        <textarea ref={boxRef} dir="auto" rows={1} value={input} disabled={!refs}
          placeholder={L('Ask, or say “quiz me”…', 'اسأل، أو قول «اختبرني»…')}
          onChange={e => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`; }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer: coarse)').matches) { e.preventDefault(); ask(input); } }}
          onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } }} />
        {busy
          ? <button type="button" onClick={() => abortRef.current?.abort()} aria-label={L('Stop', 'وقّف')}><Square size={14} /></button>
          : <button type="submit" disabled={!input.trim() || !refs} aria-label={L('Send', 'إرسال')}><ArrowUp size={17} /></button>}
      </form>
      {viewer && (
        <div className="ch-lightbox" role="dialog" aria-label={viewer.name} onClick={() => setViewer(null)}>
          <img src={viewer.src} alt={viewer.name} onClick={e => e.stopPropagation()} />
          <button type="button" aria-label={L('Close', 'سكّر')}><X size={20} /></button>
        </div>
      )}
    </div>
  );
}

/** Renders an answer: paragraphs, lists, bold, headings, tables, page citations and web citations. */
type AskQ = { q: string; multi: boolean; options: string[] };
/** Pulls a ::ask block (questions with options) out of an answer, while it streams too. */
function splitAsk(text: string): { body: string; qs: AskQ[] } {
  const i = text.search(/(^|\n)::\s*ask\s*(\n|$)/);
  if (i < 0) return { body: text, qs: [] };
  const body = text.slice(0, i).trim();
  const block = text.slice(i).replace(/^\n?::\s*ask\s*\n?/, '').split(/\n::\s*(\n|$)/)[0];
  const qs: AskQ[] = [];
  for (const raw of block.split('\n')) {
    const l = raw.trim();
    if (/^\?\s*/.test(l) && l.length > 1) { const multi = /\((multi|متعدد)\)\s*$/i.test(l); qs.push({ q: l.replace(/^\?\s*/, '').replace(/\s*\((multi|متعدد)\)\s*$/i, ''), multi, options: [] }); }
    else if (/^[-•*]\s+/.test(l) && qs.length) qs[qs.length - 1].options.push(l.replace(/^[-•*]\s+/, ''));
  }
  return { body, qs: qs.filter(q => q.options.length) };
}

function AskCard({ qs, isAr, done, onSend }: { qs: AskQ[]; isAr: boolean; done: boolean; onSend: (t: string) => void }) {
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [pick, setPick] = useState<Record<number, string[]>>({});
  const [other, setOther] = useState<Record<number, string>>({});
  const toggle = (qi: number, opt: string, multi: boolean) => setPick(p => {
    const cur = p[qi] || [];
    return { ...p, [qi]: multi ? (cur.includes(opt) ? cur.filter(x => x !== opt) : [...cur, opt]) : [opt] };
  });
  const answer = (qi: number) => [...(pick[qi] || []), ...(other[qi]?.trim() ? [other[qi].trim()] : [])];
  const ready = qs.every((_, qi) => answer(qi).length > 0);
  const send = () => onSend(qs.map((q, qi) => `${q.q}: ${answer(qi).join(isAr ? '، ' : ', ')}`).join('\n'));
  return (
    <div className={`ch-ask ${done ? 'is-done' : ''}`}>
      {qs.map((q, qi) => (
        <fieldset key={qi} disabled={done}>
          <legend dir="auto">{q.q}{q.multi && <small>{L(' · pick any', ' · اختار أكثر من وحدة')}</small>}</legend>
          <div className="ch-ask-opts">
            {q.options.map(o => {
              const on = (pick[qi] || []).includes(o);
              return <button key={o} type="button" dir="auto" aria-pressed={on} className={on ? 'is-on' : ''} onClick={() => toggle(qi, o, q.multi)}>{o}</button>;
            })}
            <input dir="auto" value={other[qi] || ''} onChange={e => { const v = e.target.value; setOther(x => ({ ...x, [qi]: v })); if (!q.multi && v) setPick(p => ({ ...p, [qi]: [] })); }} placeholder={L('Something else…', 'غير هيك…')} />
          </div>
        </fieldset>
      ))}
      {!done && <button type="button" className="ch-ask-go" disabled={!ready} onClick={send}>{L('Go', 'يلا')}</button>}
    </div>
  );
}

function YtCard({ id, at, v, isAr }: { id: string; at?: number; v?: Yt; isAr: boolean }) {
  const t = at ? `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}` : '';
  return (
    <a className="ch-yt" href={`https://www.youtube.com/watch?v=${id}${at ? `&t=${at}s` : ''}`} target="_blank" rel="noreferrer">
      <span className="ch-yt-img"><img src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" />{v?.duration && <i>{v.duration}</i>}</span>
      <span className="ch-yt-txt">
        <b dir="auto">{v?.title || 'YouTube'}</b>
        <small dir="auto">{[v?.channel, v?.views].filter(Boolean).join(' · ')}</small>
        {t && <em>{isAr ? `ابدأ من ${t}` : `Start at ${t}`}</em>}
      </span>
    </a>
  );
}

function Answer({ text, multi, refs, web, videos = [], onCite, isAr }: { text: string; multi: boolean; refs: TutorRef[]; web: WebSrc[]; videos?: Yt[]; onCite: (src: number, page: number) => void; isAr: boolean }) {
  const blocks = useMemo(() => text.replace(/\r/g, '').split(/\n{2,}/), [text]);
  const inline = (s: string, key: string) => {
    const out: React.ReactNode[] = [];
    const re = /\[\[w(\d+)\]\]|\[\[(?:(\d+)\s*[:·]\s*)?(\d+)\]\]|\*\*([^*]+)\*\*|\[\[yt:([\w-]{6,})(?:@(\d+))?\]\]/g;
    let last = 0, m: RegExpExecArray | null, k = 0;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push(s.slice(last, m.index));
      if (m[5]) { const id = m[5]; out.push(<YtCard key={`${key}y${k++}`} id={id} at={m[6] ? Number(m[6]) : undefined} v={videos.find(x => x.id === id)} isAr={isAr} />); }
      else if (m[4]) out.push(<strong key={`${key}b${k++}`}>{m[4]}</strong>);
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
  const [prog, setProg] = useState('');
  return (
    <div className="ch-sheet" dir="auto">
      <div className="ch-sheet-top">
        <FileText size={30} strokeWidth={1.5} />
        <div>
          <b>{info.title || L('Study sheet', 'ورقة مراجعة')}</b>
          <span>{writing ? L(`Writing… ${info.sections.length} sections so far`, `عم يكتب… ${info.sections.length} أقسام لهلأ`) : L(`${(STYLES.find(x => x.id === sheetStyle(text)) || STYLES[0]).en} · ${info.sections.length} sections`, `${(STYLES.find(x => x.id === sheetStyle(text)) || STYLES[0]).ar} · ${info.sections.length} أقسام`)}</span>
        </div>
      </div>
      {info.sections.length > 0 && <ol className="ch-sheet-toc">{info.sections.map((s, i) => <li key={i}>{s}</li>)}</ol>}
      <div className="ch-sheet-actions">
        <button type="button" className="ch-sheet-main" disabled={writing || printing} onClick={async () => { setPrinting(true); try { await printSheet(text, undefined, (d, t) => setProg(`${d}/${t}`)); } finally { setPrinting(false); setProg(""); } }}>
          {printing ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} {printing && prog ? L(`Drawing ${prog}…`, `عم يرسم ${prog}…`) : L('Save as PDF', 'حفظ PDF')}
        </button>
        <button type="button" disabled={writing} onClick={() => previewSheet(text)}><Eye size={14} /> {L('Preview', 'معاينة')}</button>
        <button type="button" onClick={() => setOpen(v => !v)}>{open ? L('Hide text', 'خبّي النص') : L('Read here', 'اقرأ هون')}</button>
      </div>
      {open && render(sheetAsChat(text))}
    </div>
  );
}
