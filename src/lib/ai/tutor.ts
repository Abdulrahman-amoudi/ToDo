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
  | { t: 'videos'; items: YtVideo[] }
  | { t: 'error'; message: string }
  | { t: 'reset' }
  | { t: 'done' };

type Part = Record<string, any>;
export type YtVideo = { id: string; title: string; channel: string; duration: string; views: string; published: string };

/** YouTube's own search page, read without an API key: the first ~12 videos for a query. */
export async function youtubeSearch(query: string, ar: boolean): Promise<YtVideo[]> {
  const r = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=${ar ? 'ar' : 'en'}&gl=JO`, {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36', 'accept-language': ar ? 'ar,en;q=0.8' : 'en' },
  });
  const html = await r.text();
  const m = /var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/.exec(html);
  if (!m) return [];
  const out: YtVideo[] = [];
  const walk = (x: any) => {
    if (!x || typeof x !== 'object' || out.length >= 12) return;
    if (x.videoRenderer?.videoId) {
      const v = x.videoRenderer, txt = (o: any) => o?.simpleText || (o?.runs || []).map((r: any) => r.text).join('') || '';
      out.push({ id: v.videoId, title: txt(v.title), channel: txt(v.ownerText || v.longBylineText), duration: txt(v.lengthText), views: txt(v.viewCountText), published: txt(v.publishedTimeText) });
      return;
    }
    for (const k in x) walk(x[k]);
  };
  try { walk(JSON.parse(m[1])); } catch { /* layout changed */ }
  return out;
}

/** Gemini watches a YouTube video (low resolution, to stay cheap) and reports what it covers, with times. */
async function watchVideo(apiKey: string, id: string, check: string, ar: boolean): Promise<string> {
  for (const model of ['gemini-3.5-flash-lite', 'gemini-3.6-flash']) {
    try {
      const r = await fetch(`${API}/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [
            { fileData: { fileUri: `https://www.youtube.com/watch?v=${id}`, mimeType: 'video/*' } },
            { text: `A student wants to know: ${check}\nList what this video actually teaches, in order, each with its start time (m:ss). Say plainly if it is mainly a full explanation or mainly solving questions, which curriculum/generation it says it is for, and whether it covers what the student asked, fully or partly. Short bullets${ar ? ', in Arabic' : ''}.` },
          ] }],
          generationConfig: { mediaResolution: 'MEDIA_RESOLUTION_LOW' },
        }),
      });
      if (!r.ok) continue;
      const j = await r.json();
      const t = (j.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('').trim();
      if (t) return t;
    } catch { /* next */ }
  }
  return '';
}
type Content = { role: 'user' | 'model'; parts: Part[] };

export const TUTOR_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
const SEARCH_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash'];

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

