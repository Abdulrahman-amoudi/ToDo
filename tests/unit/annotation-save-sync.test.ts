import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSaveTracker, normalizePdfNotes, supersededPdfSaves } from '../../src/lib/pdf/annotation-save-sync.ts';

const payload = (anns: unknown[]) => JSON.stringify({ notes: {}, annotations: { 1: anns } });

describe('PDF save tracker', () => {
  it('keeps a highlight added while a save is on the network', () => {
    const t = createSaveTracker();
    t.markEdit();                       // highlight A
    const snap = t.snapshot();          // save starts with [A]
    const savedJson = payload([{ id: 'A' }]);
    t.rememberOwn(savedJson);
    t.markEdit();                       // highlight B while the save runs
    const stillDirty = t.saved(snap);   // save of [A] finishes
    assert.equal(stillDirty, true, 'B is still unsaved');
    // The parent hands [A] back as the note's content: it must not replace [A, B].
    assert.equal(t.shouldApplyIncoming(savedJson, false), false);
  });

  it('ignores the echo of its own save even once everything is saved', () => {
    const t = createSaveTracker();
    t.markEdit();
    const s1 = t.snapshot();
    t.rememberOwn(payload([{ id: 'A' }]));
    t.markEdit();
    const s2 = t.snapshot();
    t.rememberOwn(payload([{ id: 'A' }, { id: 'B' }]));
    t.saved(s2);
    t.saved(s1); // older save finishing late must not mark B unsaved or saved wrongly
    assert.equal(t.isDirty(), false);
    // Late echo of the first save arrives
    assert.equal(t.shouldApplyIncoming(payload([{ id: 'A' }]), false), false);
  });

  it('accepts real outside changes when nothing is unsaved', () => {
    const t = createSaveTracker();
    assert.equal(t.shouldApplyIncoming(payload([{ id: 'X' }]), false), true);
    assert.equal(t.shouldApplyIncoming(payload([{ id: 'X' }]), true), false, 'not while a save runs');
    t.markEdit();
    assert.equal(t.shouldApplyIncoming(payload([{ id: 'X' }]), false), false, 'not while dirty');
  });

  it('reads double-encoded and legacy note shapes the same way', () => {
    const p = payload([{ id: 1 }]);
    assert.equal(normalizePdfNotes(JSON.stringify(p)), normalizePdfNotes(p));
    assert.equal(normalizePdfNotes('not json'), null);
    assert.equal(normalizePdfNotes(''), null);
  });
});

describe('queued PDF saves', () => {
  const m = (id: string, noteId: string, timestamp: number, synced = false) =>
    ({ id, type: 'SAVE_PDF_ANNOTATIONS', timestamp, synced, payload: { noteId, notePath: noteId + '.pdf' } });

  it('drops older saves of a note once a newer one went through', () => {
    const q = [m('a', 'n1', 1), m('b', 'n1', 2), m('c', 'n2', 1), m('d', 'n1', 5)];
    const gone = supersededPdfSaves(q, { noteId: 'n1', timestamp: 3 }).map(x => x.id);
    assert.deepEqual(gone, ['a', 'b']);
  });

  it('replays only the newest queued save for each note', () => {
    const q = [m('a', 'n1', 1), m('b', 'n1', 2), m('c', 'n2', 1), { ...m('t', 'n1', 0), type: 'UPDATE_NOTE' }];
    const gone = supersededPdfSaves(q).map(x => x.id);
    assert.deepEqual(gone, ['a']);
  });
});

import { parseObsidianMarkdown, updateFrontmatterField } from '../../src/lib/obsidian/parser.ts';

describe('echo through the note frontmatter', () => {
  it('recognises its own save after it went through the note file and back', () => {
    const t = createSaveTracker();
    const json = JSON.stringify({ notes: { 2: { text: 'مرحبا "hi"', lang: 'ar' } }, annotations: { 1: [{ id: 1, type: 'highlight', startX: 1.5, startY: 2, w: 3, h: 4, color: '#fef08a', text: "it's: a test" }] } });
    t.rememberOwn(json);
    const content = updateFrontmatterField("---\npdf_url: '/x.pdf'\n---\n# Doc", 'pdf_notes', json);
    const back = parseObsidianMarkdown(content, 'x.md').frontmatter.pdf_notes;
    assert.equal(normalizePdfNotes(back), normalizePdfNotes(json));
    assert.equal(t.shouldApplyIncoming(back, false), false);
  });
});
