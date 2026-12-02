'use client';
import React from 'react';
import {
  BookOpen, Book, BookMarked, NotebookPen, FileText, Files, PenLine, GraduationCap,
  Brain, Lightbulb, Landmark, Languages, Globe, Map, Scale, Leaf,
  FlaskConical, Microscope, Atom, Dna, Stethoscope, Calculator, Sigma, Ruler,
  Code, Laptop, Network, Shield, Lock, ChartColumn, Palette, Clock,
  Star, Bookmark, Pin, Flag, Target, CircleCheck, TriangleAlert, FolderOpen,
  type LucideIcon,
} from 'lucide-react';

/** Study icons a document can have. Keys are what gets saved in the `icon:` tag. */
export const DOC_ICONS: { key: string; label: string; Icon: LucideIcon }[] = [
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

/** A document's icon: a glyph on a soft tinted square. Renders nothing for an unknown value. */
export function DocBadge({ value, size = 28, className = '' }: { value: string; size?: number; className?: string }) {
  const p = parseDocIcon(value);
  if (!p) return null;
  const Icon = DOC_ICONS.find(i => i.key === p.key)!.Icon;
  return (
    <span className={`lb-badge ${className}`} aria-hidden style={{ ['--c' as string]: colorHex(p.color), width: size, height: size }}>
      <Icon size={Math.round(size * 0.56)} strokeWidth={1.9} />
    </span>
  );
}
