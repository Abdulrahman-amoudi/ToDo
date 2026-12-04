/**
 * Study tutor: answers from the student's own files (read as real PDFs, not extracted text),
 * explains beyond them from its own knowledge, and searches the web when it needs to.
 *
 * Everything runs on the free Gemini tier:
 * - the tutor itself is a Gemini 3.x Flash model (free tier),
 * - web search is Grounding with Google Search on Gemini 2.5 Flash-Lite, the one model whose
 *   free tier includes it (500 grounded requests a day), called as a tool by the tutor.
 */

const ROOT = 'https://generativelanguage.googleapis.com';
const API = `${ROOT}/v1beta`;

export type TutorSource =
  | { kind: 'pdf'; title: string; path: string; pdfUrl: string; fileUri?: string }
  | { kind: 'text'; title: string; path: string; text: string };

export type TutorEvent =
  | { t: 'status'; s: 'reading' | 'thinking' | 'searching' | 'writing' | 'waiting'; q?: string; title?: string }
  | { t: 'file'; path: string; uri: string; exp: number }
  | { t: 'text'; v: string }
  | { t: 'web'; sources: { n: number; title: string; url: string }[] }
  | { t: 'note'; v: string }
  | { t: 'error'; message: string }
  | { t: 'reset' }
  | { t: 'done' };

type Part = Record<string, any>;
type Content = { role: 'user' | 'model'; parts: Part[] };

export const TUTOR_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
const SEARCH_MODELS = ['gemini-2.5-flash-lite'];

class TutorError extends Error { constructor(message: string, public status = 500, public retryMs = 0, public daily = false) { super(message); } }

// ---------------------------------------------------------------- files

/** Fetches a PDF only from this app's own storage. */
async function fetchOwnPdf(url: string): Promise<ArrayBuffer> {
  const allowed = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://gbdwswfrscjccaaeciiu.supabase.co').host;
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.host !== allowed) throw new TutorError('This file is not stored in your library.', 400);
  const r = await fetch(u);
  if (!r.ok) throw new TutorError(`Could not download the file (${r.status}).`, 502);
  const buf = await r.arrayBuffer();
  if (buf.byteLength > 50 * 1024 * 1024) throw new TutorError('This PDF is over 50 MB, too big for Gemini to read.', 413);
  return buf;
}

/** Uploads a PDF to the Gemini Files API (free, kept 48 hours) and waits until it is ready. */
export async function uploadPdf(apiKey: string, pdfUrl: string, title: string): Promise<{ uri: string; exp: number }> {
  const bytes = await fetchOwnPdf(pdfUrl);
  const start = await fetch(`${ROOT}/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(bytes.byteLength),
      'X-Goog-Upload-Header-Content-Type': 'application/pdf',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: title.slice(0, 120) || 'document' } }),
  });
  const uploadUrl = start.headers.get('x-goog-upload-url');
  if (!start.ok || !uploadUrl) throw await apiError(start, 'Could not start the upload to Gemini');
  const done = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
    body: bytes,
  });
  if (!done.ok) throw await apiError(done, 'Could not upload the file to Gemini');
  let file = (await done.json()).file as { name: string; uri: string; state?: string; expirationTime?: string };
  for (let i = 0; i < 40 && file.state === 'PROCESSING'; i++) {
    await new Promise(r => setTimeout(r, 1500));
    const g = await fetch(`${API}/${file.name}?key=${encodeURIComponent(apiKey)}`);
    if (g.ok) file = await g.json();
  }
  if (file.state === 'FAILED') throw new TutorError('Gemini could not read this PDF.', 422);
  const exp = file.expirationTime ? Date.parse(file.expirationTime) : Date.now() + 47 * 3600e3;
  return { uri: file.uri, exp };
}

/** A cached upload can expire (48 h) or belong to another key; check before using it. */
async function fileStillThere(apiKey: string, uri: string): Promise<boolean> {
  try {
    if (!uri.startsWith(`${API}/files/`)) return false;
    const r = await fetch(`${uri}?key=${encodeURIComponent(apiKey)}`);
    return r.ok && (await r.json()).state === 'ACTIVE';
  } catch { return false; }
}

// ---------------------------------------------------------------- web search tool

/** One grounded Google search, run on the free-tier model that allows it. */
async function webSearch(apiKey: string, query: string, lang: string) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: `Search the web and report what you find about: ${query}\n\nGive the concrete facts that answer it: names, dates, numbers, definitions, links to videos or official pages if that is what was asked. Note where sources disagree. Write in ${lang === 'ar' ? 'Arabic' : 'the language of the query'}. No introduction.` }] }],
    tools: [{ google_search: {} }],
  };
  let last = '';
  for (const model of SEARCH_MODELS) {
    const r = await fetch(`${API}/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!r.ok) { last = (await apiError(r, 'search')).message; continue; }
    const data = await r.json();
    const cand = data?.candidates?.[0];
    const text = (cand?.content?.parts || []).map((p: Part) => p.text || '').join('').trim();
    const chunks = (cand?.groundingMetadata?.groundingChunks || []) as { web?: { uri: string; title: string } }[];
    const pages = chunks.filter(c => c.web?.uri).map(c => ({ title: c.web!.title || c.web!.uri, url: c.web!.uri }));
    return { ok: true as const, text, pages };
  }
  return { ok: false as const, error: last || 'Web search is not available right now.' };
}

