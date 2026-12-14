'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Loader2, ArrowLeft, CheckCircle2, XCircle, Sparkles, Brain, Lightbulb, ChevronRight, Award } from 'lucide-react';
import { type Card, newCard } from '@/lib/study/srs';
import type { ParsedObsidianNote } from '@/types/obsidian';
import type { QuizResponse, QuizQuestion, EvaluationResponse } from '@/types/quiz';
import { StudyMarkdownRenderer } from './StudyMarkdownRenderer';
import { useLanguage } from '@/lib/i18n/useLanguage';
import { ensurePdfText, readablePdfText, pdfPageCount, extractPdfPages, renderPdfPage } from '@/lib/library/actions';

interface QuizSessionProps {
  note: ParsedObsidianNote;
  apiKey: string;
  isDark?: boolean;
  onClose: () => void;
  /** Practice keeps the book beside the quiz; a test hides it until the test is over. */
  bookOpen?: boolean;
  onBookOpenChange?: (open: boolean) => void;
  triggerMascot: (state: any, expression: any, important?: boolean) => void;
}

/** Text sent with a quiz request stays well under Vercel's 4.5 MB request limit. */
const MAX_TEXT_BYTES = 3_000_000;

export default function QuizSession({ note, apiKey, isDark = true, onClose, bookOpen = true, onBookOpenChange, triggerMascot }: QuizSessionProps) {
  const { locale, t, isRTL } = useLanguage();
  const isAr = locale === 'ar';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quizData, setQuizData] = useState<QuizResponse | null>(null);
  
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, { isCorrect: boolean, userText?: string, selectedIdx?: number, feedback?: string }>>({});
  const [isEvaluating, setIsEvaluating] = useState(false);
  
  const [hint, setHint] = useState<string | null>(null);
  const [isGettingHint, setIsGettingHint] = useState(false);
  const [hintError, setHintError] = useState<string | null>(null);
  
  const [isFinished, setIsFinished] = useState(false);
  const [mistakesSaved, setMistakesSaved] = useState(0);
  useEffect(() => { if (!isFinished) setMistakesSaved(0); }, [isFinished]);
  // Remember the last result per file so the Study list can show it.
  useEffect(() => {
    if (!isFinished || !quizData?.questions.length) return;
    const n = quizData.questions.length, ok = Object.values(answers).filter(a => a.isCorrect).length;
    try { localStorage.setItem(`vt_quizlast_${note.relativePath || note.id}`, JSON.stringify({ score: ok, total: n, at: Date.now() })); } catch { /* full */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFinished]);
  const [isExhaustiveQuiz, setIsExhaustiveQuiz] = useState(false);
  const [customPrompt, setCustomPrompt] = useState<string>('');
  const [showPromptInput, setShowPromptInput] = useState<boolean>(false);

  const pdfUrl: string | undefined = (note.frontmatter as any)?.pdf_url;
  const sourceRef = useRef<{ text: string; pdfUrl?: string } | null>(null);
  const [loadingStep, setLoadingStep] = useState<'read' | 'write'>('write');
  /** What the quiz is built from. A PDF without saved text is read from the file; a scan goes to the AI as the PDF itself. */
  const getSource = async (): Promise<{ text: string; pdfUrl?: string }> => {
    if (sourceRef.current) return sourceRef.current;
    const body = (note.bodyContent || '').trim();
    if (!pdfUrl || readablePdfText(body)) return (sourceRef.current = { text: pdfUrl ? body : fallbackContent });
    setLoadingStep('read');
    let text = '';
    try { text = await ensurePdfText(note.relativePath, pdfUrl); } catch (e) { console.warn('[quiz] could not read PDF text', e); }
    return (sourceRef.current = readablePdfText(text) ? { text } : { text: '', pdfUrl });
  };
  const testUnderway = !bookOpen && !isFinished && Object.keys(answers).length > 0;
  const fallbackContent = (note.bodyContent && note.bodyContent.trim()) || note.rawContent || (note.frontmatter?.pdf_notes ? JSON.stringify(note.frontmatter.pdf_notes) : '') || note.title || 'Study document content';

  // Quiz setup: chosen before anything is generated.
  const [stage, setStage] = useState<'setup' | 'run'>('setup');
  const [qCount, setQCount] = useState(10);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [pageFrom, setPageFrom] = useState(1);
  const [pageTo, setPageTo] = useState(1);
  const [figures, setFigures] = useState(false);
  useEffect(() => {
    if (!pdfUrl) { setLoading(false); return; }
    pdfPageCount(pdfUrl).then(n => { setPageCount(n); setPageTo(n); }).catch(() => setPageCount(0)).finally(() => setLoading(false));
  }, [pdfUrl]);
  const wholeDoc = !pageCount || (pageFrom <= 1 && pageTo >= pageCount);

  /** The Gemini key and model the user saved (the same ones the quiz is generated with). */
  const storedApiKey = () => apiKey || (typeof window !== 'undefined' ? (localStorage.getItem('vibe_geminiApiKey') || localStorage.getItem('guest_geminiApiKey') || localStorage.getItem('vibe_todos_gemini_api_key')) : '') || '';
  const storedModel = () => (typeof window !== 'undefined' ? (localStorage.getItem('vibe_todos_gemini_model') || localStorage.getItem('vibe_gemini_model')) : '') || 'gemini-3.8-flash';

  const generateQuiz = async (exhaustiveMode = false, promptOverride?: string) => {
    try {
      setLoading(true);
      setError(null);
      setCurrentIdx(0);
      setAnswers({});
      setIsFinished(false);
      setIsExhaustiveQuiz(exhaustiveMode);
      setStage('run');
      triggerMascot('thinking', 'curieux', true);

      const effectiveKey = storedApiKey();
      const selectedModel = storedModel();
      
      let source = await getSource();
      if (pdfUrl && !wholeDoc) {
        setLoadingStep('read');
        const ranged = await extractPdfPages(pdfUrl, pageFrom, pageTo).catch(() => '');
        source = readablePdfText(ranged) ? { text: ranged } : { text: '', pdfUrl };
      }
      if (pdfUrl && figures) source = { ...source, pdfUrl };
      // Vercel refuses request bodies over 4.5 MB before the quiz code runs. A book that big goes as the PDF itself
      // (the server hands the file to Gemini); a huge note without a PDF is cut to fit.
      const textBytes = new TextEncoder().encode(source.text).length;
      if (textBytes > MAX_TEXT_BYTES) {
        source = pdfUrl ? { text: '', pdfUrl } : { text: source.text.slice(0, Math.floor(source.text.length * MAX_TEXT_BYTES / textBytes)) };
      }
      setLoadingStep('write');
      const effectivePrompt = (promptOverride !== undefined ? promptOverride : customPrompt).trim();

      const res = await fetch('/api/study/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate',
          apiKey: effectiveKey,
          model: selectedModel,
          noteTitle: pdfUrl && !wholeDoc ? `${note.title} (pages ${pageFrom}–${pageTo})` : note.title,
          noteContent: source.text,
          pdfUrl: source.pdfUrl,
          customPrompt: effectivePrompt || undefined,
          config: { 
            questionCount: qCount,
            scope: 'full_document',
            exhaustive: exhaustiveMode,
            figures: !!(pdfUrl && figures),
            pageFrom: pdfUrl && !wholeDoc ? pageFrom : undefined,
            pageTo: pdfUrl && !wholeDoc ? pageTo : undefined,
            customPrompt: effectivePrompt || undefined
          },
          language: locale
        })
      });
      
      // A refusal before the quiz code runs (too big, timed out) is not JSON; say what happened instead of a parse error.
      const data = await res.json().catch(() => null);
      if (!data?.success) {
        const fallback = res.status === 413 ? (isAr ? 'الملف كبير كثير ليُرسل مرة وحدة.' : 'This document is too big to send in one go.')
          : res.status === 504 ? (isAr ? 'الذكاء الاصطناعي طوّل كثير. جرّب صفحات أقل.' : 'The AI took too long. Try fewer pages.')
          : (isAr ? `صار خطأ بالخادم (${res.status}).` : `The server answered with error ${res.status}.`);
        throw new Error(data?.message || data?.error || fallback);
      }

      setQuizData(data.quiz);
      triggerMascot('orbit', 'heureux');
    } catch (err: any) {
      setError(err.message);
      triggerMascot('idle', 'triste');
    } finally {
      setLoading(false);
    }
  };

  const currentQ = quizData?.questions[currentIdx];
  const currentAnswer = currentQ ? answers[currentQ.id] : null;

  const handleMultipleChoice = (idx: number) => {
    if (!currentQ || currentAnswer) return;
    const isCorrect = idx === currentQ.correctAnswerIndex;
    
    setAnswers(prev => ({
      ...prev,
      [currentQ.id]: { isCorrect, selectedIdx: idx, feedback: currentQ.explanation }
    }));
    
    triggerMascot('bounce', isCorrect ? 'hilare' : 'triste', true);
  };

  const handleShortAnswerSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!currentQ || currentAnswer || isEvaluating) return;
    
    const formData = new FormData(e.currentTarget);
    const text = formData.get('answer') as string;
    if (!text.trim()) return;

    try {
      setIsEvaluating(true);
      triggerMascot('thinking', 'curieux');
      
      const res = await fetch('/api/study/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'evaluate',
          apiKey,
          question: currentQ.question,
          userAnswer: text,
          expectedAnswer: currentQ.correctAnswerText,
          noteContent: fallbackContent,
          language: locale
        })
      });
      
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Evaluation failed');
      
      const evalData = data.evaluation as EvaluationResponse;
      
      setAnswers(prev => ({
        ...prev,
        [currentQ.id]: { 
          isCorrect: evalData.isCorrect, 
          userText: text, 
          feedback: evalData.feedback 
        }
      }));
      
      triggerMascot('bounce', evalData.isCorrect ? 'hilare' : 'triste', true);
    } catch (err) {
      alert('Failed to evaluate answer');
    } finally {
      setIsEvaluating(false);
    }
  };

  const getHint = async () => {
    if (!currentQ || hint || isGettingHint) return;
    try {
      setIsGettingHint(true);
      setHintError(null);
      const res = await fetch('/api/study/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'hint',
          apiKey: storedApiKey(),
          model: storedModel(),
          question: currentQ.question,
          // The text the quiz was built from (the PDF's words), not just the note's title.
          noteContent: (sourceRef.current?.text || fallbackContent).slice(0, 12000),
          language: locale
        })
      });
      const data = await res.json().catch(() => null);
      // The API sends the hint as a string; older builds wrapped it as { hint }.
      const text = typeof data?.hint === 'string' ? data.hint : typeof data?.hint?.hint === 'string' ? data.hint.hint : '';
      if (!res.ok || !data?.success || !text.trim()) throw new Error(data?.message || data?.error || 'hint failed');
      setHint(text.trim());
    } catch (err) {
      console.warn('[quiz] hint failed', err);
      setHintError(t('hintFailed'));
    } finally {
      setIsGettingHint(false);
    }
  };

  const nextQuestion = () => {
    if (currentIdx < (quizData?.questions.length || 0) - 1) {
      setCurrentIdx(i => i + 1);
      setHint(null);
      setHintError(null);
      triggerMascot('idle', 'neutre');
    } else {
      setIsFinished(true);
      triggerMascot('orbit', 'fier', true);
    }
  };

  const score = Object.values(answers).filter(a => a.isCorrect).length;
  const total = quizData?.questions.length || 0;

  if (stage === 'setup' && !error && !(loading && pageCount !== null)) {
    const chips = [5, 10, 15, 20, 30];
    const clampPage = (v: number) => Math.max(1, Math.min(pageCount || 1, Math.round(v) || 1));
    return (
      <form className="qz-setup" onSubmit={e => { e.preventDefault(); generateQuiz(false); }}>
        <h2>{isAr ? 'جهّز الاختبار' : 'Set up your quiz'}</h2>
        <p className="qz-setup-doc" dir="auto">{note.title.replace(/\.pdf$/i, '')}</p>

        {onBookOpenChange && (
          <fieldset>
            <legend>{isAr ? 'النوع' : 'Mode'}</legend>
            <div className="tk-seg" role="radiogroup">
              <button type="button" role="radio" aria-checked={!bookOpen} className={!bookOpen ? 'is-on is-plain' : ''} onClick={() => onBookOpenChange(false)}>{isAr ? 'اختبار (الكتاب مسكّر)' : 'Test (book closed)'}</button>
              <button type="button" role="radio" aria-checked={bookOpen} className={bookOpen ? 'is-on is-plain' : ''} onClick={() => onBookOpenChange(true)}>{isAr ? 'تدريب (الكتاب مفتوح)' : 'Practice (book open)'}</button>
            </div>
          </fieldset>
        )}

        <fieldset>
          <legend>{isAr ? 'عدد الأسئلة' : 'Number of questions'}</legend>
          <div className="qz-chips">
            {chips.map(n => <button type="button" key={n} aria-pressed={qCount === n} className={qCount === n ? 'is-on' : ''} onClick={() => setQCount(n)}>{n}</button>)}
            <label className="qz-num"><span className="sr-only">{isAr ? 'عدد آخر' : 'Other number'}</span>
              <input type="number" min={1} max={50} placeholder={isAr ? 'غير' : 'Other'} value={chips.includes(qCount) ? '' : qCount} onChange={e => { const v = Number(e.target.value); if (v) setQCount(Math.max(1, Math.min(50, v))); }} /></label>
          </div>
        </fieldset>

        {pdfUrl && (
          <fieldset>
            <legend>{isAr ? 'الصفحات' : 'Pages'}</legend>
            {pageCount ? (
              <div className="qz-range">
                <label>{isAr ? 'من' : 'From'} <input type="number" min={1} max={pageCount} value={pageFrom} onChange={e => { const v = clampPage(Number(e.target.value)); setPageFrom(v); if (v > pageTo) setPageTo(v); }} /></label>
                <label>{isAr ? 'إلى' : 'To'} <input type="number" min={1} max={pageCount} value={pageTo} onChange={e => { const v = clampPage(Number(e.target.value)); setPageTo(v); if (v < pageFrom) setPageFrom(v); }} /></label>
                <span className="qz-note">{isAr ? `من أصل ${pageCount} ${pageCount === 1 ? "صفحة" : "صفحات"}` : `of ${pageCount} ${pageCount === 1 ? "page" : "pages"}`}</span>
                {!wholeDoc && <button type="button" className="qz-link" onClick={() => { setPageFrom(1); setPageTo(pageCount); }}>{isAr ? 'كل الملف' : 'Whole document'}</button>}
              </div>
            ) : pageCount === null ? <p className="qz-note">{isAr ? 'جارٍ عدّ الصفحات…' : 'Counting pages…'}</p> : <p className="qz-note">{isAr ? 'ما قدرنا نقرأ عدد الصفحات؛ رح يكون الاختبار على كل الملف.' : "Couldn't read the page count, so the quiz covers the whole document."}</p>}
          </fieldset>
        )}

        {pdfUrl && (
          <label className="qz-toggle">
            <input type="checkbox" checked={figures} onChange={e => setFigures(e.target.checked)} />
            <span><b>{isAr ? 'أسئلة على الصور والرسومات' : 'Questions about pictures'}</b>
              <small>{isAr ? 'أسئلة على الرسومات والجداول والخرائط، والصفحة تظهر جنب السؤال.' : 'Diagrams, tables and maps from the PDF; the page shows next to the question.'}</small></span>
          </label>
        )}

        <fieldset>
          <legend>{isAr ? 'طلب خاص (اختياري)' : 'Instructions (optional)'}</legend>
          <textarea dir="auto" rows={2} value={customPrompt} onChange={e => setCustomPrompt(e.target.value)}
            placeholder={isAr ? 'مثلاً: ركّز على التواريخ، أو خلّي الأسئلة أصعب' : 'e.g. focus on the dates, or make it harder'} />
        </fieldset>

        <div className="qz-row">
          <button type="submit" className="vs-btn is-primary" disabled={!!pdfUrl && pageCount === null}>{isAr ? 'ابدأ' : 'Start quiz'}</button>
          <button type="button" className="vs-btn" onClick={onClose}>{isAr ? 'رجوع' : 'Back'}</button>
        </div>
      </form>
    );
  }

  if (loading) {
    return (
      <div className="qz-state" role="status">
        <Loader2 size={22} className="animate-spin" />
        <h2>{loadingStep === 'read' ? (isAr ? 'جارٍ قراءة الملف' : 'Reading the PDF') : (isAr ? 'جارٍ كتابة الأسئلة' : 'Writing questions')}</h2>
        <p>{loadingStep === 'read' ? (isAr ? 'هذا الملف لم تُحفظ نصوصه بعد. نقرؤه الآن مرة واحدة فقط.' : 'Its text was never saved, so it is being read once now.') : (isAr ? `من ${note.title}. يستغرق ذلك بضع ثوانٍ.` : `From ${note.title}. This takes a few seconds.`)}</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="qz-state">
        <XCircle size={26} className="qz-bad" />
        <h2>Couldn&apos;t make this quiz</h2>
        <p>{error}</p>
        <div className="qz-row">
          <button onClick={() => generateQuiz()} className="vs-btn is-primary">Try again</button>
          <button onClick={onClose} className="vs-btn">Close</button>
        </div>
      </div>
    );
  }

  if (isFinished) {
    const pct = total ? Math.round((score / total) * 100) : 0;
    const missed = (quizData?.questions || []).filter(q => answers[q.id] && !answers[q.id].isCorrect);
    const saveMistakes = () => {
      const k = `vt_deck_v1_${note.relativePath || note.id}`;
      let deck: Card[] = []; try { deck = JSON.parse(localStorage.getItem(k) || '[]'); } catch { /* empty */ }
      const have = new Set(deck.map(c => c.front));
      const add = missed.filter(q => !have.has(q.question)).map(q => newCard(q.question,
        [q.options && q.correctAnswerIndex != null ? q.options[q.correctAnswerIndex] : q.correctAnswerText, q.explanation].filter(Boolean).join('\n\n'), q.page));
      try { localStorage.setItem(k, JSON.stringify([...deck, ...add])); } catch { /* full */ }
      setMistakesSaved(add.length || -1);
    };
    return (
      <div className="qz-state">
        <div className="qz-score" style={{ ['--p' as string]: `${pct * 3.6}deg` }}><b>{score}</b><span>/ {total}</span></div>
        <h2>{pct >= 80 ? 'Strong result' : pct >= 50 ? 'Getting there' : 'Worth another pass'}</h2>
        <p>You got {score} of {total} right.</p>
        <div className="qz-row">
          <button onClick={() => generateQuiz(false)} className="vs-btn is-primary">{isAr ? 'نفس الإعدادات، أسئلة جديدة' : 'Same settings, new questions'}</button>
          <button onClick={() => { setIsFinished(false); setStage('setup'); }} className="vs-btn">{isAr ? 'غيّر الإعدادات' : 'Change settings'}</button>
          {!bookOpen && onBookOpenChange && <button onClick={() => onBookOpenChange(true)} className="vs-btn">Check answers in the book</button>}
          {missed.length > 0 && (mistakesSaved
            ? <span className="qz-note">{mistakesSaved > 0 ? (isAr ? `انحفظت ${mistakesSaved} بطاقة بقسم البطاقات` : `${mistakesSaved} cards added to Flashcards`) : (isAr ? 'الغلطات موجودة أصلاً بالبطاقات' : 'Already in your flashcards')}</span>
            : <button onClick={saveMistakes} className="vs-btn">{isAr ? `حوّل الغلطات (${missed.length}) لبطاقات` : `Turn ${missed.length} mistakes into flashcards`}</button>)}
          <button onClick={onClose} className="vs-btn">{isAr ? 'رجوع للملف' : 'Back to note'}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="qz">
      <div className="qz-bar">
        <button onClick={onClose} className="qz-link"><ArrowLeft size={15} /> End</button>
        <div className="qz-track" aria-label={`Question ${currentIdx + 1} of ${total}`}>
          {quizData?.questions.map((q, i) => (
            <span key={i} data-s={i === currentIdx ? 'now' : answers[q.id] ? (answers[q.id].isCorrect ? 'ok' : 'bad') : undefined} />
          ))}
        </div>
        <span className="qz-count">{currentIdx + 1}/{total}</span>
      </div>
      <div className="qz-tools">
        <span className="qz-summary">{qCount} {isAr ? 'سؤال' : 'questions'} · {wholeDoc ? (isAr ? 'كل الملف' : 'whole document') : (isAr ? `صفحات ${pageFrom}–${pageTo}` : `pages ${pageFrom}–${pageTo}`)}{figures ? (isAr ? ' · مع الصور' : ' · with pictures') : ''} · {bookOpen ? (isAr ? 'تدريب' : 'Practice') : (isAr ? 'اختبار' : 'Test')}</span>
        <button onClick={() => setStage('setup')} disabled={testUnderway} title={testUnderway ? (isAr ? 'أنهِ الاختبار أولاً' : 'Finish the test first') : undefined} className="qz-link">{isAr ? 'الإعدادات' : 'Settings'}</button>
      </div>

      <div className="qz-body">
        {currentQ && (
          <div key={currentQ.id} className="qz-q">
            <p className="qz-meta">{currentQ.type === 'multiple_choice' ? (isAr ? 'اختر إجابة' : 'Pick one') : currentQ.type === 'true_false' ? (isAr ? 'صح أو خطأ' : 'True or false') : (isAr ? 'اكتب إجابتك' : 'Write your answer')} · {isAr ? ({ easy: 'سهل', medium: 'متوسط', hard: 'صعب' } as Record<string, string>)[currentQ.difficulty] || currentQ.difficulty : currentQ.difficulty}</p>
            {pdfUrl && currentQ.figurePage && <QuizFigure url={pdfUrl} page={currentQ.figurePage} isAr={isAr} />}
            <div dir="auto" className="qz-question"><StudyMarkdownRenderer content={currentQ.question} /></div>

            {currentQ.type === 'multiple_choice' || currentQ.type === 'true_false' ? (
              <div className="qz-opts" dir="auto">
                {currentQ.options?.map((opt, idx) => {
                  const picked = currentAnswer?.selectedIdx === idx;
                  const right = currentQ.correctAnswerIndex === idx;
                  const state = !currentAnswer ? undefined : right ? 'ok' : picked ? 'bad' : 'off';
                  return (
                    <button key={idx} onClick={() => handleMultipleChoice(idx)} disabled={!!currentAnswer} data-s={state} className="qz-opt" dir="auto">
                      <span className="qz-key">{String.fromCharCode(65 + idx)}</span>
                      <span className="qz-opt-text"><StudyMarkdownRenderer content={opt} /></span>
                      {state === 'ok' && <CheckCircle2 size={18} />}
                      {state === 'bad' && <XCircle size={18} />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <form onSubmit={handleShortAnswerSubmit} className="qz-write">
                <textarea name="answer" dir="auto" placeholder="Type your answer" disabled={!!currentAnswer || isEvaluating} />
                {!currentAnswer && (
                  <button type="submit" disabled={isEvaluating} className="vs-btn is-primary">
                    {isEvaluating ? <Loader2 className="animate-spin" size={15} /> : null} {t('submitAnswer')}
                  </button>
                )}
              </form>
            )}

            {!currentAnswer && !hint && (
              <button onClick={getHint} disabled={isGettingHint} className="qz-link qz-hint-btn">
                {isGettingHint ? <Loader2 size={14} className="animate-spin" /> : <Lightbulb size={14} />} {t('needHint')}
              </button>
            )}
            {hint && !currentAnswer && <div className="qz-note" dir="auto"><Lightbulb size={14} /><p>{hint}</p></div>}
            {hintError && !hint && !currentAnswer && <p className="qz-note" role="alert">{hintError}</p>}

            {currentAnswer && (
              <div className="qz-result" data-s={currentAnswer.isCorrect ? 'ok' : 'bad'}>
                <div>
                  <h4>{currentAnswer.isCorrect ? (locale === 'ar' ? 'صحيح' : 'Correct') : (locale === 'ar' ? 'ليس تماماً' : 'Not quite')}</h4>
                  <div dir="auto"><StudyMarkdownRenderer content={currentAnswer.feedback || ''} /></div>
                  {currentQ.sourceCitation && <p className="qz-src">From {currentQ.sourceCitation}</p>}
                </div>
                <button onClick={nextQuestion} className="vs-btn is-primary">
                  {currentIdx === total - 1 ? (locale === 'ar' ? 'إنهاء' : 'See score') : t('nextQuestion')} <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The PDF page a picture question is about, drawn small; click to see it full size. */
function QuizFigure({ url, page, isAr }: { url: string; page: number; isAr: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  useEffect(() => { let on = true; setSrc(null); renderPdfPage(url, page, 900).then(d => { if (on) setSrc(d); }).catch(() => {}); return () => { on = false; }; }, [url, page]);
  return (
    <figure className={`qz-figure ${big ? 'is-big' : ''}`}>
      {src ? <button type="button" onClick={() => setBig(v => !v)} aria-label={big ? 'Shrink' : 'Enlarge'}><img src={src} alt={isAr ? `صفحة ${page}` : `Page ${page}`} /></button> : <div className="qz-figure-wait" />}
      <figcaption>{isAr ? `صفحة ${page}` : `Page ${page}`}</figcaption>
    </figure>
  );
}
