import { NextRequest, NextResponse } from 'next/server';
import { QuizService } from '@/lib/ai/quiz';
import type { QuizConfig } from '@/types/quiz';

interface QuizRouteRequestBody {
  apiKey?: string;
  action?: 'generate' | 'hint' | 'evaluate' | 'test-key' | 'test-connection';
  model?: string;
  question?: string;
  noteTitle?: string;
  noteContent?: string;
  noteContext?: string;
  userAnswer?: string;
  expectedAnswer?: string;
  config?: QuizConfig;
  useMock?: boolean;
  language?: string;
  pdfUrl?: string;
  locale?: string;
  customPrompt?: string;
  pageNumber?: number;
  prevPageNumber?: number;
  prevPageContent?: string;
  nextPageNumber?: number;
  nextPageContent?: string;
}

interface CustomHttpError extends Error {
  statusCode?: number;
  retryAfterMs?: number;
}

export async function POST(req: NextRequest) {
  try {
    let body: QuizRouteRequestBody = {};
    try {
      body = (await req.json()) as QuizRouteRequestBody;
    } catch {
      body = {};
    }

    // Extract API key from header, body, or environment
    const headerKey = req.headers.get('x-gemini-api-key') || req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    const apiKey = (body.apiKey || headerKey || process.env.GEMINI_API_KEY || process.env.NEXT_PUBLIC_GEMINI_API_KEY || '').trim();

    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          error: 'API_KEY_REQUIRED',
          message: 'Gemini API key is required to generate AI quizzes.'
        },
        { status: 400 }
      );
    }

    const action = body.action || 'generate';
    const language = body.language || body.locale || body.config?.language;

    // Socratic Hint Action
    if (action === 'hint') {
      if (!body.question || body.question.trim() === '') {
        return NextResponse.json(
          {
            success: false,
            error: 'QUESTION_REQUIRED',
            message: 'Question text is required for hint generation.'
          },
          { status: 400 }
        );
      }

      const hintResult = await QuizService.generateHint({
        apiKey,
        model: body.model,
        question: body.question,
        noteContext: body.noteContext || body.noteContent || '',
        useMock: body.useMock,
        language
      });

      return NextResponse.json(
        {
          success: true,
          hint: hintResult.hint
        },
        { status: 200 }
      );
    }

    // Conceptual Answer Evaluation Action
    if (action === 'evaluate') {
      if (!body.question || body.question.trim() === '') {
        return NextResponse.json(
          {
            success: false,
            error: 'QUESTION_REQUIRED',
            message: 'Question is required for evaluation.'
          },
          { status: 400 }
        );
      }

      const evalResult = await QuizService.evaluateAnswer({
        apiKey,
        model: body.model,
        question: body.question,
        userAnswer: body.userAnswer || '',
        expectedAnswer: body.expectedAnswer,
        noteContext: body.noteContext || body.noteContent,
        useMock: body.useMock,
        language
      });

      return NextResponse.json(
        {
          success: true,
          evaluation: evalResult
        },
        { status: 200 }
      );
    }

    // Connection Test Action
    if (action === 'test-key' || action === 'test-connection') {
      const testResult = await QuizService.testConnection(apiKey, body.model || 'gemini-3.8-flash', body.useMock);
      return NextResponse.json(
        {
          success: testResult.valid,
          valid: testResult.valid,
          message: testResult.message,
          model: testResult.model
        },
        { status: testResult.valid ? 200 : 401 }
      );
    }

    // Default: Quiz Generation
    const noteContent = (body.noteContent || '').trim();
    // A PDF with no text layer (a scan): give Gemini the file itself. Only from this app's own storage.
    let pdfBase64: string | undefined;
    if (body.pdfUrl) {
      try {
        const allowed = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://gbdwswfrscjccaaeciiu.supabase.co').host;
        const u = new URL(body.pdfUrl);
        if (u.protocol === 'https:' && u.host === allowed) {
          const r = await fetch(u);
          const buf = r.ok ? Buffer.from(await r.arrayBuffer()) : null;
          if (buf && buf.byteLength <= 19 * 1024 * 1024) pdfBase64 = buf.toString('base64');
          else if (buf) return NextResponse.json({ success: false, error: 'PDF_TOO_LARGE', message: 'This PDF is too big to read as images. Split it into smaller parts and try again.' }, { status: 413 });
        }
      } catch { /* fall through to the text check */ }
    }
    if (!noteContent && !pdfBase64) {
      return NextResponse.json(
        {
          success: false,
          error: 'NOTE_CONTENT_REQUIRED',
          message: 'Note content cannot be empty.'
        },
        { status: 400 }
      );
    }

    const quiz = await QuizService.generateQuiz({
      apiKey,
      model: body.model || 'gemini-3.8-flash',
      noteTitle: body.noteTitle || 'Study Note',
      noteContent,
      config: {
        ...body.config,
        language: language || body.config?.language,
        customPrompt: body.customPrompt || body.config?.customPrompt
      },
      customPrompt: body.customPrompt || body.config?.customPrompt,
      pageNumber: body.pageNumber,
      prevPageNumber: body.prevPageNumber,
      prevPageContent: body.prevPageContent,
      nextPageNumber: body.nextPageNumber,
      nextPageContent: body.nextPageContent,
      useMock: body.useMock,
      language,
      pdfBase64
    } as Parameters<typeof QuizService.generateQuiz>[0]);

    return NextResponse.json(
      {
        success: true,
        quiz
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const customErr = err as CustomHttpError;
    const errorString = customErr?.message || 'Internal Server Error';
    let statusCode = customErr?.statusCode;

    if (!statusCode) {
      if (errorString.includes('API_KEY_REQUIRED') || errorString.includes('NOTE_CONTENT_REQUIRED') || errorString.includes('QUESTION_REQUIRED')) {
        statusCode = 400;
      } else if (errorString.includes('INVALID_API_KEY')) {
        statusCode = 401;
      } else if (errorString.includes('RATE_LIMIT_EXCEEDED')) {
        statusCode = 429;
      } else {
        statusCode = 500;
      }
    }

    const errorCode = errorString.split(':')[0].trim();

    return NextResponse.json(
      {
        success: false,
        error: errorCode,
        message: errorString,
        retryAfterMs: customErr?.retryAfterMs
      },
      { status: statusCode }
    );
  }
}
