/**
 * Live Google Gemini API Client
 * 
 * Direct REST integration with Google Gemini Generative Language API.
 * Supports structured JSON quiz generation, Socratic hints, conceptual answer grading,
 * and connection verification.
 */

import type {
  QuizQuestion,
  QuizResponse,
  QuizGenerateRequest,
  HintRequest,
  HintResponse,
  EvaluateRequest,
  EvaluationResponse,
  ConnectionTestResult,
  QuizDifficulty,
  QuestionType
} from '@/types/quiz';

import { flashcardSystem, videoScriptSystem, sourcesChatSystem, sourcesOverviewSystem, quizSystem, QUIZ_SCHEMA, summarySystem, askSystem, hintSystem, gradeSystem, balanceAnswerPositions } from './prompts';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

type GeminiContentPart = { text: string } | { inline_data: { mime_type: string; data: string } } | { file_data: { mime_type: string; file_uri: string } };

interface GeminiContent {
  role?: string;
  parts: GeminiContentPart[];
}

interface GeminiRequestBody {
  contents: GeminiContent[];
  generationConfig?: {
    temperature?: number;
    topP?: number;
    responseMimeType?: string;
  };
  systemInstruction?: {
    parts: GeminiContentPart[];
  };
}

interface GeminiCandidate {
  content?: {
    parts?: GeminiContentPart[];
  };
}

interface GeminiResponseBody {
  candidates?: GeminiCandidate[];
  error?: {
    message?: string;
    code?: number;
    status?: string;
  };
}

interface CustomHttpError extends Error {
  statusCode?: number;
  retryAfterMs?: number;
}

/**
 * Extracts and repairs JSON object or array from LLM markdown / text responses.
 */
export function extractJsonFromText<T = unknown>(text: string): T {
  if (!text || typeof text !== 'string') {
    throw new Error('MALFORMED_OUTPUT: Response is empty or not a string.');
  }

  const clean = text.trim();

  // Try direct parse first
  try {
    return JSON.parse(clean) as T;
  } catch {
    // Attempt markdown code block extraction
    const jsonBlockRegex = /```(?:json)?\s*([\s\S]*?)\s*```/i;
    const match = clean.match(jsonBlockRegex);
    if (match && match[1]) {
      try {
        return JSON.parse(match[1].trim()) as T;
      } catch {
        // continue to substring extraction
      }
    }

    // Attempt to extract from first '{' or '[' to last '}' or ']'
    const firstBrace = clean.indexOf('{');
    const firstBracket = clean.indexOf('[');
    let startIdx = -1;
    let endIdx = -1;

    if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
      startIdx = firstBrace;
      endIdx = clean.lastIndexOf('}');
    } else if (firstBracket !== -1) {
      startIdx = firstBracket;
      endIdx = clean.lastIndexOf(']');
    }

    if (startIdx !== -1 && endIdx > startIdx) {
      const candidate = clean.slice(startIdx, endIdx + 1);
      try {
        return JSON.parse(candidate) as T;
      } catch (err: unknown) {
        const parseErr = err as Error;
        throw new Error(`MALFORMED_OUTPUT: Unable to parse structured JSON from LLM response: ${parseErr.message}`);
      }
    }

    throw new Error('MALFORMED_OUTPUT: No valid JSON structure found in LLM response.');
  }
}

