import { createClient } from '@/lib/supabase/client';
import { DEMO, demoLibrary } from '@/lib/tasks/demo';
import { processPageTextContent } from '@/lib/pdf/arabic-bidi';
import { updateFrontmatterField } from '@/lib/obsidian/parser';
import type { ObsidianNoteSummary } from '@/types/obsidian';

// Same client the rest of the app signs in with (cookie session), so row-level security sees the user.
const db = () => createClient();

/** Folder names are free text; keep them tidy and comparable. */
export function cleanFolderName(raw: string): string {
  return raw.replace(/[\\]+/g, '/').split('/').map(s => s.trim()).filter(Boolean).join('/').slice(0, 80);
}

/** The storage object behind an uploaded PDF, only when it lives in this user's own upload folder. */
export function storagePathFromPdfUrl(pdfUrl: string | undefined | null, userId: string): string | null {
  if (!pdfUrl) return null;
  const marker = '/storage/v1/object/public/media/';
  const i = pdfUrl.indexOf(marker);
  if (i < 0) return null;
  const path = decodeURIComponent(pdfUrl.slice(i + marker.length).split('?')[0]);
  return path.startsWith(`vault_pdfs/${userId}/`) && !path.includes('..') ? path : null;
}

/** A path that doesn't clash with anything already in the library ("Brief.pdf.md" -> "Brief (2).pdf.md"). */
export function uniqueDocPath(folder: string, fileName: string, taken: Set<string>): string {
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  for (let n = 1; n < 1000; n++) {
    const name = n === 1 ? `${stem}${ext}` : `${stem} (${n})${ext}`;
    const path = `${folder}/${name}.md`;
    if (!taken.has(path)) return path;
  }
  return `${folder}/${stem}-${Date.now()}${ext}.md`;
}

export async function moveDocument(note: ObsidianNoteSummary, folder: string, userId: string): Promise<void> {
  const target = cleanFolderName(folder) || 'Root';
  if (DEMO) { demoLibrary.move(note.id, target); return; }
  const { error } = await db().from('vault_notes').update({ folder: target }).eq('path', note.relativePath).eq('user_id', userId);
  if (error) throw new Error(error.message);
}

/** Renames a folder by moving every document in it (and in its sub-folders). */
export async function renameFolder(notes: ObsidianNoteSummary[], from: string, to: string, userId: string): Promise<void> {
  const target = cleanFolderName(to);
  if (!target || target === from) return;
  for (const n of notes) {
    const f = n.folder || 'Root';
    if (f === from || f.startsWith(from + '/')) await moveDocument(n, target + f.slice(from.length), userId);
  }
}

/** Deletes the document row (its highlights and notes live inside it), then the uploaded PDF file. */
export async function deleteDocument(note: ObsidianNoteSummary, userId: string): Promise<void> {
  if (DEMO) { demoLibrary.remove(note.id); return; }
  const client = db();
  const { data: row, error: readErr } = await client.from('vault_notes').select('content').eq('path', note.relativePath).eq('user_id', userId).maybeSingle();
  if (readErr) throw new Error(readErr.message);
  const pdfUrl = /^pdf_url:\s*"?([^"\n]+)"?/m.exec(row?.content || '')?.[1];
  const { error } = await client.from('vault_notes').delete().eq('path', note.relativePath).eq('user_id', userId);
  if (error) throw new Error(error.message);
  const objectPath = storagePathFromPdfUrl(pdfUrl, userId);
  if (objectPath) {
    // The row is gone either way; a leftover file costs storage but loses nothing.
    await client.storage.from('media').remove([objectPath]).catch(() => undefined);
  }
}

// ---- upload ------------------------------------------------------------------------------

