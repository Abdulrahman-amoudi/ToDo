import { NextRequest, NextResponse } from 'next/server';
import { GeminiClient } from '@/lib/ai/gemini';

export const maxDuration = 120;

/** Fetches a PDF from this app's own storage only, for scanned PDFs and picture-aware prompts. */
async function pdfFromStorage(url?: string): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const allowed = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://gbdwswfrscjccaaeciiu.supabase.co').host;
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.host !== allowed) return undefined;
    const r = await fetch(u);
    if (!r.ok) return undefined;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.byteLength <= 19 * 1024 * 1024 ? buf.toString('base64') : undefined;
  } catch { return undefined; }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const apiKey = String(body.apiKey || process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return NextResponse.json({ success: false, error: 'API_KEY_REQUIRED', message: 'Add your Gemini API key in Settings first.' }, { status: 400 });
    const pages = body.pageFrom && body.pageTo ? { from: Number(body.pageFrom), to: Number(body.pageTo) } : undefined;

    if (body.action === 'tts') {
      if (!String(body.text || '').trim()) return NextResponse.json({ success: false, message: 'Nothing to read.' }, { status: 400 });
      const audio = await GeminiClient.synthesizeSpeech({ apiKey, text: String(body.text).slice(0, 2500), voice: body.voice, style: body.style });
      return NextResponse.json({ success: true, ...audio });
    }

    if (body.action === 'chat' || body.action === 'overview') {
      const sources = (Array.isArray(body.sources) ? body.sources : []).map((x: any) => ({ title: String(x.title || 'Source'), text: String(x.text || '') })).filter((x: any) => x.text.trim());
      if (!sources.length) return NextResponse.json({ success: false, message: 'These documents have no readable text yet.' }, { status: 400 });
      if (body.action === 'overview') return NextResponse.json({ success: true, overview: await GeminiClient.overviewSources({ apiKey, model: body.model, sources, language: body.language }) });
      const question = String(body.question || '').trim();
      if (!question) return NextResponse.json({ success: false, message: 'Ask a question first.' }, { status: 400 });
      return NextResponse.json({ success: true, answer: await GeminiClient.chatSources({ apiKey, model: body.model, sources, question, history: body.history, language: body.language }) });
    }

    const text = String(body.text || '');
    const pdfBase64 = !text.trim() || body.withFile ? await pdfFromStorage(body.pdfUrl) : undefined;
    if (!text.trim() && !pdfBase64) return NextResponse.json({ success: false, message: 'This document has no readable text.' }, { status: 400 });
    const common = { apiKey, model: body.model, title: String(body.title || 'Study material'), text, pdfBase64, custom: body.custom ? String(body.custom).slice(0, 600) : undefined, language: body.language, pages };

    if (body.action === 'flashcards') return NextResponse.json({ success: true, deck: await GeminiClient.generateFlashcards({ ...common, count: Number(body.count) || 15 }) });
    if (body.action === 'video') return NextResponse.json({ success: true, video: await GeminiClient.generateVideoScript({ ...common, slides: Number(body.slides) || 8 }) });
    return NextResponse.json({ success: false, message: 'Unknown action' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ success: false, message: String(e?.message || e).replace(/^[A-Z_]+:\s*/, '') }, { status: e?.statusCode || 500 });
  }
}
