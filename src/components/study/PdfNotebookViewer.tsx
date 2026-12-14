'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import ArabicTextLayer from './ArabicTextLayer';
import NotesPanel from './NotesPanel';
import { usePinchZoom, usePdfReaderUX, findInPages } from './usePdfReaderUX';
import { Search as SearchIcon, X as CloseIcon, MessageCircleQuestion, FileDown } from 'lucide-react';
import { useTr } from '@/lib/i18n/useLanguage';
import { Move, Trash2, ChevronLeft, ChevronRight, PenTool, Save, Check, Highlighter, Type, MousePointer2, ZoomIn, ZoomOut, Eraser, Undo2, Sidebar, Hand, Eye, EyeOff, Square, Baseline, Maximize2, Sparkles, BookOpen, HelpCircle, PanelLeftOpen, PanelRightOpen, Minimize2, PanelRight, MonitorSmartphone } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { updateFrontmatterField } from '@/lib/obsidian/parser';
import { recordMutation, markMutationSynced, markMutationFailed } from '@/lib/storage/offline-wal';
import { getCachedPdfBlob, cachePdfBlob } from '@/lib/pdf/pdf-cache';
import { highlightGeometry, commitTextNote, lineBands, snapToLine, type LineBox } from '@/lib/pdf/highlight-geometry';
import { saveCoverFromCanvas } from '@/lib/library/prefs';
import { indexDocument } from '@/lib/library/highlights';
import { createSaveTracker, supersededPdfSaves, type SaveTracker } from '@/lib/pdf/annotation-save-sync';
import { getPendingMutations } from '@/lib/storage/offline-wal';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs'; // copied from node_modules by scripts/copy-pdfjs.mjs

const options = {
  cMapUrl: '/pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  disableAutoFetch: false,
  disableStream: false,
};

interface PdfNotebookViewerProps {
  pdfUrl: string;
  noteId?: string;
  notePath?: string;
  noteTitle?: string;
  noteContent?: string;
  apiKey?: string;
  initialNotesStr?: string;
  isDark?: boolean;
  onUpdateNote?: ((updatedContent: string) => void) | ((noteId: string, updates: { content?: string; frontmatter?: any }) => void);
  triggerMascot?: (action: any, expression?: any, temp?: boolean) => void;
  mascotShape?: string;
  mascotColor?: string;
  /** The full note, so the study panel can run the real tutor on this file. */
  note?: any;
}