const clean = (str: string) => (str || '')
  .replace(/[\0\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
  .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');

/** Text of the first 50 pages, in reading order (Arabic included), for search, quizzes and Ask AI. */
async function extractPdfText(file: File | ArrayBuffer): Promise<string> {
  const { pdfjs } = await import('react-pdf');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  const bytes = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/' }).promise;
  const pages = Math.min(pdf.numPages, 50);
  let text = '';
  for (let i = 1; i <= pages; i++) {
    const page = await pdf.getPage(i);
    const lines = processPageTextContent(await page.getTextContent(), page.getViewport({ scale: 1 }));
    text += lines.map(l => l.fullText).join('\n') + '\n\n';
  }
  if (pdf.numPages > 50) text += '\n(First 50 pages indexed for search and quizzes.)';
  return text;
}

export type UploadProgress = { done: number; total: number; current: string };

/** Uploads PDFs into a folder. Never overwrites: a name that's already taken gets " (2)". */
export async function uploadDocuments(files: File[], opts: { userId: string; folder: string; existing: ObsidianNoteSummary[]; onProgress?: (p: UploadProgress) => void }): Promise<{ added: number; failed: { name: string; error: string }[] }> {
  const folder = cleanFolderName(opts.folder) || 'Documents';
  const taken = new Set(opts.existing.map(n => n.relativePath));
  const pdfs = files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  const failed: { name: string; error: string }[] = files.filter(f => !pdfs.includes(f)).map(f => ({ name: f.name, error: 'Only PDF files can be uploaded here' }));
  let added = 0;
  for (let i = 0; i < pdfs.length; i++) {
    const file = pdfs[i];
    opts.onProgress?.({ done: i, total: pdfs.length, current: file.name });
    try {
      const fileName = clean(file.name).replace(/"/g, "'").trim() || 'document.pdf';
      const path = uniqueDocPath(folder, fileName, taken);
      // Title follows the de-duplicated name, so a second "Brief.pdf" shows as "Brief (2)".
      const title = path.slice(folder.length + 1).replace(/\.md$/, '').replace(/\.pdf$/i, '');
      taken.add(path);
      if (DEMO) { demoLibrary.add({ title, folder, path, file }); added++; continue; }
      const client = db();
      const storagePath = `vault_pdfs/${opts.userId}/${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const { error: upErr } = await client.storage.from('media').upload(storagePath, file, { contentType: 'application/pdf', upsert: false });
      if (upErr) throw new Error(upErr.message);
      const { data: { publicUrl } } = client.storage.from('media').getPublicUrl(storagePath);
      let text = '';
      try { text = clean(await extractPdfText(file)); } catch { /* an unreadable text layer still leaves a viewable PDF */ }
      const content = `---\ntitle: "${title.replace(/"/g, "'")}"\ntype: "pdf"\npdf_url: "${publicUrl}"\nfile_name: "${fileName}"\nuploaded_at: "${new Date().toISOString()}"\n---\n\n${text}`;
      const { error } = await client.from('vault_notes').insert([{
        user_id: opts.userId, title, content, path, folder, tags: ['document', 'pdf'],
        word_count: text.split(/\s+/).filter(Boolean).length, updated_at: new Date().toISOString(),
      }]);
      if (error) { await client.storage.from('media').remove([storagePath]).catch(() => undefined); throw new Error(error.message); }
      added++;
    } catch (err: any) {
      failed.push({ name: file.name, error: err?.message || 'Upload failed' });
    }
  }
  opts.onProgress?.({ done: pdfs.length, total: pdfs.length, current: '' });
  return { added, failed };
}

// ---- empty folders -------------------------------------------------------------------------
// A folder normally exists because something is in it; folders made ahead of time are kept here.
const folderKey = (uid: string) => `vt_lib_folders_${uid}`;
export function loadSavedFolders(uid: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(folderKey(uid)) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; }
}
export function saveFolders(uid: string, folders: string[]) {
  try { localStorage.setItem(folderKey(uid), JSON.stringify(Array.from(new Set(folders)).sort())); } catch { /* private mode */ }
}

// ---- rename & icon -------------------------------------------------------------------------
/** A document's icon is kept as an "icon:<emoji>" tag, so it follows the document to every device. */
export const docIcon = (n: { tags?: string[] }) => n.tags?.find(t => t.startsWith('icon:'))?.slice(5) || '';
/** A stored PDF, including older uploads saved as "name.pdf.md" without a pdf tag. */
export const isPdfDoc = (n: { tags?: string[]; relativePath?: string; title?: string }) => !!(n.tags?.includes('pdf') || /\.pdf(\.md)?$/i.test(n.relativePath || '') || /\.pdf$/i.test(n.title || ''));

export const visibleTags = (n: { tags?: string[] }) => (n.tags || []).filter(t => !t.startsWith('icon:'));

