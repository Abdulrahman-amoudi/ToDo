'use client';
import type { ParsedObsidianNote } from '@/types/obsidian';
import { ensurePdfText, extractPdfPages, readablePdfText } from '@/lib/library/actions';

export const pdfUrlOf = (note: ParsedObsidianNote): string | undefined => (note.frontmatter as any)?.pdf_url;

/** Text to study from: chosen pages of a PDF, or the whole saved text. Scans fall back to sending the file. */
export async function studySource(note: ParsedObsidianNote, range?: { from: number; to: number } | null): Promise<{ text: string; pdfUrl?: string }> {
  const pdfUrl = pdfUrlOf(note);
  if (pdfUrl && range) {
    const t = await extractPdfPages(pdfUrl, range.from, range.to).catch(() => '');
    return readablePdfText(t) ? { text: t, pdfUrl } : { text: '', pdfUrl };
  }
  const body = (note.bodyContent || '').trim();
  if (!pdfUrl) return { text: body || note.rawContent || note.title };
  if (readablePdfText(body)) return { text: body, pdfUrl };
  const t = await ensurePdfText(note.relativePath, pdfUrl).catch(() => '');
  return readablePdfText(t) ? { text: t, pdfUrl } : { text: '', pdfUrl };
}

export function aiSettings(): { apiKey: string; model: string } {
  if (typeof window === 'undefined') return { apiKey: '', model: 'gemini-3.8-flash' };
  const ls = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
  return {
    apiKey: ls('vibe_geminiApiKey') || ls('guest_geminiApiKey') || ls('vibe_todos_gemini_api_key'),
    model: ls('vibe_todos_gemini_model') || ls('vibe_gemini_model') || 'gemini-3.8-flash',
  };
}

/** The key the app loaded from the account (set by StudyPanel); the browser copy is only a fallback. */
let accountKey = '';
export const setAccountKey = (k?: string) => { accountKey = (k || '').trim(); };

export async function callTools<T>(payload: Record<string, unknown>): Promise<T> {
  const s = aiSettings();
  const apiKey = accountKey || s.apiKey;
  const res = await fetch('/api/study/tools', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...s, apiKey, ...payload }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.message || `Request failed (${res.status})`);
  return data as T;
}

/** Wraps raw 16-bit mono PCM (base64) in a WAV header so the browser can play it. */
export function pcmToWavUrl(pcmBase64: string, sampleRate = 24000): string {
  const pcm = Uint8Array.from(atob(pcmBase64), c => c.charCodeAt(0));
  const buf = new ArrayBuffer(44 + pcm.length), v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, pcm.length, true);
  new Uint8Array(buf, 44).set(pcm);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

/** Tiny IndexedDB store, so a finished video's narration can be replayed without paying for it again. */
const DB = 'vt-study', STORE = 'blobs';
function db(): Promise<IDBDatabase> {
  return new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
}
export async function idbSet(key: string, value: unknown) { try { const d = await db(); await new Promise((ok, no) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(value, key); t.oncomplete = ok; t.onerror = () => no(t.error); }); } catch { /* storage is a bonus */ } }
export async function idbGet<T>(key: string): Promise<T | undefined> { try { const d = await db(); return await new Promise<T | undefined>((ok) => { const r = d.transaction(STORE).objectStore(STORE).get(key); r.onsuccess = () => ok(r.result as T); r.onerror = () => ok(undefined); }); } catch { return undefined; } }
