import { NextRequest, NextResponse } from 'next/server';
import { TUTOR_MODELS } from '@/lib/ai/tutor';

export const maxDuration = 120;
const API = 'https://generativelanguage.googleapis.com/v1beta';

/** Image models this key can use, best first (found at run time so new model names work). */
let imageModels: { key: string; list: string[]; at: number } | null = null;
async function findImageModels(apiKey: string): Promise<string[]> {
  if (imageModels && imageModels.key === apiKey && Date.now() - imageModels.at < 3600_000) return imageModels.list;
  let list: string[] = [];
  try {
    const r = await fetch(`${API}/models?pageSize=200&key=${encodeURIComponent(apiKey)}`);
    const j = await r.json();
    list = (j.models || [])
      .filter((m: any) => /image/i.test(m.name) && !/imagen/i.test(m.name) && (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m: any) => String(m.name).replace(/^models\//, ''))
      .sort((a: string, b: string) => Number(/flash/.test(b)) - Number(/flash/.test(a)) || b.localeCompare(a, undefined, { numeric: true }));
  } catch { /* no list: SVG only */ }
  imageModels = { key: apiKey, list, at: Date.now() };
  return list;
}

const PEN = 'A hand-drawn black ink line drawing on plain white paper, like a good teacher sketching in a notebook to explain a lesson. Thin pen lines, simple and clear, no shading, no colour, no background, no frame.';

async function drawImage(apiKey: string, subject: string): Promise<{ mime: string; data: string } | null> {
  for (const model of (await findImageModels(apiKey)).slice(0, 3)) {
    try {
      const r = await fetch(`${API}/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${PEN}\nDraw: ${subject}\nWhere parts must be named, put small numbers 1, 2, 3… next to them with short leader lines. Do not write any words or letters, only those numbers.` }] }],
          generationConfig: { responseModalities: ['IMAGE'] },
        }),
      });
      if (!r.ok) continue;
      const j = await r.json();
      const part = j.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData?.data);
      if (part) return { mime: part.inlineData.mimeType || 'image/png', data: part.inlineData.data };
    } catch { /* next model */ }
  }
  return null;
}

/** Only drawing elements survive: no scripts, links, event handlers or embedded HTML. */
function cleanSvg(raw: string): string | null {
  const m = /<svg[\s\S]*<\/svg>/i.exec(raw);
  if (!m) return null;
  let s = m[0];
  if (/<(script|foreignObject|iframe|image|use)\b/i.test(s)) s = s.replace(/<(script|foreignObject|iframe|image|use)\b[\s\S]*?(<\/\1>|\/>)/gi, '');
  s = s.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/(href|xlink:href)\s*=\s*("[^"]*"|'[^']*')/gi, '');
  return s.length < 60_000 ? s : null;
}

async function drawSvg(apiKey: string, subject: string, labels: string[], ar: boolean): Promise<string | null> {
  const prompt = `Draw this as a single SVG line drawing, the way a teacher sketches on paper to explain it: ${subject}
Rules:
- viewBox="0 0 600 360", no width/height attributes, white/transparent background.
- Draw the actual thing (its real shape and parts), recognisable, with simple strokes: stroke="#1d1b20", fill="none" (a light fill like #f3efe8 only where it helps), stroke-width 2–3, stroke-linecap="round", stroke-linejoin="round".
- ${labels.length ? `Mark these ${labels.length} parts with the numbers 1–${labels.length} in this order: ${labels.map((l, i) => `${i + 1} = ${l}`).join(', ')}.` : 'Mark up to 4 important parts with the numbers 1, 2, 3, 4.'} Write ONLY the number in a small circle (r=13, white fill, font-size 16, text-anchor="middle") placed in empty space outside the drawing, with a thin leader line to the part. No words anywhere in the SVG (the names are printed beside it). Numbers and leader lines must not cross or overlap each other or the strokes of the drawing.
- No scripts, no images, no foreignObject. Return only the <svg>…</svg>.`;
  for (const model of TUTOR_MODELS) {
    try {
      const r = await fetch(`${API}/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.4 } }),
      });
      if (!r.ok) continue;
      const j = await r.json();
      const text = (j.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('');
      const svg = cleanSvg(text);
      if (svg) return svg;
    } catch { /* next model */ }
  }
  return null;
}

/** One sketch for a study sheet: an image model when the key has one, else an SVG drawn by the text model. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const apiKey = String(body.apiKey || process.env.GEMINI_API_KEY || '').trim();
  const subject = String(body.subject || '').slice(0, 600).trim();
  const labels = (Array.isArray(body.labels) ? body.labels : []).map((l: any) => String(l).slice(0, 60)).slice(0, 8);
  if (!apiKey || !subject) return NextResponse.json({ error: 'missing' }, { status: 400 });
  if (body.mode !== 'svg') {
    const img = await drawImage(apiKey, subject);
    if (img) return NextResponse.json({ kind: 'image', ...img });
  }
  const svg = await drawSvg(apiKey, subject, labels, !!body.ar);
  if (svg) return NextResponse.json({ kind: 'svg', svg });
  return NextResponse.json({ error: 'could not draw' }, { status: 502 });
}
