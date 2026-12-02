import { supabase } from '@/lib/supabase';
import { DEMO, demoLibrary } from '@/lib/tasks/demo';
import type { ObsidianNoteSummary } from '@/types/obsidian';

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

export async function moveDocument(note: ObsidianNoteSummary, folder: string, userId: string): Promise<void> {
  const target = cleanFolderName(folder) || 'Root';
  if (DEMO) { demoLibrary.move(note.id, target); return; }
  const { error } = await supabase.from('vault_notes').update({ folder: target }).eq('path', note.relativePath).eq('user_id', userId);
  if (error) throw new Error(error.message);
}

/** Deletes the document row (its highlights and notes live inside it), then the uploaded PDF file. */
export async function deleteDocument(note: ObsidianNoteSummary, userId: string): Promise<void> {
  if (DEMO) { demoLibrary.remove(note.id); return; }
  const { data: row, error: readErr } = await supabase.from('vault_notes').select('content').eq('path', note.relativePath).eq('user_id', userId).maybeSingle();
  if (readErr) throw new Error(readErr.message);
  const pdfUrl = /^pdf_url:\s*"?([^"\n]+)"?/m.exec(row?.content || '')?.[1];
  const { error } = await supabase.from('vault_notes').delete().eq('path', note.relativePath).eq('user_id', userId);
  if (error) throw new Error(error.message);
  const objectPath = storagePathFromPdfUrl(pdfUrl, userId);
  if (objectPath) {
    // The row is gone either way; a leftover file costs storage but loses nothing.
    await supabase.storage.from('media').remove([objectPath]).catch(() => undefined);
  }
}
