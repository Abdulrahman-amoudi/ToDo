/** Spaced repetition (a small SM-2): each card has an ease, an interval in days and a due time. */
export type Card = { id: string; front: string; back: string; page?: number; ease: number; interval: number; reps: number; due: number; lapses: number };
export type Rating = 'again' | 'hard' | 'good' | 'easy';
const DAY = 86_400_000, MIN = 60_000;

export function newCard(front: string, back: string, page?: number, now = Date.now()): Card {
  return { id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, front, back, page, ease: 2.5, interval: 0, reps: 0, due: now, lapses: 0 };
}

/** Next interval in days for a rating, without changing the card (for the button labels). */
export function previewInterval(c: Card, r: Rating): number {
  if (r === 'again') return 0;
  if (c.reps === 0) return r === 'hard' ? 0.5 : r === 'good' ? 1 : 4;
  if (r === 'hard') return Math.max(1, c.interval * 1.2);
  if (r === 'good') return Math.max(c.interval + 1, c.interval * c.ease);
  return Math.max(c.interval + 2, c.interval * c.ease * 1.3);
}

export function review(c: Card, r: Rating, now = Date.now()): Card {
  const interval = previewInterval(c, r);
  const ease = Math.min(3.2, Math.max(1.3, c.ease + (r === 'again' ? -0.2 : r === 'hard' ? -0.15 : r === 'easy' ? 0.15 : 0)));
  return {
    ...c, ease, interval, reps: r === 'again' ? 0 : c.reps + 1, lapses: c.lapses + (r === 'again' ? 1 : 0),
    due: r === 'again' ? now + 10 * MIN : now + interval * DAY,
  };
}

export const isDue = (c: Card, now = Date.now()) => c.due <= now;

export function intervalLabel(days: number, ar = false): string {
  if (days <= 0) return ar ? '١٠ د' : '10m';
  if (days < 1) return ar ? `${Math.round(days * 24)} س` : `${Math.round(days * 24)}h`;
  if (days < 30) return ar ? `${Math.round(days)} ي` : `${Math.round(days)}d`;
  return ar ? `${Math.round(days / 30)} ش` : `${Math.round(days / 30)}mo`;
}
