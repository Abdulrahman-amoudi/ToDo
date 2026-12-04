import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProcessedLine, visualRtlLineToLogical } from '../../src/lib/pdf/arabic-bidi.ts';

// pdf.js output for "الوحدة الأمن" from a Chrome-printed PDF: one glyph per item, visual order, explicit space item.
const glyph = (str: string, left: number, width: number, pdfDir = 'rtl') => ({
  str, originalStr: str, pdfDir, dir: (/[؀-ۿﭐ-﻿]/.test(str) ? 'rtl' : 'ltr') as 'rtl' | 'ltr',
  isArabic: /[؀-ۿﭐ-﻿]/.test(str), transform: [1, 0, 0, 1, 0, 0], width, height: 12, left, top: 0, fontSize: 12,
});

describe('per-glyph Arabic lines', () => {
  it('joins touching glyphs into words and reads them right to left', () => {
    let x = 0;
    const seq: [string, number, string?][] = [['ﻦ', 7], ['ﻣ', 6], ['ﻷ', 7], ['ا', 3], [' ', 4, 'ltr'], ['ة', 5], ['ﺪ', 5], ['ﺣ', 6], ['ﻮ', 5], ['ﻟ', 3], ['ا', 3]];
    const items = seq.map(([s, w, d]) => { const it = glyph(s, x, w, d); x += w; return it; });
    assert.equal(buildProcessedLine(items as any).fullText, 'الوحدة الأمن');
  });
  it('keeps multi-word English and digits in order inside an Arabic line', () => {
    // visual (left to right on the page): ".then English words 2026 ةيبرع"
    assert.equal(visualRtlLineToLogical('.then English words 2026 ﺔﻴﺑﺮﻋ'), 'عربية then English words 2026.');
  });
});
