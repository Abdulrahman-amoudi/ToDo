import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { highlightGeometry } from '../../src/lib/pdf/highlight-geometry.ts';

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

describe('highlightGeometry', () => {
  it('keeps new text highlights exactly as saved', () => {
    assert.deepEqual(highlightGeometry({ startX: 10, startY: 20, w: 100, h: 12, text: 'abc', kind: 'text', v: 2 }), { x: 10, y: 20, w: 100, h: 12, kind: 'text' });
  });
  it('never squashes boxes, old or new', () => {
    assert.deepEqual(highlightGeometry({ startX: 5, startY: 50, w: 200, h: 70 }), { x: 5, y: 50, w: 200, h: 70, kind: 'box' });
  });
  it('rebuilds old squashed text highlights onto the line', () => {
    const g = highlightGeometry({ startX: 0, startY: 100 + (12 - 5.4) * 0.65, w: 50, h: 5.4, text: 'x' });
    assert.equal(g.kind, 'text');
    close(g.h, 12 * 0.92);
    close(g.y + g.h / 2, 106);
  });
  it('handles boxes drawn right-to-left', () => {
    assert.equal(highlightGeometry({ startX: 100, startY: 0, w: -40, h: 10 }).x, 60);
  });
});

import { commitTextNote } from '../../src/lib/pdf/highlight-geometry.ts';
describe('commitTextNote', () => {
  const base = [{ id: 1, type: 'text', x: 0, y: 0, text: 'a' }, { id: 2, type: 'highlight' }];
  it('adds a new note', () => {
    assert.equal(commitTextNote(base, { x: 5, y: 5, text: 'new' }, 99).length, 3);
  });
  it('edits a note in place instead of duplicating it', () => {
    const out = commitTextNote(base, { id: 1, x: 3, y: 4, text: 'changed' });
    assert.equal(out.length, 2);
    assert.equal((out[0] as any).text, 'changed');
  });
  it('removes a note whose text was cleared, and ignores empty new notes', () => {
    assert.equal(commitTextNote(base, { id: 1, x: 0, y: 0, text: '  ' }).length, 1);
    assert.equal(commitTextNote(base, { x: 0, y: 0, text: '' }).length, 2);
  });
  it('keeps several lines', () => {
    assert.equal((commitTextNote([], { x: 0, y: 0, text: 'one\ntwo' }, 1)[0] as any).text, 'one\ntwo');
  });
});
