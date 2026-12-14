'use client';
import type { ObsidianNoteSummary, ParsedObsidianNote } from '@/types/obsidian';
import { pdfPageCount, extractPdfPages } from '@/lib/library/actions';
import { idbGet, idbSet, pdfUrlOf } from './source';

export type ChatSource = { path: string; id: string; title: string; text: string; pages: number };

/** Vercel takes ~4.5 MB per request; Arabic is ~2 bytes a character. */
export const MAX_CHARS = 1_400_000;
const MAX_PAGES = 400;

async function readNote(path: string): Promise<ParsedObsidianNote | null> {
  const res = await fetch('/api/obsidian/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notePath: path }) });
  const data = await res.json().catch(() => ({}));
  return res.ok && data.note ? data.note : null;
}

/** Full text of one document with "--- Page N ---" markers (PDFs), cached on the device per version. */
export async function loadSource(n: ObsidianNoteSummary | ParsedObsidianNote, version = 0): Promise<ChatSource | null> {
  const key = `chatsrc_v1_${n.relativePath}_${version}`;
  const cached = await idbGet<ChatSource>(key);
  if (cached?.text) return cached;
  const note = 'bodyContent' in n ? (n as ParsedObsidianNote) : await readNote(n.relativePath);
  if (!note) return null;
  const pdfUrl = pdfUrlOf(note);
  let text = '', pages = 0;
  if (pdfUrl) {
    try {
      pages = await pdfPageCount(pdfUrl);
      text = await extractPdfPages(pdfUrl, 1, Math.min(pages, MAX_PAGES));
    } catch { /* fall back to the saved text */ }
  }
  if (!text.trim()) text = (note.bodyContent || '').trim();
  const src: ChatSource = { path: n.relativePath, id: n.id, title: (n.title || '').replace(/\.pdf(\.md)?$/i, ''), text, pages };
  if (text.trim()) await idbSet(key, src);
  return src;
}

/** Loads several documents, then trims them evenly if together they're too big for one request. */
export async function loadSources(notes: (ObsidianNoteSummary | ParsedObsidianNote)[], onProgress?: (done: number, total: number, title: string) => void) {
  const out: ChatSource[] = [];
  for (let i = 0; i < notes.length; i++) {
    onProgress?.(i, notes.length, notes[i].title);
    const s = await loadSource(notes[i], (notes[i] as ObsidianNoteSummary).lastModifiedMs || 0).catch(() => null);
    if (s?.text.trim()) out.push(s);
  }
  const total = out.reduce((t, s) => t + s.text.length, 0);
  let trimmed = false;
  if (total > MAX_CHARS) {
    trimmed = true;
    const share = Math.floor(MAX_CHARS / out.length);
    for (const s of out) if (s.text.length > share) s.text = s.text.slice(0, share) + '\n(…the rest of this document was left out to fit)';
  }
  return { sources: out, trimmed };
}

/** Splits an answer into text and citation chips: [[14]] or [[2:14]]. */
export function splitCitations(answer: string): ({ t: 'text'; v: string } | { t: 'cite'; src: number; page: number })[] {
  const parts: ({ t: 'text'; v: string } | { t: 'cite'; src: number; page: number })[] = [];
  const re = /\[\[(?:(\d+)\s*[:·]\s*)?(\d+)\]\]/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(answer))) {
    if (m.index > last) parts.push({ t: 'text', v: answer.slice(last, m.index) });
    parts.push({ t: 'cite', src: m[1] ? Number(m[1]) : 1, page: Number(m[2]) });
    last = re.lastIndex;
  }
  if (last < answer.length) parts.push({ t: 'text', v: answer.slice(last) });
  return parts;
}

export type TutorRef =
  | { kind: 'pdf'; title: string; path: string; pdfUrl: string }
  | { kind: 'text'; title: string; path: string; text: string };

/**
 * What the tutor gets for each document: PDFs by link (the server hands the real file to Gemini,
 * so Arabic and tables read correctly), notes by their text. Cached on the device per version.
 */
export async function loadTutorSources(notes: (ObsidianNoteSummary | ParsedObsidianNote)[]): Promise<TutorRef[]> {
  const out: TutorRef[] = [];
  for (const n of notes.slice(0, 20)) {
    const version = (n as ObsidianNoteSummary).lastModifiedMs || 0;
    const key = `tutorref_v1_${n.relativePath}_${version}`;
    let ref = await idbGet<TutorRef>(key);
    if (!ref) {
      const note = 'bodyContent' in n ? (n as ParsedObsidianNote) : await readNote(n.relativePath).catch(() => null);
      if (!note) continue;
      const title = (n.title || '').replace(/\.pdf(\.md)?$/i, '');
      const pdfUrl = pdfUrlOf(note);
      const text = (note.bodyContent || '').trim();
      if (pdfUrl) ref = { kind: 'pdf', title, path: n.relativePath, pdfUrl };
      else if (text) ref = { kind: 'text', title, path: n.relativePath, text };
      else continue;
      await idbSet(key, ref);
    }
    out.push(ref);
  }
  const texts = out.filter((r): r is Extract<TutorRef, { kind: 'text' }> => r.kind === 'text');
  const total = texts.reduce((t, r) => t + r.text.length, 0);
  if (total > MAX_CHARS) {
    const share = Math.floor(MAX_CHARS / texts.length);
    for (const r of texts) if (r.text.length > share) r.text = r.text.slice(0, share) + '\n(…the rest was left out to fit)';
  }
  return out;
}
