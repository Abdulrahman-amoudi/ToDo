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

export type SheetStyle = 'classic' | 'visual' | 'qbank';
export const sheetStyle = (text: string): SheetStyle => (/@sheet[^\n]*style\s*=\s*(visual|qbank)/i.exec(text)?.[1]?.toLowerCase() as SheetStyle) || 'classic';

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
    .replace(/(?:\s*\[\[(?:\d+\s*[:·]\s*)?\d+\]\])+/g, run => {
      const pages = [...new Set([...run.matchAll(/(\d+)\]\]/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
      const label = pages.length > 2 ? `${pages[0]}–${pages[pages.length - 1]}` : pages.join('، ');
      return ` <span class="pg">${ar ? 'ص ' + label.replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)]) : 'p. ' + label}</span>`;
    });
}

/** Markdown-lite for the inside of a section or a box. */
function blocks(lines: string[], ar: boolean): string {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim() || /^\s*([-*_]\s*){3,}$/.test(l)) { i++; continue; }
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
      const [h, ...r] = rows;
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

const toArDigits = (n: number) => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

export function sheetToHtml(text: string): string {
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
  const num = (n: number) => (ar ? toArDigits(n) : String(n));
  const style = sheetStyle(text);

  const cover = `<section class="cover${long ? ' full' : ''}">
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
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;700&family=Noto+Naskh+Arabic:wght@500;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body class="st-${style}">
${cover}
${secs}
<div class="foot">Shattib · شطّب</div>
</body></html>`;
}

/** Draws each ```diagram block as an SVG (Mermaid, loaded only when a sheet has one). A diagram that will not parse is left out. */
async function drawDiagrams(html: string): Promise<string> {
  if (!html.includes('class="mermaid"')) return html;
  try {
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict', fontFamily: 'IBM Plex Sans Arabic, sans-serif',
      themeVariables: { primaryColor: '#f6ecec', primaryBorderColor: '#7a1f2b', primaryTextColor: '#1d1b20', lineColor: '#7a6f66', secondaryColor: '#e8f2f1', tertiaryColor: '#fbf7ef', fontSize: '17px' },
      flowchart: { useMaxWidth: true, nodeSpacing: 16, rankSpacing: 30, padding: 8, wrappingWidth: 150, htmlLabels: true },
      mindmap: { useMaxWidth: true, padding: 8 } });
    const unesc = (x: string) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const parts = html.split(/<figure class="diagram"><pre class="mermaid">([\s\S]*?)<\/pre><\/figure>/);
    let out = parts[0];
    for (let k = 1; k < parts.length; k += 2) {
      try {
        const { svg } = await mermaid.render(`dg${Date.now().toString(36)}${k}`, unesc(parts[k]));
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
.cover.full{min-height:250mm;display:flex;flex-direction:column;justify-content:center;break-after:page}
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
.diagram svg{max-width:100%;height:auto;max-height:235mm}
.diagram svg .nodeLabel,.diagram svg .label{font-weight:500}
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
.st-visual .sec p,.st-visual .sec li{font-size:10pt}
.st-visual .diagram{border-color:#e8dcdc;background:#fffdfb}
`;

/** Opens the print dialog for the sheet, where "Save as PDF" gives the file. */
export async function printSheet(text: string): Promise<void> {
  const html = await drawDiagrams(sheetToHtml(text));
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
export async function previewSheet(text: string) {
  const tab = window.open('', '_blank');
  const url = URL.createObjectURL(new Blob([await drawDiagrams(sheetToHtml(text))], { type: 'text/html' }));
  if (tab) tab.location.href = url; else window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}
