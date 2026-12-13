// Keeps the PDF viewer's highlights and notes in step with what has been saved.
//
// Two things used to lose new highlights:
// 1. A save took a snapshot, the user added a highlight while it was on the network, and when
//    the save finished it marked everything as saved. The parent then handed the older
//    snapshot back as the note's "latest" content and the viewer loaded it over the new work.
// 2. Saves could overlap, so an older one could land after a newer one.
// The tracker counts edits, so a finished save only clears "unsaved" when nothing changed
// since its snapshot, and it remembers what this viewer saved so those echoes are ignored.

export type PdfNotesPayload = { notes: Record<string, unknown>; annotations: Record<string, unknown[]> };

/** Parses the pdf_notes value (possibly double-encoded JSON) into a stable string, or null. */
export function normalizePdfNotes(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  let parsed: any = raw;
  try {
    if (typeof parsed === 'string') parsed = JSON.parse(parsed);
    if (typeof parsed === 'string') parsed = JSON.parse(parsed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const notes = parsed.notes || (!parsed.annotations ? parsed : {});
  const annotations = parsed.annotations || {};
  return JSON.stringify({ notes, annotations });
}

export function createSaveTracker(maxRemembered = 20) {
  let rev = 0;
  let savedRev = 0;
  const ownSaves: string[] = [];

  return {
    /** Call on every user change to highlights, notes or text notes. */
    markEdit() { rev += 1; },
    /** The edit count a save is about to write. */
    snapshot() { return rev; },
    /** Unsaved work exists. */
    isDirty() { return rev !== savedRev; },
    /** Remember what this viewer is writing, so its echo is never loaded back as "new". */
    rememberOwn(payloadJson: string) {
      const n = normalizePdfNotes(payloadJson);
      if (!n) return;
      ownSaves.push(n);
      if (ownSaves.length > maxRemembered) ownSaves.shift();
    },
    /** A save of edit count `snapRev` finished. Returns true if newer edits still wait. */
    saved(snapRev: number) {
      if (snapRev > savedRev) savedRev = snapRev;
      return rev !== savedRev;
    },
    /** Everything currently shown is what was loaded (e.g. a fresh note). */
    reset() { savedRev = rev; ownSaves.length = 0; },
    /**
     * Whether content that arrived from outside (the note's frontmatter) should replace what
     * the viewer shows. Never while there is unsaved work or a save is running, and never
     * for a snapshot this viewer wrote itself.
     */
    shouldApplyIncoming(raw: unknown, saveRunning: boolean) {
      if (rev !== savedRev || saveRunning) return false;
      const n = normalizePdfNotes(raw);
      if (!n) return false;
      return !ownSaves.includes(n);
    },
  };
}

export type SaveTracker = ReturnType<typeof createSaveTracker>;

type WalLike = { id: string; type: string; timestamp: number; synced?: boolean; payload: any };

const walKey = (m: WalLike) => String(m.payload?.noteId || m.payload?.notePath || '');

/**
 * Queued PDF saves for the same note that an equal or newer one replaces. Replaying them
 * would write old highlights over new ones, so they are dropped rather than sent.
 */
export function supersededPdfSaves<T extends WalLike>(pending: T[], newest?: { noteId?: string; notePath?: string; timestamp: number }): T[] {
  const pdf = pending.filter(m => m.type === 'SAVE_PDF_ANNOTATIONS' && !m.synced);
  if (newest) {
    const ids = new Set([newest.noteId, newest.notePath].filter(Boolean).map(String));
    return pdf.filter(m => m.timestamp <= newest.timestamp && (ids.has(String(m.payload?.noteId || '')) || ids.has(String(m.payload?.notePath || ''))));
  }
  const latest = new Map<string, T>();
  for (const m of pdf) {
    const k = walKey(m);
    const cur = latest.get(k);
    if (!cur || m.timestamp >= cur.timestamp) latest.set(k, m);
  }
  return pdf.filter(m => latest.get(walKey(m)) !== m);
}
