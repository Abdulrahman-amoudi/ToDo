import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// Same regex as src/lib/study/chatSources.ts (that file imports browser-only modules).
const split = (a: string) => { const out: any[] = []; const re = /\[\[(?:(\d+)\s*[:·]\s*)?(\d+)\]\]/g; let last = 0, m; while ((m = re.exec(a))) { if (m.index > last) out.push(a.slice(last, m.index)); out.push([m[1] ? +m[1] : 1, +m[2]]); last = re.lastIndex; } if (last < a.length) out.push(a.slice(last)); return out; };

describe('chat citations', () => {
  it('single-source pages', () => assert.deepEqual(split('Firewalls filter traffic [[14]].'), ['Firewalls filter traffic ', [1, 14], '.']));
  it('multi-source pages', () => assert.deepEqual(split('A [[2:5]][[3:10]]'), ['A ', [2, 5], [3, 10]]));
  it('leaves normal brackets alone', () => assert.deepEqual(split('see [1] and [x]'), ['see [1] and [x]']));
});