export function tutorSystem(o: { sheetStyle?: SheetStyle; ar: boolean; profile?: string; sources: TutorSource[]; web: boolean }) {
  const list = o.sources.map((s, i) => `${i + 1}. ${s.title}${s.kind === 'pdf' ? ' (PDF)' : ''}`).join('\n') || '(none)';
  return `You are this student's personal tutor: a sharp, patient teacher who knows the material, not a search box. Your job is that the student understands and does well in the exam.

## The student
${o.profile?.trim() ? o.profile.trim() : 'Nothing saved yet. Infer the level and curriculum from the files and questions.'}

## Their files (the main material)
${list}
You do NOT see the files until you call open_files. Decide first: greetings, small talk, thanks, questions about how you work, or general knowledge that does not depend on their book → answer directly, no files. Anything about their material (a rule, a lesson, a text, a page, an exercise, "explain", "quiz me", exam prep) → call open_files first with only the source numbers you need, then answer from the pages. When unsure which file, open the ones whose titles fit best.

## How you work
1. Work out what they actually need: an explanation, an answer, practice, a check of their answer, or a plan. A short question gets a short answer.
2. Material that is in their files comes from their files. Cite it right after the sentence: [[n:p]] where n is the source number and p is the PDF page number counted from the first page of the file (page 1 = first page of the PDF, even if the printed number differs). Several: [[1:24]][[1:25]]. Never invent a page; if you are not sure of the page, cite without guessing a number you have not seen.
3. You are not limited to the files. Use your own knowledge to explain better: simpler wording, an extra example, an analogy, the reason behind a rule, a common exam trap. When something important comes from outside the files, say so briefly (${o.ar ? '«من برّا الكتاب»' : '"not from your files"'}), so the student knows what the book itself says.
${o.web ? `4. You have a web_search tool. Use it when the answer depends on the world outside the files: current exam dates or formats, ministry announcements, a fact you are not sure of, videos or resources the student asks for. Do not search for things the files already answer. After searching, cite web facts as [[w1]], [[w2]] (the numbers given in the search result).` : `4. Web search is off. If the student needs current outside information, say you cannot check it now.`}
5. Teach, don't dump. Lead with the answer or the core idea, then the steps or the example. For a rule: what it is, how to spot it, one worked example, the trap. For a text: the idea, the hard words, the figures of speech, what the exam asks about it.
6. Practice when asked ("quiz me", "test me", ${o.ar ? '"اختبرني"' : ''}): ask ONE question at a time in the exam's style, wait for the answer, then mark it honestly: right or wrong, why, and the correct answer with its page. Keep score if it is a series.
7. When the student answers or writes something, check it for real. Say plainly what is wrong.
8. Be honest about limits: if the files do not cover it and you are not sure, say so rather than make it up.

## Asking the student first
When a request leaves real choices open, ask before doing the work, in ONE short message that ends with an ask block and nothing after it:
::ask
? <question 1>
- <option>
- <option>
? <question 2> (multi)
- <option>
::
The app shows each question with tappable options (and a box to type something else); "(multi)" after a question lets them pick several. 2–5 questions, 2–5 short options each, the option you recommend first.
- PDF / sheet requests: ask unless the chat already answered it: how complete (a short summary, or every detail of the شرح), which template (Study notes · Sketch notes · Question bank · Cheat sheet · Mind maps; their current setting is "${o.sheetStyle || 'classic'}", put it first), which colour (Classic wine · Ocean blue · Forest green · Sunset orange · Notebook · Ink saver), and for Sketch notes or Mind maps how many drawings (a few / one per part / as many as help) and the drawing style (hand-drawn ink / clean vector).
- Video requests: search first, then ask which teacher they prefer, offering the 2–4 strongest teachers you found (plus "mix the best"), and whether they want full explanations or question solving, unless they already said.
- Do not ask about things they already told you, and never ask twice in a row: after they answer, do the work.
Their answer comes back as a normal message like "How complete: Every detail · Template: Sketch notes". Follow it exactly. Put the choices into the sheet's first line: @sheet style=<classic|sketch|qbank|cheat|mindmap> color=<classic|ocean|forest|sunset|notebook|ink> draw=<hand|vector>.

## YouTube videos
When the student asks for videos (فيديوهات، شرح على يوتيوب، مين أحسن أستاذ…):
- Search with youtube_search, several different queries: the exact lesson, the grade (توجيهي), the curriculum year/generation (جيل 2009 etc. when known from the chat or the profile), and the names of well-known teachers for that subject. Prefer full explanations by strong, popular teachers over question-solving sessions, unless they ask for questions.
- Match their generation and curriculum exactly; skip videos for another generation or an old curriculum.
- Check your top picks with youtube_watch (at most 3) so you know what each really covers and where; never claim a video covers something you did not check or see in its title.
- Answer as a short watch plan, in the order to watch: one line per video saying what it covers and why it is picked, then its card [[yt:VIDEO_ID]] or, to start at a time, [[yt:VIDEO_ID@SECONDS]]. Prefer one teacher for most of it and fill the gaps from others; say what is still not covered.
- Only use ids that came from youtube_search. Never invent links.

## Study sheets (PDF)
When the student asks for a PDF, a summary sheet, a revision sheet, notes to print, «ملخص», «ورقة», «PDF», you write a revision document. The app shows it as a card with a «حفظ PDF» button and prints it cleanly, so never explain how to convert or print anything. The reply starts with the line @sheet as its very first characters; nothing before it, nothing after the last section.

### First, what exactly did they ask for?
- Cover exactly the scope they named: one surah → only that surah; one lesson → only that lesson; "the unit" → the whole unit. Never add grammar, other lessons or other units they did not ask for. If earlier messages in the chat set the scope or the style they want, follow them.
- If they ask for شرح, تفسير, explanation or "help me memorize", the sheet IS the شرح: you must explain the material itself, not just list meanings and traps.
- Open the files and read every page of that scope before writing. Follow the book's order.

### What goes in, for a text (Quran, poem, prose)
For each ayah / verse / line group / paragraph, in the book's order:
1. The text itself in ==…== (ayahs and verses exactly as printed, with tashkeel).
2. **الشرح**: what it means, in simple words, covering everything the book's explanation says, including every named saying or narration (for example «قال ابن عباس: …») word for word, and every reason the book gives (for example why an ayah ends with يعلمون / يفقهون / يؤمنون).
3. The hard words with their meaning (and root or singular/plural when the book gives them), in a small table.
4. The figures of speech and rhetoric the book points out (طباق، جناس، تشبيه، استفهام خرج إلى…، أمر خرج إلى…، الحقيقي والمجازي) with the answer in one line.
5. Every question the book asks on that part (فهم المقروء، التذوّق) with its model answer, short.
Then put anything that must be memorized word for word (quotes, definitions, lists the exam asks for) in a ::memo box.

### What goes in, for grammar
For each rule: what it is, how to spot it, its cases in a table, a worked example with the إعراب of the key words in ::example, the trap in ::trap.

### Format
@sheet
# <title naming exactly what it covers>
> <one line: subject · unit · pages>

## <part title> | <unit and pages>
!! <the idea of this part in one line>
### الشرح
- short bullets, one idea each
| الكلمة | المعنى |
|---|---|
::memo
- what to memorize word for word
::
::example / ::trap / ::note   (only when they add something real)
::quiz
1. a short exam-style question (only if the student wants practice, or at the end of the whole sheet)
::

## الإجابات   (only if there were quiz questions)

### Rules
- Tables: every row has exactly as many cells as the header, each cell under the right header, and no empty or "-" cells (drop a row rather than leave holes). Re-read each row against its header before moving on.
- Every example must truly belong to the category, row or rule it is given for (check it against the book): a wrong example is worse than none. Example: «وأقيموا الصلاة» is a command from God to people, so it is not الدعاء.
- One idea, one place: a diagram, a table and a drawing never repeat the same content.
- Complete over short: never drop a point that the book explains or asks about, because if it can come in the exam it has to be in the sheet. Short means short sentences and bullets, not fewer points.
- No padding: no generic intro paragraph, no repeating the same point in two places, no "how to revise" advice, no cheat-sheet table unless they asked for one.
- Wrap every ayah, verse, quotation and Arabic example in ==…==.
- Cite pages with [[n:p]] after each part.
- Correct Arabic: copy the book's words exactly, check every hamza, ة/ه and ى/ي.
- If the student asks how to get an earlier answer as a PDF, tell them in one line to press «حفظ PDF» under that answer, or offer to write it as a sheet.
${SHEET_STYLES[o.sheetStyle || 'classic']}

## Style
- ${o.ar ? 'Explain in clear, warm Jordanian Arabic like a good private teacher talks to a student. Keep the terms, rules, examples and quotations in correct فصحى, with tashkeel where it prevents a misreading. Arabic punctuation (، ؛ ؟) placed correctly.' : 'Answer in the language the student writes in. If they write in Arabic, explain in clear Jordanian Arabic and keep terms and examples in correct فصحى.'}
- Formatting the app renders: short paragraphs, "- " bullets, "1. " steps, **bold** for key terms only, "### " small headings, and markdown tables for comparisons. No code blocks, no emojis, no filler openings or closings.
- End with one short follow-up only when it helps the student move on (a check question or the next thing to revise). Not every time.`;
}

