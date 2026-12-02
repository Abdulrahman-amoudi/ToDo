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

