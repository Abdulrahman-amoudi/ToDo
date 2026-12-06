'use client';
// Reader comfort for the single-page PDF viewer, kept out of the 1,400-line component:
//  - reopens each document on the page and zoom you left it at
//  - keyboard: ←/→ PageUp/PageDown j/k to turn pages, Home/End, + / - / 0 to zoom, Ctrl+F to find
//  - scrolling past the bottom (or top) of a page turns to the next (or previous) page, like a book
import { useEffect, useRef } from 'react';

interface Args {
  docKey: string | undefined;
  numPages: number | undefined;
  pageNumber: number;
  setPageNumber: (fn: (p: number) => number) => void;
  zoomLevel: number;
  setZoomLevel: (fn: (z: number) => number) => void;
  scrollEl: React.RefObject<HTMLDivElement | null>;
  onFind?: () => void;
}

const clampZoom = (z: number) => Math.min(3, Math.max(0.4, Number(z.toFixed(2))));
const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

export function usePdfReaderUX({ docKey, numPages, pageNumber, setPageNumber, zoomLevel, setZoomLevel, scrollEl, onFind }: Args) {
  const restored = useRef<string | null>(null);
  const key = docKey ? `vt_pdfpos_${docKey}` : null;

  // Restore once per document, after the page count is known.
  useEffect(() => {
    if (!key || !numPages || restored.current === key) return;
    restored.current = key;
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null') as { p?: number; z?: number } | null;
      if (saved?.p && saved.p >= 1 && saved.p <= numPages) setPageNumber(() => saved.p!);
      if (saved?.z && window.innerWidth >= 640) setZoomLevel(() => clampZoom(saved.z!));
    } catch {}
  }, [key, numPages, setPageNumber, setZoomLevel]);

  // Remember where you are.
  useEffect(() => {
    if (!key || restored.current !== key) return;
    const t = setTimeout(() => { try { localStorage.setItem(key, JSON.stringify({ p: pageNumber, z: zoomLevel })); } catch {} }, 300);
    return () => clearTimeout(t);
  }, [key, pageNumber, zoomLevel]);

  // Keyboard.
  useEffect(() => {
    const last = numPages || 1;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && onFind) { e.preventDefault(); onFind(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const go = (fn: (p: number) => number) => { e.preventDefault(); setPageNumber(fn); scrollEl.current?.scrollTo({ top: 0 }); };
      switch (e.key) {
        case 'ArrowRight': case 'PageDown': case 'j': go(p => Math.min(last, p + 1)); break;
        case 'ArrowLeft': case 'PageUp': case 'k': go(p => Math.max(1, p - 1)); break;
        case 'Home': go(() => 1); break;
        case 'End': go(() => last); break;
        case '+': case '=': e.preventDefault(); setZoomLevel(z => clampZoom(z + 0.1)); break;
        case '-': case '_': e.preventDefault(); setZoomLevel(z => clampZoom(z - 0.1)); break;
        case '0': e.preventDefault(); setZoomLevel(() => 1); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [numPages, setPageNumber, setZoomLevel, scrollEl, onFind]);

  // Scroll past the edge of a page to turn it (needs a deliberate push, not a single tick).
  useEffect(() => {
    const el = scrollEl.current;
    if (!el || !numPages) return;
    let push = 0;
    let cooldown = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const now = performance.now();
      if (now < cooldown) return;
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      const atTop = el.scrollTop <= 1;
      if ((e.deltaY > 0 && atBottom) || (e.deltaY < 0 && atTop)) push += e.deltaY;
      else push = 0;
      if (push > 220) {
        push = 0; cooldown = now + 450;
        setPageNumber(p => { if (p >= numPages) return p; requestAnimationFrame(() => el.scrollTo({ top: 0 })); return p + 1; });
      } else if (push < -220) {
        push = 0; cooldown = now + 450;
        setPageNumber(p => { if (p <= 1) return p; requestAnimationFrame(() => el.scrollTo({ top: el.scrollHeight })); return p - 1; });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: true });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scrollEl, numPages, setPageNumber]);
}

/** Two-finger pinch on phones: the page scales live with CSS, then re-renders at the new zoom on release. */
export function usePinchZoom(scrollEl: React.RefObject<HTMLDivElement | null>, zoomLevel: number, setZoomLevel: (fn: (z: number) => number) => void) {
  const zoomRef = useRef(zoomLevel);
  zoomRef.current = zoomLevel;
  useEffect(() => {
    const el = scrollEl.current;
    if (!el) return;
    let d0 = 0, ratio = 1, target: HTMLElement | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      d0 = dist(e.touches); ratio = 1;
      target = el.querySelector('.react-pdf__Page, .rd-page') as HTMLElement | null || (el.firstElementChild as HTMLElement | null);
      if (target) target.style.transformOrigin = 'top center';
    };
    const move = (e: TouchEvent) => {
      if (!d0 || e.touches.length !== 2) return;
      e.preventDefault();
      ratio = Math.min(3 / zoomRef.current, Math.max(0.4 / zoomRef.current, dist(e.touches) / d0));
      if (target) target.style.transform = `scale(${ratio})`;
    };
    const end = (e: TouchEvent) => {
      if (!d0 || e.touches.length >= 2) return;
      if (target) target.style.transform = '';
      const r = ratio; d0 = 0; target = null;
      if (Math.abs(r - 1) > 0.03) setZoomLevel(z => clampZoom(z * r));
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, [scrollEl, setZoomLevel]);
}

/** Pages whose text contains every word of the query (case- and diacritic-insensitive), with a short snippet. */
export function findInPages(pages: Record<number, string>, query: string) {
  const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[ً-ْٰ̀-ͯ]/g, '');
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return Object.entries(pages)
    .map(([p, text]) => ({ page: Number(p), text, folded: fold(text) }))
    .filter(x => words.every(w => x.folded.includes(w)))
    .sort((a, b) => a.page - b.page)
    .map(x => {
      const i = x.folded.indexOf(words[0]);
      const start = Math.max(0, i - 40);
      return { page: x.page, snippet: (start ? '…' : '') + x.text.slice(start, i + 80).trim() + '…' };
    });
}
