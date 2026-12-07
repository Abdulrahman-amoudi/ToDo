/**
 * Study sheets: the tutor writes a revision document in a small markup (below) and this turns it
 * into a clean, printable A4 page that the browser saves as a PDF. The look follows the Arabic
 * grammar review sheet: a cover with contents, one coloured head per section, a one-line idea box,
 * tables, worked examples, traps and self-tests, then a cheat sheet and the answers.
 *
 * Markup (the first line is "@sheet"):
 *   # Title                      > kicker line under the title
 *   ## Section title | meta      one section (meta = unit, pages…)
 *   !! the idea in one line      ### small heading
 *   ::example / ::trap / ::quiz / ::note … ::   boxed blocks
 *   ==فصحى example==            **bold**        [[n:p]] page citation
 *   markdown tables, "- " and "1. " lists.
 */

export const isSheet = (text: string) => /(^|\n)[^\S\n]*@sheet\b/.test(text);

export type SheetStyle = 'classic' | 'sketch' | 'qbank' | 'cheat' | 'mindmap';
export const sheetStyle = (text: string): SheetStyle => {
  const m = /@sheet[^\n]*style\s*=\s*(visual|sketch|qbank|cheat|mindmap)/i.exec(text)?.[1]?.toLowerCase();
  return (m === 'visual' ? 'sketch' : m as SheetStyle) || 'classic';
};
/** Each sheet template has its own look; the tutor also writes the content to suit it. */
const STYLE_TPL: Record<SheetStyle, TemplateId> = { classic: 'classic', sketch: 'notebook', qbank: 'ink', cheat: 'ocean', mindmap: 'forest' };

export type SheetInfo = { title: string; kicker: string; sections: string[] };

