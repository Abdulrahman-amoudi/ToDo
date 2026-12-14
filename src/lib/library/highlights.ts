import { createClient } from '@/lib/supabase/client';
import { DEMO } from '@/lib/tasks/demo';

/** One highlight or note, flattened for the Highlights page. */
export type HighlightItem = { path: string; title: string; folder: string; page: number; kind: 'text' | 'box' | 'note'; text: string; color: string; at: number };

const KEY = 'vt_highlight_index_v1';
type Index = Record<string, HighlightItem[]>;
const load = (): Index => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const save = (i: Index) => { try { localStorage.setItem(KEY, JSON.stringify(i)); } catch { /* quota: index is rebuildable */ } };

/** Flattens one document's saved annotations. Text highlights split over several lines become one item. */
export function itemsFromAnnotations(path: string, title: string, folder: string, annotations: Record<string | number, any[]>): HighlightItem[] {
  const out: HighlightItem[] = [];
  for (const [p, list] of Object.entries(annotations || {})) {
    const page = Number(p);
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    for (const a of list) {
      if (a?.type === 'highlight') {
        const text = (a.text || '').trim();
        if (text) { const k = text + '|' + a.color; if (seen.has(k)) continue; seen.add(k); }
        out.push({ path, title, folder, page, kind: text ? 'text' : 'box', text, color: a.color || '#fef08a', at: Number(a.id) || 0 });
      } else if (a?.type === 'text' && (a.text || '').trim()) {
        out.push({ path, title, folder, page, kind: 'note', text: a.text.trim(), color: a.color || '#9333ea', at: Number(a.id) || 0 });
      }
    }
  }
  return out;
}

export function indexDocument(path: string, title: string, folder: string, annotations: Record<string | number, any[]>) {
  if (!path) return;
  const i = load();
  const items = itemsFromAnnotations(path, title, folder, annotations);
  if (items.length) i[path] = items; else delete i[path];
  save(i);
}

export const allHighlights = (): HighlightItem[] => Object.values(load()).flat().sort((a, b) => b.at - a.at);

/** Reads saved annotations from every PDF in the cloud and rebuilds the index (for other devices). */
export async function rebuildHighlightIndex(userId: string, docs: { relativePath: string; title: string; folder: string; tags?: string[] }[], onProgress?: (done: number, total: number) => void) {
  if (DEMO) return;
  const pdfs = docs.filter(d => d.tags?.includes('pdf') || /\.pdf/i.test(d.relativePath));
  const client = createClient();
  const next: Index = {};
  for (let k = 0; k < pdfs.length; k++) {
    onProgress?.(k, pdfs.length);
    const d = pdfs[k];
    const { data } = await client.from('vault_notes').select('content').eq('path', d.relativePath).eq('user_id', userId).maybeSingle();
    const m = /^pdf_notes:\s*(.+)$/m.exec(data?.content || '');
    if (!m) continue;
    try {
      let raw = m[1].trim();
      if (raw.startsWith("'") || raw.startsWith('"')) raw = raw.slice(1, -1).replace(/''/g, "'");
      const parsed = JSON.parse(raw);
      const items = itemsFromAnnotations(d.relativePath, d.title, d.folder, parsed.annotations || {});
      if (items.length) next[d.relativePath] = items;
    } catch { /* unreadable entry: skip, keep going */ }
  }
  save(next);
  onProgress?.(pdfs.length, pdfs.length);
}

/** Opens the reader on a given page next time this document is opened. */
export function setReaderPage(docKeys: string[], page: number) {
  for (const k of docKeys) {
    try {
      const prev = JSON.parse(localStorage.getItem(`vt_pdfpos_${k}`) || 'null') || {};
      localStorage.setItem(`vt_pdfpos_${k}`, JSON.stringify({ ...prev, p: page }));
    } catch { /* ignore */ }
  }
}