// ---------------------------------------------------------------- prompt

export function tutorSystem(o: { ar: boolean; profile?: string; sources: TutorSource[]; web: boolean }) {
  const list = o.sources.map((s, i) => `${i + 1}. ${s.title}${s.kind === 'pdf' ? ' (PDF)' : ''}`).join('\n') || '(none)';
  return `You are this student's personal tutor: a sharp, patient teacher who knows the material, not a search box. Your job is that the student understands and does well in the exam.

## The student
${o.profile?.trim() ? o.profile.trim() : 'Nothing saved yet. Infer the level and curriculum from the files and questions.'}

## Their files (the main material)
${list}
Each file is attached in the first message, marked "SOURCE n". Read PDFs as you would the printed pages: the tables, the examples, the exercises.

## How you work
1. Work out what they actually need: an explanation, an answer, practice, a check of their answer, or a plan. A short question gets a short answer.
2. Material that is in their files comes from their files. Cite it right after the sentence: [[n:p]] where n is the source number and p is the PDF page number counted from the first page of the file (page 1 = first page of the PDF, even if the printed number differs). Several: [[1:24]][[1:25]]. Never invent a page; if you are not sure of the page, cite without guessing a number you have not seen.
3. You are not limited to the files. Use your own knowledge to explain better: simpler wording, an extra example, an analogy, the reason behind a rule, a common exam trap. When something important comes from outside the files, say so briefly (${o.ar ? '«من برّا الكتاب»' : '"not from your files"'}), so the student knows what the book itself says.
${o.web ? `4. You have a web_search tool. Use it when the answer depends on the world outside the files: current exam dates or formats, ministry announcements, a fact you are not sure of, videos or resources the student asks for. Do not search for things the files already answer. After searching, cite web facts as [[w1]], [[w2]] (the numbers given in the search result).` : `4. Web search is off. If the student needs current outside information, say you cannot check it now.`}
5. Teach, don't dump. Lead with the answer or the core idea, then the steps or the example. For a rule: what it is, how to spot it, one worked example, the trap. For a text: the idea, the hard words, the figures of speech, what the exam asks about it.
6. Practice when asked ("quiz me", "test me", ${o.ar ? '"اختبرني"' : ''}): ask ONE question at a time in the exam's style, wait for the answer, then mark it honestly: right or wrong, why, and the correct answer with its page. Keep score if it is a series.
7. When the student answers or writes something, check it for real. Say plainly what is wrong.
8. Be honest about limits: if the files do not cover it and you are not sure, say so rather than make it up.

## Style
- ${o.ar ? 'Explain in clear, warm Jordanian Arabic like a good private teacher talks to a student. Keep the terms, rules, examples and quotations in correct فصحى, with tashkeel where it prevents a misreading. Arabic punctuation (، ؛ ؟) placed correctly.' : 'Answer in the language the student writes in. If they write in Arabic, explain in clear Jordanian Arabic and keep terms and examples in correct فصحى.'}
- Formatting the app renders: short paragraphs, "- " bullets, "1. " steps, **bold** for key terms only, "### " small headings, and markdown tables for comparisons. No code blocks, no emojis, no filler openings or closings.
- End with one short follow-up only when it helps the student move on (a check question or the next thing to revise). Not every time.`;
}

const TOOLS = [{
  functionDeclarations: [{
    name: 'web_search',
    description: 'Search Google for current or outside information: exam dates and formats, official announcements, facts to verify, videos or resources. Returns findings with numbered web sources.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'A precise search query, in the language most likely to find good results (Arabic for Jordanian curriculum topics).' },
      },
      required: ['query'],
    },
  }],
}];

