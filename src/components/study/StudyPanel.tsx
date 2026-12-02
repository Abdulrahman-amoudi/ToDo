'use client';
import React, { useState } from 'react';
import type { ParsedObsidianNote } from '@/types/obsidian';
import { useLanguage } from '@/lib/i18n/useLanguage';
import QuizSession from './QuizSession';
import FlashcardsSession from './FlashcardsSession';
import VideoOverview from './VideoOverview';
import { setAccountKey } from '@/lib/study/source';

type Props = React.ComponentProps<typeof QuizSession>;
type Tool = 'quiz' | 'cards' | 'video';

/** Study tools for one document: Quiz, Flashcards and a narrated Video overview. */
export default function StudyPanel(props: Props) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const [tool, setTool] = useState<Tool>('quiz');
  setAccountKey(props.apiKey);
  const tabs: [Tool, string][] = [['quiz', isAr ? 'اختبار' : 'Quiz'], ['cards', isAr ? 'بطاقات مراجعة' : 'Flashcards'], ['video', isAr ? 'فيديو شرح' : 'Video overview']];
  const pick = (t: Tool) => {
    setTool(t);
    // The video wants the whole width; flashcards and quiz keep whatever the student chose.
    if (t === 'video') props.onBookOpenChange?.(false);
  };
  return (
    <div className="sp">
      <div className="sp-tabs" role="tablist" aria-label={isAr ? 'أدوات الدراسة' : 'Study tools'}>
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tool === k} className={tool === k ? 'is-on' : ''} onClick={() => pick(k)}>{l}</button>)}
      </div>
      {/* Kept mounted so switching tabs never loses quiz progress. */}
      <div className="sp-body" hidden={tool !== 'quiz'}><QuizSession {...props} /></div>
      {tool === 'cards' && <div className="sp-body"><FlashcardsSession note={props.note} /></div>}
      {tool === 'video' && <div className="sp-body"><VideoOverview note={props.note} /></div>}
    </div>
  );
}
