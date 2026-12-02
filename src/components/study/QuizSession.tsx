'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Loader2, ArrowLeft, CheckCircle2, XCircle, Sparkles, Brain, Lightbulb, ChevronRight, Award } from 'lucide-react';
import type { ParsedObsidianNote } from '@/types/obsidian';
import type { QuizResponse, QuizQuestion, EvaluationResponse } from '@/types/quiz';
import { StudyMarkdownRenderer } from './StudyMarkdownRenderer';
import { useLanguage } from '@/lib/i18n/useLanguage';
import { ensurePdfText, hasRealText } from '@/lib/library/actions';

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
  
  const [isFinished, setIsFinished] = useState(false);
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
    if (!pdfUrl || hasRealText(body)) return (sourceRef.current = { text: pdfUrl ? body : fallbackContent });
    setLoadingStep('read');
    let text = '';
    try { text = await ensurePdfText(note.relativePath, pdfUrl); } catch (e) { console.warn('[quiz] could not read PDF text', e); }
    return (sourceRef.current = text ? { text } : { text: '', pdfUrl });
  };
  const testUnderway = !bookOpen && !isFinished && Object.keys(answers).length > 0;
  const fallbackContent = (note.bodyContent && note.bodyContent.trim()) || note.rawContent || (note.frontmatter?.pdf_notes ? JSON.stringify(note.frontmatter.pdf_notes) : '') || note.title || 'Study document content';

  useEffect(() => {
    generateQuiz(false);
  }, []);

  const generateQuiz = async (exhaustiveMode = false, promptOverride?: string) => {
    try {
      setLoading(true);
      setError(null);
      setCurrentIdx(0);
      setAnswers({});
      setIsFinished(false);
      setIsExhaustiveQuiz(exhaustiveMode);
      triggerMascot('thinking', 'curieux', true);

      const effectiveKey = apiKey || (typeof window !== 'undefined' ? (localStorage.getItem('vibe_geminiApiKey') || localStorage.getItem('guest_geminiApiKey') || localStorage.getItem('vibe_todos_gemini_api_key')) : '') || '';
      const selectedModel = (typeof window !== 'undefined' ? (localStorage.getItem('vibe_todos_gemini_model') || localStorage.getItem('vibe_gemini_model')) : '') || 'gemini-3.8-flash';
      
      const source = await getSource();
      setLoadingStep('write');
      const qCount = exhaustiveMode ? 20 : 8;
      const effectivePrompt = (promptOverride !== undefined ? promptOverride : customPrompt).trim();

      const res = await fetch('/api/study/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate',
          apiKey: effectiveKey,
          model: selectedModel,
          noteTitle: exhaustiveMode ? `${note.title} (Full Document Exam)` : note.title,
          noteContent: source.text,
          pdfUrl: source.pdfUrl,
          customPrompt: effectivePrompt || undefined,
          config: { 
            questionCount: qCount, 
            scope: 'full_document',
            exhaustive: exhaustiveMode,
            customPrompt: effectivePrompt || undefined
          },
          language: locale
        })
      });
      
      const data = await res.json();
      if (!data.success) throw new Error(data.message || data.error || 'Failed to generate quiz');
      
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
    if (!currentQ || hint) return;
    try {
      setIsGettingHint(true);
      const res = await fetch('/api/study/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'hint',
          apiKey,
          question: currentQ.question,
          noteContent: fallbackContent,
          language: locale
        })
      });
      const data = await res.json();
      if (data.success) setHint(data.hint.hint);
    } finally {
      setIsGettingHint(false);
    }
  };

  const nextQuestion = () => {
    if (currentIdx < (quizData?.questions.length || 0) - 1) {
      setCurrentIdx(i => i + 1);
      setHint(null);
      triggerMascot('idle', 'neutre');
    } else {
      setIsFinished(true);
      triggerMascot('orbit', 'fier', true);
    }
  };

  const score = Object.values(answers).filter(a => a.isCorrect).length;
  const total = quizData?.questions.length || 0;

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
    return (
      <div className="qz-state">
        <div className="qz-score" style={{ ['--p' as string]: `${pct * 3.6}deg` }}><b>{score}</b><span>/ {total}</span></div>
        <h2>{pct >= 80 ? 'Strong result' : pct >= 50 ? 'Getting there' : 'Worth another pass'}</h2>
        <p>You got {score} of {total} right.</p>
        <div className="qz-row">
          <button onClick={() => generateQuiz(false)} className="vs-btn is-primary">New quiz</button>
          <button onClick={() => generateQuiz(true)} className="vs-btn">Whole document (20)</button>
          {!bookOpen && onBookOpenChange && <button onClick={() => onBookOpenChange(true)} className="vs-btn">Check answers in the book</button>}
          <button onClick={onClose} className="vs-btn">Back to note</button>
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
        <div className="tk-seg" role="radiogroup" aria-label="Quiz length">
          <button role="radio" aria-checked={!isExhaustiveQuiz} className={!isExhaustiveQuiz ? 'is-on is-plain' : ''} disabled={loading} onClick={() => isExhaustiveQuiz && generateQuiz(false)}>Quick</button>
          <button role="radio" aria-checked={isExhaustiveQuiz} className={isExhaustiveQuiz ? 'is-on is-plain' : ''} disabled={loading} onClick={() => !isExhaustiveQuiz && generateQuiz(true)}>Whole document</button>
        </div>
        {onBookOpenChange && (
          <div className="tk-seg" role="radiogroup" aria-label="Book">
            <button role="radio" aria-checked={bookOpen} className={bookOpen ? 'is-on is-plain' : ''} disabled={testUnderway} title={testUnderway ? 'Finish the test to open the book' : 'Read the book while you answer'} onClick={() => onBookOpenChange(true)}>Practice</button>
            <button role="radio" aria-checked={!bookOpen} className={!bookOpen ? 'is-on is-plain' : ''} title="The book stays closed until you finish" onClick={() => { if (bookOpen) { onBookOpenChange(false); generateQuiz(isExhaustiveQuiz, customPrompt || undefined); } }}>Test</button>
          </div>
        )}
        <button onClick={() => setShowPromptInput(v => !v)} className={`qz-link ${customPrompt ? 'is-on' : ''}`} aria-expanded={showPromptInput}>
          {customPrompt ? 'Focus: on' : 'Set a focus'}
        </button>
      </div>

      {showPromptInput && (
        <form className="qz-focus" onSubmit={e => { e.preventDefault(); generateQuiz(isExhaustiveQuiz, customPrompt); }}>
          <input dir="auto" className="tk-in" value={customPrompt} onChange={e => setCustomPrompt(e.target.value)}
            placeholder={locale === 'ar' ? 'مثال: ركّز على القواعد والحالات الصعبة' : 'e.g. only chapter 3, or harder questions'} />
          <button type="submit" disabled={loading} className="vs-btn is-primary">Remake quiz</button>
        </form>
      )}

      <div className="qz-body">
        {currentQ && (
          <div key={currentQ.id} className="qz-q">
            <p className="qz-meta">{currentQ.type === 'multiple_choice' ? 'Pick one' : currentQ.type === 'true_false' ? 'True or false' : 'Write your answer'} · {currentQ.difficulty}</p>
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
            {hint && !currentAnswer && <div className="qz-hint"><Lightbulb size={14} /><p>{hint}</p></div>}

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
