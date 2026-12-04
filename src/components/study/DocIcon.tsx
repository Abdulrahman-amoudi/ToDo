'use client';
import React from 'react';
import {
  BookOpen, Book, BookMarked, NotebookPen, FileText, Files, PenLine, GraduationCap,
  Brain, Lightbulb, Landmark, Languages, Globe, Map, Scale, Leaf,
  FlaskConical, Microscope, Atom, Dna, Stethoscope, Calculator, Sigma, Ruler,
  Code, Laptop, Network, Shield, Lock, ChartColumn, Palette, Clock,
  Star, Bookmark, Pin, Flag, Target, CircleCheck, TriangleAlert, FolderOpen,
} from 'lucide-react';

type Glyph = React.ComponentType<{ size?: number; strokeWidth?: number }>;

/** Hand-drawn line faces in the same stroke style as the other icons. */
const face = (body: React.ReactNode): Glyph => function Face({ size = 24, strokeWidth = 2 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">{body}</svg>;
};
const eyes = (y: number, l = 9.8, r = 14.2) => <><circle cx={l} cy={y} r=".45" /><circle cx={r} cy={y} r=".45" /></>;

const Scientist = face(<>
  <path d="M6.6 12.5v1.3a5.4 5.4 0 0 0 10.8 0v-1.3" />
  <path d="M6.6 12.8C4.4 12 4 9.6 5.4 8.2c.3 1 1 1.5 1.7 1.6-.6-2 .5-4.1 2.6-4.6-.1 1 .5 1.8 1.4 2C11.4 5.4 13.3 4.6 15 5.4c-.5.7-.6 1.5-.3 2.2 1.3-.9 3-.6 4 .5-1 .2-1.5 1-1.5 1.8 1.3 0 2.2 1 2 2.3-.6-.3-1.2-.3-1.8 0" />
  <path d="M8.6 11.2l2.2-.4M13.2 10.8l2.2.4" />{eyes(13)}
  <path d="M9.4 16.6c.9-.8 1.8-.8 2.6 0 .8-.8 1.7-.8 2.6 0" />
</>);
const Scholar = face(<>
  <path d="M5.6 10.4c-.1-.3-.1-.6-.1-.9 0-3.5 2.9-6 6.5-6s6.5 2.5 6.5 6c0 .3 0 .6-.1.9Z" /><path d="M7.2 7.4c2.6 1.3 7 1.3 9.6 0" />
  <path d="M6.6 10.5v2.3c0 1 .2 1.9.5 2.7M17.4 10.5v2.3c0 1-.2 1.9-.5 2.7" />
  <path d="M7.1 15.5c.6 3 2.6 5 4.9 5s4.3-2 4.9-5" />{eyes(12.6)}<path d="M10.8 16.2h2.4" />
</>);
const Student = face(<>
  <circle cx="12" cy="12.5" r="7.5" /><path d="M4.8 10.6c1.6-.3 3.1-1.6 3.9-3.4 1.9 1.7 5.8 2.5 10 2.2" />
  <circle cx="9.3" cy="13" r="1.8" /><circle cx="14.7" cy="13" r="1.8" /><path d="M11.1 13h1.8" />
  <path d="M10.3 16.6c1 .7 2.4.7 3.4 0" />
</>);
const Professor = face(<>
  <path d="M6 12a6 6 0 0 1 12 0v1.3a6 6 0 0 1-12 0Z" /><path d="M6 11.4c-1-.2-1.5.8-1.2 1.8M18 11.4c1-.2 1.5.8 1.2 1.8" />
  <circle cx="9.6" cy="12.4" r="1.6" /><circle cx="14.4" cy="12.4" r="1.6" /><path d="M11.2 12.4h1.6" />
  <path d="M10.5 16.2h3" /><path d="M9.6 21.6l2.4-1.1 2.4 1.1v-2.2l-2.4 1.1-2.4-1.1Z" />
</>);
const Hijabi = face(<>
  <path d="M12 3a8 8 0 0 0-8 8v4c0 3.4 2 6 4.5 7h7c2.5-1 4.5-3.6 4.5-7v-4a8 8 0 0 0-8-8Z" />
  <ellipse cx="12" cy="12.6" rx="4.6" ry="5.4" />{eyes(12.2, 10.3, 13.7)}<path d="M10.8 15c.7.5 1.7.5 2.4 0" />
</>);
const Grad = face(<>
  <path d="M12 2.5 3 6.5l9 4 9-4Z" /><path d="M20 6.9v3.6" />
  <path d="M7 9.2v3a5 5 0 0 0 10 0v-3" />{eyes(12.6, 10, 14)}<path d="M10.4 15.4c1 .7 2.2.7 3.2 0" />
</>);
const Tired = face(<>
  <circle cx="12" cy="13" r="8.5" /><path d="M7.8 11.5c.7.6 1.7.6 2.4 0M13.8 11.5c.7.6 1.7.6 2.4 0" />
  <path d="M10 16.8h4" /><path d="M18.5 1.5h3l-3 3h3" />
</>);
const Robot = face(<>
  <rect x="5" y="8" width="14" height="11" rx="2.5" /><path d="M12 8V5.5" /><circle cx="12" cy="4.3" r="1.2" />
  <circle cx="9" cy="12.5" r="1.3" /><circle cx="15" cy="12.5" r="1.3" /><path d="M9.5 16h5M3 12v3M21 12v3" />
</>);

/** Study icons a document can have. Keys are what gets saved in the `icon:` tag. */
export const DOC_ICONS: { key: string; label: string; Icon: Glyph }[] = [
  { key: 'book-open', label: 'Book', Icon: BookOpen },
  { key: 'book', label: 'Textbook', Icon: Book },
  { key: 'book-marked', label: 'Reading', Icon: BookMarked },
  { key: 'notebook', label: 'Notes', Icon: NotebookPen },
  { key: 'file-text', label: 'Document', Icon: FileText },
  { key: 'files', label: 'Handouts', Icon: Files },
  { key: 'pen', label: 'Writing', Icon: PenLine },
  { key: 'graduation', label: 'Course', Icon: GraduationCap },
  { key: 'brain', label: 'Psychology', Icon: Brain },
  { key: 'lightbulb', label: 'Ideas', Icon: Lightbulb },
  { key: 'landmark', label: 'History', Icon: Landmark },
  { key: 'languages', label: 'Languages', Icon: Languages },
  { key: 'globe', label: 'Geography', Icon: Globe },
  { key: 'map', label: 'Maps', Icon: Map },
  { key: 'scale', label: 'Law', Icon: Scale },
  { key: 'leaf', label: 'Biology', Icon: Leaf },
  { key: 'flask', label: 'Chemistry', Icon: FlaskConical },
  { key: 'microscope', label: 'Science', Icon: Microscope },
  { key: 'atom', label: 'Physics', Icon: Atom },
  { key: 'dna', label: 'Genetics', Icon: Dna },
  { key: 'stethoscope', label: 'Medicine', Icon: Stethoscope },
  { key: 'calculator', label: 'Maths', Icon: Calculator },
  { key: 'sigma', label: 'Formulas', Icon: Sigma },
  { key: 'ruler', label: 'Geometry', Icon: Ruler },
  { key: 'code', label: 'Programming', Icon: Code },
  { key: 'laptop', label: 'IT', Icon: Laptop },
  { key: 'network', label: 'Networking', Icon: Network },
  { key: 'shield', label: 'Security', Icon: Shield },
  { key: 'lock', label: 'Private', Icon: Lock },
  { key: 'chart', label: 'Statistics', Icon: ChartColumn },
  { key: 'palette', label: 'Art & design', Icon: Palette },
  { key: 'clock', label: 'Revision', Icon: Clock },
  { key: 'star', label: 'Important', Icon: Star },
  { key: 'bookmark', label: 'Saved', Icon: Bookmark },
  { key: 'pin', label: 'Pinned', Icon: Pin },
  { key: 'flag', label: 'Flagged', Icon: Flag },
  { key: 'target', label: 'Exam', Icon: Target },
  { key: 'check', label: 'Done', Icon: CircleCheck },
  { key: 'alert', label: 'Hard', Icon: TriangleAlert },
  { key: 'folder', label: 'Collection', Icon: FolderOpen },
  { key: 'face-scientist', label: 'Scientist', Icon: Scientist },
  { key: 'face-scholar', label: 'Scholar', Icon: Scholar },
  { key: 'face-student', label: 'Student', Icon: Student },
  { key: 'face-professor', label: 'Professor', Icon: Professor },
  { key: 'face-hijabi', label: 'Student (hijab)', Icon: Hijabi },
  { key: 'face-grad', label: 'Graduate', Icon: Grad },
  { key: 'face-tired', label: 'Tired', Icon: Tired },
  { key: 'face-robot', label: 'Robot', Icon: Robot },
];

/** Muted colours that sit well on both the light and dark themes. */
export const DOC_COLORS: { key: string; label: string; hex: string }[] = [
  { key: 'slate', label: 'Grey', hex: '#64748b' },
  { key: 'blue', label: 'Blue', hex: '#3b6fd4' },
  { key: 'teal', label: 'Teal', hex: '#0f8b8d' },
  { key: 'green', label: 'Green', hex: '#3d8b4f' },
  { key: 'amber', label: 'Amber', hex: '#c58a10' },
  { key: 'orange', label: 'Orange', hex: '#d0652b' },
  { key: 'red', label: 'Red', hex: '#c8463d' },
  { key: 'purple', label: 'Purple', hex: '#7c5ac9' },
];

/** Emoji icons saved before this picker existed, mapped to the closest icon and colour. */
const FROM_EMOJI: Record<string, string> = {
  '📘': 'book:blue', '📗': 'book:green', '📕': 'book:red', '📙': 'book:orange', '📓': 'notebook:slate',
  '📝': 'pen:slate', '📄': 'file-text:slate', '📑': 'files:slate', '🧠': 'brain:purple', '💡': 'lightbulb:amber',
  '⭐': 'star:amber', '📌': 'pin:red', '🔖': 'bookmark:red', '🧪': 'flask:green', '🧮': 'calculator:slate',
  '💻': 'laptop:blue', '🌐': 'globe:blue', '🔒': 'lock:amber', '📊': 'chart:blue', '📐': 'ruler:slate',
  '🗂️': 'folder:amber', '🎯': 'target:red', '✅': 'check:green', '⚠️': 'alert:amber',
};

export function parseDocIcon(value: string): { key: string; color: string } | null {
  if (!value) return null;
  const v = FROM_EMOJI[value] || value;
  const [key, color = 'slate'] = v.split(':');
  if (!DOC_ICONS.some(i => i.key === key)) return null;
  return { key, color: DOC_COLORS.some(c => c.key === color) ? color : 'slate' };
}

export const colorHex = (key: string) => DOC_COLORS.find(c => c.key === key)?.hex || DOC_COLORS[0].hex;

/** A document's icon: a tinted line glyph, no box. Renders nothing for an unknown value. */
export function DocBadge({ value, size = 28, className = '' }: { value: string; size?: number; className?: string }) {
  const p = parseDocIcon(value);
  if (!p) return null;
  const Icon = DOC_ICONS.find(i => i.key === p.key)!.Icon;
  return (
    <span className={`lb-badge ${className}`} aria-hidden style={{ ['--c' as string]: colorHex(p.color), width: size, height: size }}>
      <Icon size={Math.round(size * 0.82)} strokeWidth={1.7} />
    </span>
  );
}