export default function PdfNotebookViewer({ 
  pdfUrl, 
  noteId = '', 
  notePath, 
  noteTitle = 'Study Document',
  noteContent = '',
  apiKey = '',
  initialNotesStr, 
  isDark = true, 
  onUpdateNote,
  triggerMascot,
  mascotShape,
  mascotColor,
  note,
}: PdfNotebookViewerProps) {
  const tr = useTr();
  const [numPages, setNumPages] = useState<number>();
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [notes, setNotes] = useState<Record<number, { text: string, lang: 'en' | 'ar' }>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pdfTool, setPdfTool] = useState('cursor');
  const [textColor, setTextColor] = useState('#9333ea'); // default purple-600
  const [highlightColor, setHighlightColor] = useState('#fef08a'); // default yellow-200
  const [zoomLevel, setZoomLevel] = useState(1.0);
  const [pageNaturalWidth, setPageNaturalWidth] = useState<number>(595);
  const [pageNaturalHeight, setPageNaturalHeight] = useState<number>(842);
  const [isMobileOrTabletVertical, setIsMobileOrTabletVertical] = useState<boolean>(false);

  const [notesWidth, setNotesWidth] = useState(450);
  const [isDragging, setIsDragging] = useState(false);
  const [showPdfUi, setShowPdfUi] = useState(true);
  // On phones and portrait tablets the study panel is a drawer, so start with the page visible
  const [showNotes, setShowNotes] = useState(() => typeof window === 'undefined' ? true : !(window.innerWidth < 1024 || (window.innerHeight >= window.innerWidth && window.innerWidth <= 1180)));
  const [activeNotesTab, setActiveNotesTab] = useState<'ai' | 'notes' | 'quiz'>('ai');
  const [isBookMinimized, setIsBookMinimized] = useState(false);
  const [chatPending, setChatPending] = useState<{ id: number; text: string } | null>(null);
  const [selAsk, setSelAsk] = useState<{ x: number; y: number; text: string } | null>(null);
  const askTutor = (text: string) => { setSelAsk(null); setActiveNotesTab('ai'); setShowNotes(true); setChatPending({ id: Date.now(), text }); };
  const [pendingText, setPendingText] = useState<{x: number, y: number, text: string, color?: string, fontSize?: number, id?: number, page?: number} | null>(null);
  const [viewerEngine, setViewerEngine] = useState<'pdfjs' | 'native'>('pdfjs');
  const [highlightMode, setHighlightMode] = useState<'box' | 'text'>('box');
  const [highlightStart, setHighlightStart] = useState<{x: number, y: number} | null>(null);
  const [highlightCurrent, setHighlightCurrent] = useState<{x: number, y: number} | null>(null);
  
  // Instant IndexedDB PDF Cache: Load in <50ms if opened before
  const [resolvedPdfSource, setResolvedPdfSource] = useState<string | Blob>(pdfUrl);

  useEffect(() => {
    let isCancelled = false;
    let createdBlobUrl: string | null = null;

    async function loadWithCache() {
      if (!pdfUrl) return;
      try {
        const cachedBlob = await getCachedPdfBlob(pdfUrl);
        if (cachedBlob && !isCancelled) {
          createdBlobUrl = URL.createObjectURL(cachedBlob);
          setResolvedPdfSource(createdBlobUrl);
          return;
        }

        // Use direct URL for immediate streaming
        setResolvedPdfSource(pdfUrl);

        // Fetch & cache in background into IndexedDB
        fetch(pdfUrl)
          .then(res => res.blob())
          .then(blob => {
            if (!isCancelled && blob && blob.size > 0) {
              cachePdfBlob(pdfUrl, blob);
            }
          })
          .catch(() => {});
      } catch {
        if (!isCancelled) {
          setResolvedPdfSource(pdfUrl);
        }
      }
    }

    loadWithCache();

    return () => {
      isCancelled = true;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [pdfUrl]);

  // High-Precision Arabic Text Layer State & Multi-Page Continuity Engine
  const [activePageProxy, setActivePageProxy] = useState<any>(null);
  const [pageTextContent, setPageTextContent] = useState<any>(null);
  const [pageViewport, setPageViewport] = useState<any>(null);

  // Multi-Page Context Cache: Stores text of active, previous, and next pages
  const pdfDocRef = useRef<any>(null);
  const pageTextsRef = useRef<Record<number, string>>({});
  const [pageTexts, setPageTexts] = useState<Record<number, string>>({});
  const [extractedDocContent, setExtractedDocContent] = useState<string>('');

  const extractPageTextAsync = useCallback(async (doc: any, pg: number): Promise<string> => {
    try {
      if (!doc || pg < 1 || (doc.numPages && pg > doc.numPages)) return '';
      if (pageTextsRef.current[pg]) return pageTextsRef.current[pg];
      const page = await doc.getPage(pg);
      const tc = await page.getTextContent();
      if (!tc || !tc.items) return '';
      const text = tc.items.map((it: any) => it.str || '').join(' ').trim();
      if (text) {
        pageTextsRef.current[pg] = text;
        setPageTexts(prev => ({ ...prev, [pg]: text }));
      }
      return text;
    } catch (err) {
      console.warn(`[PdfNotebookViewer] Could not extract text for page ${pg}:`, err);
      return '';
    }
  }, []);

  const activePageText = React.useMemo(() => {
    if (pageTextContent && pageTextContent.items) {
      const live = pageTextContent.items.map((it: any) => it.str || '').join(' ').trim();
      if (live) return live;
    }
    return pageTexts[pageNumber] || pageTextsRef.current[pageNumber] || '';
  }, [pageTextContent, pageTexts, pageNumber]);

  const handlePageLoadSuccess = (pageProxy: any) => {
    setActivePageProxy(pageProxy);
    const unscaled = pageProxy.getViewport ? pageProxy.getViewport({ scale: 1.0 }) : null;
    if (unscaled && unscaled.width) {
      setPageNaturalWidth(unscaled.width);
      if (unscaled.height) setPageNaturalHeight(unscaled.height);
    }
    const vp = pageProxy.getViewport ? pageProxy.getViewport({ scale: zoomLevel }) : null;
    setPageViewport(vp);
    if (pageProxy && typeof pageProxy.getTextContent === 'function') {
      pageProxy.getTextContent().then((tc: any) => {
        setPageTextContent(tc);
        const liveText = (tc?.items || []).map((it: any) => it.str || '').join(' ').trim();
        if (liveText) {
          pageTextsRef.current[pageNumber] = liveText;
          setPageTexts(prev => ({ ...prev, [pageNumber]: liveText }));
        }
      }).catch((err: any) => {
        console.error('Failed to extract text content in PdfNotebookViewer:', err);
      });
    }
  };

  const checkResponsive = useCallback(() => {
    if (typeof window === 'undefined') return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isNarrow = w < 1024;
    const isVertical = h >= w;
    const isMobile = w < 640;
    const isVerticalLayout = isNarrow || (isVertical && w <= 1180);
    setIsMobileOrTabletVertical(isVerticalLayout);

    if (containerRef.current) {
      const availWidth = containerRef.current.clientWidth;
      if (availWidth > 0 && (isMobile || (isNarrow && isVertical))) {
        const targetZoom = Math.min(2.0, Math.max(0.4, (availWidth - 24) / (pageNaturalWidth || 595)));
        setZoomLevel(prev => {
          if (prev === 1.0 || prev * (pageNaturalWidth || 595) > availWidth) {
            return Number(targetZoom.toFixed(2));
          }
          return prev;
        });
      }
    }
  }, [pageNaturalWidth]);

  useEffect(() => {
    checkResponsive();
    window.addEventListener('resize', checkResponsive);
    window.addEventListener('orientationchange', checkResponsive);
    return () => {
      window.removeEventListener('resize', checkResponsive);
      window.removeEventListener('orientationchange', checkResponsive);
    };
  }, [checkResponsive]);

  const fitToWidth = useCallback(() => {
    if (!containerRef.current) return;
    const availWidth = containerRef.current.clientWidth;
    const target = (availWidth - (isMobileOrTabletVertical ? 16 : 32)) / (pageNaturalWidth || 595);
    setZoomLevel(Number(Math.min(2.5, Math.max(0.35, target)).toFixed(2)));
  }, [isMobileOrTabletVertical, pageNaturalWidth]);

  useEffect(() => {
    if (activePageProxy && typeof activePageProxy.getViewport === 'function') {
      const vp = activePageProxy.getViewport({ scale: zoomLevel });
      setPageViewport(vp);
    }
  }, [zoomLevel, activePageProxy]);

  // When another page becomes the active one, load its text and size. Pages stay drawn while
  // you scroll past them, so their canvases are not wiped here.
  useEffect(() => {
    setPageTextContent(null);
    setPageViewport(null);
    setActivePageProxy(null);
    const doc = pdfDocRef.current;
    if (!doc) return;
    let cancelled = false;
    doc.getPage(pageNumber).then((p: any) => { if (!cancelled) handlePageLoadSuccess(p); }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber]);

  // Cleanup on complete component unmount
  useEffect(() => {
    return () => {
      if (activePageProxy && typeof activePageProxy.cleanup === 'function') {
        try {
          activePageProxy.cleanup();
        } catch {}
      }
    };
  }, [activePageProxy]);
  
  // Annotation State
  const [annotations, setAnnotations] = useState<Record<number, any[]>>({});
  // Printed lines of the current page (zoom 1), so text highlights sit exactly on their line.
  const [pageLines, setPageLines] = useState<{ page: number; lines: LineBox[] } | null>(null);
  const zoomForLinesRef = useRef(1);
  zoomForLinesRef.current = zoomLevel;
  const bands = React.useMemo(() => (pageLines && pageLines.page === pageNumber ? lineBands(pageLines.lines) : []), [pageLines, pageNumber]);
  // Keep the library's Highlights page up to date as highlights and notes change.
  useEffect(() => {
    const path = notePath || noteId || '';
    if (!path) return;
    // Before saved annotations load the state is {}: don't let that wipe the index. An empty set only counts once the user edited.
    if (Object.keys(annotations).length === 0 && !isDirtyRef.current) return;
    const t = setTimeout(() => indexDocument(path, noteTitle || path, path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : 'Root', annotations), 600);
    return () => clearTimeout(t);
  }, [annotations, notePath, noteId, noteTitle]);
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const notesRef = useRef(notes);
  const annotationsRef = useRef(annotations);
  const pendingTextRef = useRef(pendingText);
  // Counts edits so a save that finishes late never marks newer highlights as saved,
  // and remembers what this viewer wrote so its own echo is not loaded back over new work.
  const saveTrackerRef = useRef<SaveTracker | null>(null);
  if (!saveTrackerRef.current) saveTrackerRef.current = createSaveTracker();
  const tracker = saveTrackerRef.current;
  const isDirtyRef = { get current() { return tracker.isDirty(); } };
  const markDirty = () => tracker.markEdit();
  const saveRunningRef = useRef(0);
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    notesRef.current = notes;
    annotationsRef.current = annotations;
    pendingTextRef.current = pendingText;
  }, [notes, annotations, pendingText]);

  const getEventClientCoords = (e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
    if ('touches' in e && e.touches.length > 0) {
      return { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
    }
    if ('changedTouches' in e && e.changedTouches.length > 0) {
      return { clientX: e.changedTouches[0].clientX, clientY: e.changedTouches[0].clientY };
    }
    if ('clientX' in e) {
      return { clientX: (e as React.MouseEvent).clientX, clientY: (e as React.MouseEvent).clientY };
    }
    return null;
  };
  
  const handleUndo = () => {
    setAnnotations(prev => {
      const pageAnns = prev[pageNumber] || [];
      if (pageAnns.length === 0) return prev;
      markDirty();
      return {
        ...prev,
        [pageNumber]: pageAnns.slice(0, -1)
      };
    });
  };

  const noteInputRef = useRef<HTMLTextAreaElement>(null);
  const editingNoteKey = pendingText ? `${pendingText.page}-${pendingText.id ?? 'new'}` : '';
  useEffect(() => {
    const el = noteInputRef.current;
    if (!el || !editingNoteKey) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editingNoteKey]);
  // Moving a text note: the drag lives on the move button, which holds the pointer until release.
  const noteDragRef = useRef<{ pointerId: number; sx: number; sy: number; px: number; py: number } | null>(null);
  const endNoteDrag = () => {
    if (!noteDragRef.current) return;
    noteDragRef.current = null;
    noteInputRef.current?.focus();
  };
  // A click on the page that only closes an open note must not open a new one where the mouse is.
  const downClosedNoteRef = useRef(false);
  const commitPendingText = () => {
    const d = pendingTextRef.current;
    if (!d) return;
    const pg = d.page ?? pageNumber;
    setAnnotations(prev => {
      const next = commitTextNote(prev[pg] || [], d);
      if (next !== (prev[pg] || [])) markDirty();
      return { ...prev, [pg]: next };
    });
    setPendingText(null);
  };

  const handleContainerMouseUp = (e: React.MouseEvent | React.TouchEvent) => {
    if (!overlayRef.current) return;
    const containerRect = overlayRef.current.getBoundingClientRect();
    const coords = getEventClientCoords(e);
    if (!coords) return;
    
    if (pdfTool === 'text') {
      // Don't create a new box when the click just closed the open one
      if (pendingText || downClosedNoteRef.current) { downClosedNoteRef.current = false; return; }

      const x = (coords.clientX - containerRect.left) / zoomLevel;
      const y = (coords.clientY - containerRect.top) / zoomLevel;
      setPendingText({ x, y, text: '', color: textColor, fontSize: 24, page: pageNumber });
      return;
    }

    if (pdfTool === 'highlight') {
        // Now handled by pointer events
      }
  };
  
  const containerRef = React.useRef<HTMLDivElement>(null);
  
  useEffect(() => {
    let rafId: number | null = null;
    let latestWidth: number | null = null;

    const handleGlobalMouseMove = (e: MouseEvent | TouchEvent) => {
      if (!isDragging || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const rightEdge = rect.right;
      let clientX = 0;
      if ('touches' in e && e.touches.length > 0) {
        clientX = e.touches[0].clientX;
      } else if ('clientX' in e) {
        clientX = (e as MouseEvent).clientX;
      }
      const newWidth = Math.max(200, Math.min(rightEdge - clientX, Math.max(200, rect.width - 300)));
      latestWidth = newWidth;

      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          if (latestWidth !== null) {
            setNotesWidth(latestWidth);
          }
          rafId = null;
        });
      }
    };

    const handleGlobalMouseUp = () => {
      setIsDragging(false);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (latestWidth !== null) {
        setNotesWidth(latestWidth);
      }
    };
    
    if (isDragging) {
      window.addEventListener('mousemove', handleGlobalMouseMove);
      window.addEventListener('mouseup', handleGlobalMouseUp);
      window.addEventListener('touchmove', handleGlobalMouseMove, { passive: false });
      window.addEventListener('touchend', handleGlobalMouseUp);
    }
    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
      window.removeEventListener('touchmove', handleGlobalMouseMove);
      window.removeEventListener('touchend', handleGlobalMouseUp);
    };
  }, [isDragging]);

  const supabase = createClient();
  const prevNoteIdRef = useRef<string>(noteId);
  const prevNotePathRef = useRef<string | undefined>(notePath);

  // Reset or load annotations whenever noteId or initialNotesStr changes
  useEffect(() => {
    // If switching notes and previous note had dirty changes, flush save for previous note
    if (prevNoteIdRef.current && prevNoteIdRef.current !== noteId) {
      if (isDirtyRef.current) {
        flushPendingState(notesRef.current, annotationsRef.current, prevNoteIdRef.current, prevNotePathRef.current);
      }
      prevNoteIdRef.current = noteId;
      prevNotePathRef.current = notePath;

      if (initialNotesStr) {
        try {
          let parsed = typeof initialNotesStr === 'string' ? JSON.parse(initialNotesStr) : initialNotesStr;
          if (typeof parsed === 'string') {
            try {
              parsed = JSON.parse(parsed);
            } catch {}
          }
          if (parsed && typeof parsed === 'object') {
            setNotes(parsed.notes || (!parsed.annotations ? parsed : {}));
            setAnnotations(parsed.annotations || {});
          } else {
            setNotes({});
            setAnnotations({});
          }
        } catch (e) {
          console.error("Failed to parse initial pdf notes", e);
          setNotes({});
          setAnnotations({});
        }
      } else {
        setNotes({});
        setAnnotations({});
      }
      tracker.reset();
    } else {
      // Same note: only take outside content when nothing is unsaved, no save is running,
      // and it isn't the echo of one of this viewer's own saves (which may be older than what's shown).
      prevNotePathRef.current = notePath;
      if (initialNotesStr && tracker.shouldApplyIncoming(initialNotesStr, saveRunningRef.current > 0)) {
        try {
          let parsed = typeof initialNotesStr === 'string' ? JSON.parse(initialNotesStr) : initialNotesStr;
          if (typeof parsed === 'string') {
            try {
              parsed = JSON.parse(parsed);
            } catch {}
          }
          if (parsed && typeof parsed === 'object') {
            const newNotes = parsed.notes || (!parsed.annotations ? parsed : {});
            const newAnnotations = parsed.annotations || {};
            if (JSON.stringify(newNotes) !== JSON.stringify(notesRef.current)) {
              setNotes(newNotes);
            }
            if (JSON.stringify(newAnnotations) !== JSON.stringify(annotationsRef.current)) {
              setAnnotations(newAnnotations);
            }
          }
        } catch {}
      }
    }
  }, [noteId, initialNotesStr, notePath]);

  function onDocumentLoadSuccess(pdfDoc: any): void {
    pdfDocRef.current = pdfDoc;
    const total = pdfDoc?.numPages || 1;
    setNumPages(total);
    setPageNumber(1);

    // Pre-extract page 1 and page 2 immediately
    extractPageTextAsync(pdfDoc, 1);
    if (total > 1) {
      extractPageTextAsync(pdfDoc, 2);
    }

    // Progressively extract all pages in the background for complete document understanding
    (async () => {
      try {
        for (let p = 1; p <= total; p++) {
          if (!pageTextsRef.current[p]) {
            await extractPageTextAsync(pdfDoc, p);
          }
        }
        const fullDoc = Object.entries(pageTextsRef.current)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([pg, txt]) => `[Page ${pg}]:\n${txt}`)
          .join('\n\n');
        setExtractedDocContent(fullDoc);
      } catch (err) {
        console.warn('[PdfNotebookViewer] Background page extraction error:', err);
      }
    })();
  }

  // Pre-extract surrounding pages (previous, current, and next) on page flip
  useEffect(() => {
    const doc = pdfDocRef.current;
    if (!doc) return;
    extractPageTextAsync(doc, pageNumber);
    if (pageNumber > 1) {
      extractPageTextAsync(doc, pageNumber - 1);
    }
    if (numPages && pageNumber < numPages) {
      extractPageTextAsync(doc, pageNumber + 1);
    }
  }, [pageNumber, numPages, extractPageTextAsync]);

  // A text note still being typed goes into what is saved, without closing the box.
  const withDraft = (base: Record<number, any[]>) => {
    const d = pendingTextRef.current;
    if (!d || !d.text.trim()) return base;
    const pg = d.page ?? pageNumber;
    return { ...base, [pg]: commitTextNote(base[pg] || [], d) };
  };

  // Older queued copies of this note's highlights would overwrite newer ones if replayed later.
  const dropOlderQueuedSaves = async (target: { noteId?: string; notePath?: string; timestamp: number }) => {
    try {
      const pending = await getPendingMutations();
      for (const m of supersededPdfSaves(pending, target)) await markMutationSynced(m.id);
    } catch {}
  };

  const doSave = async (forceNotes?: any, forceAnnotations?: any, targetNoteId?: string, targetNotePath?: string) => {
    const forced = forceNotes !== undefined || forceAnnotations !== undefined;
    const hasDraft = !!pendingTextRef.current?.text.trim();
    if (!forced && !tracker.isDirty() && !hasDraft) return;

    const snapRev = tracker.snapshot();
    const saveAnnotations = forceAnnotations !== undefined ? forceAnnotations : withDraft(annotationsRef.current);
    const saveNotes = forceNotes !== undefined ? forceNotes : notesRef.current;
    const effNoteId = targetNoteId || noteId;
    const effNotePath = targetNotePath || notePath || effNoteId;
    const startedAt = Date.now();
    saveRunningRef.current += 1;
    setIsSaving(true);

    // Durable Offline WAL logging before network operations
    const walPayload = {
      noteId: effNoteId,
      notePath: effNotePath,
      pdfNotes: {
        notes: saveNotes,
        annotations: saveAnnotations
      }
    };

    let walId: string | null = null;
    try {
      walId = await recordMutation({
        type: 'SAVE_PDF_ANNOTATIONS',
        payload: walPayload,
        timestamp: startedAt
      });
    } catch (walErr) {
      console.warn('[OfflineWAL] Failed to record PDF annotations mutation:', walErr);
    }

    try {
      let currentNote: { id: string; content: string; path: string } | null = null;

      // 1. Try querying by id
      const { data: byId } = await supabase
        .from('vault_notes')
        .select('id, content, path')
        .eq('id', effNoteId)
        .maybeSingle();

      if (byId) {
        currentNote = byId;
      } else {
        // 2. Try querying by path
        const { data: byPath } = await supabase
          .from('vault_notes')
          .select('id, content, path')
          .eq('path', effNotePath)
          .maybeSingle();
        if (byPath) {
          currentNote = byPath;
        }
      }

      const notesJson = JSON.stringify({ notes: saveNotes, annotations: saveAnnotations });
      tracker.rememberOwn(notesJson);
      const baseContent = currentNote?.content || (pdfUrl ? `---\npdf_url: '${pdfUrl}'\n---\n` : '');
      const updatedContent = updateFrontmatterField(baseContent, 'pdf_notes', notesJson);

      if (currentNote) {
        const { error: updateError } = await supabase
          .from('vault_notes')
          .update({ 
            content: updatedContent, 
            updated_at: new Date().toISOString() 
          })
          .eq('id', currentNote.id);

        if (updateError) {
          throw updateError;
        }
      }

      if (walId) {
        await markMutationSynced(walId);
      }
      await dropOlderQueuedSaves({ noteId: effNoteId, notePath: effNotePath, timestamp: startedAt });

      if (onUpdateNote) {
        if (typeof onUpdateNote === 'function') {
          // Wait for the parent's copy to be written too, so the next save can't overtake it.
          const ret = (onUpdateNote.length > 1 && effNoteId)
            ? (onUpdateNote as any)(effNoteId, { content: updatedContent })
            : (onUpdateNote as any)(updatedContent);
          await Promise.resolve(ret).catch(() => {});
        }
      }
      
      // Only counts as saved up to the snapshot; edits made meanwhile stay unsaved and get their own save.
      tracker.saved(snapRev);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e: any) {
      console.error('Failed to save PDF notebook:', e);
      if (walId) {
        await markMutationFailed(walId, e?.message || 'Save failed');
      }
    } finally {
      saveRunningRef.current -= 1;
      setIsSaving(false);
    }
  };

  // Saves run one at a time, in order, so an older save can never land after a newer one.
  const handleSave = (forceNotes?: any, forceAnnotations?: any, targetNoteId?: string, targetNotePath?: string) => {
    const run = saveChainRef.current.then(() => doSave(forceNotes, forceAnnotations, targetNoteId, targetNotePath));
    saveChainRef.current = run.catch(() => {});
    return run;
  };

  const flushPendingState = useCallback((forceNotes?: any, forceAnnotations?: any, targetNoteId?: string, targetNotePath?: string) => {
    const hasDraft = !!pendingTextRef.current?.text.trim();
    if (!isDirtyRef.current && !hasDraft) return;

    const saveAnnotations = withDraft(forceAnnotations !== undefined ? forceAnnotations : annotationsRef.current);

    const saveNotes = forceNotes !== undefined ? forceNotes : notesRef.current;
    const effNoteId = targetNoteId || prevNoteIdRef.current || noteId;
    const effNotePath = targetNotePath || prevNotePathRef.current || notePath || effNoteId;

    if (!effNoteId && !effNotePath) return;

    const payload = {
      noteId: effNoteId,
      notePath: effNotePath,
      pdfNotes: {
        notes: saveNotes,
        annotations: saveAnnotations
      }
    };

    recordMutation({
      type: 'SAVE_PDF_ANNOTATIONS',
      payload
    }).catch(err => {
      console.warn('[OfflineWAL] flushPendingState recordMutation warning:', err);
    });

    const payloadStr = JSON.stringify(payload);
    let beaconSent = false;
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([payloadStr], { type: 'application/json' });
        beaconSent = navigator.sendBeacon('/api/obsidian/flush', blob);
      } catch (err) {
        beaconSent = false;
      }
    }

    if (!beaconSent && typeof fetch !== 'undefined') {
      try {
        fetch('/api/obsidian/flush', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payloadStr,
          keepalive: true
        }).catch(() => {});
      } catch (err) {}
    }

    handleSave(saveNotes, saveAnnotations, effNoteId, effNotePath);
  }, [noteId, notePath, pageNumber]);

  useEffect(() => {
    if (!isDirtyRef.current) return;
    
    // Auto-save debounce (runs on any user mutation, including deletions)
    const timer = setTimeout(() => {
      handleSave();
    }, 1500);
    return () => clearTimeout(timer);
  }, [notes, annotations]);

  useEffect(() => {
    // Unmount & visibility change save using beacon flush
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushPendingState();
    };
    const handleBeforeUnload = () => flushPendingState();

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushPendingState(); // does nothing when everything is saved
    };
  }, [flushPendingState]);

  // Keyboard shortcut Ctrl+S / Cmd+S to immediately save
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Reader comfort: remembered position, keyboard, scroll-to-turn, find in document
  const canvasScrollRef = useRef<HTMLDivElement>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndexing, setFindIndexing] = useState(false);
  const openFind = useCallback(() => {
    setFindOpen(true);
    const doc = pdfDocRef.current;
    if (!doc || !numPages) return;
    const missing = Array.from({ length: numPages }, (_, i) => i + 1).filter(p => !pageTextsRef.current[p]);
    if (!missing.length) return;
    setFindIndexing(true);
    (async () => { for (const p of missing) await extractPageTextAsync(doc, p); setFindIndexing(false); })();
  }, [numPages, extractPageTextAsync]);
  // Select text on the page → a small "Explain this" button next to it.
  useEffect(() => {
    if (pdfTool !== 'cursor' || !note) { setSelAsk(null); return; }
    const el = canvasScrollRef.current;
    if (!el) return;
    const check = () => setTimeout(() => {
      const sel = window.getSelection();
      const text = sel && !sel.isCollapsed ? sel.toString().trim() : '';
      if (!sel || text.length < 2 || !sel.rangeCount || !el.contains(sel.anchorNode)) { setSelAsk(null); return; }
      const r = sel.getRangeAt(0).getBoundingClientRect();
      setSelAsk({ x: Math.min(window.innerWidth - 150, Math.max(8, r.left + r.width / 2 - 70)), y: Math.max(8, r.top - 44), text: text.slice(0, 1500) });
    }, 10);
    const hide = () => setSelAsk(null);
    el.addEventListener('mouseup', check);
    el.addEventListener('touchend', check);
    el.addEventListener('scroll', hide, { passive: true });
    return () => { el.removeEventListener('mouseup', check); el.removeEventListener('touchend', check); el.removeEventListener('scroll', hide); };
  }, [pdfTool, note, pageNumber]);

  usePinchZoom(canvasScrollRef, zoomLevel, setZoomLevel);
  usePdfReaderUX({ docKey: noteId || notePath, numPages, pageNumber, setPageNumber, zoomLevel, setZoomLevel, scrollEl: canvasScrollRef, onFind: openFind });

  // Continuous reading: every page sits in one scroll, the page nearest the top third of the
  // view is the active one (tools, text layer, AI context), and neighbours stay drawn so
  // scrolling flows from page to page instead of cutting.
  const pageSlots = React.useMemo(() => Array.from({ length: numPages || 1 }, (_, i) => i + 1), [numPages]);
  const slotW = pageNaturalWidth * zoomLevel;
  const slotH = pageNaturalHeight * zoomLevel;
  const pageNumberRef = useRef(pageNumber);
  pageNumberRef.current = pageNumber;
  const pageFromScrollRef = useRef(false);
  const programmaticScrollRef = useRef(false);
  const busyPointerRef = useRef(false);
  busyPointerRef.current = !!highlightStart || !!noteDragRef.current;

  useEffect(() => {
    const el = canvasScrollRef.current;
    if (!el || !numPages) return;
    let raf = 0;
    const pick = () => {
      raf = 0;
      if (programmaticScrollRef.current || busyPointerRef.current) return;
      const box = el.getBoundingClientRect();
      const line = box.top + box.height * 0.35;
      let best = pageNumberRef.current, bestD = Infinity;
      el.querySelectorAll<HTMLElement>('[data-page]').forEach(slot => {
        const r = slot.getBoundingClientRect();
        const d = line < r.top ? r.top - line : line > r.bottom ? line - r.bottom : 0;
        if (d < bestD) { bestD = d; best = Number(slot.dataset.page); }
      });
      if (best !== pageNumberRef.current) { pageFromScrollRef.current = true; setPageNumber(best); }
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(pick); };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => { el.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [numPages, viewerEngine, isBookMinimized]);

  // Page buttons, keys, find and the remembered position bring the chosen page into view.
  useEffect(() => {
    if (pageFromScrollRef.current) { pageFromScrollRef.current = false; return; }
    const el = canvasScrollRef.current;
    const slot = el?.querySelector<HTMLElement>(`[data-page="${pageNumber}"]`);
    if (!el || !slot) return;
    programmaticScrollRef.current = true;
    el.scrollTop += slot.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
    requestAnimationFrame(() => requestAnimationFrame(() => { programmaticScrollRef.current = false; }));
  }, [pageNumber, numPages, zoomLevel]);

  // A note still open on a page you scrolled away from is kept, not lost.
  useEffect(() => {
    const d = pendingTextRef.current;
    if (d && d.page !== undefined && d.page !== pageNumber) commitPendingText();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber]);

  // Highlights and notes on the pages around the active one, drawn but not editable.
  const renderStaticAnnotations = (n: number) => (annotations[n] || []).map((ann: any) => {
    if (ann.type === 'highlight') {
      const g = highlightGeometry(ann);
      return <div key={ann.id} className="absolute pointer-events-none" style={{ backgroundColor: (ann.color && ann.color.length === 7) ? ann.color + 'b3' : (ann.color || '#facc15b3'), left: g.x * zoomLevel, top: g.y * zoomLevel, width: g.w * zoomLevel, height: g.h * zoomLevel, borderRadius: g.kind === 'box' ? '4px' : '2px', mixBlendMode: 'multiply' }} />;
    }
    if (ann.type === 'text') {
      return <div key={ann.id} className="rd-note absolute font-bold pointer-events-none" dir="auto" style={{ left: ann.x * zoomLevel, top: ann.y * zoomLevel, fontSize: `${(ann.fontSize || 24) * zoomLevel}px`, lineHeight: 1.2, fontFamily: (ann.text || '').match(/[\u0600-\u06FF]/) ? 'var(--font-lemonada)' : 'var(--font-caveat)', color: ann.color || '#9333ea' }}>{ann.text}</div>;
    }
    return null;
  });
  const findResults = React.useMemo(() => (findOpen ? findInPages(pageTexts, findQuery) : []), [findOpen, pageTexts, findQuery]);

  const currentNote = notes[pageNumber] || { text: "", lang: "en" };

  useEffect(() => {
    const handleGlobalMouseUp = () => {
      if (pdfTool === 'highlight' && highlightMode === 'text') {
        setTimeout(() => {
          const selection = window.getSelection();
          if (selection && selection.rangeCount > 0 && selection.toString().trim().length > 0) {
            const range = selection.getRangeAt(0);
            if (!overlayRef.current) return;
            // Snap to whole words, like other readers: a drag that stops mid-word takes the whole word.
            try {
              const isWordChar = (c: string) => !!c && !/\s/.test(c);
              if (range.startContainer.nodeType === Node.TEXT_NODE) {
                const t = range.startContainer.textContent || ''; let i = range.startOffset;
                while (i > 0 && isWordChar(t[i - 1]) && isWordChar(t[i] ?? '')) i--;
                range.setStart(range.startContainer, i);
              }
              if (range.endContainer.nodeType === Node.TEXT_NODE) {
                const t = range.endContainer.textContent || ''; let i = range.endOffset;
                while (i < t.length && isWordChar(t[i]) && isWordChar(t[i - 1] ?? '')) i++;
                range.setEnd(range.endContainer, i);
              }
            } catch { /* keep the raw selection */ }
            const containerRect = overlayRef.current.getBoundingClientRect();

            // 1. Collect only valid trimmed text sub-ranges inside actual textLayer spans
            const rawRects: { left: number; top: number; width: number; height: number; right: number; bottom: number; fontPx?: number; lineTop?: number; lineH?: number }[] = [];
            const textNodes: Text[] = [];
            const root = range.commonAncestorContainer;

            if (root.nodeType === Node.TEXT_NODE) {
              if (root.textContent && root.textContent.trim()) {
                textNodes.push(root as Text);
              }
            } else {
              const walker = document.createTreeWalker(
                root,
                NodeFilter.SHOW_TEXT,
                {
                  acceptNode(node) {
                    if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
                    const parentSpan = node.parentElement?.closest('.textLayer span, .arabic-text-layer span, .react-pdf__Page__textContent span');
                    if (!parentSpan) return NodeFilter.FILTER_REJECT;
                    if (!node.textContent || !node.textContent.trim()) return NodeFilter.FILTER_REJECT;
                    return NodeFilter.FILTER_ACCEPT;
                  }
                }
              );
              let curr = walker.nextNode();
              while (curr) {
                textNodes.push(curr as Text);
                curr = walker.nextNode();
              }
            }

            // Fallback: If no text nodes caught via walker, find intersecting text spans directly
            if (textNodes.length === 0) {
              const candidateSpans = overlayRef.current.parentElement?.querySelectorAll('.textLayer span, .arabic-text-layer span, .react-pdf__Page__textContent span') || [];
              candidateSpans.forEach(span => {
                if (range.intersectsNode(span)) {
                  span.childNodes.forEach(child => {
                    if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim() && range.intersectsNode(child)) {
                      textNodes.push(child as Text);
                    }
                  });
                }
              });
            }

            // Extract exact word-level sub-ranges (strictly non-whitespace)
            for (const textNode of textNodes) {
              const parentSpan = textNode.parentElement?.closest('span');
              const spanBounding = parentSpan ? parentSpan.getBoundingClientRect() : null;
              const spanFontPx = parentSpan ? parseFloat(getComputedStyle(parentSpan).fontSize) || 0 : 0;
              // Our own text layer puts each span exactly on the printed line (top = line top, height = glyph box).
              const lineBox = parentSpan && parentSpan.classList.contains('arabic-text-line') && spanBounding ? { top: spanBounding.top, h: spanBounding.height } : null;

              const fullContent = textNode.textContent || '';
              const nodeLength = fullContent.length;
              let startOffset = 0;
              let endOffset = nodeLength;

              if (textNode === range.startContainer) {
                startOffset = Math.max(0, range.startOffset);
              }
              if (textNode === range.endContainer) {
                endOffset = Math.min(nodeLength, range.endOffset);
              }

              if (startOffset >= endOffset) continue;

              const slice = fullContent.substring(startOffset, endOffset);
              const wordRegex = /\S+/g;
              let match: RegExpExecArray | null;

              while ((match = wordRegex.exec(slice)) !== null) {
                const wStart = startOffset + match.index;
                const wEnd = wStart + match[0].length;

                try {
                  const wordRange = document.createRange();
                  wordRange.setStart(textNode, wStart);
                  wordRange.setEnd(textNode, wEnd);

                  const wordRects = Array.from(wordRange.getClientRects());
                  for (const r of wordRects) {
                    if (r.width < 1.5 || r.height < 1.5) continue;

                    let clampedLeft = r.left;
                    let clampedRight = r.right;
                    if (spanBounding) {
                      clampedLeft = Math.max(spanBounding.left, clampedLeft);
                      clampedRight = Math.min(spanBounding.right, clampedRight);
                    }
                    const clampedWidth = clampedRight - clampedLeft;
                    if (clampedWidth < 1.5) continue;

                    rawRects.push({
                      left: clampedLeft,
                      top: r.top,
                      width: clampedWidth,
                      height: r.height,
                      right: clampedRight,
                      bottom: r.bottom,
                      fontPx: spanFontPx,
                      lineTop: lineBox?.top,
                      lineH: lineBox?.h
                    });
                  }
                } catch (e) {
                  // Ignore DOM range boundary exceptions
                }
              }
            }

            // Fallback to direct client rects if no word sub-ranges found
            if (rawRects.length === 0) {
              const fallbackRects = Array.from(range.getClientRects()).filter(r => r.width >= 2 && r.height >= 2);
              for (const r of fallbackRects) {
                rawRects.push({
                  left: r.left,
                  top: r.top,
                  width: r.width,
                  height: r.height,
                  right: r.right,
                  bottom: r.bottom
                });
              }
            }

            if (rawRects.length === 0) return;

            // 2. Fit the band to the glyphs: about 1.2x the font size, centred on the line box.
            //    pdf.js line boxes are often taller than the letters (Arabic especially), so cap
            //    by font size, but never make the band taller than the line itself.
            const processedRects = rawRects.map(rect => {
              let bandH: number, bandTop: number;
              if (rect.lineTop !== undefined && rect.lineH) {
                // Printed line box runs from the top of the letters to the baseline; reach a little
                // below for Arabic descenders (ي، ر، و) and a hair above for hamza and harakat.
                bandH = rect.lineH * 1.22;
                bandTop = rect.lineTop - rect.lineH * 0.04;
              } else {
                const target = rect.fontPx ? rect.fontPx * 1.2 : rect.height * 0.92;
                bandH = Math.min(rect.height, Math.max(target, 4));
                bandTop = rect.top + (rect.height - bandH) / 2;
              }
              return {
                left: (rect.left - containerRect.left) / zoomLevel,
                top: (bandTop - containerRect.top) / zoomLevel,
                width: rect.width / zoomLevel,
                height: bandH / zoomLevel,
                right: (rect.right - containerRect.left) / zoomLevel,
                bottom: (bandTop + bandH - containerRect.top) / zoomLevel,
              };
            });

            // 3. Sort by line (top), then horizontal (left)
            processedRects.sort((a, b) => {
              if (Math.abs(a.top - b.top) < (a.height * 0.6)) {
                return a.left - b.left;
              }
              return a.top - b.top;
            });

            // 4. Merge adjacent word fragments on the same line if gap is small
            const mergedRects: typeof processedRects = [];
            for (const r of processedRects) {
              const prev = mergedRects[mergedRects.length - 1];
              if (prev && Math.abs(prev.top - r.top) < (prev.height * 0.6)) {
                const gap = Math.max(0, r.left - prev.right);
                const maxAllowedGap = Math.max(prev.height, r.height) * 1.5;

                if (gap <= maxAllowedGap) {
                  const newLeft = Math.min(prev.left, r.left);
                  const newRight = Math.max(prev.right, r.right);
                  const newTop = Math.min(prev.top, r.top);
                  const newBottom = Math.max(prev.bottom, r.bottom);
                  prev.left = newLeft;
                  prev.right = newRight;
                  prev.top = newTop;
                  prev.bottom = newBottom;
                  prev.width = newRight - newLeft;
                  prev.height = newBottom - newTop;
                  continue;
                }
              }
              mergedRects.push({ ...r });
            }

            const pg = pageNumber;
            const newAnns = mergedRects.map((r, i) => ({
              id: Date.now() + i,
              type: 'highlight',
              kind: 'text',
              v: 2,
              startX: r.left,
              startY: r.top,
              w: r.width,
              h: r.height,
              color: highlightColor,
              text: selection.toString()
            }));

            // Add to the latest state, not a copy that may be a render behind.
            markDirty();
            setAnnotations(prev => ({ ...prev, [pg]: [...(prev[pg] || []), ...newAnns] }));
            selection.removeAllRanges();
          }
        }, 50);
      }
    };
    
    document.addEventListener('pointerup', handleGlobalMouseUp);
    document.addEventListener('touchend', handleGlobalMouseUp);
    return () => {
      document.removeEventListener('pointerup', handleGlobalMouseUp);
      document.removeEventListener('touchend', handleGlobalMouseUp);
    };
  }, [pdfTool, highlightMode, pageNumber, zoomLevel, highlightColor]);

  const toolsPortal = typeof document !== 'undefined' ? document.getElementById('pdf-tools-portal') : null;

  return (
    <div ref={containerRef} className="rd-shell flex w-full flex-1 h-full min-h-[500px] overflow-hidden">
      <style>{`
        .react-pdf__Page__textContent, .textLayer {
          line-height: 1 !important;
          pointer-events: none !important;
          user-select: none !important;
          -webkit-user-select: none !important;
        }
        .react-pdf__Page__textContent > span, .textLayer span {
          line-height: 1 !important;
          vertical-align: baseline !important;
          display: inline-block !important;
          pointer-events: auto !important;
          user-select: text !important;
          -webkit-user-select: text !important;
        }
        .react-pdf__Page__textContent br, .textLayer br,
        .react-pdf__Page__textContent .endOfContent, .textLayer .endOfContent {
          user-select: none !important;
          -webkit-user-select: none !important;
          pointer-events: none !important;
          display: none !important;
        }
      `}</style>
       
       {/* PDF Viewer Side or Minimized Rail */}
       {isBookMinimized ? (
         <div className="rd-rail rd-rail-left">
           <div className="flex flex-col items-center gap-3">
             <button
               type="button"
               onClick={() => setIsBookMinimized(false)}
               className="rd-icon"
               title="Show the page"
               aria-label="Expand Book"
             >
               <BookOpen size={16} />
             </button>
             <div className="flex flex-col items-center text-[10px] font-mono font-bold tracking-tighter text-zinc-400">
               <span>P.{pageNumber}</span>
               <span className="text-[9px] text-zinc-500">/ {numPages || 1}</span>
             </div>
           </div>

           <div className="flex flex-col items-center gap-1.5">
             <button
               type="button"
               onClick={() => setPageNumber(p => Math.max(1, p - 1))}
               disabled={pageNumber <= 1}
               className="p-1.5 rounded-lg text-zinc-400 hover:text-white disabled:opacity-30 active:scale-95 transition-all"
               title="Previous Page"
             >
               <ChevronLeft size={16} />
             </button>
             <button
               type="button"
               onClick={() => setPageNumber(p => Math.min(numPages || 1, p + 1))}
               disabled={pageNumber >= (numPages || 1)}
               className="p-1.5 rounded-lg text-zinc-400 hover:text-white disabled:opacity-30 active:scale-95 transition-all"
               title="Next Page"
             >
               <ChevronRight size={16} />
             </button>
           </div>
         </div>
       ) : (
       <div 
          ref={canvasScrollRef}
          className={`rd-canvas flex-1 h-full overflow-auto custom-scrollbar flex flex-col relative ${(pdfTool === 'pan' || (pdfTool === 'highlight' && highlightMode === 'box')) ? 'touch-none' : ''}`}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button, input, select, .pointer-events-auto')) return;
            if (pdfTool === 'pan') {
              e.preventDefault();
              const container = e.currentTarget;
              if (e.pointerId) container.setPointerCapture(e.pointerId);
              const startX = e.clientX;
              const startY = e.clientY;
              const startScrollLeft = container.scrollLeft;
              const startScrollTop = container.scrollTop;
              
              const handleMove = (ev: any) => {
                container.scrollLeft = startScrollLeft - (ev.clientX - startX);
                container.scrollTop = startScrollTop - (ev.clientY - startY);
              };
              const handleUp = (ev: any) => {
                try {
                  if (ev.pointerId && container.hasPointerCapture && container.hasPointerCapture(ev.pointerId)) {
                    container.releasePointerCapture(ev.pointerId);
                  }
                } catch (err) {}
                window.removeEventListener('pointermove', handleMove);
                window.removeEventListener('pointerup', handleUp);
                window.removeEventListener('pointercancel', handleUp);
              };
              window.addEventListener('pointermove', handleMove);
              window.addEventListener('pointerup', handleUp);
              window.addEventListener('pointercancel', handleUp);
            }
          }}
          style={{ cursor: pdfTool === 'pan' ? 'grab' : 'default' }}
        >
          {/* PDF Toolbar rendered in portal */}
          {toolsPortal && createPortal(
             <div className="rd-toolgroup">
               {viewerEngine === 'pdfjs' && (
                 <>
                   <div className="rd-seg rd-seg-icons" role="toolbar" aria-label="Tools">
                     {([
                       ['cursor', <MousePointer2 key="i" size={15} />, 'Select text'],
                       ['pan', <Hand key="i" size={15} />, 'Move the page'],
                       ['highlight', <Highlighter key="i" size={15} />, 'Highlight'],
                       ['text', <Type key="i" size={15} />, 'Add a text note'],
                       ['eraser', <Eraser key="i" size={15} />, 'Erase highlights and notes'],
                     ] as const).map(([id, icon, label]) => (
                       <button key={id} type="button" onClick={() => setPdfTool(id)} className={pdfTool === id ? 'is-on' : ''} title={label} aria-label={label} aria-pressed={pdfTool === id}>{icon}<span className="rd-lbl">{({ cursor: tr('Select', 'تحديد'), pan: tr('Move', 'تحريك'), highlight: tr('Highlight', 'تظليل'), text: tr('Note', 'ملاحظة'), eraser: tr('Erase', 'مسح') } as Record<string, string>)[id]}</span></button>
                     ))}
                   </div>
                   <button type="button" onClick={handleUndo} className="rd-icon" title="Undo" aria-label="Undo"><Undo2 size={15} /></button>
                   {pdfTool === 'highlight' && (
                     <div className="rd-swatches">
                       <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => setHighlightMode(m => m === 'box' ? 'text' : 'box')} className="rd-mini" title={highlightMode === 'box' ? 'Drawing boxes. Switch to highlighting selected text' : 'Highlighting selected text. Switch to drawing boxes'}>
                         {highlightMode === 'box' ? <Square size={12} /> : <Baseline size={12} />}<span>{highlightMode === 'box' ? 'Box' : 'Text'}</span>
                       </button>
                       {['#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa', '#e9d5ff'].map(c => (
                         <button key={c} type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => setHighlightColor(c)} className={`rd-swatch ${highlightColor === c ? 'is-on' : ''}`} style={{ backgroundColor: c }} aria-label={`Highlight colour ${c}`} />
                       ))}
                     </div>
                   )}
                   {pdfTool === 'text' && (
                     <div className="rd-swatches">
                       {['#1f2937', '#ef4444', '#f97316', '#22c55e', '#3b82f6', '#9333ea', '#ffffff'].map(c => (
                         <button key={c} type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => { setTextColor(c); if (pendingText) setPendingText({ ...pendingText, color: c }); }} className={`rd-swatch ${textColor === c ? 'is-on' : ''}`} style={{ backgroundColor: c }} aria-label={`Text colour ${c}`} />
                       ))}
                     </div>
                   )}
                 </>
               )}
               <span className="rd-divider" />
               {note && <>
                 <button type="button" className="rd-btn rd-ask" onClick={() => askTutor(tr(`Explain page ${pageNumber} to me fully.`, `اشرحلي صفحة ${pageNumber} شرح كامل.`))} title={tr('Ask the tutor about this page', 'اسأل المدرّس عن هالصفحة')}>
                   <MessageCircleQuestion size={15} /><span className="rd-lbl">{tr('Ask about page', 'اسأل عن الصفحة')}</span>
                 </button>
                 <button type="button" className="rd-icon rd-mkpdf" onClick={() => askTutor(tr(`Make me a study sheet PDF of this file (page ${pageNumber} onward if it is long).`, `اعملي ورقة دراسة PDF لهالملف (من صفحة ${pageNumber} إذا طويل).`))} title={tr('Make this lesson a PDF', 'حوّل الدرس لـ PDF')} aria-label={tr('Make this lesson a PDF', 'حوّل الدرس لـ PDF')}>
                   <FileDown size={15} />
                 </button>
                 <span className="rd-divider" />
               </>}
               <button type="button" onClick={() => setViewerEngine(v => v === 'pdfjs' ? 'native' : 'pdfjs')} className={`rd-icon ${viewerEngine === 'native' ? 'is-on' : ''}`}
                 title={viewerEngine === 'native' ? 'Back to the study viewer (highlights, notes, AI)' : "Use the browser's own PDF viewer"}>
                 <MonitorSmartphone size={15} />
               </button>
               <button type="button" onClick={() => setShowNotes(s => !s)} className={`rd-icon ${showNotes ? 'is-on' : ''}`} title={showNotes ? 'Hide the study panel' : 'Show the study panel'} aria-label="Study panel">
                 <PanelRight size={15} />
               </button>
             </div>,
             toolsPortal
          )}

         {viewerEngine === 'native' ? (
           <iframe src={`${pdfUrl}#toolbar=0`} className="w-full h-full flex-1 border-0 bg-transparent rounded-xl" title="PDF Native Viewer" />
         ) : (
         <div className="w-fit mx-auto relative flex flex-col items-center">
           <Document 
              file={resolvedPdfSource} 
              options={options}
              onLoadSuccess={onDocumentLoadSuccess} 
              loading={<div className="rd-loading">Opening document…</div>}
           >
           
           
            {pageSlots.map(n => {
              const isActive = n === pageNumber;
              // Pages far from the one you're on keep their space but aren't drawn, so long books stay light.
              if (Math.abs(n - pageNumber) > 2) return <div key={n} data-page={n} className="rd-page-wrap rd-page-slot" style={{ width: slotW, height: slotH }} />;
              return (
            <div key={n} data-page={n} className="relative rd-page-wrap rd-page-slot" ref={isActive ? overlayRef : undefined}
                  onPointerDown={!isActive ? undefined : (e) => {
                    if (pdfTool === 'text') {
                      // The box is created on release (handleContainerMouseUp); remember if this press closes an open note.
                      downClosedNoteRef.current = !!pendingTextRef.current;
                    }
                    if (pdfTool === 'highlight' && highlightMode === 'box') {
                      e.preventDefault();
                      const coords = getEventClientCoords(e);
                      if (!coords) return;
                      const containerRect = e.currentTarget.getBoundingClientRect();
                      const x = (coords.clientX - containerRect.left) / zoomLevel;
                      const y = (coords.clientY - containerRect.top) / zoomLevel;
                      setHighlightStart({ x, y });
                      setHighlightCurrent({ x, y });
                    }
                  }}
                  onPointerMove={!isActive ? undefined : (e) => {
                    if (pdfTool === 'highlight' && highlightMode === 'box' && highlightStart) {
                      e.preventDefault();
                      const coords = getEventClientCoords(e);
                      if (!coords) return;
                      const containerRect = e.currentTarget.getBoundingClientRect();
                      const x = (coords.clientX - containerRect.left) / zoomLevel;
                      const y = (coords.clientY - containerRect.top) / zoomLevel;
                      setHighlightCurrent({ x, y });
                    }
                  }}
                  onPointerUp={!isActive ? undefined : (e) => {
                    if (pdfTool === 'text') {
                      handleContainerMouseUp(e as any);
                    }
                    if (pdfTool === 'highlight' && highlightMode === 'box' && highlightStart && highlightCurrent) {
                      const newAnn = {
                        id: Date.now(),
                        type: 'highlight',
                        kind: 'box',
                        v: 2,
                        startX: Math.min(highlightStart.x, highlightCurrent.x),
                        startY: Math.min(highlightStart.y, highlightCurrent.y),
                        w: Math.abs(highlightCurrent.x - highlightStart.x),
                        h: Math.abs(highlightCurrent.y - highlightStart.y),
                        color: highlightColor
                      };
                      markDirty();
                      setAnnotations(prev => ({
                        ...prev,
                        [pageNumber]: [...(prev[pageNumber] || []), newAnn]
                      }));
                      setHighlightStart(null);
                      setHighlightCurrent(null);
                      // setPdfTool('cursor');
                    }
                  }} style={isActive ? { cursor: pdfTool === 'text' ? 'text' : pdfTool === 'highlight' ? 'crosshair' : pdfTool === 'eraser' ? 'crosshair' : 'default' } : undefined}>
              <div className="absolute inset-0 z-20" style={{ mixBlendMode: 'multiply', pointerEvents: isActive && (pdfTool === "eraser" || (pdfTool === "highlight" && highlightMode === "box") || pdfTool === "text") ? "auto" : "none" }}>
                {!isActive ? renderStaticAnnotations(n) : (<>
                {highlightStart && highlightCurrent && (
                  <div 
                    className="absolute"
                    style={{
                      backgroundColor: highlightColor + '80',
                      outline: '1px dashed rgba(0,0,0,0.35)',
                      borderRadius: '4px',
                      mixBlendMode: 'multiply',
                      left: Math.min(highlightStart.x, highlightCurrent.x) * zoomLevel,
                      top: Math.min(highlightStart.y, highlightCurrent.y) * zoomLevel,
                      width: Math.abs(highlightCurrent.x - highlightStart.x) * zoomLevel,
                      height: Math.abs(highlightCurrent.y - highlightStart.y) * zoomLevel
                    }}
                  />
                )}
                {(annotations[pageNumber] || []).map(ann => {
                  if (ann.type === 'highlight') {
                    const g = { ...highlightGeometry(ann) };
                    if (g.kind === 'text' && bands.length) { const snap = snapToLine(g, bands); if (snap) { g.y = snap.y; g.h = snap.h; } }
                    const w = g.w * zoomLevel;
                    const h = g.h * zoomLevel;
                    const left = g.x * zoomLevel;
                    const top = g.y * zoomLevel;
                    const isBox = g.kind === 'box';
                    return (
                      <div 
                        key={ann.id} 
                        onMouseDown={(e) => { if (pdfTool === 'eraser') { e.stopPropagation(); markDirty(); setAnnotations(p => ({ ...p, [pageNumber]: (p[pageNumber] || []).filter(a => a.id !== ann.id) })); } }} 
                        onTouchStart={(e) => { if (pdfTool === 'eraser') { e.stopPropagation(); markDirty(); setAnnotations(p => ({ ...p, [pageNumber]: (p[pageNumber] || []).filter(a => a.id !== ann.id) })); } }} 
                        className={`absolute ${pdfTool === 'eraser' ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}`} 
                        style={{ 
                          backgroundColor: (ann.color && ann.color.length === 7) ? ann.color + 'b3' : (ann.color || '#facc15b3'), 
                          left, 
                          top, 
                          width: w, 
                          height: h,
                          borderRadius: isBox ? '4px' : '2px',
                          mixBlendMode: 'multiply'
                        }} 
                        title={ann.text} 
                      />
                    );
                  }
                  if (ann.type === 'text') {
                    if (pendingText && pendingText.id === ann.id) return null;
                    return (
                      <div 
                        key={ann.id} 
                        onPointerDown={(e) => { if (pdfTool === 'eraser') { e.stopPropagation(); markDirty(); setAnnotations(p => ({ ...p, [pageNumber]: (p[pageNumber] || []).filter(a => a.id !== ann.id) })); } else if (pdfTool === 'cursor' || pdfTool === 'text') { e.stopPropagation(); } }} onPointerUp={(e) => { if (pdfTool === 'cursor' || pdfTool === 'text') e.stopPropagation(); }} onClick={(e) => { if (pdfTool !== 'cursor' && pdfTool !== 'text') return; e.stopPropagation(); if (pendingTextRef.current && pendingTextRef.current.id !== ann.id) commitPendingText(); setPendingText({ x: ann.x, y: ann.y, text: ann.text, color: ann.color, fontSize: ann.fontSize || 24, id: ann.id, page: pageNumber }); }} 
                        
                        className={`rd-note absolute font-bold select-none ${(pdfTool === 'eraser' || pdfTool === 'cursor' || pdfTool === 'text') ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'}`} 
                        style={{ 
                          left: ann.x * zoomLevel, 
                          top: ann.y * zoomLevel, 
                          fontSize: `${(ann.fontSize || 24) * zoomLevel}px`,
                          lineHeight: 1.2,
                          fontFamily: (ann.text || '').match(/[\u0600-\u06FF]/) ? 'var(--font-lemonada)' : 'var(--font-caveat)', 
                          color: ann.color || '#9333ea',
                          pointerEvents: (pdfTool === 'eraser' || pdfTool === 'cursor' || pdfTool === 'text') ? 'auto' : 'none'
                        }} 
                        dir="auto"
                      >
                        {ann.text}
                      </div>
                    );
                  }
                  return null;
                })}
                </>)}
              </div>
              {isActive && pendingText && (pendingText.page ?? pageNumber) === pageNumber && (
                <div className="rd-note-edit" style={{ left: pendingText.x * zoomLevel, top: pendingText.y * zoomLevel, zIndex: 40 }}
                  onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
                  <div className="rd-note-bar" role="toolbar" aria-label={tr('Text note', 'ملاحظة')}>
                    <button type="button" title={tr('Drag to move', 'اسحب للتحريك')} aria-label={tr('Move note', 'حرّك الملاحظة')} className="rd-note-move" style={{ touchAction: 'none' }}
                      onPointerDown={(e) => {
                        e.preventDefault(); e.stopPropagation();
                        // Capture the pointer so the button itself hears the release, wherever it happens.
                        try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                        noteDragRef.current = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, px: pendingText.x, py: pendingText.y };
                      }}
                      onPointerMove={(e) => {
                        const d = noteDragRef.current;
                        if (!d || d.pointerId !== e.pointerId) return;
                        // A mouse moving with no button held means the release was missed: stop following it.
                        if (e.pointerType === 'mouse' && e.buttons === 0) { endNoteDrag(); return; }
                        setPendingText(p => p ? { ...p, x: Math.max(0, d.px + (e.clientX - d.sx) / zoomLevel), y: Math.max(0, d.py + (e.clientY - d.sy) / zoomLevel) } : p);
                      }}
                      onPointerUp={endNoteDrag} onPointerCancel={endNoteDrag} onLostPointerCapture={endNoteDrag}
                    ><Move size={13} /></button>
                    <button type="button" title={tr('Smaller text', 'خط أصغر')} aria-label={tr('Smaller text', 'خط أصغر')} onPointerDown={(e) => e.preventDefault()} onClick={() => setPendingText(p => p ? { ...p, fontSize: Math.max(10, (p.fontSize || 24) - 2) } : p)}>A−</button>
                    <span className="rd-note-size">{pendingText.fontSize || 24}</span>
                    <button type="button" title={tr('Bigger text', 'خط أكبر')} aria-label={tr('Bigger text', 'خط أكبر')} onPointerDown={(e) => e.preventDefault()} onClick={() => setPendingText(p => p ? { ...p, fontSize: Math.min(72, (p.fontSize || 24) + 2) } : p)}>A+</button>
                    <button type="button" title={pendingText.id !== undefined ? tr('Delete note', 'احذف الملاحظة') : tr('Discard', 'تجاهل')} aria-label={tr('Delete note', 'احذف الملاحظة')} className="rd-note-del" onPointerDown={(e) => e.preventDefault()}
                      onClick={() => { const d = pendingText; const pg = d.page ?? pageNumber; setPendingText(null); if (d.id !== undefined) { markDirty(); setAnnotations(prev => ({ ...prev, [pg]: (prev[pg] || []).filter(x => x.id !== d.id) })); } }}><Trash2 size={13} /></button>
                  </div>
                  <textarea
                    ref={noteInputRef}
                    autoFocus
                    dir="auto"
                    rows={1}
                    value={pendingText.text}
                    placeholder={tr('Type a note', 'اكتب ملاحظة')}
                    onChange={(e) => setPendingText(p => p ? { ...p, text: e.target.value } : p)}
                    onBlur={() => commitPendingText()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); }
                      if (e.key === 'Escape') { e.preventDefault(); setPendingText(null); }
                    }}
                    className="rd-note rd-note-input"
                    style={{
                      fontSize: `${(pendingText.fontSize || 24) * zoomLevel}px`,
                      lineHeight: 1.2,
                      fontFamily: pendingText.text.match(/[\u0600-\u06FF]/) ? 'var(--font-lemonada)' : 'var(--font-caveat)',
                      color: pendingText.color || '#9333ea',
                      width: `${Math.max(6, ...pendingText.text.split('\n').map(l => l.length + 1)) * (/[\u0600-\u06FF]/.test(pendingText.text) ? 1.45 : 0.85)}ch`,
                      height: `${(pendingText.text.split('\n').length * 1.2 * (pendingText.fontSize || 24) * zoomLevel) + 10}px`,
                    }}
                  />
                </div>
              )}
              {/* Custom High-Precision Arabic RTL Text Layer */}
              {isActive ? <ArabicTextLayer
                pageNumber={pageNumber}
                viewport={pageViewport}
                textContent={pageTextContent}
                scale={zoomLevel}
                page={activePageProxy}
                onTextExtracted={lines => { const z = zoomForLinesRef.current || 1; setPageLines({ page: pageNumber, lines: lines.map((l: any) => ({ left: l.left / z, top: l.top / z, width: l.width / z, height: l.height / z })) }); }}
              /> : null}
              <Page devicePixelRatio={Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)} 
                pageNumber={n} 
                renderTextLayer={false} 
                renderAnnotationLayer={true} 
                scale={zoomLevel} 
                onLoadSuccess={isActive ? handlePageLoadSuccess : undefined}
                onRenderSuccess={() => {
                  // First page doubles as the document's cover in the library grid.
                  if (n !== 1) return;
                  const canvas = canvasScrollRef.current?.querySelector('[data-page="1"] canvas.react-pdf__Page__canvas') as HTMLCanvasElement | null;
                  if (canvas) saveCoverFromCanvas(notePath || noteId || '', canvas);
                }}
                className="rd-page"
              />
            </div>
              );
            })}
          </Document>
        </div>
      )}
           
      {viewerEngine === 'pdfjs' && numPages && findOpen && (
        <div className="rd-find" role="search">
          <div className="rd-find-input">
            <SearchIcon size={15} aria-hidden="true" />
            <input autoFocus dir="auto" value={findQuery} onChange={e => setFindQuery(e.target.value)} placeholder="Find in this document"
              onKeyDown={e => { if (e.key === 'Enter' && findResults[0]) { setPageNumber(findResults.find(r => r.page > pageNumber)?.page ?? findResults[0].page); } if (e.key === 'Escape') setFindOpen(false); }} />
            <button type="button" className="rd-icon" onClick={() => setFindOpen(false)} aria-label="Close find"><CloseIcon size={14} /></button>
          </div>
          {findQuery.trim() && (
            <div className="rd-find-list">
              {findIndexing && <p className="rd-find-note">Reading pages…</p>}
              {!findIndexing && !findResults.length && <p className="rd-find-note">No pages match.</p>}
              {findResults.slice(0, 50).map(r => (
                <button key={r.page} type="button" className={r.page === pageNumber ? 'is-on' : ''} onClick={() => setPageNumber(r.page)}>
                  <b>p. {r.page}</b><span dir="auto">{r.snippet}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {viewerEngine === 'pdfjs' && numPages && (
        <div className={`rd-pager ${isMobileOrTabletVertical ? 'is-mobile' : ''}`}>
          <button type="button" onClick={() => setPageNumber(p => Math.max(1, p - 1))} disabled={pageNumber <= 1} className="rd-icon" aria-label="Previous page" title="Previous page"><ChevronLeft size={16} /></button>
          <label className="rd-pagefield">
            <input type="number" min={1} max={numPages || 1} value={pageNumber} aria-label="Page number"
              onChange={(e) => { const val = parseInt(e.target.value); if (!isNaN(val)) setPageNumber(Math.min(Math.max(1, val), numPages || 1)); }} />
            <span>{tr('of', 'من')} {numPages}</span>
          </label>
          <button type="button" onClick={() => setPageNumber(p => Math.min(numPages || 1, p + 1))} disabled={pageNumber >= (numPages || 1)} className="rd-icon" aria-label="Next page" title="Next page"><ChevronRight size={16} /></button>
          <span className="rd-divider" />
          <button type="button" onClick={() => setZoomLevel(z => Math.max(0.4, Number((z - 0.1).toFixed(2))))} className="rd-icon" title="Zoom out" aria-label="Zoom out"><ZoomOut size={15} /></button>
          <button type="button" onClick={fitToWidth} className="rd-zoom" title="Fit to width">{Math.round(zoomLevel * 100)}%</button>
          <button type="button" onClick={() => setZoomLevel(z => Math.min(3.0, Number((z + 0.1).toFixed(2))))} className="rd-icon" title="Zoom in" aria-label="Zoom in"><ZoomIn size={15} /></button>
          <span className="rd-divider" />
          <button type="button" onClick={() => (findOpen ? setFindOpen(false) : openFind())} className={`rd-icon ${findOpen ? 'is-on' : ''}`} title="Find in document (Ctrl F)" aria-label="Find in document" aria-expanded={findOpen}><SearchIcon size={15} /></button>
          {isMobileOrTabletVertical && note && (<><span className="rd-divider" /><button type="button" onClick={() => askTutor(tr(`Explain page ${pageNumber} to me fully.`, `اشرحلي صفحة ${pageNumber} شرح كامل.`))} className="rd-btn" title={tr('Ask the tutor about this page', 'اسأل المدرّس عن هالصفحة')}><MessageCircleQuestion size={14} /> {tr('Ask', 'اسأل')}</button></>)}
        </div>
      )}

    </div>
    )}

    {/* Right Rail when Notes are minimized */}
    {!showNotes && !isMobileOrTabletVertical && (
      <div className="rd-rail rd-rail-right">
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => { setShowNotes(true); setActiveNotesTab('ai'); }}
            className="rd-icon"
            title="Ask AI about this page"
            aria-label="Expand AI"
          >
            <Sparkles size={16} />
          </button>
          <div className="flex flex-col items-center text-[10px] font-mono font-bold tracking-tighter text-zinc-400">
            <span>P.{pageNumber}</span>
            {notes[pageNumber]?.text && (
              <span className="w-2 h-2 rounded-full mt-1 bg-emerald-400 shadow-sm animate-pulse" title="Notes on this page" />
            )}
          </div>
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => { setShowNotes(true); setActiveNotesTab('notes'); }}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 active:scale-95 transition-all"
            title="Open Notes"
          >
            <PenTool size={15} />
          </button>
          <button
            type="button"
            onClick={() => { setShowNotes(true); setActiveNotesTab('quiz'); }}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 active:scale-95 transition-all"
            title="Open Quiz"
          >
            <HelpCircle size={15} />
          </button>
        </div>
      </div>
    )}

    {selAsk && (
      <button type="button" className="rd-selask" style={{ left: selAsk.x, top: selAsk.y }}
        onMouseDown={e => e.preventDefault()}
        onClick={() => askTutor(tr(`Explain this from page ${pageNumber}:\n"${selAsk.text}"`, `اشرحلي هاد من صفحة ${pageNumber}:\n«${selAsk.text}»`))}>
        <Sparkles size={13} /> {tr('Explain this', 'اشرحلي هاد')}
      </button>
    )}
    {showNotes && (
      <>
        {/* Draggable Resizer - only on desktop horizontal layout when book is not minimized */}
        {!isMobileOrTabletVertical && !isBookMinimized && (
          <div 
            className="pn-split w-3 cursor-col-resize bg-transparent hover:bg-[var(--theme-primary)]/20 active:bg-[var(--theme-primary)]/40 transition-colors z-20 relative flex-shrink-0 group flex items-center justify-center" title="Drag to resize notebook pane"
            onMouseDown={(e) => { e.preventDefault(); setIsDragging(true); }} 
            onTouchStart={(e) => { e.preventDefault(); setIsDragging(true); }}
            aria-label="Resize Notes Panel"
          >
            <div className="w-1 h-12 bg-white/20 group-hover:bg-[var(--theme-primary)] group-hover:h-16 group-active:bg-[var(--theme-primary)] rounded-full transition-all pointer-events-none"></div>
          </div>
        )}

        {/* Handwriting / Markdown Notes & NotebookLM Panel */}
        <NotesPanel
          initialTab={activeNotesTab}
          docId={noteId || notePath || 'current'}
          docTitle={noteTitle}
          documentContent={(extractedDocContent && extractedDocContent.length > 50) ? extractedDocContent : noteContent}
          pageContent={activePageText}
          prevPageContent={(pageNumber > 1 ? pageTexts[pageNumber - 1] : '') || ''}
          prevPageNumber={pageNumber > 1 ? pageNumber - 1 : undefined}
          nextPageContent={(numPages && pageNumber < numPages ? pageTexts[pageNumber + 1] : '') || ''}
          nextPageNumber={(numPages && pageNumber < numPages) ? pageNumber + 1 : undefined}
          apiKey={apiKey}
          pageNumber={pageNumber}
          numPages={numPages}
          notesWidth={notesWidth}
          isDark={isDark}
          initialNote={notes[pageNumber] || { text: '', lang: 'en' }}
          panelMode={isMobileOrTabletVertical ? 'drawer' : 'expanded'}
          isBookMinimized={isBookMinimized}
          onToggleBook={() => setIsBookMinimized(m => !m)}
          onChange={(pg, noteData) => {
            markDirty();
            setNotes(n => ({
              ...n,
              [pg]: noteData
            }));
          }}
          onDirty={() => {
            markDirty();
          }}
          onClose={() => setShowNotes(false)}
          triggerMascot={triggerMascot}
          mascotShape={mascotShape}
          mascotColor={mascotColor}
          chatNote={note}
          chatPending={chatPending}
          onOpenSource={(_p, pg) => { if (pg) setPageNumber(Math.max(1, Math.min(numPages || 1, pg))); }}
        />
      </>
    )}
  </div>
  )
}
