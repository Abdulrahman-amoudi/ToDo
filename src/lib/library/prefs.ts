// Per-device library conveniences: cover thumbnails, recently opened, view and sort choice.
const COVER = (path: string) => `vt_cover_${path}`;
const RECENT = 'vt_recent_docs_v1';
const VIEW = 'vt_lib_view_v1';

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or private mode: covers are optional */ } };

export const getCover = (path: string): string | null => { try { return localStorage.getItem(COVER(path)); } catch { return null; } };
export function saveCoverFromCanvas(path: string, canvas: HTMLCanvasElement) {
  try {
    if (!canvas.width || localStorage.getItem(COVER(path))) return;
    const w = 220, h = Math.round((canvas.height / canvas.width) * w);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(canvas, 0, 0, w, h);
    localStorage.setItem(COVER(path), c.toDataURL('image/jpeg', 0.72));
    window.dispatchEvent(new CustomEvent('vt:cover', { detail: path }));
  } catch { /* tainted canvas or quota */ }
}

export const recordOpen = (path: string) => {
  const list = read<{ path: string; at: number }[]>(RECENT, []).filter(r => r.path !== path);
  list.unshift({ path, at: Date.now() });
  write(RECENT, list.slice(0, 20));
};
export const recentOpens = () => read<{ path: string; at: number }[]>(RECENT, []);

export type LibView = { mode: 'list' | 'grid'; sort: 'updated' | 'name' | 'size' | 'opened' };
export const loadView = (): LibView => ({ mode: 'list', sort: 'updated', ...read<Partial<LibView>>(VIEW, {}) });
export const saveView = (v: LibView) => write(VIEW, v);