export class GeminiClient {
  /**
   * Calls Google Gemini REST generateContent endpoint.
   */
  private static async callGenerateContent(
    apiKey: string,
    model: string,
    prompt: string,
    systemInstruction?: string,
    jsonMode: boolean = false,
    temperature: number = 0.3,
    attachments: GeminiContentPart[] = []
  ): Promise<string> {
    const primaryModel = model || 'gemini-3.8-flash';
    
    // Ordered candidate cascade: prioritize requested model, followed by verified operational models
    const candidateModels = [
      primaryModel,
      'gemini-3.8-flash',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash-lite',
      'gemini-3-flash-preview',
      'gemini-3.8-flash',
      'gemini-3.5-flash'
    ].filter((m, idx, arr) => arr.indexOf(m) === idx);

    const bodyPayload: GeminiRequestBody = {
      contents: [
        {
          role: 'user',
          parts: [...attachments, { text: prompt }]
        }
      ],
      generationConfig: {
        temperature,
        topP: 0.95,
        responseMimeType: jsonMode ? 'application/json' : 'text/plain'
      }
    };

    if (systemInstruction) {
      bodyPayload.systemInstruction = {
        parts: [{ text: systemInstruction }]
      };
    }

    let lastError: CustomHttpError | null = null;

    for (const currentModel of candidateModels) {
      const url = `${GEMINI_API_BASE}/${currentModel}:generateContent?key=${encodeURIComponent(apiKey)}`;
      
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(bodyPayload)
        });
      } catch (networkErr: unknown) {
        const netErr = networkErr as Error;
        const err: CustomHttpError = new Error(`NETWORK_ERROR: Failed to connect to Gemini API (${currentModel}): ${netErr.message}`);
        err.statusCode = 503;
        lastError = err;
        continue;
      }

      if (res.ok) {
        const data = (await res.json()) as GeminiResponseBody;
        const candidateText = (data?.candidates?.[0]?.content?.parts || []).map(part => ('text' in part ? part.text : '')).join('');
        if (candidateText) {
          return candidateText;
        }
        const err: CustomHttpError = new Error(`MALFORMED_OUTPUT: Received empty response from ${currentModel}.`);
        err.statusCode = 502;
        lastError = err;
        continue;
      }

      const errorData = (await res.json().catch(() => ({}))) as GeminiResponseBody;
      const errorMsg = errorData?.error?.message || res.statusText || 'Gemini API Error';

      // If invalid API key (401 / bad key), abort immediately because no model will work with an invalid key
      if (res.status === 401 || (res.status === 400 && errorMsg.toLowerCase().includes('api key'))) {
        const err: CustomHttpError = new Error(`INVALID_API_KEY: Provided API key is invalid or unauthorized (${errorMsg}).`);
        err.statusCode = 401;
        throw err;
      }

      // If rate limit (429), high demand (503), model retired/not found (404), or server error (500), try next model in cascade
      const err: CustomHttpError = new Error(`GEMINI_API_ERROR: HTTP ${res.status} (${currentModel}) - ${errorMsg}`);
      err.statusCode = res.status;
      lastError = err;
      console.warn(`[GeminiClient] Model ${currentModel} returned HTTP ${res.status}. Cascading to next fallback...`);
    }

    throw lastError || new Error('All operational Gemini models failed to respond.');
  }

  /**
   * Generates a structured quiz using Gemini.
   */
  static async generateQuiz(request: QuizGenerateRequest): Promise<QuizResponse> {
    const { 
      apiKey, 
      model = 'gemini-3.8-flash', 
      noteTitle, 
      noteContent, 
      config, 
      language,
      customPrompt,
      pageNumber,
      prevPageNumber,
      prevPageContent,
      nextPageNumber,
      nextPageContent,
      pdfBase64,
      pdfFileUri
    } = request as typeof request & { pdfBase64?: string; pdfFileUri?: string };
    const hasPdf = !!(pdfBase64 || pdfFileUri);
    const attach: GeminiContentPart[] = pdfFileUri ? [{ file_data: { mime_type: 'application/pdf', file_uri: pdfFileUri } }] : pdfBase64 ? [{ inline_data: { mime_type: 'application/pdf', data: pdfBase64 } }] : [];
    const effectiveCustomPrompt = (customPrompt || config?.customPrompt || '').trim();
    const reqLang = language || config?.language;
    const isArabic = reqLang === 'ar' || /[\u0600-\u06FF]/.test(noteContent.slice(0, 600));

    if (!apiKey || apiKey.trim() === '') {
      const err: CustomHttpError = new Error('API_KEY_REQUIRED: An external LLM API key must be provided.');
      err.statusCode = 400;
      throw err;
    }

    if ((!noteContent || noteContent.trim() === '') && !hasPdf) {
      const err: CustomHttpError = new Error('NOTE_CONTENT_REQUIRED: Note content cannot be empty.');
      err.statusCode = 400;
      throw err;
    }

    const isExhaustive = config?.exhaustive === true;
    const isFullDoc = config?.scope === 'full_document' || isExhaustive;
    const questionCount = isExhaustive 
      ? Math.max(15, config?.questionCount || 20)
      : Math.min(50, Math.max(1, config?.questionCount || 8));
    const difficulty: QuizDifficulty = config?.difficulty || 'medium';
    const types: QuestionType[] = config?.types && config.types.length > 0 ? config.types : ['multiple_choice'];

    const cfg = config as typeof config & { figures?: boolean; pageFrom?: number; pageTo?: number };
    const pages = cfg?.pageFrom && cfg?.pageTo ? { from: cfg.pageFrom, to: cfg.pageTo } : undefined;
    const systemPrompt = quizSystem({ isArabic, difficulty, count: questionCount, types, custom: effectiveCustomPrompt, exhaustive: isExhaustive, figures: !!(cfg?.figures && hasPdf), pages });

    let compiledContent = noteContent;
    if (prevPageContent || nextPageContent) {
      compiledContent = `${prevPageContent ? `--- [PAGE ABOVE: Page ${prevPageNumber || (pageNumber ? pageNumber - 1 : '')}] (Preceding Context & Rules) ---\n${prevPageContent.trim()}\n\n` : ''}` +
        `--- [TARGET STUDY PAGE: Page ${pageNumber || ''}] (Primary Focus) ---\n${noteContent.trim()}\n\n` +
        `${nextPageContent ? `--- [PAGE BELOW: Page ${nextPageNumber || (pageNumber ? pageNumber + 1 : '')}] (Following Context & Distinctions) ---\n${nextPageContent.trim()}` : ''}`;
    }

    const userPrompt = `Document: "${noteTitle || 'Untitled'}"

${hasPdf && !compiledContent.trim() ? 'The document is the attached PDF. Read its pages (they may be scanned images) and write every question, option and explanation in the language the PDF is written in.' : compiledContent}

${QUIZ_SCHEMA}`;

    const rawOutput = await this.callGenerateContent(apiKey, model, userPrompt, systemPrompt, true, 0.6, attach);
    const parsed = extractJsonFromText<QuizResponse>(rawOutput);

    if (!parsed || !Array.isArray(parsed.questions)) {
      const err: CustomHttpError = new Error('MALFORMED_OUTPUT: LLM response did not return a valid questions array.');
      err.statusCode = 502;
      throw err;
    }

    // Models often stop short of a big count (30 asked, 8 written). Ask for the rest, a batch at a time.
    for (let round = 0; round < 4 && parsed.questions.length < questionCount; round++) {
      const missing = questionCount - parsed.questions.length;
      const batch = Math.min(missing, 12);
      const asked = parsed.questions.map((q, i) => `${i + 1}. ${String(q.question || '').slice(0, 140)}`).join('\n');
      const more = `${userPrompt}

You already wrote these questions; do not repeat or rephrase any of them, and cover parts of the material they missed:
${asked}

Write exactly ${batch} NEW questions now, same rules and JSON shape.`;
      try {
        const raw = await this.callGenerateContent(apiKey, model, more, systemPrompt.replace(/Write exactly \d+ questions/, `Write exactly ${batch} questions`), true, 0.7, attach);
        const extra = extractJsonFromText<QuizResponse>(raw);
        const seen = new Set(parsed.questions.map(q => String(q.question || '').trim()));
        const fresh = (extra?.questions || []).filter(q => q?.question && !seen.has(String(q.question).trim()));
        if (!fresh.length) break;
        parsed.questions.push(...fresh.slice(0, missing));
      } catch (e) {
        console.warn('[quiz] top-up failed', (e as Error)?.message);
        break;
      }
    }
    parsed.questions = parsed.questions.slice(0, questionCount);

    // Normalize questions to guarantee schema integrity
    const normalizedQuestions: QuizQuestion[] = parsed.questions.map((q, idx) => {
      const qType: QuestionType = q.type === 'true_false' || q.type === 'short_answer' ? q.type : 'multiple_choice';
      let options = q.options;
      let correctAnswerIndex = typeof q.correctAnswerIndex === 'number' ? q.correctAnswerIndex : 0;

      if (qType === 'multiple_choice') {
        // Models sometimes prefix options with "A) " — that breaks once options are reordered.
        if (Array.isArray(options)) options = options.map(o => String(o).replace(/^\s*(?:[A-Da-d]|[أبجد])\s*[).:\-–]\s+/, ''));
        if (!Array.isArray(options) || options.length !== 4) {
          options = options && options.length >= 2 ? options.slice(0, 4) : ['Choice A', 'Choice B', 'Choice C', 'Choice D'];
          while (options.length < 4) {
            options.push(`Option ${options.length + 1}`);
          }
        }
        correctAnswerIndex = Math.max(0, Math.min(3, correctAnswerIndex));
      } else if (qType === 'true_false') {
        options = isArabic ? ['صحيح', 'خطأ'] : ['True', 'False'];
        correctAnswerIndex = correctAnswerIndex === 1 ? 1 : 0;
      }

      return {
        id: q.id || `quiz-q-${idx + 1}-${Date.now().toString(36)}`,
        type: qType,
        question: q.question || `Question ${idx + 1}`,
        options,
        correctAnswerIndex,
        correctAnswerText: q.correctAnswerText,
        explanation: q.explanation || 'Refer to the source note for explanation.',
        sourceCitation: q.sourceCitation || noteTitle || 'Source Note',
        difficulty: (q.difficulty as QuizDifficulty) || difficulty,
        imageCaption: q.imageCaption,
        imageUrl: q.imageUrl,
        page: Number.isFinite(Number(q.page)) && Number(q.page) > 0 ? Number(q.page) : undefined,
        figurePage: Number.isFinite(Number(q.figurePage)) && Number(q.figurePage) > 0 ? Number(q.figurePage) : undefined
      };
    });

    return {
      quizTitle: parsed.quizTitle || `${noteTitle || 'Study Note'} — Mastery Quiz`,
      summary: parsed.summary || `AI study quiz generated for "${noteTitle || 'Study Note'}".`,
      questions: balanceAnswerPositions(normalizedQuestions)
    };
  }

  /**
   * Generates a Socratic hint without spoiling the answer.
   */
  static async generateHint(request: HintRequest): Promise<HintResponse> {
    const { apiKey, model = 'gemini-3.8-flash', question, noteContext, language } = request;
    const isArabic = language === 'ar' || /[\u0600-\u06FF]/.test(question);

    if (!apiKey || apiKey.trim() === '') {
      const err: CustomHttpError = new Error('API_KEY_REQUIRED: Missing API key for hint generation.');
      err.statusCode = 400;
      throw err;
    }

    if (!question || question.trim() === '') {
      const err: CustomHttpError = new Error('QUESTION_REQUIRED: Question text cannot be empty.');
      err.statusCode = 400;
      throw err;
    }

    const systemPrompt = hintSystem(isArabic);

    const prompt = `Question: ${question}\n\nNote Context:\n${(noteContext || '').slice(0, 3000)}`;

    const text = await this.callGenerateContent(apiKey, model, prompt, systemPrompt, false, 0.4);
    return { hint: text.trim() };
  }

  /**
   * Evaluates a free-text response against the source note context.
   */
  static async evaluateAnswer(request: EvaluateRequest): Promise<EvaluationResponse> {
    const { apiKey, model = 'gemini-3.8-flash', question, userAnswer, expectedAnswer, noteContext, language } = request;
    const isArabic = language === 'ar' || /[\u0600-\u06FF]/.test(question) || /[\u0600-\u06FF]/.test(userAnswer);

    if (!apiKey || apiKey.trim() === '') {
      const err: CustomHttpError = new Error('API_KEY_REQUIRED: Missing API key.');
      err.statusCode = 400;
      throw err;
    }

    if (!userAnswer || userAnswer.trim().length === 0) {
      return {
        score: 0,
        isCorrect: false,
        feedback: isArabic 
          ? 'لم يتم إدخال إجابة. اكتب شرحاً مبسطاً للمفهوم لتقييمه.'
          : 'No answer was provided. Please write a response explaining the concept.',
        keyPointsCovered: [],
        missedPoints: isArabic ? ['التعريف الجوهري', 'الآليات الأساسية'] : ['Core definition', 'Key mechanisms']
      };
    }

    const systemPrompt = gradeSystem(isArabic);

    const prompt = `Question: ${question}
Expected Answer: ${expectedAnswer || 'Accurate conceptual explanation'}
Student Answer: ${userAnswer}
Note Context: ${(noteContext || '').slice(0, 3000)}`;

    const raw = await this.callGenerateContent(apiKey, model, prompt, systemPrompt, true, 0.1);
    const parsed = extractJsonFromText<EvaluationResponse>(raw);

    const score = typeof parsed.score === 'number' ? Math.max(0, Math.min(100, parsed.score)) : 50;
    return {
      score,
      isCorrect: score >= 60,
      feedback: parsed.feedback || (score >= 60 ? (isArabic ? 'فهم رائع ومتقن!' : 'Good understanding!') : (isArabic ? 'تحتاج مراجعة سريعة لتثبيت المعلومة.' : 'Needs review.')),
      keyPointsCovered: Array.isArray(parsed.keyPointsCovered) ? parsed.keyPointsCovered : [],
      missedPoints: Array.isArray(parsed.missedPoints) ? parsed.missedPoints : []
    };
  }

  /**
   * Grounded NotebookLM Document Chat (Zero Hallucination with Multi-Page Context)
   */
  static async askDocument(request: {
    apiKey: string;
    model?: string;
    question: string;
    documentTitle?: string;
    documentContent?: string;
    pageNumber?: number;
    pageContent?: string;
    prevPageNumber?: number;
    prevPageContent?: string;
    nextPageNumber?: number;
    nextPageContent?: string;
    chatHistory?: { role: 'user' | 'assistant'; text: string }[];
    language?: string;
  }): Promise<{ answer: string; citations: string[]; grounded: boolean }> {
    const {
      apiKey,
      model = 'gemini-3.8-flash',
      question,
      documentTitle = 'Study Document',
      documentContent = '',
      pageNumber,
      pageContent = '',
      prevPageNumber,
      prevPageContent = '',
      nextPageNumber,
      nextPageContent = '',
      chatHistory = [],
      language
    } = request;

    if (!apiKey || apiKey.trim() === '') {
      const err: CustomHttpError = new Error('API_KEY_REQUIRED: An external LLM API key must be provided.');
      err.statusCode = 400;
      throw err;
    }

    if (!question || question.trim() === '') {
      const err: CustomHttpError = new Error('QUESTION_REQUIRED: Question text cannot be empty.');
      err.statusCode = 400;
      throw err;
    }

    const contextSections: string[] = [];

    if (prevPageContent && prevPageContent.trim()) {
      contextSections.push(
        `--- [PAGE ABOVE: Page ${prevPageNumber || (pageNumber ? pageNumber - 1 : 'Previous')}] (Preceding Context, Rule Categories, Conditions & Headings) ---\n${prevPageContent.trim()}`
      );
    }

    if (pageContent && pageContent.trim()) {
      contextSections.push(
        `--- [ACTIVE CURRENT PAGE: Page ${pageNumber || 1}] (Primary Focus) ---\n${pageContent.trim()}`
      );
    }

    if (nextPageContent && nextPageContent.trim()) {
      contextSections.push(
        `--- [PAGE BELOW: Page ${nextPageNumber || (pageNumber ? pageNumber + 1 : 'Next')}] (Following Context, Continuations, Distinctions & Exceptions) ---\n${nextPageContent.trim()}`
      );
    }

    if (documentContent && documentContent.trim()) {
      contextSections.push(
        `--- [BROADER DOCUMENT EXCERPTS & ARCHIVE] ---\n${documentContent.slice(0, 20000)}`
      );
    }

    const availableContext = contextSections.join('\n\n');

    const isArabic = language === 'ar' || /[\u0600-\u06FF]/.test(question) || /[\u0600-\u06FF]/.test(availableContext.slice(0, 400));

    if (!availableContext.trim()) {
      return {
        answer: isArabic
          ? 'لا يوجد نص قابل للقراءة في هذا المستند أو الصفحة (قد تكون صورة ممسوحة ضوئياً). يُرجى فتح أو رفع مستند يحتوي على نصوص قابلة للاستخراج لأتمكن من إجابتك بدقة.'
          : 'This document does not contain readable text (it may be a scanned image or empty). Please open or upload a document with extractable text so I can ground my answers without hallucinating.',
        citations: [],
        grounded: false
      };
    }

    const systemPrompt = askSystem(isArabic, pageNumber);

    let historyText = '';
    if (chatHistory.length > 0) {
      historyText = 'Previous Conversation:\n' +
        chatHistory.slice(-6).map(h => `${h.role === 'user' ? 'Student' : 'Assistant'}: ${h.text}`).join('\n') + '\n\n';
    }

    const userPrompt = `${historyText}Source Document: "${documentTitle}"
${pageNumber ? `Active Focus Page: ${pageNumber}\n` : ''}
${availableContext}

Question: ${question}`;

    const answer = await this.callGenerateContent(apiKey, model, userPrompt, systemPrompt, false, 0.3);
    
    const citations: string[] = [];
    if (pageNumber) citations.push(`Page ${pageNumber}`);
    const pageMatches = answer.match(/\[(?:Page|Pg\.?|p\.)\s*(\d+)\]/gi);
    if (pageMatches) {
      pageMatches.forEach(m => {
        if (!citations.includes(m)) citations.push(m);
      });
    }

    const grounded = !/doesn't cover this|not mentioned/i.test(answer) && !/غير مذكور/.test(answer);

    return {
      answer: answer.trim(),
      citations,
      grounded
    };
  }

  /**
   * Grounded Document Summarizer & Study Guide Generator
   */
  static async summarizeDocument(request: {
    apiKey: string;
    model?: string;
    documentTitle?: string;
    documentContent?: string;
    pageNumber?: number;
    pageContent?: string;
    prevPageNumber?: number;
    prevPageContent?: string;
    nextPageNumber?: number;
    nextPageContent?: string;
    mode?: 'summary' | 'key_takeaways' | 'study_guide';
    language?: string;
  }): Promise<{
    title: string;
    summary: string;
    keyPoints: string[];
    concepts?: { term: string; definition: string }[];
    suggestedQuestions?: string[];
  }> {
    const {
      apiKey,
      model = 'gemini-3.8-flash',
      documentTitle = 'Study Document',
      documentContent = '',
      pageNumber,
      pageContent = '',
      prevPageNumber,
      prevPageContent = '',
      nextPageNumber,
      nextPageContent = '',
      mode = 'summary',
      language
    } = request;

    if (!apiKey || apiKey.trim() === '') {
      const err: CustomHttpError = new Error('API_KEY_REQUIRED: Missing API key.');
      err.statusCode = 400;
      throw err;
    }

    const contextParts: string[] = [];
    if (prevPageContent && prevPageContent.trim()) {
      contextParts.push(`[Preceding Context - Page ${prevPageNumber || (pageNumber ? pageNumber - 1 : '')}]:\n${prevPageContent.trim()}`);
    }
    if (pageContent && pageContent.trim()) {
      contextParts.push(`[Active Page ${pageNumber || 1}]:\n${pageContent.trim()}`);
    }
    if (nextPageContent && nextPageContent.trim()) {
      contextParts.push(`[Following Context - Page ${nextPageNumber || (pageNumber ? pageNumber + 1 : '')}]:\n${nextPageContent.trim()}`);
    }
    if (documentContent && documentContent.trim()) {
      contextParts.push(`[Document Excerpts]:\n${documentContent.slice(0, 15000)}`);
    }

    const targetText = contextParts.join('\n\n').trim();
    const isArabic = language === 'ar' || /[\u0600-\u06FF]/.test(targetText.slice(0, 500));

    if (!targetText) {
      return {
        title: documentTitle,
        summary: isArabic 
          ? 'لم يتم العثور على نص قابل للقراءة في هذه الصفحة أو المستند لتلخيصه.'
          : 'No readable text was found in this document or page to summarize.',
        keyPoints: [isArabic ? 'تأكد من أن المستند يحتوي على نصوص قابلة للاختيار.' : 'Ensure document has selectable text.'],
        suggestedQuestions: []
      };
    }

    const systemPrompt = summarySystem(mode, isArabic, targetText.split(/\s+/).length);

    const userPrompt = `Document: "${documentTitle}" ${pageNumber ? `(Page ${pageNumber})` : ''}

${targetText}`;

    const raw = await this.callGenerateContent(apiKey, model, userPrompt, systemPrompt, true, 0.3);
    const parsed = extractJsonFromText<{
      title?: string;
      summary?: string;
      keyPoints?: string[];
      concepts?: { term: string; definition: string }[];
      suggestedQuestions?: string[];
    }>(raw);

    return {
      title: parsed.title || `${documentTitle} — ${pageNumber ? (isArabic ? `صفحة ${pageNumber}` : `Page ${pageNumber}`) : (isArabic ? 'نظرة عامة' : 'Overview')}`,
      summary: parsed.summary || (isArabic ? 'ملخص مستند إلى نص الوثيقة.' : 'Summary based on document text.'),
      keyPoints: Array.isArray(parsed.keyPoints) && parsed.keyPoints.length > 0 ? parsed.keyPoints : [isArabic ? 'راجع المفاهيم الأساسية في الوثيقة.' : 'Review key concepts in document.'],
      concepts: Array.isArray(parsed.concepts) ? parsed.concepts : [],
      suggestedQuestions: Array.isArray(parsed.suggestedQuestions) ? parsed.suggestedQuestions : []
    };
  }

  /**
   * Tests API key validity with a lightweight ping.
   */
  static async testConnection(apiKey: string, model: string = 'gemini-3.8-flash'): Promise<ConnectionTestResult> {
    if (!apiKey || apiKey.trim() === '') {
      return { valid: false, message: 'API key cannot be empty.' };
    }

    try {
      await this.callGenerateContent(apiKey, model, 'Respond with the single word "OK".', undefined, false);
      return {
        valid: true,
        message: `Successfully connected to Google Gemini API (Model: ${model}).`,
        model
      };
    } catch (err: unknown) {
      const pingErr = err as Error;
      return {
        valid: false,
        message: pingErr.message || 'Failed to connect to Google Gemini API.'
      };
    }
  }

  /** Flashcards from the student's material (optionally a page range, optionally the PDF itself). */
  static async generateFlashcards(o: { apiKey: string; model?: string; title: string; text: string; pdfBase64?: string; count: number; custom?: string; language?: string; pages?: { from: number; to: number } }) {
    const isArabic = o.language === 'ar' || /[\u0600-\u06FF]/.test((o.text || '').slice(0, 600));
    const system = flashcardSystem({ isArabic, count: Math.min(60, Math.max(3, o.count || 15)), custom: o.custom, pages: o.pages });
    const prompt = `Document: "${o.title}"\n\n${o.text?.trim() ? o.text : 'The document is the attached PDF. Write the cards in its language.'}`;
    const raw = await this.callGenerateContent(o.apiKey, o.model || 'gemini-3.8-flash', prompt, system, true, 0.4, o.pdfBase64 ? [{ inline_data: { mime_type: 'application/pdf', data: o.pdfBase64 } }] : []);
    const parsed = extractJsonFromText<{ title?: string; cards?: { front?: string; back?: string; page?: number | null }[] }>(raw);
    const cards = (parsed?.cards || []).filter(c => c?.front && c?.back).map(c => ({ front: String(c.front).trim(), back: String(c.back).trim(), page: Number(c.page) > 0 ? Number(c.page) : undefined }));
    if (!cards.length) { const err: CustomHttpError = new Error('MALFORMED_OUTPUT: no flashcards came back.'); err.statusCode = 502; throw err; }
    return { title: parsed?.title || o.title, cards };
  }

  /** Slides + narration for a short explainer video of the material. */
  static async generateVideoScript(o: { apiKey: string; model?: string; title: string; text: string; pdfBase64?: string; slides: number; custom?: string; language?: string; pages?: { from: number; to: number } }) {
    const isArabic = o.language === 'ar' || (o.language !== 'en' && /[\u0600-\u06FF]/.test((o.text || '').slice(0, 600)));
    const system = videoScriptSystem({ isArabic, slides: Math.min(14, Math.max(4, o.slides || 8)), custom: o.custom, pages: o.pages });
    const langLine = o.language === 'en' ? 'Write the slides and narration in English.' : o.language === 'ar' ? 'Write the slides and narration in Arabic.' : '';
    const prompt = `Document: "${o.title}"\n${langLine}\n\n${o.text?.trim() ? o.text : 'The document is the attached PDF.'}`;
    const raw = await this.callGenerateContent(o.apiKey, o.model || 'gemini-3.8-flash', prompt, system, true, 0.5, o.pdfBase64 ? [{ inline_data: { mime_type: 'application/pdf', data: o.pdfBase64 } }] : []);
    const parsed = extractJsonFromText<{ title?: string; slides?: any[] }>(raw);
    const slides = (parsed?.slides || []).filter(x => x && (x.heading || x.big || x.points?.length) && x.narration);
    if (!slides.length) { const err: CustomHttpError = new Error('MALFORMED_OUTPUT: no slides came back.'); err.statusCode = 502; throw err; }
    return { title: parsed?.title || o.title, slides, isArabic };
  }

  /** Narration audio for one slide: raw 16-bit PCM (24 kHz mono), base64. */
  static async synthesizeSpeech(o: { apiKey: string; text: string; voice?: string; style?: string }): Promise<{ pcmBase64: string; sampleRate: number }> {
    const models = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
    let lastErr = '';
    for (const m of models) {
      const res = await fetch(`${GEMINI_API_BASE}/${m}:generateContent?key=${encodeURIComponent(o.apiKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${o.style || 'Read this like a warm, clear teacher explaining to a student, at a natural pace'}:\n${o.text}` }] }],
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: o.voice || 'Charon' } } } },
        }),
      });
      if (res.ok) {
        const data: any = await res.json();
        const part = (data?.candidates?.[0]?.content?.parts || []).find((p: any) => p.inlineData?.data || p.inline_data?.data);
        const inline = part?.inlineData || part?.inline_data;
        if (inline?.data) {
          const rate = Number(/rate=(\d+)/.exec(inline.mimeType || inline.mime_type || '')?.[1]) || 24000;
          return { pcmBase64: inline.data, sampleRate: rate };
        }
        lastErr = 'no audio in the reply';
      } else lastErr = `${m}: HTTP ${res.status}`;
    }
    const err: CustomHttpError = new Error(`TTS_FAILED: ${lastErr}`); err.statusCode = 502; throw err;
  }

  /** Chat over the student's sources (one PDF or a whole folder). */
  static async chatSources(o: { apiKey: string; model?: string; sources: { title: string; text: string }[]; question: string; history?: { role: string; text: string }[]; language?: string }) {
    const multi = o.sources.length > 1;
    const isArabic = o.language === 'ar' || /[\u0600-\u06FF]/.test(o.question);
    const system = sourcesChatSystem({ isArabic, multi });
    const corpus = o.sources.map((s, i) => `=== SOURCE ${i + 1}: ${s.title} ===\n${s.text}`).join('\n\n');
    const hist = (o.history || []).slice(-8).map(m => `${m.role === 'user' ? 'Student' : 'You'}: ${m.text}`).join('\n\n');
    const prompt = `${corpus}\n\n=== CONVERSATION SO FAR ===\n${hist || '(none)'}\n\n=== QUESTION ===\n${o.question}`;
    return (await this.callGenerateContent(o.apiKey, o.model || 'gemini-3.8-flash', prompt, system, false, 0.3)).trim();
  }

  static async overviewSources(o: { apiKey: string; model?: string; sources: { title: string; text: string }[]; language?: string }) {
    const isArabic = o.language === 'ar' || o.sources.some(s => /[\u0600-\u06FF]/.test(s.text.slice(0, 800)));
    const corpus = o.sources.map((s, i) => `=== SOURCE ${i + 1}: ${s.title} ===\n${s.text}`).join('\n\n');
    const raw = await this.callGenerateContent(o.apiKey, o.model || 'gemini-3.8-flash', corpus, sourcesOverviewSystem({ isArabic }), true, 0.4);
    const j = extractJsonFromText<{ summary?: string; questions?: string[] }>(raw);
    return { summary: j?.summary || '', questions: (j?.questions || []).slice(0, 4) };
  }
}