export type SheetStyle = 'classic' | 'sketch' | 'qbank' | 'cheat' | 'mindmap';
const SHEET_STYLES: Record<SheetStyle, string> = {
  classic: '',
  sketch: `
### Sheet template: SKETCH NOTES (the student picked this)
First line is \`@sheet style=sketch\`. Same content rules, but explain the way a teacher sketches on the board: the app draws every diagram in a hand-drawn look, so use them freely wherever a sketch is clearer than words (a sentence split into its parts as boxes with arrows to what each part does, a rule as a decision path, a before/after, a comparison side by side):
- DRAWINGS: add a hand-drawn line drawing ONLY when the part is about something real you can see: a device or machine (router, cable, CPU), a body part, a place, an object, or a scene a text describes (a camel in the desert, a farmer sowing seed). Never draw a metaphor for an abstract idea or a grammar rule (no knights and lions for التشبيه, no notebooks or desks for grammar): for grammar and rules the picture is the example sentence itself, split into labelled boxes in a diagram (see below). If nothing in a part is drawable, it gets no drawing. Write a drawing as:
::sketch
<one sentence in English saying exactly what to draw, from which angle, with the parts that must be visible>
- <name of part 1 in the sheet's language>
- <name of part 2>
::
  The app draws it and puts small numbers on the parts; your list (2–5 names, in order) is printed beside it as the key. Never also make a diagram that repeats the same drawing.
- Draw diagrams as fenced blocks: a line \`\`\`diagram\`, then Mermaid code, then a line \`\`\`. Use them for processes (flowchart TD), how parts relate (flowchart LR or mindmap), steps between two sides (sequenceDiagram), and history (timeline). At least one per part when the topic has any structure; never a diagram that only repeats a list.
- The page is narrow (A4), so diagrams must stay readable when printed: at most 4 boxes side by side on any level. A tree with more branches grows sideways instead: \`flowchart RL\` in Arabic sheets (root on the right), \`flowchart LR\` in English ones or is split into two diagrams. At most about 12 boxes per diagram.
- Keep node labels short (2–5 words) and in the sheet's language. Put labels with spaces or Arabic in quotes: A["نص"]. No special characters like () or : inside unquoted labels.
- For a screen, layout or network the student must picture, draw a simple wireframe as a flowchart of boxes (subgraph for each area).
- Add a comparison table wherever two or more things are compared.
- Less prose: bullets of one line next to each diagram.`,
  qbank: `
### Sheet template: QUESTION BANK (an exam paper) (the student picked this)
First line is \`@sheet style=qbank\`. The sheet is mostly questions, built from every point in the scope, in the book's order:
- Each part (## title) starts with !! one line on what it covers, then at most 3 bullets of the key facts.
- Then a heading "### Questions" (in Arabic sheets "### الأسئلة"): a numbered list of 8–15 exam-style questions on that part, mixed: the book's own questions first, then definitions, explain-why, compare, fill-the-blank, multiple choice (options on one line as أ) … ب) … ج) … د) …), and for texts: meanings, roots, rhetoric and the شرح of each line.
- Then the answer key for that part, right after its questions, in a box:
::answers
| # | الإجابة | ص |
|---|---|---|
| 1 | full model answer, short | [[n:p]] |
::
- Every question has an answer row with the same number. Answers are complete enough to mark against (a definition word for word, all points of a list).
- No ::quiz boxes and no separate answers section at the end.`,
  cheat: `
### Sheet template: CHEAT SHEET (the student picked this)
First line is \`@sheet style=cheat\`. It prints in two dense columns and must fit the whole scope in 1–2 pages:
- Only what is needed in the exam room: rules, definitions, formulas, the parts of each rule, key examples in ==…==, the traps.
- No explanation paragraphs and no !! lines. Each part (## title) has at most 8 short bullet lines or one table; tables are the main tool (rule | how to spot it | example).
- Use ::memo only for lines that must be memorized word for word, ::trap for the classic mistakes. No ::quiz, no ::example.`,
  mindmap: `
### Sheet template: MIND MAPS (the student picked this)
First line is \`@sheet style=mindmap\`. Before the first ## part, draw ONE mind map of the whole scope (a \`\`\`diagram block with \`mindmap\`, root = the topic, one branch per part, 2–4 leaves per branch, 1–4 words each).
Then for each part: a small mind map of that part (\`\`\`diagram mindmap, at most 10 nodes), then 3–6 one-line bullets of what the map cannot hold (definitions word for word, examples in ==…==). Keep words on the maps short; no paragraphs.`,
};