export function sheetInfo(text: string): SheetInfo {
  const lines = body(text).split('\n');
  const title = (lines.find(l => /^#\s/.test(l)) || '# ').replace(/^#\s*/, '').trim();
  const kicker = (lines.find(l => /^>\s?/.test(l)) || '').replace(/^>\s?/, '').trim();
  const sections = lines.filter(l => /^##\s/.test(l)).map(l => l.replace(/^##\s*/, '').split('|')[0].trim());
  return { title, kicker, sections };
}

/** The sheet as plain chat markdown, without the box markers. */
export function sheetAsChat(text: string): string {
  return body(text)
    .replace(/^```(?:diagram|mermaid)[^\n]*\n[\s\S]*?^```\s*$/gm, '*(diagram in the PDF)*')
    .replace(/^::\s*sketch\s*\n([^\n]*)[\s\S]*?^::\s*$/gm, (_m, d) => `*(drawing in the PDF: ${d.trim()})*`)
    .split('\n')
    .map(l => l.replace(/^::\s*(example|trap|quiz|note|memo|answers)\s*$/i, (_m, k) => `### ${BOX_LABEL[k.toLowerCase() as Box].en}`)
      .replace(/^::\s*$/, '')
      .replace(/^!!\s*/, '**')
      .replace(/^##\s*(.*?)\s*\|.*$/, '## $1')
      .replace(/==([^=]+)==/g, '$1'))
    .join('\n');
}

/** Everything after the @sheet line (models sometimes write a line or two before it). */
const body = (text: string) => { const t = text.replace(/\r/g, ''); const m = /(^|\n)[^\S\n]*@sheet[^\n]*\n?/.exec(t); return m ? t.slice(m.index + m[0].length) : t; };

/** Any tutor answer as a printable sheet, titled with the question when it has no title of its own. */
export const answerAsSheet = (text: string, title: string) => (isSheet(text) ? text : `@sheet\n${/^#\s/m.test(text) ? '' : `# ${title.replace(/\n/g, ' ').slice(0, 90)}\n`}${text}`);

type Box = 'example' | 'trap' | 'quiz' | 'note' | 'memo' | 'answers';
const BOX_LABEL: Record<Box, { en: string; ar: string }> = {
  example: { en: 'Worked example', ar: 'مثال محلول' },
  trap: { en: 'Watch out', ar: 'الفخاخ' },
  quiz: { en: 'Test yourself', ar: 'اختبر حالك' },
  note: { en: 'Note', ar: 'ملاحظة' },
  memo: { en: 'Memorize', ar: 'للحفظ' },
  answers: { en: 'Answer key', ar: 'مفتاح الإجابات' },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(s: string, ar: boolean): string {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/==([^=]+)==/g, '<span class="ex">$1</span>')
    .replace(/\[\[w\d+\]\]/g, '')
    .replace(/(?:\s*\[\[(?:\d+\s*[:·]\s*)?\d*\]\])+/g, '')
}

/** Markdown-lite for the inside of a section or a box. */
function blocks(lines: string[], ar: boolean): string {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim() || /^\s*([-*_]\s*){3,}$/.test(l)) { i++; continue; }
    if (/^::\s*sketch\s*$/i.test(l)) {
      const inner: string[] = [];
      i++;
      while (i < lines.length && !/^::\s*$/.test(lines[i])) inner.push(lines[i++]);
      i++;
      const labels = inner.filter(x => /^\s*([-•*]|\d+[.):])\s+/.test(x)).map(x => x.replace(/^\s*([-•*]|\d+[.):])\s+/, '').replace(/^\d+\s*[:.)-]\s*/, '').trim());
      const subject = inner.filter(x => x.trim() && !/^\s*([-•*]|\d+[.):])\s+/.test(x)).join(' ').trim();
      if (subject) out.push(`<figure class="sketch-fig" data-subject="${esc(subject).replace(/"/g, '&quot;')}" data-labels="${esc(JSON.stringify(labels)).replace(/"/g, '&quot;')}"><div class="sk-art"></div>${labels.length ? `<figcaption><ol>${labels.map(x => `<li>${inline(x, ar)}</li>`).join('')}</ol></figcaption>` : ''}</figure>`);
      continue;
    }
    const box = /^::\s*(example|trap|quiz|note|memo|answers)\s*$/i.exec(l);
    if (box) {
      const kind = box[1].toLowerCase() as Box;
      const inner: string[] = [];
      i++;
      while (i < lines.length && !/^::\s*$/.test(lines[i])) inner.push(lines[i++]);
      i++;
      out.push(`<div class="box ${kind}"><div class="bt">${ar ? BOX_LABEL[kind].ar : BOX_LABEL[kind].en}</div>${blocks(inner, ar)}</div>`);
      continue;
    }
    if (/^\s*```/.test(l)) {
      const lang = l.replace(/^\s*```/, '').trim().toLowerCase();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      i++;
      if (/^(diagram|mermaid)$/.test(lang)) out.push(`<figure class="diagram"><pre class="mermaid">${esc(code.join('\n'))}</pre></figure>`);
      else out.push(`<pre class="code">${esc(code.join('\n'))}</pre>`);
      continue;
    }
    if (/^!!\s*/.test(l)) { out.push(`<div class="one">${inline(l.replace(/^!!\s*/, ''), ar)}</div>`); i++; continue; }
    if (/^#{3,4}\s/.test(l)) { out.push(`<h3>${inline(l.replace(/^#+\s*/, ''), ar)}</h3>`); i++; continue; }
    if (/^\s*\|/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|?\s*:?-{2,}/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
        i++;
      }
      const [h, ...r0] = rows;
      const blank = (c?: string) => !c || /^[-—–]+$/.test(c);
      const r = r0.filter(row => !blank(row[0]) && row.filter(c => !blank(c)).length * 2 >= h.length).map(row => row.length > h.length ? [...row.slice(0, h.length - 1), row.slice(h.length - 1).join(' · ')] : [...row, ...Array(h.length - row.length).fill('')]);
      out.push(`<table><thead><tr>${h.map(c => `<th>${inline(c, ar)}</th>`).join('')}</tr></thead><tbody>${r.map(row => `<tr>${row.map((c, ci) => `<td${ci === 0 ? ' class="k"' : ''}>${inline(c, ar)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (/^\s*([-•*]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l);
      // Indented bullets under an item become a nested list inside it.
      const items: { text: string; subs: string[] }[] = [];
      while (i < lines.length && /^\s*([-•*]|\d+[.)])\s+/.test(lines[i])) {
        const raw = lines[i++];
        const text = inline(raw.replace(/^\s*([-•*]|\d+[.)])\s+/, ''), ar);
        if (/^\s{2,}/.test(raw) && items.length) items[items.length - 1].subs.push(text);
        else items.push({ text, subs: [] });
      }
      const lis = items.map(it => `<li>${it.text}${it.subs.length ? `<ul>${it.subs.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}</li>`).join('');
      out.push(ordered ? `<ol>${lis}</ol>` : `<ul>${lis}</ul>`);
      continue;
    }
    if (/^\s*(\[\[[^\]]+\]\]\s*)+$/.test(l)) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(::|!!|#|\s*```|\s*\||\s*([-•*]|\d+[.)])\s+)/.test(lines[i])) para.push(inline(lines[i++], ar));
    if (para.length) out.push(`<p>${para.join('<br>')}</p>`);
    else i++;
  }
  return out.join('\n');
}

const FONTS_URL = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;700&family=Noto+Naskh+Arabic:wght@500;700&display=swap';

const toArDigits = (n: number) => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

export type TemplateId = 'classic' | 'ocean' | 'forest' | 'sunset' | 'notebook' | 'ink';
type Tpl = {
  id: TemplateId; en: string; ar: string;
  /** accent, accent tint, second colour, its tint, soft paper, rule lines, ink */
  c: [string, string, string, string, string, string, string];
  font: string; head: 'band' | 'bar' | 'line'; sketch?: boolean;
};
export const TEMPLATES: Tpl[] = [
  { id: 'classic', en: 'Classic', ar: 'كلاسيك', c: ['#7a1f2b', '#f6ecec', '#0f5c5c', '#e8f2f1', '#fbf7ef', '#ddd5c8', '#1d1b20'], font: 'plex', head: 'band' },
  { id: 'ocean', en: 'Ocean', ar: 'بحري', c: ['#1d4e89', '#e9f0fa', '#0e7c86', '#e4f4f5', '#f4f8fc', '#d3deea', '#14202e'], font: 'plex', head: 'bar' },
  { id: 'forest', en: 'Forest', ar: 'أخضر', c: ['#2d6a4f', '#e8f3ec', '#b7791f', '#fbf3e2', '#f7faf6', '#d6e2d9', '#18261f'], font: 'plex', head: 'line' },
  { id: 'sunset', en: 'Sunset', ar: 'غروب', c: ['#c2410c', '#fdeee6', '#6d28d9', '#f1ebfd', '#fff8f3', '#f0d9cc', '#25180f'], font: 'plex', head: 'bar' },
  { id: 'notebook', en: 'Notebook', ar: 'دفتر', c: ['#2b4c9c', '#eaf0fb', '#b4234a', '#fbe9ee', '#fffef6', '#cfd8ea', '#1a1f33'], font: 'hand', head: 'line', sketch: true },
  { id: 'ink', en: 'Ink saver', ar: 'توفير حبر', c: ['#111111', '#ffffff', '#444444', '#ffffff', '#ffffff', '#bbbbbb', '#111111'], font: 'plex', head: 'line' },
];
const tplOf = (id?: string) => TEMPLATES.find(t => t.id === id) || TEMPLATES[0];
const headParam = (text: string, k: string) => new RegExp(`@sheet[^\\n]*\\b${k}\\s*=\\s*([\\w-]+)`, 'i').exec(text)?.[1]?.toLowerCase();
/** The colour the student picked (@sheet … color=ocean), else the template's own. */
const tplFor = (text: string): TemplateId => { const c = headParam(text, 'colou?r'); return (TEMPLATES.some(t => t.id === c) ? c : STYLE_TPL[sheetStyle(text)]) as TemplateId; };
/** hand = ink sketches and hand-drawn diagrams, vector = clean lines. */
const drawOf = (text: string) => headParam(text, 'draw') === 'vector' ? 'vector' : headParam(text, 'draw') === 'hand' ? 'hand' : '';

function tplCss(t: Tpl): string {
  const [a, a2, b, b2, paper, line, ink] = t.c;
  const fonts = t.font === 'hand'
    ? `body{font-size:10.6pt}h1,.head h2{letter-spacing:0}`
    : '';
  const head = t.head === 'bar'
    ? `.head{background:${a};border:0;border-radius:6px;padding:6px 10px}.head h2,.head .meta{color:#fff}.head .n{background:#fff;color:${a}}`
    : t.head === 'line'
      ? `.head{border-bottom:1.5px solid ${a}}.head .n{background:transparent;color:${a};border:1.5px solid ${a}}`
      : '';
  const ruled = t.id === 'notebook' ? `.sec{border-inline-start:2px solid #f0c9d2;padding-inline-start:10px}` : '';
  const ink2 = t.id === 'ink' ? `th{background:#fff!important;color:#111!important;border-bottom:1.5px solid #111}.box{border:1px solid #999!important}.one{background:#fff;border-inline-start-color:#111}` : '';
  return `:root{--ink:${ink};--wine:${a};--wine2:${a2};--teal:${b};--teal2:${b2};--sand:${paper};--line:${line}}${fonts}${head}${ruled}${ink2}`;
}

export function sheetToHtml(text: string, tplId?: TemplateId): string {
  const tpl = tplOf(tplId || tplFor(text));
  const draw = drawOf(text);
  const src = body(text);
  const ar = (src.match(/[؀-ۿ]/g) || []).length > src.length * 0.2;
  const lines = src.split('\n');
  const first = lines.findIndex(l => /^##\s/.test(l));
  const head = first < 0 ? lines : lines.slice(0, first);
  const { title, kicker, sections } = sheetInfo(text);
  const intro = head.filter(l => !/^#\s|^>\s?/.test(l));

  const parts: { title: string; meta: string; lines: string[] }[] = [];
  if (first >= 0) for (let i = first; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) {
      const [t, ...m] = lines[i].replace(/^##\s*/, '').split('|');
      parts.push({ title: t.trim(), meta: m.join('|').trim(), lines: [] });
    } else parts[parts.length - 1].lines.push(lines[i]);
  }
  const long = parts.length >= 5 && src.length / Math.max(1, parts.length) > 1100;
  const num = (n: number) => String(n); // same digits as the text the tutor writes
  const style = sheetStyle(text);

  const examHead = style === 'qbank' ? `<div class="exam-head"><span>${ar ? 'الاسم' : 'Name'}: <i></i></span><span>${ar ? 'التاريخ' : 'Date'}: <i></i></span><span>${ar ? 'العلامة' : 'Score'}: <i></i></span></div>` : '';
  const cover = style === 'cheat' ? `<section class="cover"><h1>${inline(title || (ar ? 'ملخص' : 'Cheat sheet'), ar)}</h1>${kicker ? `<div class="kick">${inline(kicker, ar)}</div>` : ''}${intro.some(l => l.trim()) ? blocks(intro, ar) : ''}</section>` : `<section class="cover${long && style !== 'qbank' ? ' full' : ''}">${examHead}
  ${kicker ? `<div class="kick">${inline(kicker, ar)}</div>` : ''}
  <h1>${inline(title || (ar ? 'ملخص' : 'Study sheet'), ar)}</h1>
  ${parts.length > 1 ? `<div class="toc">${parts.map((p, i) => `<div><span class="u">${num(i + 1)}</span><span>${inline(p.title, ar)}</span>${p.meta ? `<span class="p">${inline(p.meta, ar)}</span>` : ''}</div>`).join('')}</div>` : ''}
  ${intro.some(l => l.trim()) ? `<div class="how">${blocks(intro, ar)}</div>` : ''}
</section>`;

  const secs = parts.map((p, i) => `<section class="sec">
  <div class="head"><span class="n">${num(i + 1)}</span><h2>${inline(p.title, ar)}</h2>${p.meta ? `<span class="meta">${inline(p.meta, ar)}</span>` : ''}</div>
  ${blocks(p.lines, ar)}
</section>`).join('\n');

  return `<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<title>${esc(title || 'Study sheet')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${FONTS_URL}" rel="stylesheet">
<style>${CSS}${tplCss(tpl)}</style></head><body class="st-${style} tpl-${tpl.id}${draw === 'hand' || (draw !== 'vector' && (tpl.sketch || style === 'sketch')) ? ' sketch' : ''}${draw ? ` draw-${draw}` : ''}">
${cover}
${style === 'cheat' ? `<div class="cols">${secs}</div>` : secs}
<div class="foot">Shattib · شطّب</div>
</body></html>`;
}

let sheetKey = '';
/** The Gemini key used to draw sketches when a sheet is printed. */
export const setSheetKey = (k?: string) => { if (k) sheetKey = k.trim(); };
const sketchCache = new Map<string, string>();
const hash = (x: string) => { let h = 5381; for (let k = 0; k < x.length; k++) h = ((h << 5) + h + x.charCodeAt(k)) | 0; return (h >>> 0).toString(36); };

/** A PNG from the image model, shrunk to a small JPEG so it can be kept on this device. */
async function shrink(mime: string, data: string): Promise<string> {
  const src = `data:${mime};base64,${data}`;
  try {
    const img = new Image(); img.src = src; await img.decode();
    const k = Math.min(1, 900 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } catch { return src; }
}

/** Fills each ::sketch figure with a hand-drawn line drawing (drawn once, then kept on this device). */
async function drawSketches(html: string, onProgress?: (done: number, total: number) => void): Promise<string> {
  const re = /<figure class="sketch-fig" data-subject="([^"]*)" data-labels="([^"]*)"><div class="sk-art"><\/div>/g;
  const found = [...html.matchAll(re)];
  if (!found.length) return html;
  const ar = /<html lang="ar"/.test(html);
  const unesc = (x: string) => x.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  let done = 0;
  const art = await Promise.all(found.map(async m => {
    const subject = unesc(m[1]);
    let labels: string[] = []; try { labels = JSON.parse(unesc(m[2])); } catch { /* none */ }
    const id = `vt_sketch_${hash(subject + labels.join('|') + (/\bdraw-vector\b/.test(html) ? '|v' : ''))}`;
    let out = sketchCache.get(id) || (() => { try { return localStorage.getItem(id) || ''; } catch { return ''; } })();
    if (!out && sheetKey) {
      try {
        const r = await fetch('/api/study/sketch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: sheetKey, subject, labels, ar, mode: /class="[^"]*\bdraw-vector\b/.test(html) ? 'svg' : undefined }) });
        const j = await r.json();
        if (j.kind === 'image') out = `<img src="${await shrink(j.mime, j.data)}" alt="">`;
        else if (j.kind === 'svg') out = j.svg;
        if (out) { sketchCache.set(id, out); try { localStorage.setItem(id, out); } catch { /* full */ } }
      } catch { /* leave empty */ }
    }
    onProgress?.(++done, found.length);
    return out;
  }));
  let k = 0;
  return html.replace(re, (whole) => { const a = art[k++]; return a ? whole.replace('<div class="sk-art"></div>', `<div class="sk-art">${a}</div>`) : '<figure class="sketch-fig is-empty"><div class="sk-art"></div>'; });
}

/** Draws each ```diagram block as an SVG (Mermaid, loaded only when a sheet has one). A diagram that will not parse is left out. */
/** The sheet fonts, loaded into the app page too so Mermaid measures labels with the font they print in. */
async function loadSheetFonts() {
  if (!document.querySelector('link[data-sheet-fonts]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FONTS_URL; l.dataset.sheetFonts = '1'; document.head.appendChild(l);
  }
  try {
    await Promise.race([Promise.all(['500 16px "IBM Plex Sans Arabic"', '500 16px "Noto Naskh Arabic"'].map(f => document.fonts.load(f, 'أبجد abc'))), new Promise(r => setTimeout(r, 3500))]);
  } catch { /* fall back to system fonts */ }
}

/** A top-down tree with more than 4 children under one box is unreadable on A4: turn it sideways. */
function widen(code: string, ar: boolean): string {
  const m = /^\s*(flowchart|graph)\s+(TD|TB)\b/im.exec(code);
  if (!m) return code;
  const kids = new Map<string, number>();
  for (const e of code.matchAll(/^\s*([\w-]+)[^\n]*?--+>/gm)) kids.set(e[1], (kids.get(e[1]) || 0) + 1);
  return Math.max(0, ...kids.values()) > 4 ? code.replace(m[0], `${m[1]} ${ar ? 'RL' : 'LR'}`) : code;
}

async function drawDiagrams(html: string, tplId?: TemplateId): Promise<string> {
  if (!html.includes('class="mermaid"')) return html;
  const t = tplOf(tplId);
  const [a, a2, , b2, paper, , ink] = t.c;
  const sketch = /class="[^"]*\bsketch\b/.test(html);
  try {
    await loadSheetFonts();
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize({ startOnLoad: false, theme: 'base', securityLevel: 'strict', look: sketch ? 'handDrawn' : 'classic', handDrawnSeed: 7,
      fontFamily: '"IBM Plex Sans Arabic", sans-serif',
      themeVariables: { primaryColor: t.id === 'ink' ? '#ffffff' : a2, primaryBorderColor: a, primaryTextColor: ink, textColor: ink, lineColor: a,
        secondaryColor: b2, tertiaryColor: paper, mainBkg: t.id === 'ink' ? '#ffffff' : a2, nodeBorder: a, clusterBkg: paper, clusterBorder: a,
        actorBkg: a2, actorBorder: a, actorTextColor: ink, signalColor: ink, signalTextColor: ink, noteBkgColor: paper, noteBorderColor: a,
        fontSize: '17px' },
      flowchart: { useMaxWidth: true, nodeSpacing: 18, rankSpacing: 32, padding: 12, wrappingWidth: 160, htmlLabels: true },
      mindmap: { useMaxWidth: true, padding: 10 } });
    const unesc = (x: string) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const parts = html.split(/<figure class="diagram"><pre class="mermaid">([\s\S]*?)<\/pre><\/figure>/);
    let out = parts[0];
    for (let k = 1; k < parts.length; k += 2) {
      try {
        const { svg } = await mermaid.render(`dg${Date.now().toString(36)}${k}`, widen(unesc(parts[k]), /lang="ar"/.test(html)));
        out += `<figure class="diagram">${svg}</figure>`;
      } catch { /* bad diagram: skip it */ }
      out += parts[k + 1];
    }
    return out;
  } catch { return html.replace(/<figure class="diagram"><pre class="mermaid">[\s\S]*?<\/pre><\/figure>/g, ''); }
}

const CSS = `
@page{size:A4;margin:13mm 14mm 14mm}
:root{--ink:#1d1b20;--mut:#5d5862;--wine:#7a1f2b;--wine2:#f6ecec;--teal:#0f5c5c;--teal2:#e8f2f1;--sand:#fbf7ef;--line:#ddd5c8}
*{box-sizing:border-box}
html,body{background:#fff}
body{font-family:'IBM Plex Sans Arabic',system-ui,sans-serif;color:var(--ink);font-size:10.3pt;line-height:1.65;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@media screen{body{max-width:190mm;margin:10mm auto;padding:0 8mm}}
.ex,.ex *{font-family:'Noto Naskh Arabic',serif}
.ex{font-size:1.08em}
h1{font-size:25pt;margin:4px 0 0;line-height:1.3}
.cover{margin-bottom:12px}
.cover.full{break-after:page}
.cover .kick{color:var(--wine);font-weight:700}
.toc{margin-top:14px;border-top:1.5px solid var(--line)}
.toc div{display:flex;gap:10px;padding:5px 0;border-bottom:1px solid var(--line)}
.toc .u{color:var(--wine);font-weight:700;width:9mm}
.toc .p{margin-inline-start:auto;color:var(--mut);font-size:9pt}
.how{background:var(--sand);border-radius:6px;padding:8px 12px;margin-top:12px}
.how p{margin:2px 0}
.sec{margin-top:16px}
.sec.brk{break-before:page;margin-top:0}
.head{display:flex;align-items:baseline;gap:10px;border-bottom:2.5px solid var(--wine);padding-bottom:5px;margin-bottom:9px;break-after:avoid}
.head .n{font-weight:700;color:#fff;background:var(--wine);border-radius:5px;padding:0 9px;font-size:12pt}
.head h2{margin:0;font-size:16.5pt;color:var(--wine)}
.head .meta{margin-inline-start:auto;color:var(--mut);font-size:9pt}
.one{background:var(--sand);border-inline-start:4px solid var(--wine);padding:6px 11px;margin:0 0 9px;font-weight:500}
h3{font-size:11pt;margin:9px 0 3px;color:var(--teal);break-after:avoid}
p{margin:3px 0 6px}
table{width:100%;border-collapse:collapse;margin:4px 0 8px;font-size:10pt;break-inside:avoid}
th{background:var(--wine);color:#fff;font-weight:500;padding:3px 7px;text-align:start}
td{border-bottom:1px solid var(--line);padding:3px 7px;vertical-align:top}
tr:nth-child(even) td{background:#fcfaf6}
td.k{font-weight:700}
ol,ul{margin:2px 0 6px;padding-inline-start:20px}
li{margin:1px 0}
li>ul{margin:2px 0 3px;list-style:circle}
ol>li{margin:4px 0}
.box{border-radius:6px;padding:7px 11px;margin:7px 0 9px;break-inside:avoid}
.box .bt{font-weight:700;margin-bottom:2px}
.box p{margin:2px 0}
.box.example{background:var(--teal2)}
.box.example .bt,.box.example b{color:var(--teal)}
.box.trap{border:1.5px dashed var(--wine)}
.box.trap .bt{color:var(--wine)}
.box.quiz{background:#faf8fb;border:1px solid #ebe4ee}
.box.note{background:var(--sand)}
.box.memo{border:1.5px solid var(--teal);background:#fff}
.box.memo .bt{color:var(--teal)}
.pg{display:inline-block;font-size:8pt;color:var(--mut);border:1px solid var(--line);border-radius:4px;padding:0 4px;margin-inline-start:3px;line-height:1.5}
b{font-weight:700}
.foot{margin-top:18px;text-align:center;color:#b3aca3;font-size:8pt}
.diagram{margin:8px 0 10px;padding:8px;border:1px solid var(--line);border-radius:8px;background:#fff;text-align:center;break-inside:avoid}
.diagram svg{max-width:100%;height:auto;max-height:150mm}
.diagram svg .nodeLabel,.diagram svg .label{font-weight:500}
.diagram svg foreignObject{overflow:visible}
.diagram svg foreignObject > div{display:flex!important;align-items:center;justify-content:center;width:100%;height:100%;text-align:center;line-height:1.35!important;white-space:normal!important}
.diagram svg .nodeLabel p{margin:0}
.sketch .diagram{background:#fff;border-style:dashed}
pre.code{background:#f6f4f0;border-radius:6px;padding:6px 9px;font-size:9pt;white-space:pre-wrap;direction:ltr;text-align:left}
.box.answers{border:1.5px solid var(--teal);background:#fff;padding:7px 9px}
.box.answers .bt{color:var(--teal)}
.box.answers table{margin:2px 0 0;font-size:9.4pt;break-inside:auto}
.box.answers th{background:var(--teal)}
.box.answers td.k{width:8mm;text-align:center;color:var(--teal)}
.box.answers td:last-child{width:14mm;white-space:nowrap}
.st-qbank ol>li{margin:5px 0;padding-inline-start:2px}
.st-qbank ol>li::marker{font-weight:700;color:var(--wine)}
.st-qbank h3{margin-top:12px}
.sketch-fig{margin:8px 0 10px;break-inside:avoid;display:flex;gap:12px;align-items:center}
.sketch-fig .sk-art{flex:1;min-width:0;text-align:center}
.sketch-fig .sk-art img,.sketch-fig .sk-art svg{max-width:100%;max-height:70mm;height:auto;mix-blend-mode:multiply}
.sketch-fig .sk-art svg text{font-family:'IBM Plex Sans Arabic',sans-serif}
.sketch-fig figcaption{flex:0 0 34%;font-size:9.5pt}
.sketch-fig figcaption ol{margin:0;padding-inline-start:18px}
.sketch-fig.is-empty{display:none}
.st-sketch .sec p,.st-sketch .sec li{font-size:10.4pt}
.st-sketch .diagram{border:0;background:transparent;padding:4px 0}
.st-sketch .box{border-radius:10px 4px 12px 6px}
/* Question bank: an exam paper */
.st-qbank{font-family:'Noto Naskh Arabic',Georgia,serif}
.st-qbank h1{font-size:20pt;text-align:center}
.st-qbank .cover .kick{text-align:center;color:#444}
.st-qbank .toc{display:none}
.exam-head{display:flex;gap:14px;border:1.5px solid #111;border-radius:4px;padding:7px 10px;margin-bottom:10px;font-size:10pt}
.exam-head span{flex:1;display:flex;gap:6px;align-items:flex-end}
.exam-head i{flex:1;border-bottom:1px dotted #111;height:1em}
.st-qbank .head{border-bottom:1.5px solid #111;border-top:1.5px solid #111;padding:4px 0}
.st-qbank ol>li{margin:7px 0}
.st-qbank .box.answers{border:1.5px solid #111;break-before:auto}
.st-qbank .box.answers th{background:#111}
/* Cheat sheet: two dense columns */
.st-cheat{font-size:8.6pt;line-height:1.45}
.st-cheat .cover{margin-bottom:6px;border-bottom:2px solid var(--wine);padding-bottom:4px}
.st-cheat h1{font-size:16pt;margin:0}
.st-cheat .cols{columns:2;column-gap:6mm;column-rule:1px solid var(--line)}
.st-cheat .sec{break-inside:avoid;margin:0 0 7px}
.st-cheat .head{padding:3px 7px;margin-bottom:4px}
.st-cheat .head h2{font-size:10.5pt}
.st-cheat .head .n{font-size:9pt;padding:0 6px}
.st-cheat .head .meta{font-size:7.5pt}
.st-cheat table{font-size:8.2pt}
.st-cheat th,.st-cheat td{padding:2px 5px}
.st-cheat .box{padding:4px 7px;margin:4px 0}
.st-cheat ul,.st-cheat ol{margin:1px 0 3px;padding-inline-start:14px}
.st-cheat .foot{margin-top:6px}
/* Mind maps */
.st-mindmap .cover .diagram{border:0;margin-top:12px}
.st-mindmap .diagram{border:0;background:transparent}
.st-mindmap .sec{break-inside:avoid}
`;

/** Opens the print dialog for the sheet, where "Save as PDF" gives the file. */
export async function printSheet(text: string, tpl?: TemplateId, onProgress?: (done: number, total: number) => void): Promise<void> {
  const html = await drawSketches(await drawDiagrams(sheetToHtml(text, tpl), tpl || tplFor(text)), onProgress);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;opacity:0;pointer-events:none';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open(); doc.write(html); doc.close();
  await new Promise<void>(r => (frame.contentWindow!.document.readyState === 'complete' ? r() : frame.onload = () => r()));
  try { await Promise.race([frame.contentDocument!.fonts.ready, new Promise(r => setTimeout(r, 4000))]); } catch { /* fonts not critical */ }
  await new Promise(r => setTimeout(r, 250));
  const win = frame.contentWindow!;
  win.focus();
  win.print();
  setTimeout(() => frame.remove(), 60000);
}

/** Opens the sheet in a new tab, for a look before printing. */
export async function previewSheet(text: string, tpl?: TemplateId) {
  const tab = window.open('', '_blank');
  const url = URL.createObjectURL(new Blob([await drawSketches(await drawDiagrams(sheetToHtml(text, tpl), tpl || tplFor(text)))], { type: 'text/html' }));
  if (tab) tab.location.href = url; else window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}
