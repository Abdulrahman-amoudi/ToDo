'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Loader2, RotateCcw, FileText } from 'lucide-react';
import type { ObsidianNoteSummary, ParsedObsidianNote } from '@/types/obsidian';
import { useLanguage } from '@/lib/i18n/useLanguage';
import { callTools } from '@/lib/study/source';
import { loadSources, type ChatSource } from '@/lib/study/chatSources';

type Msg = { role: 'user' | 'ai'; text: string; error?: boolean };
type Overview = { summary: string; questions: string[] };

type Props = {
  /** Where the conversation is saved, e.g. "doc:History/x.pdf.md" or "folder:History". */
  scopeKey: string;
  /** Shown in the header: the document or folder name. */
  scopeLabel: string;
  notes: (ObsidianNoteSummary | ParsedObsidianNote)[];
  onOpenSource?: (path: string, page: number) => void;
};

const store = {
  get: <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set: (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } },
};

/** NotebookLM-style chat that answers only from the given documents, with page citations. */
export default function StudyChat({ scopeKey, scopeLabel, notes, onOpenSource }: Props) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const version = notes.map(n => `${n.relativePath}@${(n as ObsidianNoteSummary).lastModifiedMs || 0}`).join('|');
  const msgKey = `vt_chat_v1_${scopeKey}`;
  const ovKey = `vt_chat_ov_v1_${scopeKey}_${version.length}_${notes.length}`;

  const [sources, setSources] = useState<ChatSource[] | null>(null);
  const [trimmed, setTrimmed] = useState(false);
  const [loading, setLoading] = useState<{ done: number; total: number; title: string } | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { setMessages(store.get<Msg[]>(msgKey, [])); }, [msgKey]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  // Read the documents (cached per version), then the opening overview.
  useEffect(() => {
    let alive = true;
    setSources(null); setLoadError(''); setOverview(store.get<Overview | null>(ovKey, null));
    if (!notes.length) { setSources([]); return; }
    loadSources(notes, (done, total, title) => alive && setLoading({ done, total, title }))
      .then(async ({ sources: s, trimmed: t }) => {
        if (!alive) return;
        setLoading(null); setSources(s); setTrimmed(t);
        if (!s.length) { setLoadError(L('These documents have no readable text yet.', 'هالملفات ما فيها نص مقروء لسا.')); return; }
        if (!store.get<Overview | null>(ovKey, null)) {
          try {
            const { overview: ov } = await callTools<{ overview: Overview }>({ action: 'overview', sources: s.map(x => ({ title: x.title, text: x.text })), language: locale });
            if (alive && ov?.summary) { setOverview(ov); store.set(ovKey, ov); }
          } catch { /* the chat still works without it */ }
        }
      })
      .catch(e => alive && (setLoading(null), setLoadError(String(e?.message || e))));
    return () => { alive = false; };
  }, [version]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy || !sources?.length) return;
    const next: Msg[] = [...messages, { role: 'user', text: question }];
    setMessages(next); setInput(''); setBusy(true);
    try {
      const { answer } = await callTools<{ answer: string }>({
        action: 'chat', question, language: locale,
        sources: sources.map(x => ({ title: x.title, text: x.text })),
        history: messages.filter(m => !m.error).map(m => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text })),
      });
      const done: Msg[] = [...next, { role: 'ai', text: answer }];
      setMessages(done); store.set(msgKey, done.slice(-40));
    } catch (e: any) {
      setMessages([...next, { role: 'ai', text: e?.message || String(e), error: true }]);
    } finally { setBusy(false); boxRef.current?.focus(); }
  };

  const multi = (sources?.length || 0) > 1;
  const openCite = (src: number, page: number) => {
    const s = sources?.[multi ? src - 1 : 0];
    if (s && onOpenSource) onOpenSource(s.path, page);
  };

  return (
    <div className="ch" dir={isAr ? 'rtl' : 'ltr'}>
      <header className="ch-head">
        <div>
          <h2 dir="auto">{scopeLabel}</h2>
          <p className="qz-note">{sources ? L(`${sources.length} ${sources.length === 1 ? 'source' : 'sources'} · answers only from these`, `${sources.length} ${sources.length === 1 ? 'مصدر' : 'مصادر'} · الإجابات من هالملفات بس`) : L('Reading your documents…', 'جارٍ قراءة الملفات…')}</p>
        </div>
        {messages.length > 0 && <button className="qz-link" onClick={() => { setMessages([]); store.set(msgKey, []); }}><RotateCcw size={13} /> {L('New chat', 'محادثة جديدة')}</button>}
      </header>

      <div className="ch-scroll">
        {loading && (
          <div className="ch-reading" role="status">
            <Loader2 size={16} className="animate-spin" />
            <span dir="auto">{L(`Reading ${loading.done + 1} of ${loading.total}: ${loading.title}`, `جارٍ قراءة ${loading.done + 1} من ${loading.total}: ${loading.title}`)}</span>
            <small>{L('Only the first time. After that it opens instantly.', 'أول مرة بس، بعدها بيفتح فوراً.')}</small>
          </div>
        )}
        {loadError && <p className="fc-error" role="alert">{loadError}</p>}
        {trimmed && <p className="qz-note">{L('This folder is very large, so parts of the longest documents were left out.', 'المجلد كبير كثير، فانحذف جزء من أطول الملفات.')}</p>}

        {sources && sources.length > 1 && (
          <div className="ch-sources">
            {sources.map((s, i) => <span key={s.path} className="ch-src" dir="auto"><b>{i + 1}</b><FileText size={12} />{s.title}</span>)}
          </div>
        )}

        {messages.length === 0 && overview && (
          <div className="ch-overview">
            <p dir="auto">{overview.summary}</p>
            <div className="ch-suggest">
              {overview.questions.map(q => <button key={q} dir="auto" onClick={() => ask(q)}>{q}</button>)}
            </div>
          </div>
        )}
        {messages.length === 0 && !overview && sources && sources.length > 0 && (
          <p className="qz-note ch-empty">{L('Ask anything about these documents.', 'اسأل أي شي عن هالملفات.')}</p>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`ch-msg is-${m.role} ${m.error ? 'is-error' : ''}`}>
            {m.role === 'user' ? <p dir="auto">{m.text}</p> : <Answer text={m.text} multi={multi} sources={sources || []} onCite={openCite} isAr={isAr} />}
          </div>
        ))}
        {busy && <div className="ch-msg is-ai"><span className="ch-dots" aria-label={L('Thinking', 'عم يفكر')}><i /><i /><i /></span></div>}
        <div ref={endRef} />
      </div>

      <form className="ch-input" onSubmit={e => { e.preventDefault(); ask(input); }}>
        <textarea ref={boxRef} dir="auto" rows={1} value={input} disabled={!sources?.length}
          placeholder={L('Ask about your documents…', 'اسأل عن ملفاتك…')}
          onChange={e => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`; }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input); } }} />
        <button type="submit" disabled={!input.trim() || busy || !sources?.length} aria-label={L('Send', 'إرسال')}><ArrowUp size={17} /></button>
      </form>
    </div>
  );
}

/** Renders an answer: paragraphs, lists, bold, small tables, and tappable page citations. */
function Answer({ text, multi, sources, onCite, isAr }: { text: string; multi: boolean; sources: ChatSource[]; onCite: (src: number, page: number) => void; isAr: boolean }) {
  const blocks = useMemo(() => text.replace(/\r/g, '').split(/\n{2,}/), [text]);
  const inline = (s: string, key: string) => {
    const out: React.ReactNode[] = [];
    const re = /\[\[(?:(\d+)\s*[:·]\s*)?(\d+)\]\]|\*\*([^*]+)\*\*/g;
    let last = 0, m: RegExpExecArray | null, k = 0;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push(s.slice(last, m.index));
      if (m[3]) out.push(<strong key={`${key}b${k++}`}>{m[3]}</strong>);
      else {
        const src = m[1] ? Number(m[1]) : 1, page = Number(m[2]);
        const title = sources[multi ? src - 1 : 0]?.title || '';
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
        const lines = b.split('\n').filter(Boolean);
        if (lines.length > 1 && lines.every(l => l.trim().startsWith('|'))) {
          const rows = lines.filter(l => !/^\s*\|?\s*:?-{2,}/.test(l)).map(l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
          return <div key={bi} className="ch-table"><table><tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => ri === 0 ? <th key={ci}>{inline(c, `${bi}${ri}${ci}`)}</th> : <td key={ci}>{inline(c, `${bi}${ri}${ci}`)}</td>)}</tr>)}</tbody></table></div>;
        }
        if (lines.every(l => /^\s*([-•*]|\d+[.)])\s+/.test(l))) {
          const ordered = /^\s*\d/.test(lines[0]);
          const items = lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-•*]|\d+[.)])\s+/, ''), `${bi}${li}`)}</li>);
          return ordered ? <ol key={bi}>{items}</ol> : <ul key={bi}>{items}</ul>;
        }
        if (/^#{1,4}\s/.test(lines[0])) return <h4 key={bi}>{inline(lines[0].replace(/^#+\s*/, ''), `${bi}h`)}{lines.slice(1).length ? <span className="ch-p">{inline(lines.slice(1).join(' '), `${bi}r`)}</span> : null}</h4>;
        return <p key={bi}>{lines.map((l, li) => <React.Fragment key={li}>{li > 0 && <br />}{inline(l, `${bi}${li}`)}</React.Fragment>)}</p>;
      })}
    </div>
  );
}