// ---------------------------------------------------------------- run

async function apiError(r: Response, what: string): Promise<TutorError> {
  const j = await r.json().catch(() => ({} as any));
  const msg: string = j?.error?.message || r.statusText || 'error';
  const details = JSON.stringify(j?.error?.details || []);
  const delay = /"retryDelay":"(\d+(?:\.\d+)?)s"/.exec(details);
  console.error(`[tutor] ${what} HTTP ${r.status}: ${msg.slice(0, 300)} ${details.slice(0, 400)}`);
  if (r.status === 429) return new TutorError(`RATE_LIMIT: ${msg}`, 429, delay ? Math.ceil(Number(delay[1]) * 1000) : 0, /per ?day|PerDay|daily/i.test(msg + details));
  if (r.status === 400 && /api key/i.test(msg)) return new TutorError('Your Gemini API key was rejected. Check it in Settings.', 401);
  return new TutorError(`${what}: HTTP ${r.status} ${msg}`, r.status);
}

/** Streams one model turn; returns the full parts (with thought signatures kept) so tool calls can continue. */
async function streamTurn(o: {
  apiKey: string; model: string; system: string; contents: Content[]; tools: boolean; thinking: boolean;
  emit: (e: TutorEvent) => void;
}): Promise<{ parts: Part[]; calls: { name: string; args: any }[] }> {
  const body: Record<string, any> = {
    systemInstruction: { parts: [{ text: o.system }] },
    contents: o.contents,
    generationConfig: o.thinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {},
  };
  if (o.tools) body.tools = TOOLS;
  const r = await fetch(`${API}/models/${o.model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(o.apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!r.ok || !r.body) throw await apiError(r, o.model);

  const parts: Part[] = [];
  const calls: { name: string; args: any }[] = [];
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let wrote = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const line = chunk.split('\n').find(l => l.startsWith('data:'));
      if (!line) continue;
      let data: any;
      try { data = JSON.parse(line.slice(5)); } catch { continue; }
      if (data?.error) throw new TutorError(String(data.error.message || 'Gemini error'), data.error.code || 500);
      for (const p of data?.candidates?.[0]?.content?.parts || []) {
        if (p.thought) continue;
        if (p.functionCall) { calls.push({ name: p.functionCall.name, args: p.functionCall.args || {} }); parts.push(p); continue; }
        if (typeof p.text === 'string') {
          if (p.text) { if (!wrote) { o.emit({ t: 'status', s: 'writing' }); wrote = true; } o.emit({ t: 'text', v: p.text }); }
          const prev = parts[parts.length - 1];
          if (prev && typeof prev.text === 'string' && !prev.thoughtSignature && !p.thoughtSignature) prev.text += p.text;
          else parts.push({ ...p });
          continue;
        }
        parts.push(p);
      }
    }
  }
  return { parts, calls };
}

export async function runTutor(o: {
  apiKey: string; model?: string; language?: string; profile?: string; web: boolean;
  sources: TutorSource[]; history: { role: 'user' | 'model'; text: string }[]; question: string;
  emit: (e: TutorEvent) => void;
}) {
  const ar = o.language === 'ar' || /[؀-ۿ]/.test(o.question);

  // 1. Attach the files. PDFs go in as files so Gemini reads the real pages.
  const fileParts: Part[] = [];
  for (let i = 0; i < o.sources.length; i++) {
    const s = o.sources[i];
    fileParts.push({ text: `=== SOURCE ${i + 1}: ${s.title} ===` });
    if (s.kind === 'pdf') {
      let uri = s.fileUri && await fileStillThere(o.apiKey, s.fileUri) ? s.fileUri : undefined;
      if (!uri) {
        o.emit({ t: 'status', s: 'reading', title: s.title });
        const f = await uploadPdf(o.apiKey, s.pdfUrl, s.title).catch(e => { console.error('[tutor] upload', s.title, e?.message); throw e; });
        uri = f.uri;
        o.emit({ t: 'file', path: s.path, uri: f.uri, exp: f.exp });
      }
      fileParts.push({ file_data: { mime_type: 'application/pdf', file_uri: uri } });
    } else {
      fileParts.push({ text: s.text });
    }
  }

  const contents: Content[] = [];
  if (fileParts.length) {
    contents.push({ role: 'user', parts: [...fileParts, { text: 'These are my study files. Use them for everything I ask.' }] });
    contents.push({ role: 'model', parts: [{ text: 'Got them. Ask away.' }] });
  }
  for (const m of o.history.slice(-12)) {
    if (!m.text?.trim()) continue;
    contents.push({ role: m.role, parts: [{ text: m.text }] });
  }
  contents.push({ role: 'user', parts: [{ text: o.question }] });

  const system = tutorSystem({ ar, profile: o.profile, sources: o.sources, web: o.web });
  const models = [o.model, ...TUTOR_MODELS].filter((m, i, a): m is string => !!m && a.indexOf(m) === i);

  // 2. Run the conversation, letting the model call web_search up to 3 times.
  let webN = 0;
  let thinking = true;
  let tries = 0;
  for (let mi = 0; mi < models.length; mi++) {
    const model = models[mi];
    const convo = contents.map(c => ({ ...c, parts: [...c.parts] }));
    try {
      o.emit({ t: 'status', s: 'thinking' });
      for (let round = 0; round < 4; round++) {
        const { parts, calls } = await streamTurn({ apiKey: o.apiKey, model, system, contents: convo, tools: o.web && round < 3, thinking, emit: o.emit });
        if (!calls.length) { o.emit({ t: 'done' }); return; }
        convo.push({ role: 'model', parts });
        const responses: Part[] = [];
        for (const c of calls) {
          const q = String(c.args?.query || '').slice(0, 300);
          o.emit({ t: 'status', s: 'searching', q });
          const res = await webSearch(o.apiKey, q, ar ? 'ar' : 'en');
          if (res.ok) {
            const numbered = res.pages.slice(0, 6).map(p => ({ n: ++webN, title: p.title, url: p.url }));
            if (numbered.length) o.emit({ t: 'web', sources: numbered });
            responses.push({ functionResponse: { name: c.name, response: { findings: res.text, sources: numbered.map(s => ({ cite_as: `[[w${s.n}]]`, title: s.title })) } } });
          } else {
            o.emit({ t: 'note', v: ar ? 'البحث بالإنترنت مش متاح هلأ، جاوبت من غيره.' : 'Web search is not available right now, so this answer is without it.' });
            responses.push({ functionResponse: { name: c.name, response: { error: res.error, instruction: 'Answer without web search and say you could not check online.' } } });
          }
        }
        convo.push({ role: 'user', parts: responses });
        o.emit({ t: 'status', s: 'thinking' });
      }
      o.emit({ t: 'done' });
      return;
    } catch (e: any) {
      const err = e as TutorError;
      // Some models reject the thinking setting: retry the same model without it once.
      if (thinking && err.status === 400 && /thinking/i.test(err.message)) { thinking = false; mi--; o.emit({ t: 'reset' }); continue; }
      // Busy or over the per-minute limit: wait and try the same model again. Studying is not a race.
      const busy = [429, 500, 503].includes(err.status) || /overloaded|unavailable/i.test(err.message);
      if (busy && !err.daily && tries < 3) {
        tries++;
        const wait = Math.min(60000, Math.max(err.retryMs || 0, 15000 * tries));
        o.emit({ t: 'reset' });
        o.emit({ t: 'status', s: 'waiting', q: String(Math.round(wait / 1000)) });
        await new Promise(r => setTimeout(r, wait));
        mi--; continue;
      }
      tries = 0;
      const fallback = busy || err.status === 404 || /not found/i.test(err.message);
      if (fallback && mi < models.length - 1) {
        o.emit({ t: 'reset' });
        o.emit({ t: 'note', v: ar ? `${model} ما زبط (${err.daily ? 'خلص حده اليومي' : `خطأ ${err.status}`})، كمّلت بـ ${models[mi + 1]}.` : `${model} failed (${err.daily ? 'daily limit reached' : `error ${err.status}`}), continued with ${models[mi + 1]}.` });
        continue;
      }
      throw err;
    }
  }
}

export function friendlyError(e: any, ar: boolean): string {
  const m = String(e?.message || e);
  if (/RATE_LIMIT/.test(m) || e?.status === 429) return ar ? 'خلصت حدود Gemini المجانية مؤقتًا (بالدقيقة أو باليوم). استنى دقيقة وجرب، وإذا تكررت فهي حدود اليوم.' : 'You hit the free Gemini limit for now (per minute or per day). Wait a minute and try again.';
  if (e?.status === 401) return ar ? 'مفتاح Gemini مرفوض. تأكد منه بالإعدادات.' : m;
  return m;
}
