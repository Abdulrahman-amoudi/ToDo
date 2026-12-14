import { NextRequest } from 'next/server';
import { runTutor, friendlyError, type TutorEvent, type TutorSource } from '@/lib/ai/tutor';

export const maxDuration = 300;

/** Streams the tutor's answer as server-sent events (status, text, web sources, done). */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const apiKey = String(body.apiKey || process.env.GEMINI_API_KEY || '').trim();
  const ar = body.language === 'ar';
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: TutorEvent) => { try { controller.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`)); } catch { /* client left */ } };
      try {
        if (!apiKey) throw Object.assign(new Error(ar ? 'ضيف مفتاح Gemini بالإعدادات أول.' : 'Add your Gemini API key in Settings first.'), { status: 400 });
        const question = String(body.question || '').trim();
        if (!question) throw Object.assign(new Error('Ask a question first.'), { status: 400 });
        const sources: TutorSource[] = (Array.isArray(body.sources) ? body.sources : []).slice(0, 20).map((s: any): TutorSource =>
          s.kind === 'pdf'
            ? { kind: 'pdf', title: String(s.title || 'PDF'), path: String(s.path || ''), pdfUrl: String(s.pdfUrl || ''), fileUri: s.fileUri ? String(s.fileUri) : undefined }
            : { kind: 'text', title: String(s.title || 'Note'), path: String(s.path || ''), text: String(s.text || '') });
        const history = (Array.isArray(body.history) ? body.history : [])
          .map((m: any) => ({ role: m.role === 'user' ? 'user' as const : 'model' as const, text: String(m.text || '') }));
        await runTutor({
          apiKey, model: body.model ? String(body.model) : undefined, language: body.language, profile: body.profile ? String(body.profile).slice(0, 1500) : undefined,
          web: body.web !== false, sources, history, question, emit,
          sheetStyle: ['sketch', 'qbank', 'cheat', 'mindmap'].includes(body.sheetStyle) ? body.sheetStyle : body.sheetStyle === 'visual' ? 'sketch' : 'classic',
          attachments: (Array.isArray(body.attachments) ? body.attachments : []).slice(0, 4)
            .filter((a: any) => /^(image\/(png|jpe?g|webp|heic)|application\/pdf)$/.test(String(a?.mime)) && typeof a?.data === 'string')
            .map((a: any) => ({ mime: String(a.mime), data: String(a.data), name: String(a.name || 'file').slice(0, 80) })),
        });
      } catch (e: any) {
        emit({ t: 'error', message: friendlyError(e, ar) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' },
  });
}
