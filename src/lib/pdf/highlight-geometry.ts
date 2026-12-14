// Highlights saved before the Dec 2026 fix were stored squashed (45% of the line, pushed down),
// and boxes taller than 18px were squashed when drawn. Rebuild their real geometry so old
// highlights line up with the text without changing anything that was saved.
export type HighlightAnn = { startX: number; startY: number; w: number; h: number; text?: string; kind?: 'box' | 'text'; v?: number };
export function highlightGeometry(a: HighlightAnn): { x: number; y: number; w: number; h: number; kind: 'box' | 'text' } {
  const x = a.w < 0 ? a.startX + a.w : a.startX;
  const w = Math.abs(a.w);
  const rawH = Math.abs(a.h);
  const kind: 'box' | 'text' = a.kind || (a.text ? 'text' : 'box');
  if (a.v === 2 || kind === 'box') return { x, y: a.startY, w, h: rawH, kind };
  // legacy text highlight: stored band = 45% of the line box, offset 65% of the leftover
  const line = rawH / 0.45;
  const lineTop = a.startY - (line - rawH) * 0.65;
  const band = line * 0.92;
  return { x, y: lineTop + (line - band) / 2, w, h: band, kind };
}


export type TextNoteDraft = { x: number; y: number; text: string; color?: string; fontSize?: number; id?: number; page?: number };

/**
 * Puts an edited or new text note into a page's annotations. An existing note (with id) is
 * replaced where it is, or removed when its text was cleared; a new note is added.
 */
export function commitTextNote<T extends { id?: number; type?: string }>(pageAnns: T[], draft: TextNoteDraft, now = Date.now()): T[] {
  const text = draft.text.replace(/\s+$/, '');
  const { page: _page, ...rest } = draft;
  const note = { ...rest, text, type: 'text' } as unknown as T;
  if (draft.id !== undefined && pageAnns.some(a => a.id === draft.id)) {
    return text.trim() ? pageAnns.map(a => (a.id === draft.id ? { ...note, id: draft.id } : a)) : pageAnns.filter(a => a.id !== draft.id);
  }
  return text.trim() ? [...pageAnns, { ...note, id: draft.id ?? now }] : pageAnns;
}

export type LineBox = { left: number; top: number; width: number; height: number };
export type Band = { left: number; right: number; top: number; bottom: number };

/**
 * The band a text highlight should fill on each printed line: a little past the letters
 * (descenders, harakat), but never past the halfway point to the line above or below,
 * so highlights on stacked lines meet without overlapping.
 */
export function lineBands(lines: LineBox[]): Band[] {
  const sorted = [...lines].filter(l => l.height > 0 && l.width > 0).sort((a, b) => a.top - b.top);
  const overlapsX = (a: LineBox, b: LineBox) => Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left) > 0;
  return sorted.map((l, i) => {
    let top = l.top - l.height * 0.04;
    let bottom = l.top + l.height * 1.22;
    for (let j = i - 1; j >= 0; j--) {
      const p = sorted[j];
      if (p.top < l.top && overlapsX(p, l)) { top = Math.max(top, (p.top + p.height + l.top) / 2); break; }
    }
    for (let j = i + 1; j < sorted.length; j++) {
      const n = sorted[j];
      if (n.top > l.top && overlapsX(n, l)) { bottom = Math.min(bottom, (l.top + l.height + n.top) / 2); break; }
    }
    if (bottom - top < l.height * 0.6) { top = l.top; bottom = l.top + l.height; }
    return { left: l.left, right: l.left + l.width, top, bottom };
  });
}

/** Puts a text highlight on the line it was made on, whatever version drew it. */
export function snapToLine(g: { x: number; y: number; w: number; h: number }, bands: Band[]): { y: number; h: number } | null {
  const cy = g.y + g.h / 2;
  let best: Band | null = null, bestD = Infinity;
  for (const b of bands) {
    if (Math.min(g.x + g.w, b.right) - Math.max(g.x, b.left) <= 0) continue;
    const d = cy < b.top ? b.top - cy : cy > b.bottom ? cy - b.bottom : 0;
    if (d < bestD) { bestD = d; best = b; }
  }
  if (!best || bestD > Math.max(g.h, best.bottom - best.top) * 0.6) return null;
  return { y: best.top, h: best.bottom - best.top };
}
