// Differential test: the Rust/WASM fast path must give exactly the TypeScript result, or decline (null).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reorderVisualToLogicalArabic, ARABIC_PRESENTATION_MAP } from '../../src/lib/pdf/arabic-bidi.ts';
import { instantiateArabicWasm } from '../../src/lib/pdf/arabic-wasm.ts';

const bytes = readFileSync(new URL('../../public/wasm/arabic_core.wasm', import.meta.url));

describe('arabic wasm fast path', async () => {
  const fast = await instantiateArabicWasm(bytes);
  const pres = Object.keys(ARABIC_PRESENTATION_MAP).map(Number);
  const pools = [
    pres, pres, [0x0627, 0x0628, 0x062A, 0x0645, 0x0646, 0x0644, 0x064A, 0x0629, 0x064E, 0x064F, 0x0650, 0x0651, 0x0652, 0x0654, 0x0670],
    [0x20, 0x20, 0x20, 0x09, 0xA0, 0x3000, 0xFEFF], [0x30, 0x31, 0x39, 0x41, 0x62, 0x2E, 0x28, 0x29, 0x2D], [0x0660, 0x0669, 0x066B, 0x060C, 0x061F],
    [0xFB50, 0xFDF2, 0xFDFA, 0xFEFB, 0x0675, 0x00E9, 0xFB01, 0x2160, 0x0750, 0x08A0],
  ];
  let seed = 12345;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
  const randomLine = () => {
    let s = '';
    const len = 1 + rnd(40);
    for (let i = 0; i < len; i++) { const p = pools[rnd(pools.length)]; s += String.fromCharCode(p[rnd(p.length)]); }
    return s;
  };

  it('matches TypeScript exactly on 20,000 random lines', () => {
    let used = 0;
    for (let i = 0; i < 20000; i++) {
      const line = randomLine();
      const got = fast(line);
      if (got === null) continue;
      used++;
      assert.equal(got, reorderVisualToLogicalArabic(line), `mismatch on ${JSON.stringify(line)}`);
    }
    assert.ok(used > 3000, `fast path handled only ${used} lines`);
  });

  it('covers typical PDF lines (presentation forms, spaces, digits)', () => {
    const letters = pres.filter(c => c >= 0xFE80 && c <= 0xFEFC);
    let used = 0;
    for (let i = 0; i < 2000; i++) {
      let s = '';
      for (let w = 0; w < 1 + rnd(8); w++) { if (w) s += ' '; for (let k = 0; k < 2 + rnd(6); k++) s += String.fromCharCode(letters[rnd(letters.length)]); if (rnd(5) === 0) s += ' ' + (rnd(900) + 10); }
      const got = fast(s);
      if (got !== null) { used++; assert.equal(got, reorderVisualToLogicalArabic(s)); }
    }
    assert.ok(used / 2000 > 0.95, `typical coverage ${used / 2000}`);
  });

  it('handles real visual-order and logical lines', () => {
    for (const line of ['ﺳﻠﻤﻦ 123', 'مرحبا بالعالم', 'ﺎﺤﻣ abc ﻣﻠﺳ', 'Hello world', '']) {
      const got = fast(line);
      if (got !== null) assert.equal(got, reorderVisualToLogicalArabic(line));
    }
  });
});