export async function renameDocument(note: ObsidianNoteSummary, title: string, userId: string): Promise<void> {
  const t = clean(title).trim().slice(0, 160);
  if (!t) throw new Error('A name is needed');
  if (DEMO) { demoLibrary.patch(note.id, { title: t }); return; }
  // The name lives in two places: the row's title and the document's own front matter.
  // Other screens read the front matter, so both must change together.
  const supa = db();
  const { data: row } = await supa.from('vault_notes').select('content').eq('path', note.relativePath).eq('user_id', userId).maybeSingle();
  const content = row?.content && /^---\r?\n/.test(row.content) ? updateFrontmatterField(row.content, 'title', t) : row?.content;
  const { error } = await supa.from('vault_notes').update(content ? { title: t, content } : { title: t }).eq('path', note.relativePath).eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function setDocumentIcon(note: ObsidianNoteSummary, icon: string, userId: string): Promise<string[]> {
  const tags = [...visibleTags(note), ...(icon ? [`icon:${icon}`] : [])];
  if (DEMO) { demoLibrary.patch(note.id, { tags }); return tags; }
  const { error } = await db().from('vault_notes').update({ tags }).eq('path', note.relativePath).eq('user_id', userId);
  if (error) throw new Error(error.message);
  return tags;
}

export const isPinned = (n: { tags?: string[] }) => !!n.tags?.includes('pinned');
export async function setDocumentTags(note: ObsidianNoteSummary, tags: string[], userId: string): Promise<void> {
  if (DEMO) { demoLibrary.patch(note.id, { tags }); return; }
  const { error } = await db().from('vault_notes').update({ tags }).eq('path', note.relativePath).eq('user_id', userId);
  if (error) throw new Error(error.message);
}


/** Counts real letters, so a body of whitespace or page markers doesn't pass as text. */
export const hasRealText = (t: string, min = 40) => (t.match(/[\p{L}\p{N}]/gu) || []).length >= min;
/** PDF text good enough for the AI. Arabic from pdf.js comes out with letters reversed («يف» for «في»), so Arabic PDFs are always sent as the file. */
export const readablePdfText = (t: string) => hasRealText(t) && (t.match(/[\u0600-\u06FF]/g) || []).length < 20;

/**
 * Text of a PDF whose text was never saved (failed extraction on an older upload). Reads it from
 * the file and saves it into the document, so quizzes, search and Ask AI work from then on.
 * Returns '' when the PDF has no text layer (a scan): the caller sends the PDF itself to the AI.
 */
export async function ensurePdfText(path: string, pdfUrl: string): Promise<string> {
  const res = await fetch(pdfUrl);
  if (!res.ok) throw new Error(`Could not open the PDF (${res.status})`);
  const text = clean(await extractPdfText(await res.arrayBuffer()));
  if (!hasRealText(text)) return '';
  if (!DEMO) {
    try {
      const supa = db();
      const { data: { user } } = await supa.auth.getUser();
      if (user) {
        const { data: row } = await supa.from('vault_notes').select('content').eq('path', path).eq('user_id', user.id).maybeSingle();
        const fm = /^---[\s\S]*?\n---\n/.exec(row?.content || '')?.[0];
        if (fm) await supa.from('vault_notes').update({ content: `${fm}\n${text}`, word_count: text.split(/\s+/).filter(Boolean).length }).eq('path', path).eq('user_id', user.id);
      }
    } catch { /* saving is a bonus: the quiz still gets the text */ }
  }
  return text;
}

const pdfCache = new Map<string, Promise<any>>();
/** Opens a PDF once per session and reuses it (page counts, page text, page pictures). */
export function openPdf(url: string): Promise<any> {
  if (!pdfCache.has(url)) {
    pdfCache.set(url, (async () => {
      const { pdfjs } = await import('react-pdf');
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
      return pdfjs.getDocument({ url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/' }).promise;
    })().catch(e => { pdfCache.delete(url); throw e; }));
  }
  return pdfCache.get(url)!;
}

export async function pdfPageCount(url: string): Promise<number> {
  return (await openPdf(url)).numPages;
}

/** Text of pages from..to, each marked "--- Page N ---" so questions can cite the page. */
export async function extractPdfPages(url: string, from: number, to: number): Promise<string> {
  const pdf = await openPdf(url);
  const a = Math.max(1, Math.min(from, pdf.numPages)), b = Math.max(a, Math.min(to, pdf.numPages));
  const parts: string[] = [];
  for (let i = a; i <= b; i++) {
    const page = await pdf.getPage(i);
    const lines = processPageTextContent(await page.getTextContent(), page.getViewport({ scale: 1 }));
    parts.push(`--- Page ${i} ---\n${lines.map(l => l.fullText).join('\n')}`);
  }
  return clean(parts.join('\n\n'));
}

/** One page drawn as a JPEG data URL, for questions about a picture on that page. */
export async function renderPdfPage(url: string, pageNumber: number, width = 640): Promise<string> {
  const pdf = await openPdf(url);
  const page = await pdf.getPage(Math.max(1, Math.min(pageNumber, pdf.numPages)));
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
  await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
  return canvas.toDataURL('image/jpeg', 0.82);
}