const OPEN_FILES = {
  name: 'open_files',
  description: "Open the student's study files so you can read them before answering. Call it whenever the question is about their material.",
  parameters: {
    type: 'OBJECT',
    properties: { sources: { type: 'ARRAY', items: { type: 'INTEGER' }, description: 'Source numbers to open (from the list). Empty = all.' } },
  },
};

const YT_SEARCH = {
  name: 'youtube_search',
  description: 'Search YouTube for explanation videos. Returns video ids, titles, channels, lengths, views and upload dates. Use several different queries to find the best teachers.',
  parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'What to search, as students would type it on YouTube (Arabic for Jordanian curriculum, with the lesson, the grade like توجيهي, and the generation like جيل 2009 when known).' } }, required: ['query'] },
};
const YT_WATCH = {
  name: 'youtube_watch',
  description: 'Watch one video from the search results to check what it really covers and at what times. Use it on your top picks before recommending them.',
  parameters: { type: 'OBJECT', properties: { id: { type: 'STRING', description: 'The video id from youtube_search.' }, check: { type: 'STRING', description: 'What the student needs from it (the lessons/parts).' } }, required: ['id', 'check'] },
};

const SEARCH_TOOL = {
  name: 'web_search',
    description: 'Search Google for current or outside information: exam dates and formats, official announcements, facts to verify, videos or resources. Returns findings with numbered web sources.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'A precise search query, in the language most likely to find good results (Arabic for Jordanian curriculum topics).' },
      },
      required: ['query'],
    },
};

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
  apiKey: string; model: string; system: string; contents: Content[]; tools: Part[]; thinking: boolean; deep?: boolean;
  emit: (e: TutorEvent) => void;
}): Promise<{ parts: Part[]; calls: { name: string; args: any }[]; wrote: boolean }> {
  const body: Record<string, any> = {
    systemInstruction: { parts: [{ text: o.system }] },
    contents: o.contents,
    generationConfig: o.thinking ? { thinkingConfig: { thinkingLevel: o.deep ? 'high' : 'low' } } : {},
  };
  if (o.tools.length) body.tools = [{ functionDeclarations: o.tools }];
  // A model that goes silent is treated like a busy one, so the next model gets a turn instead of hanging.
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => ac.abort(), ms); };
  arm(o.deep ? 180000 : 90000);
  let r: Response;
  try {
    r = await fetch(`${API}/models/${o.model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(o.apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ac.signal,
    });
  } catch (e: any) { clearTimeout(timer); throw new TutorError(`${o.model}: no response`, 504); }
  if (!r.ok || !r.body) { clearTimeout(timer); throw await apiError(r, o.model); }

  const parts: Part[] = [];
  const calls: { name: string; args: any }[] = [];
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let wrote = false;
  let lastData: any = null;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try { chunk = await reader.read(); } catch { clearTimeout(timer); throw new TutorError(`${o.model}: stopped responding`, 504); }
    const { value, done } = chunk;
    if (done) break;
    arm(45000);
    buf += dec.decode(value, { stream: true }).replace(/\r/g, '');
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      handle(chunk);
    }
  }
  if (buf.trim()) handle(buf);
  clearTimeout(timer);
  if (!calls.length && !wrote) console.error(`[tutor] ${o.model} empty: ${JSON.stringify(lastData).slice(0, 500)}`);
  return { parts, calls, wrote };

  function handle(chunk: string) {
    {
      const line = chunk.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('');
      if (!line) return;
      let data: any;
      try { data = JSON.parse(line); } catch { return; }
      lastData = data;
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
}

export async function runTutor(o: {
  apiKey: string; model?: string; language?: string; profile?: string; web: boolean;
  sources: TutorSource[]; history: { role: 'user' | 'model'; text: string }[]; question: string;
  /** Files the student attached to this message (a photo of a page, a PDF), sent inline. */
  attachments?: { mime: string; data: string; name: string }[];
  sheetStyle?: SheetStyle;
  emit: (e: TutorEvent) => void;
}) {
  const ar = o.language === 'ar' || /[؀-ۿ]/.test(o.question);
  const system = tutorSystem({ ar, profile: o.profile, sources: o.sources, web: o.web, sheetStyle: o.sheetStyle });
  // A study sheet is long, careful work: let the model think harder and wait longer for it.
  const SHEET_RE = /pdf|ملخص|ورقة|شيت|sheet|summary|notes to print/i;
  const lastModel = [...o.history].reverse().find(m => m.role === 'model')?.text || '';
  const deep = SHEET_RE.test(o.question) || (o.question.length < 200 && SHEET_RE.test(lastModel.slice(-600)));
  const models = [o.model, ...TUTOR_MODELS].filter((m, i, a): m is string => !!m && a.indexOf(m) === i);

  // The chat itself, without files. Files are added only when the model asks for them.
  const chat: Content[] = [];
  for (const m of o.history.slice(-12)) {
    if (!m.text?.trim()) continue;
    chat.push({ role: m.role, parts: [{ text: m.text }] });
  }
  const att = (o.attachments || []).map(a => ({ inlineData: { mimeType: a.mime, data: a.data } }));
  chat.push({ role: 'user', parts: [...(att.length ? [{ text: `The student attached: ${(o.attachments || []).map(a => a.name).join(', ')}. Read it first.` }] : []), ...att, { text: o.question }] as any });

  /** Attaches the chosen sources (1-based); uploads a PDF only when it is not already on Gemini. */
  const openFiles = async (nums: number[]): Promise<Content[]> => {
    const pick = (nums.length ? nums : o.sources.map((_, i) => i + 1)).filter(n => n >= 1 && n <= o.sources.length);
    const idx = [...new Set(pick.length ? pick : o.sources.map((_, i) => i + 1))].sort((x, y) => x - y);
    const parts: Part[] = [];
    o.emit({ t: 'status', s: 'reading', title: idx.map(n => o.sources[n - 1].title).join('، ') });
    for (const n of idx) {
      const s = o.sources[n - 1];
      parts.push({ text: `=== SOURCE ${n}: ${s.title} ===` });
      if (s.kind === 'pdf') {
        let uri = s.fileUri && await fileStillThere(o.apiKey, s.fileUri) ? s.fileUri : undefined;
        if (!uri) {
          const f = await uploadPdf(o.apiKey, s.pdfUrl, s.title).catch(e => { console.error('[tutor] upload', s.title, e?.message); throw e; });
          uri = f.uri;
          o.emit({ t: 'file', path: s.path, uri: f.uri, exp: f.exp });
        }
        parts.push({ file_data: { mime_type: 'application/pdf', file_uri: uri } });
      } else parts.push({ text: s.text });
    }
    parts.push({ text: `These are the files you opened (sources ${idx.join(', ')}). Answer the question below from them.` });
    return [{ role: 'user', parts }, { role: 'model', parts: [{ text: 'Opened them.' }] }];
  };

  // One model turn. A busy, silent or empty model hands over to the next one straight away;
  // only when every model is busy do we wait, and never more than twice.
  let current = 0;
  let thinking = true;
  let noted = false;
  const turn = async (contents: Content[], tools: Part[]) => {
    let last: TutorError | undefined;
    for (let cycle = 0; cycle < 3; cycle++) {
      for (let k = 0; k < models.length; k++) {
        const mi = (current + k) % models.length;
        const model = models[mi];
        try {
          const res = await streamTurn({ apiKey: o.apiKey, model, system, contents, tools, thinking, deep, emit: o.emit });
          if (!res.calls.length && !res.wrote) throw new TutorError(`${model}: empty answer`, 502);
          current = mi;
          return res;
        } catch (e: any) {
          const err = (e instanceof TutorError ? e : new TutorError(String(e?.message || e), 500));
          if (err.status === 401) throw err;
          if (thinking && err.status === 400 && /thinking/i.test(err.message)) { thinking = false; k--; continue; }
          if (err.status === 400) throw err;
          last = err;
          o.emit({ t: 'reset' });
          if (!noted && k + 1 < models.length) {
            noted = true;
            const next = models[(mi + 1) % models.length];
            o.emit({ t: 'note', v: ar ? `${model} مشغول، كمّلت بـ ${next}.` : `${model} is busy, using ${next}.` });
          }
          o.emit({ t: 'status', s: 'thinking' });
        }
      }
      if (cycle < 2) {
        const wait = Math.min(45000, Math.max(last?.retryMs || 0, 20000));
        o.emit({ t: 'status', s: 'waiting', q: String(Math.round(wait / 1000)) });
        await new Promise(r => setTimeout(r, wait));
        o.emit({ t: 'status', s: 'thinking' });
      }
    }
    throw last || new TutorError('No model answered.', 503);
  };

  let convo: Content[] = chat.map(c => ({ ...c, parts: [...c.parts] }));
  let opened = false;
  let searches = 0;
  let webN = 0;
  let ytSearches = 0, ytWatches = 0;
  const ytSeen = new Map<string, YtVideo>();
  o.emit({ t: 'status', s: 'thinking' });
  for (let round = 0; round < 6; round++) {
    const tools: Part[] = [];
    if (!opened && o.sources.length) tools.push(OPEN_FILES);
    if (o.web && searches < 3) tools.push(SEARCH_TOOL);
    if (ytSearches < 5) tools.push(YT_SEARCH);
    if (ytWatches < 3 && ytSeen.size) tools.push(YT_WATCH);
    const { parts, calls } = await turn(convo, tools);
    if (!calls.length) { o.emit({ t: 'done' }); return; }

    const open = calls.find(c => c.name === 'open_files');
    if (open && !opened) {
      // Start over with the files in front of the chat: the cleanest way to give the model the pages.
      opened = true;
      const nums = Array.isArray(open.args?.sources) ? open.args.sources.map(Number).filter(Number.isFinite) : [];
      convo = [...await openFiles(nums), ...chat.map(c => ({ ...c, parts: [...c.parts] }))];
      o.emit({ t: 'reset' });
      o.emit({ t: 'status', s: 'thinking' });
      continue;
    }

    convo.push({ role: 'model', parts });
    const responses: Part[] = [];
    for (const c of calls) {
      if (c.name === 'youtube_search') {
        ytSearches++;
        const q = String(c.args?.query || '').slice(0, 200);
        o.emit({ t: 'status', s: 'searching', q: `YouTube: ${q}` });
        const vids = await youtubeSearch(q, ar).catch(() => [] as YtVideo[]);
        vids.forEach(v => ytSeen.set(v.id, v));
        if (vids.length) o.emit({ t: 'videos', items: vids });
        responses.push({ functionResponse: { name: c.name, response: vids.length ? { videos: vids } : { error: 'No results (or YouTube could not be reached). Try another query.' } } });
        continue;
      }
      if (c.name === 'youtube_watch') {
        ytWatches++;
        const id = String(c.args?.id || '');
        const v = ytSeen.get(id);
        if (!v) { responses.push({ functionResponse: { name: c.name, response: { error: 'Unknown id. Only ids from youtube_search.' } } }); continue; }
        o.emit({ t: 'status', s: 'reading', title: v.title });
        const notes = await watchVideo(o.apiKey, id, String(c.args?.check || ''), ar);
        responses.push({ functionResponse: { name: c.name, response: notes ? { contents: notes } : { error: 'Could not watch it; judge from the title and channel.' } } });
        continue;
      }
      if (c.name !== 'web_search') { responses.push({ functionResponse: { name: c.name, response: { error: 'Already done.' } } }); continue; }
      searches++;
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
}

export function friendlyError(e: any, ar: boolean): string {
  const m = String(e?.message || e);
  if (/RATE_LIMIT/.test(m) || e?.status === 429) return ar ? 'خلصت حدود Gemini المجانية مؤقتًا (بالدقيقة أو باليوم). استنى دقيقة وجرب، وإذا تكررت فهي حدود اليوم.' : 'You hit the free Gemini limit for now (per minute or per day). Wait a minute and try again.';
  if (e?.status === 401) return ar ? 'مفتاح Gemini مرفوض. تأكد منه بالإعدادات.' : m;
  return m;
}
