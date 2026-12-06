'use client';

import StudyHome from '@/components/study/StudyHome';
import ExamCountdown from '@/components/home/ExamCountdown';
import { useState, useEffect, useCallback, useRef, useMemo, Fragment } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  CheckCircle2, Circle, Trash2, Mail, KeyRound, ShieldCheck, Plus, Settings, X, ChevronDown, ChevronRight, 
  Flag, Calendar, BarChart3, ListTodo, Edit2, MoreVertical, Palette, Shapes, 
  PaintBucket, LogOut, Download, Smartphone, Repeat, Bell, Monitor, Flame, 
  Cpu, AlertCircle, Mic, Camera, GraduationCap, BookOpen, Sparkles, Brain, 
  CheckSquare, Layers, FileText, Smile, ArrowLeft, Database, Target, Zap, 
  TrendingUp, Award, Clock, Copy, Check, Eye, EyeOff, Terminal, Crown, ExternalLink, Globe, Languages, Library as LibraryIcon, Network, Search, Pin } from 'lucide-react';
import { useLanguage } from '@/lib/i18n/useLanguage';
import {
  getLocalizedShape,
  getLocalizedExpression,
  getLocalizedThemeName,
  getLocalizedThemeCategory,
} from '@/lib/i18n/translations';
import { STATE_BY_ID, type StateId } from '@/lib/bot/states';
import type { ExpressionId } from '@/lib/bot/expressions';
import { normalizeExpression, normalizeShape, resolveShape, resolveExpression } from '@/constants/mascotRegistry';
import { COLORS } from '@/lib/bot/skins';
import { createClient } from '@/lib/supabase/client';
import { VAPID_PUBLIC_KEY } from '@/lib/push-config';
import type { Todo, Category, ListType, Subtask, Attachment } from '@/types/todo';
import NoteExplorer from '@/components/study/NoteExplorer';
import { DEMO, demoSession, installDemoBackend } from '@/lib/tasks/demo';
import { applyMutation, type Mutation } from '@/lib/tasks/logic';
import TaskList, { type TaskActions } from '@/components/tasks/TaskList';
import ListsOverview, { type ListActions } from '@/components/tasks/ListsOverview';
import CommandPalette, { type Command } from '@/components/CommandPalette';
import AppLogo, { Wordmark } from '@/components/AppLogo';
import LibraryRowMenu from '@/components/study/LibraryRowMenu';
import { DocBadge, parseDocIcon } from '@/components/study/DocIcon';
import { moveDocument, deleteDocument, uploadDocuments, renameDocument, setDocumentIcon, setDocumentTags, isPinned, renameFolder, loadSavedFolders, saveFolders, cleanFolderName, docIcon, visibleTags, isPdfDoc } from '@/lib/library/actions';
import LibraryFolders from '@/components/study/LibraryFolders';
import HighlightsView from '@/components/study/HighlightsView';
import TutorPage from '@/components/study/TutorPage';
import { setAccountKey } from '@/lib/study/source';
import { rebuildHighlightIndex, setReaderPage } from '@/lib/library/highlights';
import { recordOpen, recentOpens, getCover, loadView, saveView, type LibView } from '@/lib/library/prefs';
import { pickAndSyncObsidianVault, syncNotesFromFileList } from '@/lib/obsidian/vault-sync';
import { GEMINI_MODELS } from '@/components/modals/SettingsModal';
import dynamic from 'next/dynamic';

const NoteViewer = dynamic(() => import('@/components/study/NoteViewer'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center p-8 text-zinc-400 font-mono text-sm animate-pulse">
      Loading Document...
    </div>
  ),
});
const StudyPanel = dynamic(() => import('@/components/study/StudyPanel'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center p-8 text-zinc-400 font-mono text-sm animate-pulse">
      Loading Quiz Session...
    </div>
  ),
});
const NoteGraph = dynamic(() => import('@/components/study/NoteGraph'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center p-8 text-zinc-400 font-mono text-sm animate-pulse">
      Loading Knowledge Graph...
    </div>
  ),
});
import type { ObsidianNoteSummary, ParsedObsidianNote } from '@/types/obsidian';
import { parseObsidianMarkdown } from '@/lib/obsidian/parser';
import { recordMutation, markMutationSynced, markMutationFailed, type MutationType } from '@/lib/storage/offline-wal';
import { THEMES, THEME_CATEGORIES, getThemeVariables, getThemeToken, type ThemeCategory } from '@/lib/theme/tokens';

const PRIORITY_COLOR = { high: '#ef4444', medium: '#f59e0b', low: '#3b82f6' };
const PRIORITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };

const getListMascot = (cat: Category, settings: Record<string, {shape: string, color: string}>, defaultShape = 'squircle', defaultColor = 'bleu') => {
  if (cat.type === 'study') {
    return {
      shape: settings[cat.id]?.shape || 'livre',
      color: settings[cat.id]?.color || defaultColor
    };
  }
  return {
    shape: settings[cat.id]?.shape || defaultShape,
    color: settings[cat.id]?.color || defaultColor
  };
};

const getDynamicMascotProps = (shape: string, baseColor: string, pendingCount: number): { expr: ExpressionId, color: string } => {
  if (pendingCount === 0) {
    if (shape === 'soleil') return { expr: 'hilare', color: baseColor }; 
    if (shape === 'nuage') return { expr: 'heureux', color: baseColor }; 
    if (shape === 'goutte') return { expr: 'heureux', color: baseColor }; 
    return { expr: 'fier', color: baseColor }; // proud by default
  }
  
  if (pendingCount > 4) {
    if (shape === 'soleil') return { expr: 'effraye', color: 'rouge' }; // wide-eyed red sun (overheating!)
    if (shape === 'nuage') return { expr: 'colere', color: 'gris' }; // angry grey storm cloud
    if (shape === 'goutte') return { expr: 'triste', color: 'bleu' }; // crying
    if (shape === 'oeuf') return { expr: 'surpris', color: 'creme' }; // shocked / cracking egg
    return { expr: 'effraye', color: baseColor }; // stressed out
  }
  
  // Normal workload
  return { expr: 'attentif', color: baseColor };
};



const SHAPE_IDS = [
  'soleil',
  'cercle',
  'squircle',
  'galet',
  'capsule',
  'triangle',
  'hexagone',
  'nuage',
  'goutte',
  'livre',
];

const SHAPE_LABELS: Record<string, string> = {
  soleil: 'Sun',
  cercle: 'Circle',
  squircle: 'Squircle',
  galet: 'Pebble',
  capsule: 'Capsule',
  triangle: 'Triangle',
  hexagone: 'Hexagon',
  nuage: 'Cloud',
  goutte: 'Droplet',
  livre: 'Book',
};

const SETTINGS_EXPRESSIONS = [
  'neutral',
  'happy',
  'excited',
  'chill',
  'shy',
  'sleepy',
  'surprised',
  'angry',
  'sad',
  'proud',
] as const;

function isExprSelected(selectedExpr: string | undefined | null, btnExpr: string): boolean {
  const norm = (selectedExpr || '').toLowerCase().trim();
  if (norm === btnExpr) return true;
  if (btnExpr === 'neutral' && (norm === 'neutre' || norm === 'neutral' || norm === 'attentif')) return true;
  if (btnExpr === 'happy' && (norm === 'heureux' || norm === 'happy')) return true;
  if (btnExpr === 'excited' && (norm === 'excite' || norm === 'excited' || norm === 'hilare')) return true;
  if (btnExpr === 'chill' && (norm === 'chill' || norm === 'blase' || norm === 'mefiant')) return true;
  if (btnExpr === 'shy' && (norm === 'shy' || norm === 'timide')) return true;
  if (btnExpr === 'sleepy' && (norm === 'sleepy' || norm === 'somnolent')) return true;
  if (btnExpr === 'surprised' && (norm === 'surpris' || norm === 'surprised')) return true;
  if (btnExpr === 'angry' && (norm === 'colere' || norm === 'angry')) return true;
  if (btnExpr === 'sad' && (norm === 'triste' || norm === 'sad')) return true;
  if (btnExpr === 'proud' && (norm === 'fier' || norm === 'proud')) return true;
  return false;
}

export default function Home() {
  const { locale, setLocale, t: tLang, isRTL } = useLanguage();
  const tr = (en: string, arText: string) => (locale === 'ar' ? arText : en);
  const supabase = createClient();
  const [session, setSession] = useState<any>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);

  const [todos, setTodos] = useState<Todo[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [activeCategory, setActiveCategory] = useState('default');
  const [activeTab, setActiveTab] = useState<'home' | 'library' | 'quizzes' | 'tutor' | 'lists' | 'today' | 'stats' | 'settings'>('home');
  const [inputText, setInputText] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('todo_input_draft') || '';
    }
    return '';
  });
  const [pendingAttachments, setPendingAttachments] = useState<{file: File, type: 'image'|'video'|'audio', previewUrl?: string}[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const [newCatText, setNewCatText] = useState('');
  const [newCatType, setNewCatType] = useState<ListType>('todo');
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [themeCategory, setThemeCategory] = useState<ThemeCategory | 'All'>('All');
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showShapePicker, setShowShapePicker] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isListView, setIsListView] = useState(true);
  const [isHabit, setIsHabit] = useState(false);
  const [habitDays, setHabitDays] = useState<string[]>([]);
  const [habitFrequency, setHabitFrequency] = useState(1);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [showDownloadMenu, setShowDownloadMenu] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  
  // List Context Menu (Long press)
  const [listMenuId, setListMenuId] = useState<string | null>(null);
  const [editingListId, setEditingListId] = useState<string | null>(null);
  const [editingListName, setEditingListName] = useState('');
  const [editingListType, setEditingListType] = useState<ListType>('todo');
  const pressTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Study Workflow State
  const [showStudyExplorer, setShowStudyExplorer] = useState(false);
  const [showGraphView, setShowGraphView] = useState(false);
  const [showQuizSession, setShowQuizSession] = useState(false);
  const [geminiApiKey, setGeminiApiKey] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vibe_geminiApiKey') || localStorage.getItem('guest_geminiApiKey') || process.env.NEXT_PUBLIC_GEMINI_API_KEY || '';
    }
    return process.env.NEXT_PUBLIC_GEMINI_API_KEY || '';
  });
  // Email OTP / 2FA Login State & Remember Device
  const [authEmail, setAuthEmail] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vibe_remembered_email') || '';
    }
    return '';
  });
  const [rememberDevice, setRememberDevice] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vibe_remember_device') !== 'false';
    }
    return true;
  });
  const [authOtpCode, setAuthOtpCode] = useState('');
  const [authStep, setAuthStep] = useState<'email' | 'otp'>('email');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccessMsg, setAuthSuccessMsg] = useState<string | null>(null);
  const [authCooldown, setAuthCooldown] = useState(0);

  useEffect(() => {
    if (authCooldown <= 0) return;
    const timer = setTimeout(() => setAuthCooldown(c => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [authCooldown]);

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanEmail = authEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError('Please enter a valid email address.');
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    setAuthSuccessMsg(null);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}/api/auth/callback` : undefined
        }
      });
      if (error) throw error;
      setAuthStep('otp');
      setAuthCooldown(30);
      setAuthSuccessMsg(`A login code was sent to ${cleanEmail}.`);
      if (typeof window !== 'undefined') {
        if (rememberDevice) {
          localStorage.setItem('vibe_remembered_email', cleanEmail);
          localStorage.setItem('vibe_remember_device', 'true');
        } else {
          localStorage.removeItem('vibe_remembered_email');
          localStorage.setItem('vibe_remember_device', 'false');
        }
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (
        msg.toLowerCase().includes('rate limit') || 
        msg.toLowerCase().includes('over_email_send_rate_limit') ||
        err?.status === 429
      ) {
        setAuthError('Supabase email limit exceeded (free projects cap OTP emails at 3/hour). Please tap "Continue with Google" below for instant 1-click login without waiting!');
      } else {
        setAuthError(msg || 'Failed to send verification code. Please check your email.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const otpDebounceRef = useRef<NodeJS.Timeout | null>(null);

  const verifyWithFallback = async (tokenToVerify: string) => {
    const cleanEmail = authEmail.trim();
    const token = tokenToVerify.trim();
    if (!token || token.length < 6 || token.length > 8) {
      setAuthError('Please enter the verification code sent to your email.');
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      // 1. Try 'email' (for confirmed / existing users)
      let { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token,
        type: 'email'
      });

      // 2. Fallback to 'signup' (crucial: signInWithOtp creates unconfirmed users with 'signup' token type)
      if (error && (error.message?.toLowerCase().includes('invalid') || error.message?.toLowerCase().includes('expired') || error.status === 403 || error.status === 400)) {
        const signupRes = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token,
          type: 'signup'
        });
        if (!signupRes.error && signupRes.data?.session) {
          data = signupRes.data;
          error = null;
        }
      }

      // 3. Fallback to 'magiclink'
      if (error && (error.message?.toLowerCase().includes('invalid') || error.message?.toLowerCase().includes('expired') || error.status === 403 || error.status === 400)) {
        const magicRes = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token,
          type: 'magiclink'
        });
        if (!magicRes.error && magicRes.data?.session) {
          data = magicRes.data;
          error = null;
        }
      }

      if (error) throw error;
      if (data?.session) {
        setSession(data.session);
        if (typeof window !== 'undefined') {
          if (rememberDevice) {
            localStorage.setItem('vibe_remembered_email', cleanEmail);
            localStorage.setItem('vibe_remember_device', 'true');
            try {
              localStorage.setItem('vibe_persisted_session', JSON.stringify({
                access_token: data.session.access_token,
                refresh_token: data.session.refresh_token,
                user_id: data.session.user?.id,
                savedAt: Date.now(),
              }));
            } catch {}
          } else {
            localStorage.removeItem('vibe_remembered_email');
            localStorage.removeItem('vibe_persisted_session');
            localStorage.setItem('vibe_remember_device', 'false');
          }
        }
      }
    } catch (err: any) {
      setAuthError(err.message || 'Invalid or expired code. Please enter the full code or tap "Sign In Instantly" in your email.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (otpDebounceRef.current) clearTimeout(otpDebounceRef.current);
    await verifyWithFallback(authOtpCode);
  };

  const [selectedNote, setSelectedNote] = useState<ParsedObsidianNote | null>(null);
  const [isFetchingNote, setIsFetchingNote] = useState(false);
  const [isNavVisible, setIsNavVisible] = useState(true);
  const lastScrollY = useRef(0);

  useEffect(() => {
    let rafId: number | null = null;
    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        const currentScrollY = window.scrollY;
        if (currentScrollY > lastScrollY.current + 10) {
          setIsNavVisible(false);
        } else if (currentScrollY < lastScrollY.current - 10) {
          setIsNavVisible(true);
        }
        // Keep it visible if near the top
        if (currentScrollY < 50) {
          setIsNavVisible(true);
        }
        lastScrollY.current = currentScrollY;
        rafId = null;
      });
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  // Auth Effect with bulletproof Remember This Device persistence
  useEffect(() => {
    if (DEMO) { installDemoBackend(); setSession(demoSession); setLoadingAuth(false); return; }
    supabase.auth.getSession().then(async ({ data }: any) => {
      const session = data?.session;
      if (!session && typeof window !== 'undefined' && localStorage.getItem('vibe_remember_device') !== 'false') {
        const cached = localStorage.getItem('vibe_persisted_session');
        if (cached) {
          try {
            const parsed = JSON.parse(cached);
            if (parsed.refresh_token) {
              const { data: refreshedData } = await supabase.auth.setSession({
                access_token: parsed.access_token,
                refresh_token: parsed.refresh_token,
              });
              if (refreshedData?.session) {
                setSession(refreshedData.session);
                setLoadingAuth(false);
                return;
              }
            }
          } catch (e) {
            console.warn('Persisted session restore error:', e);
          }
        }
      }
      setSession(session);
      setLoadingAuth(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event: any, session: any) => {
      setSession(session);
      if (typeof window !== 'undefined') {
        if (session && localStorage.getItem('vibe_remember_device') !== 'false') {
          try {
            localStorage.setItem('vibe_persisted_session', JSON.stringify({
              access_token: session.access_token,
              refresh_token: session.refresh_token,
              user_id: session.user?.id,
              savedAt: Date.now(),
            }));
          } catch {}
        } else if (event === 'SIGNED_OUT') {
          localStorage.removeItem('vibe_persisted_session');
        }
      }
    });
    return () => subscription.unsubscribe();
  }, [supabase.auth]);

  // Gesture / Back Button Trap for PWAs
  const viewStateRef = useRef({ isListView, showSettings, showAddModal, activeTab });
  viewStateRef.current = { isListView, showSettings, showAddModal, activeTab };

  useEffect(() => {
    window.history.pushState('home', '');
    const handlePopState = () => {
      const s = viewStateRef.current;
      if (!s.isListView || s.showSettings || s.showAddModal || s.activeTab !== 'home') {
        setIsListView(true);
        setShowSettings(false);
        setShowAddModal(false);
        setSelectedNote(null);
        setShowQuizSession(false);
        setActiveTab('home');
        window.history.pushState('home', '');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Settings Target
  const [settingsTarget, setSettingsTarget] = useState<string>('global');

  // Settings
  const [bgTheme, setBgTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vibe_bgTheme') || localStorage.getItem('guest_bgTheme') || 'bg-[#080d2a]';
    }
    return 'bg-[#080d2a]';
  });
  const [catSettings, setCatSettings] = useState<Record<string, {shape: string, color: string, expression?: string}>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('vibe_catSettings') || localStorage.getItem('guest_catSettings');
        return raw ? JSON.parse(raw) : {};
      } catch {}
    }
    return {};
  });

  // Global Mascot - Persistent Customization Settings (saved to storage)
  const [mascotShape, setMascotShape] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vibe_mascotShape') || localStorage.getItem('guest_mascotShape') || 'soleil';
    }
    return 'soleil';
  });
  const [mascotColor, setMascotColor] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vibe_mascotColor') || localStorage.getItem('guest_mascotColor') || 'ambre';
    }
    return 'ambre';
  });
  const [mascotExpression, setMascotExpression] = useState<ExpressionId>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('vibe_mascotExpression') || localStorage.getItem('guest_mascotExpression') || 'timide') as ExpressionId;
    }
    return 'timide';
  });
  const [mascotGaze, setMascotGaze] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vibe_mascotGaze') || localStorage.getItem('guest_mascotGaze') || 'center';
    }
    return 'center';
  });
  const [settingsLoaded, setSettingsLoaded] = useState(true);

  // Settings UI transient states
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeySaved, setApiKeySaved] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

  const handleCopyCli = useCallback(() => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText('.\\install-todo-skill.ps1');
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 2000);
    }
  }, []);

  useEffect(() => { setAccountKey(geminiApiKey); }, [geminiApiKey]);

  const handleSaveApiKey = useCallback(() => {
    try {
      localStorage.setItem('vibe_geminiApiKey', geminiApiKey);
      localStorage.setItem('guest_geminiApiKey', geminiApiKey);
      if (session?.user?.id) {
        localStorage.setItem(`bloub_prefs_${session.user.id}_geminiApiKey`, geminiApiKey);
      }
    } catch {}
    if (session) {
      supabase.auth.updateUser({ data: { geminiApiKey } }).catch(console.error);
    }
    setApiKeySaved(true);
    setTimeout(() => setApiKeySaved(false), 2000);
  }, [geminiApiKey, session]);

  // Reactive Auto-Mood Engine & Stats Vault State
  const [autoMoodEnabled, setAutoMoodEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('vibe_autoMood');
      return stored !== null ? stored === 'true' : true;
    }
    return true;
  });
  const [vaultNotes, setVaultNotes] = useState<ObsidianNoteSummary[]>([]);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [libQuery, setLibQuery] = useState('');
  const [libFilter, setLibFilter] = useState<'all' | 'pdf' | 'note'>('all');
  const [libFolder, setLibFolder] = useState<string>('all');
  const [libConfirm, setLibConfirm] = useState<ObsidianNoteSummary | null>(null);
  const [libUndo, setLibUndo] = useState<{ note: ObsidianNoteSummary; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [libHidden, setLibHidden] = useState<string[]>([]);
  const [libToast, setLibToast] = useState('');
  const [libSavedFolders, setLibSavedFolders] = useState<string[]>([]);
  const [libBusy, setLibBusy] = useState('');
  const [libDrag, setLibDrag] = useState(false);
  const [libReload, setLibReload] = useState(0);
  const libFileRef = useRef<HTMLInputElement>(null);
  const [libView, setLibViewState] = useState<LibView>({ mode: 'list', sort: 'updated' });
  const [libCoverTick, setLibCoverTick] = useState(0);
  const [studyTool, setStudyTool] = useState<'quiz' | 'cards' | undefined>(undefined);
  const [quizBookOpen, setQuizBookOpen] = useState(false);
  const [libTab, setLibTab] = useState<'docs' | 'highlights'>('docs');
  const [hlBusy, setHlBusy] = useState(false);
  const setLibView = (v: Partial<LibView>) => setLibViewState(prev => { const next = { ...prev, ...v }; saveView(next); return next; });
  const libDirRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!libToast) return; const t = setTimeout(() => setLibToast(''), 3200); return () => clearTimeout(t); }, [libToast]);
  useEffect(() => { if (session?.user?.id) setLibSavedFolders(loadSavedFolders(session.user.id)); }, [session?.user?.id]);
  useEffect(() => { setLibViewState(loadView()); const on = () => setLibCoverTick(t => t + 1); window.addEventListener('vt:cover', on); return () => window.removeEventListener('vt:cover', on); }, []);
  const [libManage, setLibManage] = useState(false);
  const [hoveredHeatmapDay, setHoveredHeatmapDay] = useState<{ date: string; count: number; label: string } | null>(null);

  const updateAutoMood = useCallback((enabled: boolean) => {
    setAutoMoodEnabled(enabled);
    try {
      localStorage.setItem('vibe_autoMood', enabled ? 'true' : 'false');
      if (session?.user?.id) {
        localStorage.setItem(`bloub_prefs_${session.user.id}_autoMood`, enabled ? 'true' : 'false');
      }
    } catch {}
  }, [session?.user?.id]);

  // Transient Mascot Animation Reactions (ephemeral, never auto-saved)
  const [animState, setAnimState] = useState<StateId>('idle');
  const [animExpression, setAnimExpression] = useState<ExpressionId | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Backward compatibility alias
  const mascotState = animState;
  const setMascotState = setAnimState;

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  const handleInstallClick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === 'accepted') {
        setInstallPrompt(null);
      }
    } else {
      setShowInstallGuide(true);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && session) {
      navigator.serviceWorker.ready.then(async (registration) => {
        const subscription = await registration.pushManager.getSubscription();
        setIsSubscribed(!!subscription);
      }).catch(err => console.warn('SW Ready Error:', err));
    }
  }, [session]);

  const handlePushToggle = async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      alert('Push notifications are not supported on this browser.');
      return;
    }

    try {
      const registration = await navigator.serviceWorker.ready;
      
      if (isSubscribed) {
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          await subscription.unsubscribe();
          setIsSubscribed(false);
        }
      } else {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          alert('Notification permission denied.');
          return;
        }

        const urlBase64ToUint8Array = (base64String: string) => {
          const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
          const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
          const rawData = window.atob(base64);
          const outputArray = new Uint8Array(rawData.length);
          for (let i = 0; i < rawData.length; ++i) {
            outputArray[i] = rawData.charCodeAt(i);
          }
          return outputArray;
        };

        const subscribeOptions = {
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        };

        const subscription = await registration.pushManager.subscribe(subscribeOptions);
        
        const res = await fetch('/api/push-subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription })
        });

        if (res.ok) {
          setIsSubscribed(true);
          triggerMascot('wink', 'heureux');
        } else {
          alert('Failed to save subscription to server.');
        }
      }
    } catch (err: any) {
      console.error(err);
      alert('Error setting up push notifications: ' + err.message);
    }
  };

  const sendTestPush = async () => {
    try {
      const res = await fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Shattib',
          body: 'Your mobile push notifications are fully configured!'
        })
      });
      if (res.ok) {
        triggerMascot('wink', 'heureux');
      } else {
        alert('Failed to send test push.');
      }
    } catch (err: any) {
      alert('Error sending test push: ' + err.message);
    }
  };

  // User-Scoped Preferences & Cloud Sync (0ms Optimistic UI + Write-Behind Sync)
  const hasHydratedRemoteSettingsRef = useRef(false);
  const isPrefsDirtyRef = useRef(false);
  const lastLocalPrefsUpdateRef = useRef(0);
  const pendingPrefsSyncRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!session) {
      hasHydratedRemoteSettingsRef.current = false;
      return;
    }
    // Prevent Stale Overwrites:
    // While isPrefsDirtyRef.current === true or within 2000ms of any local click,
    // ignore incoming Supabase session fetches so slow network never reverts user's fresh choice!
    if (isPrefsDirtyRef.current || (Date.now() - lastLocalPrefsUpdateRef.current < 2000)) {
      return;
    }

    const uid = session.user?.id;
    if (!uid) return;
    const prefKey = (key: string) => `bloub_prefs_${uid}_${key}`;
    const meta = session.user?.user_metadata || {};

    // 1. Remote Supabase metadata is the single source of truth across devices
    // Check remote first, fallback to user-scoped localStorage, fallback to initial default
    let effectiveTheme = meta.bgTheme || localStorage.getItem(prefKey('bgTheme')) || 'bg-[#080d2a]';
    // One-time switch to the 2026 Paper Notebook redesign (users can pick any old theme again in Settings)
    try {
      // One-time move to the new default model; a choice made after this is kept.
      if (!localStorage.getItem('vt_model_38_v1')) {
        for (const k of ['vibe_todos_gemini_model', 'vibe_gemini_model']) if (localStorage.getItem(k) === 'gemini-3.6-flash') localStorage.setItem(k, 'gemini-3.8-flash');
        localStorage.setItem('vt_model_38_v1', '1');
      }
      if (!localStorage.getItem('vt_paper_redesign_v1')) {
        if (!meta.bgTheme) effectiveTheme = 'bg-[#080d2a]'; // new here: Dark Blue + Simple by default
        localStorage.setItem('vt_paper_redesign_v1', '1');
      }
    } catch {}
    const effectiveShape = meta.mascotShape || localStorage.getItem(prefKey('mascotShape')) || 'squircle';
    const effectiveColor = meta.mascotColor || localStorage.getItem(prefKey('mascotColor')) || 'bleu';
    const effectiveExpr = (meta.mascotExpression || localStorage.getItem(prefKey('mascotExpression')) || 'timide') as ExpressionId;
    const effectiveGaze = meta.mascotGaze || localStorage.getItem(prefKey('mascotGaze')) || 'center';

    let effectiveCat = {};
    if (meta.catSettings) {
      effectiveCat = typeof meta.catSettings === 'string' ? JSON.parse(meta.catSettings) : meta.catSettings;
    } else {
      try {
        const local = localStorage.getItem(prefKey('catSettings'));
        if (local) effectiveCat = JSON.parse(local);
      } catch {}
    }

    const effectiveApiKey = meta.geminiApiKey || localStorage.getItem(prefKey('geminiApiKey')) || '';

    // Apply to React state
    setBgTheme(effectiveTheme);
    setMascotShape(effectiveShape);
    setMascotColor(effectiveColor);
    setMascotExpression(effectiveExpr);
    setMascotGaze(effectiveGaze);
    if (Object.keys(effectiveCat).length > 0) setCatSettings(effectiveCat);
    if (effectiveApiKey) setGeminiApiKey(effectiveApiKey);

    // Save to user-scoped localStorage
    try {
      localStorage.setItem(prefKey('bgTheme'), effectiveTheme);
      localStorage.setItem(prefKey('mascotShape'), effectiveShape);
      localStorage.setItem(prefKey('mascotColor'), effectiveColor);
      localStorage.setItem(prefKey('mascotExpression'), effectiveExpr);
      localStorage.setItem(prefKey('mascotGaze'), effectiveGaze);
      localStorage.setItem(prefKey('catSettings'), JSON.stringify(effectiveCat));
      if (effectiveApiKey) localStorage.setItem(prefKey('geminiApiKey'), effectiveApiKey);
      localStorage.setItem(`bloub_prefs_${uid}`, JSON.stringify({
        bgTheme: effectiveTheme,
        mascotShape: effectiveShape,
        mascotColor: effectiveColor,
        mascotExpression: effectiveExpr,
        mascotGaze: effectiveGaze,
        catSettings: effectiveCat,
        updatedAt: Date.now()
      }));
    } catch {}

    // Mark hydrated so we don't accidentally overwrite remote preferences with blank defaults!
    hasHydratedRemoteSettingsRef.current = true;
  }, [session]);

  // Sync tab visibility without destructive network overwrites
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && session?.user?.id) {
        if (isPrefsDirtyRef.current || (Date.now() - lastLocalPrefsUpdateRef.current < 2000)) {
          return;
        }
        try {
          const uid = session.user.id;
          const prefKey = (key: string) => `bloub_prefs_${uid}_${key}`;
          const savedTheme = localStorage.getItem(prefKey('bgTheme'));
          if (savedTheme && savedTheme !== bgTheme) setBgTheme(savedTheme);
          const savedShape = localStorage.getItem(prefKey('mascotShape'));
          if (savedShape && savedShape !== mascotShape) setMascotShape(savedShape);
          const savedColor = localStorage.getItem(prefKey('mascotColor'));
          if (savedColor && savedColor !== mascotColor) setMascotColor(savedColor);
          const savedGaze = localStorage.getItem(prefKey('mascotGaze'));
          if (savedGaze && savedGaze !== mascotGaze) setMascotGaze(savedGaze);
        } catch {}
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [bgTheme, mascotShape, mascotColor, mascotGaze, session]);

  // Save persistent customization settings (0ms user-scoped localStorage + 400ms debounced Supabase sync)
  useEffect(() => {
    // 0. Synchronous guest / general localStorage write (0ms)
    try {
      localStorage.setItem('vibe_mascotExpression', mascotExpression);
      localStorage.setItem('vibe_mascotShape', mascotShape);
      localStorage.setItem('vibe_mascotColor', mascotColor);
      localStorage.setItem('vibe_mascotGaze', mascotGaze);
      localStorage.setItem('vibe_bgTheme', bgTheme);
      localStorage.setItem('vibe_catSettings', JSON.stringify(catSettings));
    } catch (e) {}

    if (!session || !hasHydratedRemoteSettingsRef.current) return;
    const uid = session.user?.id;
    if (!uid) return;
    const prefKey = (key: string) => `bloub_prefs_${uid}_${key}`;

    // 1. Immediate synchronous user-scoped localStorage write (0ms)
    try {
      localStorage.setItem(prefKey('mascotExpression'), mascotExpression);
      localStorage.setItem(prefKey('mascotShape'), mascotShape);
      localStorage.setItem(prefKey('mascotColor'), mascotColor);
      localStorage.setItem(prefKey('mascotGaze'), mascotGaze);
      localStorage.setItem(prefKey('bgTheme'), bgTheme);
      localStorage.setItem(prefKey('catSettings'), JSON.stringify(catSettings));
      if (geminiApiKey) localStorage.setItem(prefKey('geminiApiKey'), geminiApiKey);
      localStorage.setItem(`bloub_prefs_${uid}`, JSON.stringify({
        mascotExpression,
        mascotShape,
        mascotColor,
        mascotGaze,
        bgTheme,
        catSettings,
        geminiApiKey,
        updatedAt: Date.now()
      }));
    } catch (e) {
      console.warn('[Settings] localStorage write warning:', e);
    }
    
    // 2. Debounced background Supabase sync (400ms delay)
    if (pendingPrefsSyncRef.current) clearTimeout(pendingPrefsSyncRef.current);
    pendingPrefsSyncRef.current = setTimeout(async () => {
      try {
        await supabase.auth.updateUser({
          data: {
            mascotExpression,
            mascotShape,
            mascotColor,
            mascotGaze,
            bgTheme,
            catSettings,
            geminiApiKey,
            prefsUpdatedAt: Date.now()
          }
        });
        isPrefsDirtyRef.current = false;
      } catch (err) {
        console.warn('[Settings] Supabase sync error:', err);
      }
    }, 400);
  }, [mascotExpression, mascotShape, mascotColor, mascotGaze, bgTheme, catSettings, geminiApiKey, session]);

  useEffect(() => {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    const activeTheme = THEMES.find(t => t.id === bgTheme);
    const themeBg = activeTheme ? (activeTheme.bgColor || '#080b14') : '#080b14';
    meta.setAttribute('content', themeBg);
    
    if (bgTheme !== 'minimal') {
      document.documentElement.classList.add('dark');
      document.documentElement.setAttribute('data-theme', bgTheme);
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.removeAttribute('data-theme');
    }

    try {
      const vars = getThemeVariables(bgTheme);
      if (vars) {
        Object.entries(vars).forEach(([prop, val]) => {
          document.documentElement.style.setProperty(prop, val);
        });
        try { localStorage.setItem('vibe_theme_vars', JSON.stringify(vars)); } catch {}
      }
    } catch (e) {
      console.warn('Failed to set theme variables:', e);
    }
  }, [bgTheme, session]);

  useEffect(() => {
    let timeout: NodeJS.Timeout;
    const resetAFK = () => {
      clearTimeout(timeout);
      if (animState === 'sleep') {
        setAnimState('idle');
        setAnimExpression(null);
      }
      timeout = setTimeout(() => {
        setAnimState('sleep');
        setAnimExpression('somnolent');
      }, 15000);
    };
    window.addEventListener('mousemove', resetAFK);
    window.addEventListener('keydown', resetAFK);
    window.addEventListener('touchstart', resetAFK);
    resetAFK();
    return () => {
      window.removeEventListener('mousemove', resetAFK);
      window.removeEventListener('keydown', resetAFK);
      window.removeEventListener('touchstart', resetAFK);
      clearTimeout(timeout);
    };
  }, [animState]);

  const resetToIdle = useCallback((currentState?: StateId) => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    const targetState = currentState ?? animState;
    const durationSec = STATE_BY_ID.get(targetState)?.duration ?? 2.4;
    idleTimerRef.current = setTimeout(() => {
      setAnimState('idle');
      setAnimExpression(null);
    }, durationSec * 1000);
  }, [animState]);

  const triggerMascot = useCallback((state: StateId, expr: ExpressionId, persist?: boolean) => {
    setAnimState(state);
    setAnimExpression(expr);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);

    if (!persist) {
      const durationSec = STATE_BY_ID.get(state)?.duration ?? 2.4;
      idleTimerRef.current = setTimeout(() => {
        setAnimState('idle');
        setAnimExpression(null);
      }, durationSec * 1000);
    }
  }, []);

  const handleSelectNote = async (noteSummary: ObsidianNoteSummary | { note: ObsidianNoteSummary }) => {
    const target = (noteSummary as any)?.note || noteSummary;
    const relPath = target?.relativePath || target?.path || target?.id;
    if (!relPath) {
      console.warn('Cannot select note without relative path:', noteSummary);
      setIsFetchingNote(false);
      return;
    }
    setIsFetchingNote(true);
    recordOpen(relPath);
    triggerMascot('thinking', 'curieux');
    try {
      const res = await fetch('/api/obsidian/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notePath: relPath })
      });
      const data = await res.json();
      if (res.ok && data.note) {
        setSelectedNote(data.note);
        triggerMascot('idle', 'heureux');
      } else {
        triggerMascot('alert', 'mefiant');
        alert('Failed to load note: ' + (data.error || 'Unknown error'));
      }
    } catch (err) {
      console.error(err);
      triggerMascot('alert', 'triste');
    } finally {
      setIsFetchingNote(false);
    }
  };

  const handleUpdateNote = useCallback(async (updatedContent: string) => {
    if (!selectedNote) return;

    const parsed = parseObsidianMarkdown(
      updatedContent,
      selectedNote.relativePath || selectedNote.id,
      selectedNote.absolutePath
    );

    const updatedNote: ParsedObsidianNote = {
      ...selectedNote,
      ...parsed,
      id: selectedNote.id,
      title: selectedNote.title || parsed.title,
      folder: selectedNote.folder || parsed.folder,
      relativePath: selectedNote.relativePath || parsed.relativePath,
      rawContent: updatedContent,
      bodyContent: parsed.bodyContent
    };

    setSelectedNote(updatedNote);

    const notePayload = {
      userId: session?.user?.id,
      notes: [{
        title: updatedNote.title,
        path: (updatedNote as any).path || updatedNote.relativePath || updatedNote.id,
        content: updatedContent,
        folder: updatedNote.folder,
        tags: updatedNote.tags,
        word_count: updatedNote.wordCount || updatedContent.split(/\s+/).length
      }]
    };

    let walId: string | null = null;
    try {
      walId = await recordMutation({
        type: 'UPDATE_NOTE',
        payload: notePayload
      });
    } catch (walErr) {
      console.warn('[OfflineWAL] Failed to record note mutation in handleUpdateNote:', walErr);
    }

    try {
      const res = await fetch('/api/obsidian/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(notePayload)
      });
      if (res.ok && walId) {
        await markMutationSynced(walId);
      } else if (!res.ok && walId) {
        await markMutationFailed(walId, `HTTP ${res.status}`);
      }
    } catch (e: any) {
      console.error('Failed to save note update', e);
      if (walId) {
        await markMutationFailed(walId, e?.message || 'Network error');
      }
    }
  }, [selectedNote, session?.user?.id]);

  const fetchTodos = async () => {
    if (!session) return;
    const res = await fetch('/api/data');
    if (res.status === 401) return;
    const data = await res.json();
    
    // Completed tasks are kept (no more 12-hour auto-delete); the list UI collapses them instead.
    setTodos(data.todos);
    
    let cats = data.categories || [];
    if (!cats.find((c: any) => c.id === 'default')) {
      cats = [{ id: 'default', name: 'General', type: 'todo' as ListType }, ...cats];
    }
    // Merge localStorage fallback types (for when DB column doesn't exist yet)
    const storedTypes = session?.user?.user_metadata?.listTypes || JSON.parse(localStorage.getItem(session?.user?.id + '_listTypes') || '{}');
    cats = cats.map((c: any) => {
      const dbType = c.type === 'study' ? 'study' : undefined;
      const localType = storedTypes[c.id];
      return { ...c, type: (dbType || localType || 'todo') as ListType };
    });
    setCategories(cats);
  };

  useEffect(() => {
    if (session) {
      fetchTodos();
    }
  }, [session]);

  const mutateSeqRef = useRef(0);
  const mutate = async (body: any) => {
    if (!session) return;
    const seq = ++mutateSeqRef.current;

    // Durable Offline WAL logging before network fetch
    const mutationType: MutationType = body?.type?.includes('CATEGORY') ? 'MUTATE_CATEGORY' : 'MUTATE_TODO';
    let walId: string | null = null;
    try {
      walId = await recordMutation({
        type: mutationType,
        payload: body
      });
    } catch (walErr) {
      console.warn('[OfflineWAL] Failed to record mutation in mutate():', walErr);
    }

    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (res.status === 401) return;
      if (!res.ok) {
        if (walId) await markMutationFailed(walId, `HTTP ${res.status}: ${res.statusText}`);
        return;
      }

      if (walId) {
        await markMutationSynced(walId);
      }

      const data = await res.json();
      // A newer edit is already on screen: don't let this older server copy undo it.
      if (seq !== mutateSeqRef.current) return data;
      setTodos(data.todos);
      
      let cats = data.categories || [];
      if (!cats.find((c: any) => c.id === 'default')) {
        cats = [{ id: 'default', name: 'General', type: 'todo' as ListType }, ...cats];
      }
      const storedTypes2 = session?.user?.user_metadata?.listTypes || JSON.parse(localStorage.getItem(session?.user?.id + '_listTypes') || '{}');
      cats = cats.map((c: any) => {
        const dbType = c.type === 'study' ? 'study' : undefined;
        const localType = storedTypes2[c.id];
        return { ...c, type: (dbType || localType || 'todo') as ListType };
      });
      setCategories(cats);
      
      return data;
    } catch (err: any) {
      console.warn('[mutate] Network request failed, mutation queued in offline WAL:', err);
      if (walId) {
        await markMutationFailed(walId, err?.message || 'Network error');
      }
    }
  };

  const addTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isSubmitting) {
      triggerMascot('idle', 'mefiant');
      return;
    }
    setIsSubmitting(true);
    triggerMascot('wide', 'surpris');
    
    const uploadedAttachments: Attachment[] = [];
    if (pendingAttachments.length > 0) {
      for (const att of pendingAttachments) {
        const fileExt = att.file.name.split('.').pop();
        const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
        const { data, error } = await supabase.storage.from('media').upload(fileName, att.file);
        
        if (!error && data) {
          const { data: { publicUrl } } = supabase.storage.from('media').getPublicUrl(fileName);
          uploadedAttachments.push({ type: att.type, url: publicUrl, name: att.file.name });
        }
      }
    }

    await mutate({ 
      type: 'ADD_TODO', 
      text: inputText, 
      categoryId: activeCategory,
      isHabit,
      habitFrequency,
      habitDays,
      attachments: uploadedAttachments
    });
    setInputText('');
    try {
      localStorage.removeItem('todo_input_draft');
    } catch {}
    setPendingAttachments([]);
    setIsHabit(false);
    setHabitDays([]);
    setHabitFrequency(1);
    setShowAddModal(false);
    setIsSubmitting(false);
  };

  const toggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      triggerMascot('idle', 'heureux');
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];
        
        mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };
        
        mediaRecorder.onstop = () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          const file = new File([audioBlob], `voice-note-${Date.now()}.webm`, { type: 'audio/webm' });
          setPendingAttachments(prev => [...prev, { file, type: 'audio' }]);
          stream.getTracks().forEach(t => t.stop());
        };
        
        mediaRecorder.start();
        setIsRecording(true);
        triggerMascot('wide', 'surpris');
      } catch (err) {
        alert('Microphone permission denied.');
      }
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from(e.target.files);
      const newAtts = files.map(file => ({
        file,
        type: file.type.startsWith('video/') ? 'video' as const : 'image' as const,
        previewUrl: URL.createObjectURL(file)
      }));
      setPendingAttachments(prev => [...prev, ...newAtts]);
    }
  };

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatText.trim() || isSubmitting) return;
    setIsSubmitting(true);
    triggerMascot('idle', 'heureux');
    const newId = Date.now().toString();
    // Optimistically add to local state with the correct type
    setCategories(prev => [...prev, { id: newId, name: newCatText.trim(), type: newCatType }]);
    // Persist type to localStorage as fallback
    const storedTypes = session?.user?.user_metadata?.listTypes || JSON.parse(localStorage.getItem(session?.user?.id + '_listTypes') || '{}');
    storedTypes[newId] = newCatType;
    localStorage.setItem(session?.user?.id + '_listTypes', JSON.stringify(storedTypes)); supabase.auth.updateUser({ data: { listTypes: storedTypes } }).catch(console.error);
    await mutate({ 
      type: 'ADD_CATEGORY', 
      name: newCatText.trim(),
      categoryType: newCatType,
      listType: newCatType
    });
    setNewCatText('');
    setNewCatType('todo');
    setIsSubmitting(false);
  };

  const deleteCategory = async (id: string) => {
    if (id === 'default') return;
    if (confirm('Delete this list?')) {
      triggerMascot('idle', 'triste');
      setCategories(categories.filter(c => c.id !== id));
      if (activeCategory === id) setActiveCategory('default');
      await mutate({ type: 'DELETE_CATEGORY', id });
    }
    setListMenuId(null);
  };
  
  const saveCategory = async (id: string) => {
    if (!editingListName.trim() || isSubmitting) return;
    setIsSubmitting(true);
    await mutate({ 
      type: 'UPDATE_CATEGORY', 
      id, 
      name: editingListName.trim(),
      categoryType: editingListType,
      listType: editingListType
    });
    setEditingListId(null);
    setListMenuId(null);
    setIsSubmitting(false);
  };

  const handleCategoryPressIn = (cat: Category) => {
    if (pressTimerRef.current) clearTimeout(pressTimerRef.current);
    pressTimerRef.current = setTimeout(() => {
      setListMenuId(cat.id);
      setEditingListType(cat.type || 'todo');
      triggerMascot('alert', 'curieux');
    }, 500); // 500ms long press
  };

  const handleCategoryPressOut = () => {
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const handleCategoryClick = (cat: Category) => {
    if (listMenuId === cat.id || editingListId === cat.id) return;
    setActiveCategory(cat.id);
    setIsListView(false);
    triggerMascot('alert', 'excite');
  };

  const incrementHabit = async (todo: Todo) => {
    const currentCount = todo.habitCompletedCount || 0;
    const freq = todo.habitFrequency || 1;
    const isNextCompleted = currentCount + 1 >= freq;
    
    // Optimistic UI updates
    const updatedTodos = todos.map(t => t.id === todo.id ? { 
      ...t, 
      habitCompletedCount: todo.completed ? 0 : currentCount + 1,
      completed: todo.completed ? false : isNextCompleted
    } : t);
    setTodos(updatedTodos);

    if (todo.completed) {
      triggerMascot('idle', 'neutre');
    } else if (isNextCompleted) {
      triggerMascot('idle', 'fier');
      setTimeout(() => triggerMascot('idle', 'heureux'), 2500);
    } else {
      triggerMascot('wink', 'heureux');
      resetToIdle();
    }

    await mutate({ 
      type: 'INCREMENT_HABIT', 
      id: todo.id,
      newCount: todo.completed ? 0 : currentCount + 1,
      isCompleted: todo.completed ? false : isNextCompleted
    });
  };

  const toggleTodo = async (id: string, completed: boolean) => {
    const newCompleted = !completed;
    const updatedTodos = todos.map(t => t.id === id ? { ...t, completed: newCompleted } : t);
    setTodos(updatedTodos);

    if (newCompleted) {
      const allDone = updatedTodos.filter(t => t.categoryId === activeCategory).every(t => t.completed);
      if (allDone) {
        triggerMascot('idle', 'fier');
        setTimeout(() => triggerMascot('idle', 'heureux'), 2500);
      } else {
        triggerMascot('wink', 'heureux');
        resetToIdle();
      }
    } else {
      triggerMascot('idle', 'neutre');
    }

    await mutate({ type: 'TOGGLE_TODO', id, completed: newCompleted });
  };

  const deleteTodo = async (id: string) => {
    triggerMascot('comet', 'triste');
    setTodos(todos.filter(t => t.id !== id));
    await mutate({ type: 'DELETE_TODO', id });
    setTimeout(() => triggerMascot('idle', 'neutre'), 2500);
  };

  // Instant edits: update the screen first, then sync (mutate reconciles with the server copy).
  const optimistic = (body: Mutation) => {
    setTodos(prev => applyMutation({ todos: prev, categories }, body).todos);
    return mutate(body);
  };
  const quickAddTodo = (text: string, opts: { dueDate?: string; priority?: Todo['priority'] } = {}) => {
    triggerMascot('wide', 'surpris');
    optimistic({ type: 'ADD_TODO', id: `tmp-${Date.now()}`, text, categoryId: activeTab === 'lists' ? activeCategory : 'default', ...opts });
  };
  const taskActions = useMemo<TaskActions>(() => ({
    onToggle: (t) => (t.isHabit ? incrementHabit(t) : toggleTodo(t.id, t.completed)),
    onDelete: (id) => deleteTodo(id),
    onPriority: (id, priority) => { optimistic({ type: 'SET_PRIORITY', id, priority }); },
    onDue: (id, dueDate) => { optimistic({ type: 'SET_DUE_DATE', id, dueDate }); },
    onUpdate: (id, patch) => { optimistic({ type: 'UPDATE_TODO', id, ...patch }); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [todos, categories, activeCategory]);

  const createList = async (name: string, type: ListType) => {
    const newId = Date.now().toString();
    setCategories(prev => [...prev, { id: newId, name, type }]);
    const storedTypes = session?.user?.user_metadata?.listTypes || JSON.parse(localStorage.getItem(session?.user?.id + '_listTypes') || '{}');
    storedTypes[newId] = type;
    localStorage.setItem(session?.user?.id + '_listTypes', JSON.stringify(storedTypes));
    if (!DEMO) supabase.auth.updateUser({ data: { listTypes: storedTypes } }).catch(console.error);
    await mutate({ type: 'ADD_CATEGORY', name, categoryType: type, listType: type });
  };
  const setListType = async (id: string, type: ListType) => {
    setCategories(prev => prev.map(c => (c.id === id ? { ...c, type } : c)));
    const storedTypes = session?.user?.user_metadata?.listTypes || JSON.parse(localStorage.getItem(session?.user?.id + '_listTypes') || '{}');
    storedTypes[id] = type;
    localStorage.setItem(session?.user?.id + '_listTypes', JSON.stringify(storedTypes));
    if (!DEMO) supabase.auth.updateUser({ data: { listTypes: storedTypes } }).catch(console.error);
    await mutate({ type: 'UPDATE_CATEGORY', id, categoryType: type, listType: type });
  };
  const listActions: ListActions = {
    onOpen: (c) => handleCategoryClick(c),
    onRename: (id, name) => { setCategories(prev => prev.map(c => (c.id === id ? { ...c, name } : c))); mutate({ type: 'UPDATE_CATEGORY', id, name }); },
    onSetType: setListType,
    onDelete: (id) => deleteCategory(id),
    onCreate: createList,
  };

  const paletteCommands = useMemo<Command[]>(() => {
    const go = (tab: typeof activeTab) => () => { setSelectedNote(null); setShowQuizSession(false); setActiveTab(tab); if (tab === 'lists') setIsListView(true); };
    const pages: Command[] = [
      { id: 'p-home', label: 'Today', group: 'Pages', run: go('home') },
      { id: 'p-lib', label: 'Library', group: 'Pages', run: go('library') },
      { id: 'p-quiz', label: 'Study (quiz, flashcards, video)', group: 'Pages', run: go('quizzes') },
      { id: 'p-lists', label: 'All lists', group: 'Pages', keywords: 'tasks todo', run: go('lists') },
      { id: 'p-due', label: 'Due today', group: 'Pages', keywords: 'overdue', run: go('today') },
      { id: 'p-stats', label: 'Progress', group: 'Pages', keywords: 'stats streak', run: go('stats') },
      { id: 'p-set', label: 'Settings', group: 'Pages', keywords: 'theme gemini key language', run: go('settings') },
    ];
    const lists: Command[] = categories.map(c => ({ id: `l-${c.id}`, label: c.name, group: 'Lists', hint: c.type === 'study' ? 'Study' : `${todos.filter(t => t.categoryId === c.id && !t.completed).length} open`,
      run: () => { setSelectedNote(null); setShowQuizSession(false); setActiveTab('lists'); handleCategoryClick(c); } }));
    const docs: Command[] = vaultNotes.map(n => ({ id: `d-${n.id}`, label: n.title, group: 'Documents', hint: n.folder, keywords: (n.tags || []).join(' '),
      run: () => { setActiveTab('library'); setShowQuizSession(false); handleSelectNote(n); } }));
    const tasks: Command[] = todos.filter(t => !t.completed).map(t => ({ id: `t-${t.id}`, label: t.text, group: 'Tasks', hint: categories.find(c => c.id === t.categoryId)?.name,
      run: () => { const c = categories.find(x => x.id === t.categoryId); if (c) { setSelectedNote(null); setActiveTab('lists'); handleCategoryClick(c); } } }));
    return [...pages, ...lists, ...docs, ...tasks];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, todos, vaultNotes]);

  const filteredTodos = todos.filter(t => {
    if (activeTab === 'lists') return t.categoryId === activeCategory;
    if (activeTab === 'today') {
      if (!t.dueDate) return false;
      const due = new Date(t.dueDate);
      const today = new Date();
      return due.toDateString() === today.toDateString() || due < today;
    }
    return false;
  });
  const completedCount = filteredTodos.filter(t => t.completed).length;
  const totalCount = filteredTodos.length;

  const activeCatObj: Category = categories.find(c => c.id === activeCategory) || { id: 'default', name: 'General', type: 'todo' };

  // Reactive Auto-Mood Engine: Adapts mood based on study mode, completion rates & pending tasks
  const computeReactiveMood = useCallback((): ExpressionId => {
    if (!autoMoodEnabled) {
      return (catSettings[activeCategory]?.expression as ExpressionId) || mascotExpression || 'neutre';
    }
    // 1. Inside PDF Reader or Study Workspace -> attentif (Focused)
    if (selectedNote || (!isListView && activeTab === 'lists' && activeCatObj?.type === 'study')) {
      return 'attentif';
    }
    const totalTasks = todos.length;
    const completedTasks = todos.filter(t => t.completed).length;
    const pendingTasks = totalTasks - completedTasks;

    // 2. 100% of Today's tasks completed -> fier (Proud)
    if (totalTasks > 0 && pendingTasks === 0) {
      return 'fier';
    }
    // 3. 0 tasks completed with pending tasks waiting -> curieux
    if (completedTasks === 0 && pendingTasks > 0) {
      return 'curieux';
    }
    // 4. In progress -> heureux / attentif
    if (completedTasks > 0 && pendingTasks > 0) {
      return completedTasks >= pendingTasks ? 'heureux' : 'attentif';
    }
    return 'neutre';
  }, [autoMoodEnabled, selectedNote, isListView, activeTab, activeCatObj?.type, todos, catSettings, activeCategory, mascotExpression]);

  // Fetch Vault Notes for Bento Stats & Study Breakdown
  useEffect(() => {
    if (!session?.user?.id) {
      setVaultNotes([]);
      return;
    }
    if (activeTab === 'stats' || activeTab === 'home' || activeTab === 'quizzes' || activeTab === 'tutor' || activeTab === 'library' || (activeTab === 'lists' && !isListView && activeCatObj?.type === 'study')) {
      const params = new URLSearchParams();
      params.set('userId', session.user.id);
      if (!vaultNotes.length) setVaultLoading(true);
      fetch(`/api/obsidian/notes?${params.toString()}`)
        .then(res => res.json())
        .then(data => {
          if (data?.notes && Array.isArray(data.notes)) {
            setVaultNotes(data.notes);
          } else {
            setVaultNotes([]);
          }
        })
        .catch(err => {
          console.warn('Vault notes fetch for stats/study:', err);
          setVaultNotes([]);
        })
        .finally(() => setVaultLoading(false));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isListView, activeCatObj?.type, session?.user?.id, libManage, libReload]);

  // Study Streak Calculation
  const studyStreak = useMemo(() => {
    const habitStreaks = todos.filter(t => t.isHabit && t.habitStreak).map(t => t.habitStreak || 0);
    const maxHabit = habitStreaks.length > 0 ? Math.max(...habitStreaks) : 0;
    
    const dates = new Set<string>();
    todos.forEach(t => {
      if (t.completed && t.created_at) dates.add(t.created_at.split('T')[0]);
      if (t.habitLastCompleted) dates.add(t.habitLastCompleted.split('T')[0]);
    });
    
    const today = new Date();
    let currentStreak = 0;
    for (let i = 0; i < 90; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const k = d.toISOString().split('T')[0];
      if (dates.has(k)) {
        currentStreak++;
      } else if (i === 0) {
        continue;
      } else {
        break;
      }
    }
    return Math.max(currentStreak, maxHabit);
  }, [todos]);

  // Focus Score (%)
  const focusScore = useMemo(() => {
    if (todos.length === 0) return 100;
    const completed = todos.filter(t => t.completed).length;
    return Math.min(100, Math.round((completed / todos.length) * 100));
  }, [todos]);

  // Vault words indexed
  const totalVaultWords = useMemo(() => {
    return vaultNotes.reduce((acc, n) => acc + (n.wordCount || 0), 0);
  }, [vaultNotes]);

  // Vault PDFs indexed
  const totalVaultPdfs = useMemo(() => {
    return vaultNotes.filter(isPdfDoc).length;
  }, [vaultNotes]);

  // 90-Day (12-Week) Activity Heatmap
  const heatmapData = useMemo(() => {
    const actMap = new Map<string, number>();
    todos.forEach(t => {
      if (t.completed) {
        const d = (t.created_at || new Date().toISOString()).split('T')[0];
        actMap.set(d, (actMap.get(d) || 0) + 1);
      }
      if (t.habitLastCompleted) {
        const d = t.habitLastCompleted.split('T')[0];
        actMap.set(d, (actMap.get(d) || 0) + 1);
      }
    });
    vaultNotes.forEach(n => {
      if (n.lastModifiedMs) {
        const d = new Date(n.lastModifiedMs).toISOString().split('T')[0];
        actMap.set(d, (actMap.get(d) || 0) + 2);
      }
    });

    const today = new Date();
    const days: { date: string; count: number; label: string }[] = [];
    const totalDays = 84; // 12 weeks * 7 days

    for (let i = totalDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateKey = d.toISOString().split('T')[0];
      
      const count = actMap.get(dateKey) || 0;

      days.push({
        date: dateKey,
        count,
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      });
    }

    const weeks: { date: string; count: number; label: string }[][] = [];
    for (let w = 0; w < 12; w++) {
      weeks.push(days.slice(w * 7, (w + 1) * 7));
    }

    const totalContributions = days.reduce((acc, d) => acc + d.count, 0);
    let activeDays = 0;
    let currentStreak = 0;
    let bestStreak = 0;
    days.forEach(d => {
      if (d.count > 0) {
        activeDays++;
        currentStreak++;
        if (currentStreak > bestStreak) bestStreak = currentStreak;
      } else {
        currentStreak = 0;
      }
    });

    return { weeks, totalContributions, activeDays, bestStreak };
  }, [todos, vaultNotes]);

  // Real Vault Documents Progress mapping
  const studyDocs = useMemo(() => {
    if (vaultNotes.length > 0) {
      return vaultNotes.slice(0, 4).map((n) => {
        const words = n.wordCount || 0;
        const wordStr = words >= 1000 ? `${(words / 1000).toFixed(1)}k words` : `${words} words`;
        const pct = Math.min(100, Math.max(10, Math.round((Math.min(words, 2500) / 2500) * 100)));
        return {
          name: n.title.replace(/\.[^/.]+$/, ''),
          words: wordStr,
          pct,
        };
      });
    }
    return [];
  }, [vaultNotes]);

  // XP, Level & Rank
  const { xpTotal, level, levelProgress, xpInLevel } = useMemo(() => {
    const xp = (todos.filter(t => t.completed).length * 50) + (vaultNotes.length * 100) + (studyStreak * 35);
    const lvl = Math.floor(xp / 300) + 1;
    const currentInLevel = xp % 300;
    const progress = Math.round((currentInLevel / 300) * 100);
    return { xpTotal: xp, level: lvl, levelProgress: progress, xpInLevel: currentInLevel };
  }, [todos, vaultNotes, studyStreak]);

  // Motivational message
  const motivationalMessage = useMemo(() => {
    const completed = todos.filter(t => t.completed).length;
    const pending = todos.filter(t => !t.completed).length;
    if (todos.length > 0 && pending === 0) {
      return "All systems clear! You've conquered every objective today. Bloub is thrilled!";
    }
    if (completed > 0 && pending > 0) {
      return "Fantastic rhythm! Keep riding this momentum—your streak is strong!";
    }
    if (completed === 0 && pending > 0) {
      return "One micro-win sets the whole day in motion. Pick a task and let's roll!";
    }
    return "Ready to learn something new? Open your Cloud Vault and start your next session!";
  }, [todos]);
  
  const showListHero = !isListView && activeTab === 'lists';
  const heroShape = showListHero ? getListMascot(activeCatObj, catSettings, mascotShape, mascotColor).shape : mascotShape;
  const heroColor = showListHero ? getListMascot(activeCatObj, catSettings, mascotShape, mascotColor).color : mascotColor;
  
  const isGlobalTarget = settingsTarget === 'global';
  const targetCatObj: Category = categories.find(c => c.id === settingsTarget) || { id: 'default', name: 'General', type: 'todo' };
  const targetShape = isGlobalTarget ? mascotShape : (catSettings[settingsTarget]?.shape || getListMascot(targetCatObj, catSettings, mascotShape, mascotColor).shape);
  const targetColor = isGlobalTarget ? mascotColor : (catSettings[settingsTarget]?.color || getListMascot(targetCatObj, catSettings, mascotShape, mascotColor).color);
  const targetExpr = (isGlobalTarget ? mascotExpression : (catSettings[settingsTarget]?.expression as ExpressionId)) || 'neutral';

  const updateTargetShape = (s: string) => {
    isPrefsDirtyRef.current = true;
    lastLocalPrefsUpdateRef.current = Date.now();
    if (autoMoodEnabled) {
      updateAutoMood(false);
    }
    if (isGlobalTarget) {
      setMascotShape(s);
    } else {
      setCatSettings(prev => ({
        ...prev,
        [settingsTarget]: {
          ...prev[settingsTarget],
          shape: s,
          color: prev[settingsTarget]?.color || targetColor,
          expression: prev[settingsTarget]?.expression || 'neutral'
        }
      }));
    }
    triggerMascot('idle', targetExpr, true);
  };

  const updateTargetColor = (c: string) => {
    isPrefsDirtyRef.current = true;
    lastLocalPrefsUpdateRef.current = Date.now();
    if (autoMoodEnabled) {
      updateAutoMood(false);
    }
    if (isGlobalTarget) {
      setMascotColor(c);
    } else {
      setCatSettings(prev => ({
        ...prev,
        [settingsTarget]: {
          ...prev[settingsTarget],
          shape: prev[settingsTarget]?.shape || targetShape,
          color: c,
          expression: prev[settingsTarget]?.expression || 'neutral'
        }
      }));
    }
    triggerMascot('idle', targetExpr, true);
  };

  const updateTargetExpr = (expr: string) => {
    isPrefsDirtyRef.current = true;
    lastLocalPrefsUpdateRef.current = Date.now();
    if (autoMoodEnabled) {
      updateAutoMood(false);
    }
    if (isGlobalTarget) {
      setMascotExpression(expr as any);
    } else {
      setCatSettings(prev => ({
        ...prev,
        [settingsTarget]: {
          ...prev[settingsTarget],
          shape: prev[settingsTarget]?.shape || targetShape,
          color: prev[settingsTarget]?.color || targetColor,
          expression: expr
        }
      }));
    }
    triggerMascot('idle', expr as any, true);
  };

  const applyTheme = useCallback((themeId: string) => {
    isPrefsDirtyRef.current = true;
    lastLocalPrefsUpdateRef.current = Date.now();
    setBgTheme(themeId);
    try {
      localStorage.setItem('vibe_bgTheme', themeId);
      if (session?.user?.id) {
        localStorage.setItem(`bloub_prefs_${session.user.id}_bgTheme`, themeId);
        const bundleKey = `bloub_prefs_${session.user.id}`;
        const existing = localStorage.getItem(bundleKey);
        const parsed = existing ? JSON.parse(existing) : {};
        localStorage.setItem(bundleKey, JSON.stringify({ ...parsed, bgTheme: themeId, updatedAt: Date.now() }));
      }
      const vars = getThemeVariables(themeId);
      if (vars) {
        Object.entries(vars).forEach(([prop, val]) => {
          document.documentElement.style.setProperty(prop, val);
        });
      }
      const activeTheme = THEMES.find(t => t.id === themeId);
      if (activeTheme?.bgColor) {
        document.body.style.backgroundColor = activeTheme.bgColor;
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', activeTheme.bgColor);
      }
      document.documentElement.setAttribute('data-theme', themeId);
    } catch (e) {
      console.warn('Failed to apply theme immediately:', e);
    }
  }, [session]);

  const filteredThemes = useMemo(() => {
    return THEMES.filter(t => themeCategory === 'All' || t.category === themeCategory);
  }, [themeCategory]);

  // Theme Logic
  // User requested ONLY dark themes. bgTheme is a hex color (e.g. bg-[#1e1e2e]), 
  // so we use generic dark glassy translucent styles that overlay nicely on ANY hex color.
  const isDark = true; 
    
    const tc = {
      card: 'bg-zinc-950/40 border border-white/10 hover:border-white/20 active:scale-[0.99] transition-all text-zinc-100',
      cardMuted: 'bg-zinc-950/20 border-white/5 text-zinc-400',
      nav: 'bg-zinc-950/80 border-t border-white/10 backdrop-blur-xl',
      input: 'bg-zinc-950/60 border-white/10 text-zinc-100 placeholder-zinc-500 focus:border-white/25'
    };

  const t = {
    textPrimary: 'text-zinc-100',
    textSecondary: 'text-zinc-400',
    textMuted: 'text-zinc-400',
    card: tc.card,
    cardMuted: tc.cardMuted,
    input: tc.input,
    nav: tc.nav,
    iconCircle: 'bg-zinc-900 border border-white/10 text-zinc-300',
    pillActive: 'bg-zinc-800 border-white/20 text-white shadow-sm',
    pillInactive: 'bg-zinc-900/60 border-white/10 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80'
  };

  if (loadingAuth) {
    // Server and first client render must match: nothing here may depend on localStorage.
    return <div className="vs-boot" aria-busy="true"><AppLogo size={48} /></div>;
  }

  if (!session) {
    return (
      <div className="pn-desk min-h-screen w-full bg-[#F8FAFC] text-[#0F172A] flex items-center justify-center p-4 relative overflow-hidden font-sans select-none">
        {/* Soft Ambient Radial Halo */}
        <div 
          className="fixed top-0 left-1/2 -translate-x-1/2 w-[650px] max-w-[100vw] h-[360px] rounded-full blur-[140px] pointer-events-none opacity-40 -z-0 bg-gradient-to-b from-indigo-100/70 to-transparent"
        />

        <motion.div 
          initial={{ y: 16, opacity: 0 }} 
          animate={{ y: 0, opacity: 1 }} 
          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="pn-cover w-full max-w-md bg-white border border-slate-200/80 shadow-[0_20px_50px_rgba(15,23,42,0.08)] rounded-3xl p-8 relative z-10 text-center flex flex-col items-center"
        >
          <div className="pn-brand">
            <AppLogo size={76} />
            <h1 className="pn-cover-title"><Wordmark height={54} /><span className="sr-only">Shattib</span></h1>
            <p className="pn-brand-latin">Shattib</p>
          </div>
          
          {authStep === 'email' ? (
            <p className="text-sm text-slate-500 mt-1.5 mb-6 text-center leading-relaxed">
              Sign in to keep your notes, PDFs and tasks in sync across your devices.
            </p>
          ) : (
            <div className="text-center mt-1.5 mb-5 space-y-1.5">
              <p className="text-xs text-slate-500">Enter the verification code sent to</p>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs text-slate-700">
                <span className="font-mono text-[11px] font-semibold">{authEmail}</span>
                <button 
                  type="button" 
                  onClick={() => { setAuthStep('email'); setAuthOtpCode(''); setAuthError(null); }} 
                  className="text-slate-400 hover:text-slate-700 transition-colors ml-0.5"
                  title="Change email"
                >
                  <Edit2 size={11} />
                </button>
              </div>
            </div>
          )}

          {/* Feedback Error Alert */}
          {authError && (
            <div role="alert" className="auth-error w-full mb-4 px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2 text-left animate-in fade-in duration-150">
              <AlertCircle size={15} className="shrink-0" />
              <span className="leading-snug">{authError}</span>
            </div>
          )}

          {authStep === 'email' ? (
            /* Step 1: Sleek Email Input Form */
            <form onSubmit={handleSendOtp} className="w-full space-y-3.5">
              <div className="relative w-full">
                <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="email"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                  disabled={authLoading}
                  className="pn-line w-full py-3.5 pl-10 pr-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-600 focus:bg-white focus:ring-2 focus:ring-indigo-600/20 outline-none text-sm placeholder:text-slate-400 transition-all font-sans"
                />
              </div>

              {/* Remember this device toggle */}
              <label className="flex items-center gap-2.5 px-1 py-0.5 cursor-pointer select-none group">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setRememberDevice(val);
                    try {
                      localStorage.setItem('vibe_remember_device', val ? 'true' : 'false');
                      if (!val) localStorage.removeItem('vibe_remembered_email');
                    } catch {}
                  }}
                  className="sr-only"
                />
                <div className={`w-4 h-4 rounded-md border flex items-center justify-center transition-all ${
                  rememberDevice 
                    ? 'bg-slate-900 border-slate-900 text-white' 
                    : 'bg-slate-50 border-slate-300 group-hover:border-slate-400 text-transparent'
                }`}>
                  <Check size={12} strokeWidth={3} />
                </div>
                <span className="text-xs text-slate-600 group-hover:text-slate-900 transition-colors">
                  Remember this device
                </span>
              </label>

              <button
                type="submit"
                disabled={authLoading || !authEmail.trim()}
                className="pn-stamp w-full py-3.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl shadow-sm transition-all duration-150 active:scale-[0.98] flex items-center justify-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <KeyRound size={16} />
                <span>{authLoading ? 'Sending Login Code...' : 'Send Login Code'}</span>
              </button>

              <div className="flex items-center gap-3 my-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">or</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <button 
                type="button"
                onClick={() => {
                  try {
                    localStorage.setItem('vibe_remember_device', rememberDevice ? 'true' : 'false');
                  } catch {}
                  supabase.auth.signInWithOAuth({ 
                    provider: 'google', 
                    options: { 
                      redirectTo: `${window.location.origin}/api/auth/callback`, 
                      queryParams: { prompt: 'select_account' } 
                    } 
                  });
                }} 
                className="pn-plain w-full py-3 px-4 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-medium py-3 rounded-xl flex items-center justify-center gap-2.5 text-sm transition-all duration-150 shadow-sm active:scale-[0.98]"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/><path fill="none" d="M1 1h22v22H1z"/></svg>
                Continue with Google
              </button>
            </form>
          ) : (
            /* Step 2: Segmented PIN Verification Form */
            <form onSubmit={handleVerifyOtp} className="w-full space-y-4 animate-in fade-in zoom-in-95 duration-200">
              {/* 8-digit code: fixed boxes in two groups of four, so nothing jumps while typing or pasting */}
              <div className="relative flex justify-center py-1">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={12}
                  autoFocus
                  value={authOtpCode}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/[^0-9]/g, '').slice(0, 8);
                    setAuthOtpCode(clean);
                    if (otpDebounceRef.current) clearTimeout(otpDebounceRef.current);
                    if (clean.length === 8) verifyWithFallback(clean);
                  }}
                  onPaste={(e) => {
                    const clean = e.clipboardData.getData('text').replace(/[^0-9]/g, '').slice(0, 8);
                    if (!clean) return;
                    e.preventDefault();
                    setAuthOtpCode(clean);
                    if (clean.length === 8) verifyWithFallback(clean);
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-text z-10"
                  aria-label="8-digit verification code"
                />
                <div className="otp-cells" aria-hidden>
                  {Array.from({ length: 8 }).map((_, idx) => {
                    const digit = authOtpCode[idx];
                    const isCurrent = idx === authOtpCode.length;
                    return (
                      <Fragment key={idx}>
                        {idx === 4 && <span className="otp-sep" />}
                        <div className={`otp-cell ${digit ? 'is-filled' : isCurrent ? 'is-current' : ''}`}>
                          {digit || (isCurrent ? <span className="otp-caret" /> : '')}
                        </div>
                      </Fragment>
                    );
                  })}
                </div>
              </div>

              {/* Direct Magic Link Helper Note */}
              <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500 pt-0.5">
                <ExternalLink size={13} className="text-indigo-600 shrink-0" />
                <span>Or use the sign-in link in the email</span>
              </div>

              {/* Remember this device toggle */}
              <label className="flex items-center justify-center gap-2.5 py-0.5 cursor-pointer select-none group">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setRememberDevice(val);
                    try {
                      localStorage.setItem('vibe_remember_device', val ? 'true' : 'false');
                      if (!val) localStorage.removeItem('vibe_remembered_email');
                    } catch {}
                  }}
                  className="sr-only"
                />
                <div className={`w-4 h-4 rounded-md border flex items-center justify-center transition-all ${
                  rememberDevice 
                    ? 'bg-slate-900 border-slate-900 text-white' 
                    : 'bg-slate-50 border-slate-300 group-hover:border-slate-400 text-transparent'
                }`}>
                  <Check size={12} strokeWidth={3} />
                </div>
                <span className="text-xs text-slate-600 group-hover:text-slate-900 transition-colors">
                  Remember this device
                </span>
              </label>

              {/* Primary Verify Button */}
              <button
                type="submit"
                disabled={authLoading || authOtpCode.length < 8}
                className="pn-stamp w-full py-3.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl shadow-sm transition-all duration-150 active:scale-[0.98] flex items-center justify-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ShieldCheck size={16} />
                <span>{authLoading ? 'Verifying Code...' : 'Verify & Sign In'}</span>
              </button>

              {/* Footer Navigation */}
              <div className="flex items-center justify-between text-xs pt-1 px-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthStep('email');
                    setAuthOtpCode('');
                    setAuthError(null);
                  }}
                  className="text-slate-500 hover:text-slate-900 transition-colors flex items-center gap-1 font-medium"
                >
                  <ArrowLeft size={13} />
                  <span>Different email</span>
                </button>

                <button
                  type="button"
                  disabled={authCooldown > 0 || authLoading}
                  onClick={() => handleSendOtp()}
                  className="auth-resend hover:underline disabled:no-underline transition-colors font-medium"
                >
                  {authCooldown > 0 ? `Resend in ${authCooldown}s` : 'Resend code'}
                </button>
              </div>
            </form>
          )}

          <button 
            onClick={() => setShowDownloadMenu(true)} 
            className="mt-5 w-full py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 font-medium text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-50 border border-slate-200 transition-all duration-150 active:scale-[0.98]"
          >
            <Download size={13} />
            <span>Download App (APK / Windows)</span>
          </button>
        </motion.div>

        {/* Download Menu Modal (Login Page) */}
        {showDownloadMenu && (
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-6 text-left"
            onClick={() => setShowDownloadMenu(false)}
          >
            <div 
              className="rounded-3xl p-7 max-w-sm w-full shadow-2xl animate-pop-in bg-zinc-950 border border-white/10 text-zinc-100"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-bold text-white">Download Shattib</h2>
                <button 
                  onClick={() => setShowDownloadMenu(false)} 
                  className="p-1.5 rounded-full bg-white/5 text-zinc-400 hover:text-white"
                >
                  <X size={18}/>
                </button>
              </div>
              
              <div className="space-y-3 pt-2">
                {/* Android APK Download Option */}
                <a 
                  href="/downloads/Todos.apk" 
                  download="Todos.apk"
                  className="w-full flex items-center justify-between py-3 px-4 rounded-2xl border transition-all font-semibold text-sm bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10"
                >
                  <span className="flex items-center gap-2">
                    <Smartphone size={18} className="text-emerald-400" />
                    Android Installer (APK)
                  </span>
                  <Download size={14} className="opacity-60" />
                </a>

                {/* Windows Setup Installer Option */}
                <a 
                  href="/downloads/VibeTodosSetup.exe" 
                  download="VibeTodosSetup.exe"
                  className="w-full flex items-center justify-between py-3 px-4 rounded-2xl border transition-all font-semibold text-sm bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10"
                >
                  <span className="flex items-center gap-2">
                    <Monitor size={18} className="text-blue-400" />
                    <span className="text-left">
                      Windows Setup Installer (EXE)
                      <span className="block text-[10px] font-normal text-zinc-400">Installs app, creates desktop & start menu shortcuts</span>
                    </span>
                  </span>
                  <Download size={14} className="opacity-60" />
                </a>

                {/* Web App PWA Installer Option */}
                <button 
                  onClick={() => {
                    setShowDownloadMenu(false);
                    setShowInstallGuide(true);
                  }}
                  className="w-full flex items-center justify-between py-3 px-4 rounded-2xl border transition-all font-semibold text-sm text-left bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10"
                >
                  <span className="flex items-center gap-2">
                    <Smartphone size={18} className="text-purple-400" />
                    Install Web App (PWA Guide)
                  </span>
                  <ChevronRight size={14} className="opacity-60" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PWA Install Guide Modal (Login Page) */}
        {showInstallGuide && (
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-6 text-left"
            onClick={() => setShowInstallGuide(false)}
          >
            <div 
              className="rounded-3xl p-7 max-w-sm w-full shadow-2xl animate-pop-in bg-zinc-950 border border-white/10 text-zinc-100"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-lg font-bold text-white">Install Web App (PWA)</h2>
                <button 
                  onClick={() => setShowInstallGuide(false)} 
                  className="p-1.5 rounded-full bg-white/5 text-zinc-400 hover:text-white"
                >
                  <X size={18}/>
                </button>
              </div>

              <div className="space-y-5">
                <div className="flex gap-3 items-start">
                  <Smartphone size={20} className="text-blue-400 mt-1 flex-shrink-0" />
                  <div>
                    <h4 className="font-semibold text-zinc-200">iPhone & iPad (Safari)</h4>
                    <p className="text-xs text-zinc-400 mt-0.5">Tap the share icon <span className="font-semibold text-white">&ldquo;Share&rdquo;</span> at the bottom of Safari, and select <span className="font-semibold text-white">&ldquo;Add to Home Screen&rdquo;</span>.</p>
                  </div>
                </div>

                <div className="flex gap-3 items-start">
                  <Smartphone size={20} className="text-emerald-400 mt-1 flex-shrink-0" />
                  <div>
                    <h4 className="font-semibold text-zinc-200">Android / Chrome / Brave</h4>
                    <p className="text-xs text-zinc-400 mt-0.5">Tap the menu dots in the top-right and select <span className="font-semibold text-white">&ldquo;Install App&rdquo;</span> or <span className="font-semibold text-white">&ldquo;Add to Home Screen&rdquo;</span>.</p>
                  </div>
                </div>

                <div className="flex gap-3 items-start">
                  <Monitor size={20} className="text-purple-400 mt-1 flex-shrink-0" />
                  <div>
                    <h4 className="font-semibold text-zinc-200">Firefox / Other Browsers</h4>
                    <p className="text-xs text-zinc-400 mt-0.5">Look for the install or download icon in the URL search bar, or use Chrome/Brave/Edge to install as a desktop shortcut.</p>
                  </div>
                </div>
              </div>
              
              <button 
                onClick={() => setShowInstallGuide(false)} 
                className="mt-6 w-full bg-[var(--theme-primary,#3b82f6)] hover:brightness-110 text-white font-semibold py-3.5 rounded-2xl shadow-md transition-all active:scale-95"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const closeReader = () => { setShowQuizSession(false); setSelectedNote(null); };
  const studyReader = selectedNote ? (
    showQuizSession ? (
      <div className="vs-reader h-full flex flex-col flex-1 min-h-0 overflow-hidden border border-[var(--theme-border)] bg-[var(--theme-surface)] animate-in">
        <div className="px-4 py-3 border-b border-[var(--theme-border)] flex items-center gap-3 shrink-0">
          <button onClick={closeReader} className="vs-btn"><ArrowLeft size={14} /> {locale === 'ar' ? 'رجوع' : 'Back'}</button>
          <h3 className="text-sm font-semibold truncate">{selectedNote.title}</h3>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 w-full h-full min-h-0 divide-y lg:divide-y-0 lg:divide-x divide-[var(--theme-border)] overflow-hidden">
          {quizBookOpen && (<div className="lg:col-span-7 h-full flex flex-col p-2 sm:p-4 overflow-hidden min-h-0">
            <NoteViewer note={selectedNote} isDark={isDark} isLoading={isFetchingNote} hideTopHeader={true} apiKey={geminiApiKey} triggerMascot={triggerMascot} onUpdateNote={handleUpdateNote} mascotShape={mascotShape} mascotColor={mascotColor} />
          </div>)}
          <div className={`${quizBookOpen ? 'lg:col-span-5' : 'lg:col-span-12 qz-closed-book'} h-full flex flex-col overflow-hidden min-h-0`}>
            <StudyPanel initialTool={studyTool} note={selectedNote} apiKey={geminiApiKey} isDark={isDark} bookOpen={quizBookOpen} onBookOpenChange={setQuizBookOpen} onOpenSource={openSourcePage} onClose={() => setShowQuizSession(false)} triggerMascot={triggerMascot} />
          </div>
        </div>
      </div>
    ) : (
      <div className="animate-in h-full flex flex-col flex-1 min-h-0">
        <NoteViewer note={selectedNote} isDark={isDark} isLoading={isFetchingNote} apiKey={geminiApiKey} triggerMascot={triggerMascot} mascotShape={mascotShape} mascotColor={mascotColor}
          onClose={closeReader} onStartQuiz={() => setShowQuizSession(true)} onUpdateNote={handleUpdateNote}
          onWikilinkClick={async (target) => {
            try {
              setIsFetchingNote(true);
              const res = await fetch(`/api/obsidian/search?q=${encodeURIComponent(target)}`);
              const data = await res.json();
              if (data.results && data.results.length > 0) handleSelectNote(data.results[0].note || data.results[0]);
              else setIsFetchingNote(false);
            } catch { setIsFetchingNote(false); }
          }} />
      </div>
    )
  ) : null;

  const vsHour = new Date().getHours();
  const vsGreeting = locale === 'ar' ? (vsHour < 12 ? 'صباح الخير' : 'مساء الخير') : (vsHour < 12 ? 'Good morning' : vsHour < 18 ? 'Good afternoon' : 'Good evening');
  const vsToday = new Date().toISOString().split('T')[0];
  const vsDue = todos.filter(td => !td.completed && (td.isHabit || (td.dueDate && td.dueDate <= vsToday)))
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')).slice(0, 6);
  const vsOverdue = todos.filter(td => !td.completed && !td.isHabit && td.dueDate && td.dueDate < vsToday).length;
  const vsRecent = [...vaultNotes].sort((a, b) => (b.lastModifiedMs || 0) - (a.lastModifiedMs || 0)).slice(0, 4);
  const vsWeek = heatmapData.weeks.flat().slice(-7);
  const vsWeekMax = Math.max(1, ...vsWeek.map(d => d.count));
  const vsWords = vaultNotes.reduce((sum, n) => sum + (n.wordCount || 0), 0);
  const libMove = async (n: ObsidianNoteSummary, folder: string) => {
    const uid = session?.user?.id; if (!uid) return;
    const before = n.folder;
    setVaultNotes(list => list.map(x => x.id === n.id ? { ...x, folder } : x));
    try { await moveDocument(n, folder, uid); setLibToast(`Moved to ${folder}`); }
    catch (err: any) { setVaultNotes(list => list.map(x => x.id === n.id ? { ...x, folder: before } : x)); setLibToast(`Couldn't move it: ${err.message || 'try again'}`); }
  };
  const libDelete = (n: ObsidianNoteSummary) => {
    const uid = session?.user?.id; if (!uid) return;
    setLibConfirm(null);
    setLibHidden(h => [...h, n.id]);
    if (libUndo) clearTimeout(libUndo.timer);
    // Nothing is removed until the undo window closes; closing the tab before then keeps the file.
    const timer = setTimeout(async () => {
      setLibUndo(u => (u && u.note.id === n.id ? null : u));
      try { await deleteDocument(n, uid); setVaultNotes(list => list.filter(x => x.id !== n.id)); }
      catch (err: any) { setLibToast(`Couldn't delete it: ${err.message || 'try again'}`); }
      finally { setLibHidden(h => h.filter(id => id !== n.id)); }
    }, 6000);
    setLibUndo({ note: n, timer });
  };
  const libUndoDelete = () => {
    if (!libUndo) return;
    clearTimeout(libUndo.timer);
    setLibHidden(h => h.filter(id => id !== libUndo.note.id));
    setLibUndo(null);
  };
  const libUpload = async (files: File[]) => {
    const uid = session?.user?.id; if (!uid || !files.length) return;
    const folder = libFolder === 'all' ? 'Documents' : libFolder;
    setLibBusy(`Uploading ${files.length === 1 ? files[0].name : files.length + ' files'}…`);
    try {
      const res = await uploadDocuments(files, { userId: uid, folder, existing: vaultNotes, onProgress: p => p.total > 1 && p.current && setLibBusy(`Uploading ${p.done + 1} of ${p.total}: ${p.current}`) });
      setLibReload(n => n + 1);
      setLibToast(res.failed.length ? `${res.added} uploaded. Couldn't upload ${res.failed.map(f => f.name).join(', ')}: ${res.failed[0].error}` : `${res.added === 1 ? 'Uploaded' : `Uploaded ${res.added} files`} to ${folder}`);
    } finally { setLibBusy(''); }
  };
  const libSync = async (fileList?: FileList) => {
    const uid = session?.user?.id; if (!uid) return;
    if (!fileList && !(window as any).showDirectoryPicker) { libDirRef.current?.click(); return; }
    setLibBusy('Syncing your vault…');
    try {
      const progress = (p: any) => p?.totalCount && setLibBusy(`Syncing ${p.uploadedCount || 0} of ${p.totalCount} notes…`);
      if (fileList) await syncNotesFromFileList(fileList, uid, progress); else await pickAndSyncObsidianVault(uid, progress);
      setLibReload(n => n + 1); setLibToast('Vault synced');
    } catch (err: any) { if (err?.name !== 'AbortError') setLibToast(`Sync stopped: ${err?.message || 'try again'}`); }
    finally { setLibBusy(''); }
  };
  const libCreateFolder = (name: string) => {
    const uid = session?.user?.id; const f = cleanFolderName(name); if (!uid || !f) return;
    const next = [...libSavedFolders, f]; setLibSavedFolders(next); saveFolders(uid, next); setLibFolder(f); setLibToast(`Folder “${f}” created. Upload or move documents into it.`);
  };
  const libRenameFolder = async (from: string, to: string) => {
    const uid = session?.user?.id; const t = cleanFolderName(to); if (!uid || !t || t === from) return;
    setLibBusy(`Renaming ${from}…`);
    try {
      await renameFolder(vaultNotes, from, t, uid);
      const next = libSavedFolders.map(f => (f === from || f.startsWith(from + '/') ? t + f.slice(from.length) : f)); setLibSavedFolders(next); saveFolders(uid, next);
      setVaultNotes(list => list.map(n => { const f = n.folder || 'Root'; return f === from || f.startsWith(from + '/') ? { ...n, folder: t + f.slice(from.length) } : n; }));
      if (libFolder === from) setLibFolder(t);
      setLibToast(`Renamed to ${t}`);
    } catch (err: any) { setLibToast(`Couldn't rename: ${err?.message || 'try again'}`); setLibReload(n => n + 1); }
    finally { setLibBusy(''); }
  };
  const libRemoveFolder = (name: string) => {
    const uid = session?.user?.id; if (!uid) return;
    const next = libSavedFolders.filter(f => f !== name); setLibSavedFolders(next); saveFolders(uid, next); if (libFolder === name) setLibFolder('all');
  };
  const libRename = async (n: ObsidianNoteSummary, title: string) => {
    const uid = session?.user?.id; if (!uid) return;
    const before = n.title; setVaultNotes(list => list.map(x => x.id === n.id ? { ...x, title } : x));
    try { await renameDocument(n, title, uid); } catch (err: any) { setVaultNotes(list => list.map(x => x.id === n.id ? { ...x, title: before } : x)); setLibToast(`Couldn't rename: ${err?.message || 'try again'}`); }
  };
  const libTogglePin = async (n: ObsidianNoteSummary) => {
    const uid = session?.user?.id; if (!uid) return;
    const before = n.tags; const tags = isPinned(n) ? (n.tags || []).filter(t => t !== 'pinned') : [...(n.tags || []), 'pinned'];
    setVaultNotes(list => list.map(x => x.id === n.id ? { ...x, tags } : x));
    try { await setDocumentTags(n, tags, uid); } catch (err: any) { setVaultNotes(list => list.map(x => x.id === n.id ? { ...x, tags: before } : x)); setLibToast(`Couldn't pin it: ${err?.message || 'try again'}`); }
  };
  const libSetIcon = async (n: ObsidianNoteSummary, icon: string) => {
    const uid = session?.user?.id; if (!uid) return;
    const before = n.tags; const tags = [...visibleTags(n), ...(icon ? [`icon:${icon}`] : [])];
    setVaultNotes(list => list.map(x => x.id === n.id ? { ...x, tags } : x));
    try { await setDocumentIcon(n, icon, uid); } catch (err: any) { setVaultNotes(list => list.map(x => x.id === n.id ? { ...x, tags: before } : x)); setLibToast(`Couldn't change the icon: ${err?.message || 'try again'}`); }
  };
  const vsIsPdf = isPdfDoc;
  function openSourcePage(path: string, page: number) {
    const n = vaultNotes.find(x => x.relativePath === path);
    if (!n) return;
    setReaderPage([n.id, n.relativePath], page);
    vsOpen(n, 'library');
  }
  const vsOpen = (n: ObsidianNoteSummary, tab: 'library' | 'quizzes', quiz = false) => { setActiveTab(tab); setShowQuizSession(quiz); setStudyTool(undefined); handleSelectNote(n); };
  const vsCatName = (id?: string) => categories.find(c => c.id === id)?.name || '';
  const vsDocRow = (n: ObsidianNoteSummary, tab: 'library' | 'quizzes', quiz = false) => (
    <button key={n.id} className="vs-row" onClick={() => vsOpen(n, tab, quiz)}>
      <FileText size={24} strokeWidth={1.6} className={`vs-doc-line ${vsIsPdf(n) ? 'is-pdf' : ''}`} aria-label={vsIsPdf(n) ? 'PDF' : 'Note'} />
      <span className="vs-row-main"><span className="vs-row-title">{n.title}</span>
        <span className="vs-row-sub">{[n.folder, n.wordCount ? tr(`${n.wordCount.toLocaleString()} words`, `${n.wordCount.toLocaleString()} كلمة`) : '', n.lastModifiedMs ? new Date(n.lastModifiedMs).toLocaleDateString(locale === 'ar' ? 'ar' : 'en-GB', { day: 'numeric', month: 'short' }) : ''].filter(Boolean).join(' · ')}</span></span>
      <span className="vs-row-act">{quiz ? (locale === 'ar' ? 'ادرس' : 'Study') : (locale === 'ar' ? 'فتح' : 'Open')}</span>
    </button>
  );

  return (
    <div className={`vs-app ${selectedNote ? 'vs-reading' : ''} min-h-screen w-full bg-[var(--theme-bg,#080b14)] font-sans text-white relative overflow-x-hidden`}>
      {/* Desktop sidebar (Notion-style); phones use the bottom tab bar */}
      <aside className="vs-side" aria-label="Main">
        <div className="vs-side-brand">
          <AppLogo size={26} />
          <Wordmark height={22} className="vs-side-word" />
        </div>
        <button className="vs-side-search" onClick={() => window.dispatchEvent(new Event('vs:palette'))}>
          <Search size={15} /><span>{locale === 'ar' ? 'بحث' : 'Search'}</span><kbd>Ctrl K</kbd>
        </button>
        <nav className="vs-side-nav">
          {([
            ['home', <Clock key="i" size={16} />, locale === 'ar' ? 'اليوم' : 'Today'],
            ['library', <LibraryIcon key="i" size={16} />, locale === 'ar' ? 'المكتبة' : 'Library'],
            ['quizzes', <Sparkles key="i" size={16} />, locale === 'ar' ? 'دراسة' : 'Study'],
            ['tutor', <GraduationCap key="i" size={16} />, locale === 'ar' ? 'المدرّس' : 'Tutor'],
            ['lists', <ListTodo key="i" size={16} />, locale === 'ar' ? 'المهام' : 'Tasks'],
            ['stats', <BarChart3 key="i" size={16} />, locale === 'ar' ? 'التقدم' : 'Progress'],
          ] as const).map(([id, icon, label]) => (
            <button key={id} className={`vs-side-item ${activeTab === id || (id === 'lists' && activeTab === 'today') ? 'is-on' : ''}`}
              onClick={() => { setSelectedNote(null); setShowQuizSession(false); if (id === 'lists') setIsListView(true); setActiveTab(id); }}>
              {icon}<span>{label}</span>
              {id === 'lists' && todos.filter(td => !td.completed).length > 0 && <em>{todos.filter(td => !td.completed).length}</em>}
            </button>
          ))}
        </nav>
        <div className="vs-side-label">{locale === 'ar' ? 'القوائم' : 'Lists'}</div>
        <nav className="vs-side-nav vs-side-scroll">
          {categories.map(c => (
            <button key={c.id} className={`vs-side-item ${activeTab === 'lists' && !isListView && activeCategory === c.id ? 'is-on' : ''}`}
              onClick={() => { setSelectedNote(null); setShowQuizSession(false); setActiveTab('lists'); handleCategoryClick(c); }}>
              {c.type === 'study' ? <BookOpen size={16} /> : <CheckSquare size={16} />}<span>{c.name}</span>
            </button>
          ))}
          <button className="vs-side-item is-muted" onClick={() => { setSelectedNote(null); setActiveTab('lists'); setIsListView(true); }}>
            <Plus size={16} /><span>{locale === 'ar' ? 'قائمة جديدة' : 'New list'}</span>
          </button>
        </nav>
        <div className="vs-side-foot">
          <button className={`vs-side-item ${activeTab === 'settings' ? 'is-on' : ''}`} onClick={() => { setSelectedNote(null); setActiveTab('settings'); }}>
            <Settings size={16} /><span>{locale === 'ar' ? 'الإعدادات' : 'Settings'}</span>
          </button>
          {session?.user?.email && <p className="vs-side-user">{session.user.email}</p>}
        </div>
      </aside>

      {/* Ambient Top Aura Glow */}
      <div 
        className="fixed top-0 left-1/2 -translate-x-1/2 w-[720px] max-w-[100vw] h-[380px] rounded-full blur-[120px] pointer-events-none opacity-25 sm:opacity-35 transition-all duration-700 -z-0"
        style={{ background: 'radial-gradient(circle, var(--theme-primary,#3b82f6) 0%, transparent 70%)' }}
      />
      <main className={`w-full ${selectedNote ? 'max-w-[100vw] px-0 md:px-4' : (!isListView && activeTab === 'lists' && activeCatObj?.type === 'study') ? 'max-w-[100vw] px-2 sm:px-6' : (activeTab === 'home' || activeTab === 'library' || activeTab === 'quizzes') ? 'max-w-5xl px-4 pb-28' : (activeTab === 'settings' ? 'max-w-5xl px-4 pb-28' : activeTab === 'stats' ? 'max-w-5xl mx-auto px-4 md:px-8 pt-6 pb-28' : 'max-w-5xl px-4 pb-28')} mx-auto ${selectedNote ? 'h-[100dvh] max-h-[100dvh] overflow-hidden' : 'min-h-[100dvh] pb-24'} flex flex-col relative transition-all duration-500`}>
        {/* Header */}
        {(activeTab === 'lists' || activeTab === 'today') && !selectedNote && (
          <header className="pt-6 pb-2 px-6 relative z-30 transition-colors duration-500">
            {activeTab === 'lists' && isListView ? (
              <div className="vs-head tk-head">
                <div className="min-w-0">
                  <h1 className="vs-h1">{locale === 'ar' ? 'القوائم' : 'Lists'}</h1>
                  <p className="vs-lede"><b>{todos.filter(x => !x.completed).length}</b>{tr(' open across ', ' مفتوحة في ')}<b>{categories.length}</b>{tr(' lists', ' قوائم')}</p>
                </div>
              </div>
            ) : (
              /* Header inside one list, or Today */
              <div className="vs-head tk-head">
                <div className="min-w-0">
                  {!isListView && activeTab === 'lists' && (
                    <button className="tk-back" onClick={() => { setIsListView(true); setShowStudyExplorer(false); }}>
                      <ArrowLeft size={14} /> {tr('All lists', 'كل القوائم')}
                    </button>
                  )}
                  <h1 className="vs-h1">{activeTab === 'lists' ? activeCatObj?.name : tr('Today', 'اليوم')}</h1>
                  <p className="vs-lede">
                    {!isListView && activeTab === 'lists' && activeCatObj?.type === 'study'
                      ? tr('Study workspace', 'مساحة دراسة')
                      : totalCount ? <><b>{completedCount}</b>{tr(' of ', ' من ')}<b>{totalCount}</b>{tr(' done', ' منجزة')}</> : tr('No tasks yet', 'لسا ما في مهام')}
                  </p>
                  {totalCount > 0 && !(activeTab === 'lists' && activeCatObj?.type === 'study') && (
                    <div className="tk-progress" role="progressbar" aria-valuenow={Math.round((completedCount / totalCount) * 100)} aria-valuemin={0} aria-valuemax={100}>
                      <span style={{ width: `${(completedCount / totalCount) * 100}%` }} />
                    </div>
                  )}
                </div>
              </div>
            )}
          </header>
        )}

      {/* Add Task Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/15 z-50 flex items-end pb-36 justify-center sm:items-center sm:pb-6 p-4"
          onClick={() => setShowAddModal(false)}>
          <div className={`rounded-t-3xl sm:rounded-3xl p-6 w-full max-w-md shadow-2xl animate-pop-in ${isDark ? 'bg-slate-900 border border-slate-800' : 'bg-white'}`}
            onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h2 className={`text-lg font-semibold ${t.textPrimary}`}>{tr('New Task', 'مهمة جديدة')}</h2>
              <button onClick={() => setShowAddModal(false)} className={`p-1.5 rounded-full ${isDark ? 'bg-slate-800 text-slate-400 hover:text-white' : 'bg-gray-100 text-gray-400 hover:text-gray-700'}`}><X size={18}/></button>
            </div>
            
            <form onSubmit={addTodo}>
              <textarea
                dir="auto"
                autoFocus
                value={inputText}
                onChange={e => {
                  const val = e.target.value;
                  setInputText(val);
                  try {
                    localStorage.setItem('todo_input_draft', val);
                  } catch {}
                }}
                onFocus={(e) => {
                  if (heroShape === 'soleil') {
                    triggerMascot('idle', 'attentif', true);
                  } else {
                    triggerMascot('thinking', 'curieux', true);
                  }
                  e.target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                onBlur={() => {
                  triggerMascot('idle', 'neutre');
                }}
                placeholder={tr('What needs to be done?', 'شو بدك تعمل؟')}
                rows={3}
                className={`w-full rounded-2xl py-4 px-4 text-base font-medium transition-all mb-4 outline-none resize-none custom-scrollbar ${t.input}`}
              />

              {/* Attachments Preview */}
              {pendingAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-4 px-1">
                  {pendingAttachments.map((att, i) => (
                    <div key={i} className="relative group rounded-xl overflow-hidden bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 h-16 w-16 flex items-center justify-center">
                      {att.type === 'image' && <img src={att.previewUrl} className="object-cover w-full h-full" alt="preview" />}
                      {att.type === 'video' && <video src={att.previewUrl} className="object-cover w-full h-full" />}
                      {att.type === 'audio' && <Mic size={24} className="text-blue-500" />}
                      <button type="button" onClick={() => setPendingAttachments(prev => prev.filter((_, idx) => idx !== i))} className="absolute top-0 right-0 bg-red-500 text-white rounded-bl-xl p-1 opacity-80 hover:opacity-100 transition-opacity">
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Media Controls */}
              <div className="flex items-center gap-3 mb-4 px-1">
                <button
                  type="button"
                  onClick={toggleRecording}
                  className={`p-3 rounded-full transition-all ${isRecording ? 'bg-red-500 text-white animate-pulse shadow-[0_0_15px_rgba(239,68,68,0.5)]' : isDark ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                >
                  <Mic size={20} />
                </button>
                <label className={`p-3 rounded-full cursor-pointer transition-all ${isDark ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                  <Camera size={20} />
                  <input type="file" className="hidden" accept="image/*,video/*" multiple onChange={handleFileSelect} />
                </label>
              </div>

              {/* Habit Toggle */}
              <div className="flex items-center justify-between mb-4 px-1">
                <span className={`text-sm font-semibold ${t.textPrimary}`}>{tr('Make it a Habit', 'خليها عادة')}</span>
                <button
                  type="button"
                  onClick={() => setIsHabit(!isHabit)}
                  data-on={isHabit ? '1' : undefined} className={`pn-toggle w-11 h-6 rounded-full transition-all relative outline-none ${
                    isHabit ? 'bg-[var(--theme-primary,#3b82f6)]' : isDark ? 'bg-slate-800' : 'bg-gray-200'
                  }`}
                >
                  <div className={`w-5 h-5 rounded-full bg-white absolute top-0.5 transition-all shadow-md ${
                    isHabit ? 'left-5.5' : 'left-0.5'
                  }`} />
                </button>
              </div>

              {/* Habit Details (Days & Frequency) */}
              <AnimatePresence>
                {isHabit && (
                  <motion.div 
                    initial={{ opacity: 0, height: 0 }} 
                    animate={{ opacity: 1, height: 'auto' }} 
                    exit={{ opacity: 0, height: 0 }} 
                    className="space-y-4 mb-5 overflow-hidden"
                  >
                    {/* Days Selector */}
                    <div>
                      <span className={`text-[10px] font-bold uppercase tracking-wider block mb-2 ${t.textMuted}`}>{tr('Repeat Days (Leave empty for every day)', 'أيام التكرار (فاضي = كل يوم)')}</span>
                      <div className="flex justify-between gap-1">
                        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => {
                          const isSelected = habitDays.includes(day);
                          return (
                            <button
                              key={day}
                              type="button"
                              onClick={() => {
                                if (isSelected) {
                                  setHabitDays(habitDays.filter(d => d !== day));
                                } else {
                                  setHabitDays([...habitDays, day]);
                                }
                              }}
                              className={`flex-1 py-2 text-xs font-semibold rounded-xl border transition-all ${
                                isSelected 
                                  ? 'bg-[var(--theme-primary,#3b82f6)] text-white border-transparent' 
                                  : isDark 
                                    ? 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-slate-700' 
                                    : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100'
                              }`}
                            >
                              {day[0]}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Frequency Selector */}
                    <div className="flex items-center justify-between border-t border-dashed border-gray-100 dark:border-slate-800 pt-3">
                      <span className={`text-xs font-bold uppercase tracking-wider ${t.textMuted}`}>{tr('Times per day', 'مرات باليوم')}</span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setHabitFrequency(Math.max(1, habitFrequency - 1))}
                          className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold border transition-all ${
                            isDark ? 'bg-slate-800 border-slate-700 text-slate-300' : 'bg-gray-50 border-gray-200 text-gray-700'
                          }`}
                        >
                          -
                        </button>
                        <span className={`font-bold text-sm w-4 text-center ${t.textPrimary}`}>{habitFrequency}</span>
                        <button
                          type="button"
                          onClick={() => setHabitFrequency(Math.min(10, habitFrequency + 1))}
                          className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold border transition-all ${
                            isDark ? 'bg-slate-800 border-slate-700 text-slate-300' : 'bg-gray-50 border-gray-200 text-gray-700'
                          }`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="submit"
                disabled={!inputText.trim() || isSubmitting}
                className="w-full bg-[var(--theme-primary,#3b82f6)] text-white font-semibold py-4 rounded-2xl shadow-md hover:brightness-110 disabled:opacity-50 transition-all active:scale-95"
              >
                {isSubmitting ? 'Saving...' : 'Save Task'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Main Content Area or Settings */}
      {activeTab === 'settings' ? (() => {
          const ar = locale === 'ar';
          const sw = (on: boolean, onClick: () => void, label: string) => (
            <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onClick} className={`st-switch ${on ? 'is-on' : ''}`}><i /></button>
          );
          const signOut = async () => {
            hasHydratedRemoteSettingsRef.current = false;
            document.documentElement.classList.remove('dark');
            document.documentElement.removeAttribute('data-theme');
            ['--theme-bg', '--theme-surface', '--theme-surface-elevated', '--theme-primary', '--theme-border'].forEach(v => document.documentElement.style.removeProperty(v));
            document.body.style.backgroundColor = '#FFFFFF';
            const meta = document.querySelector('meta[name="theme-color"]');
            if (meta) meta.setAttribute('content', '#FFFFFF');
            try {
              localStorage.removeItem('vibe_persisted_session');
              if (localStorage.getItem('vibe_remember_device') === 'false') localStorage.removeItem('vibe_remembered_email');
            } catch {}
            await supabase.auth.signOut();
            setSession(null); setTodos([]); setCategories([]); setShowSettings(false);
          };
          const sections: [string, string][] = [['st-look', ar ? 'المظهر' : 'Appearance'], ['st-lang', ar ? 'اللغة' : 'Language'], ['st-notify', ar ? 'الإشعارات' : 'Notifications'], ['st-ai', ar ? 'الذكاء الاصطناعي' : 'AI'], ['st-adv', ar ? 'متقدم' : 'Advanced'], ['st-account', ar ? 'الحساب' : 'Account']];
          const themeName = (() => { const tk = getThemeToken(bgTheme); const key = tk.slug || tk.id; const n = getLocalizedThemeName(key, locale); return (n && n !== key ? n : tk.name) || 'Default'; })();
          return (
          <div className="vs-settings st flex-1 w-full overflow-y-auto custom-scrollbar">
            <div className="st-wrap">
              <nav className="st-nav" aria-label="Settings sections">
                {sections.map(([id, label]) => <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{label}</a>)}
              </nav>
              <div className="st-main">
                <h1 className="vs-h1">{ar ? 'الإعدادات' : 'Settings'}</h1>

                <section id="st-look" className="st-sec">
                  <header><h2>{ar ? 'المظهر' : 'Appearance'}</h2><p>{ar ? 'السمة تغيّر الألوان فقط. التصميم نفسه في كل مكان.' : 'A theme only changes colours; every screen keeps the same layout.'} <b>{themeName}</b></p></header>
                  <div className="st-seg" role="tablist">
                    {THEME_CATEGORIES.map(cat => <button key={cat} type="button" role="tab" aria-selected={themeCategory === cat} className={themeCategory === cat ? 'is-on' : ''} onClick={() => setThemeCategory(cat)}>{getLocalizedThemeCategory(cat, locale)}</button>)}
                  </div>
                  <div className="st-themes">
                    {filteredThemes.map(theme => {
                      const on = bgTheme === theme.id;
                      const key = theme.slug || theme.id; const ln = getLocalizedThemeName(key, locale); const name = ln && ln !== key ? ln : theme.name;
                      return (
                        <button key={theme.id} type="button" className={`st-theme ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => applyTheme(theme.id)}>
                          <span className="st-theme-swatch" style={{ background: theme.bgColor }}><i style={{ background: theme.surfaceColor }} /><i style={{ background: theme.accentColor }} /></span>
                          <span className="st-theme-name"><b>{name}</b><small>{getLocalizedThemeCategory(theme.category, locale)}</small></span>
                          {on && <Check size={16} className="st-check" />}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section id="st-lang" className="st-sec">
                  <header><h2>{tLang('language')}</h2><p>{tLang('languageDesc')}</p></header>
                  <div className="st-seg">
                    <button type="button" className={locale === 'en' ? 'is-on' : ''} onClick={() => setLocale('en')}>English</button>
                    <button type="button" className={`font-arabic ${locale === 'ar' ? 'is-on' : ''}`} onClick={() => setLocale('ar')}>العربية</button>
                  </div>
                </section>

                <section id="st-notify" className="st-sec">
                  <header><h2>{ar ? 'الإشعارات' : 'Notifications'}</h2></header>
                  <div className="st-row">
                    <div><b>{tLang('pushNotifications')}</b><p>{tLang('pushNotificationsDesc')}</p></div>
                    {sw(isSubscribed, handlePushToggle, 'Push notifications')}
                  </div>
                  {isSubscribed && <button type="button" className="st-link" onClick={sendTestPush}>{tLang('sendTestPush')}</button>}
                </section>

                <section id="st-ai" className="st-sec">
                  <header><h2>{ar ? 'الذكاء الاصطناعي' : 'AI'}</h2><p>{tLang('apiKeyDesc')}</p></header>
                  <div className="st-field">
                    <div className="st-field-head"><span>{ar ? 'مفتاح Gemini' : 'Gemini API key'}</span><em className={geminiApiKey ? 'is-ok' : ''}>{geminiApiKey ? tLang('keyActive') : tLang('noKey')}</em></div>
                    <div className="st-inline">
                      <div className="st-input-wrap">
                        <input type={showApiKey ? 'text' : 'password'} placeholder={tLang('apiKeyPlaceholder')} value={geminiApiKey} autoComplete="off"
                          onChange={(e) => { const val = e.target.value; setGeminiApiKey(val); try { localStorage.setItem('vibe_geminiApiKey', val); localStorage.setItem('guest_geminiApiKey', val); } catch {} }} />
                        <button type="button" onClick={() => setShowApiKey(!showApiKey)} className="st-eye" title={showApiKey ? 'Hide key' : 'Show key'}>{showApiKey ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                      </div>
                      <button type="button" onClick={handleSaveApiKey} className="vs-btn is-primary">{apiKeySaved ? tLang('saved') : tLang('save')}</button>
                    </div>
                    {!geminiApiKey && <p className="st-hint">{ar ? 'احصل على مفتاح مجاني من Google AI Studio.' : 'Get a free key from Google AI Studio, then paste it here. It stays on your account.'} <a className="st-link" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com</a></p>}
                  </div>
                  <div className="st-field">
                    <div className="st-field-head"><span>{ar ? 'النموذج' : 'Model'}</span><em>{ar ? 'للأسئلة والإجابات' : 'Used for quizzes and answers'}</em></div>
                    <select className="st-select" defaultValue={typeof window !== 'undefined' ? (localStorage.getItem('vibe_todos_gemini_model') || 'gemini-3.8-flash') : 'gemini-3.8-flash'}
                      onChange={(e) => { try { localStorage.setItem('vibe_todos_gemini_model', e.target.value); } catch {} }}>
                      {GEMINI_MODELS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  </div>
                </section>

                <section id="st-adv" className="st-sec">
                  <header><h2>{ar ? 'متقدم' : 'Advanced'}</h2></header>
                  <div className="st-row">
                    <div><b>Terminal skill (/todo)</b><p>{ar ? 'تحكّم بمهامك من الطرفية داخل Antigravity.' : 'Manage your tasks from a terminal inside Antigravity. Run the installer in PowerShell.'}</p></div>
                    <a href="/downloads/install-todo-skill.ps1" download="install-todo-skill.ps1" className="vs-btn"><Download size={14} /> {ar ? 'تنزيل' : 'Download'}</a>
                  </div>
                  <div className="st-code"><code>.\install-todo-skill.ps1</code><button type="button" onClick={handleCopyCli} className="st-link">{copiedCli ? (ar ? 'تم النسخ' : 'Copied') : (ar ? 'نسخ' : 'Copy')}</button></div>
                </section>

                <section id="st-account" className="st-sec">
                  <header><h2>{ar ? 'الحساب' : 'Account'}</h2></header>
                  <div className="st-row">
                    <div><b>{session?.user?.email || (ar ? 'ضيف' : 'Guest')}</b><p>{ar ? 'تسجيل الخروج من هذا الجهاز.' : 'Sign out on this device. Your lists and notes stay in your account.'}</p></div>
                    <button type="button" className="vs-btn st-danger" onClick={signOut}><LogOut size={14} /> {ar ? 'تسجيل الخروج' : 'Sign out'}</button>
                  </div>
                </section>
              </div>
            </div>
          </div>
          );
        })() : (
          /* Main Content Area */
        <div className={`flex-1 relative flex flex-col min-h-0 ${selectedNote ? 'p-0 h-full' : 'px-6 py-6'}`}>
        
        {/* Floating Mascot removed from list views in favor of sleek header docking (preserves: showAddModal ? 96 : 160) */}

        {/* Study home, Library and Quizzes */}
        {activeTab === 'home' ? (
          <div className="vs-page space-y-8">
            <header className="vs-head">
              <div className="min-w-0">
                <p className="vs-date">{new Date().toLocaleDateString(locale === 'ar' ? 'ar' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}{studyStreak > 0 ? tr(` · ${studyStreak}-day streak`, ` · ${studyStreak} أيام متتالية`) : ''}</p>
                <h1 className="vs-h1">{vsGreeting}.</h1>
                <p className="vs-lede">
                  {vsOverdue > 0 ? <><b className="vs-late">{vsOverdue} overdue</b>, </> : null}
                  {tr('', 'عندك ')}<b>{todos.filter(td => !td.completed).length}</b>{tr(' open tasks and ', ' مهام مفتوحة و')}<b>{vaultNotes.length}</b>{tr(' documents in your library.', ' ملفات بمكتبتك.')}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button className="vs-icon" onClick={() => setActiveTab('settings')} aria-label="Settings"><Settings size={18} /></button>
              </div>
            </header>
            <div className="vs-grid">
              <div className="vs-col">
                <section>
                  <div className="vs-sec"><h2>{tr('Pick up where you left off', 'كمّل من وين وقفت')}</h2><button onClick={() => setActiveTab('library')}>{tr('Library', 'المكتبة')}</button></div>
                  <div className="vs-panel">
                    {vsRecent.length ? vsRecent.map(n => vsDocRow(n, 'library')) : (
                      <div className="vs-empty">{tr('No documents yet. Open ', 'لسا ما في ملفات. افتح ')}<button onClick={() => setActiveTab('library')}>{tr('Library', 'المكتبة')}</button>{tr(' to upload a PDF or sync your vault.', ' وارفع PDF.')}</div>
                    )}
                  </div>
                </section>
                <section>
                  <div className="vs-sec"><h2>{tr('Quiz yourself', 'اختبر حالك')}</h2><button onClick={() => setActiveTab('quizzes')}>{tr('All quizzes', 'كل الاختبارات')}</button></div>
                  {vsRecent[0] ? (
                    <div className="vs-panel vs-quizcard">
                      <div className="min-w-0">
                        <p className="vs-row-sub">{tr('From', 'من')} <b>{vsRecent[0].title}</b></p>
                        <p className="vs-quizq">{tr('Test yourself on what you read last, then check the explanations.', 'اختبر حالك على آخر شي قرأته، وبعدين شوف الشرح.')}</p>
                      </div>
                      <button className="vs-btn is-primary" onClick={() => vsOpen(vsRecent[0], 'quizzes', true)}>{tr('Start quiz', 'ابدأ الاختبار')}</button>
                    </div>
                  ) : <div className="vs-panel"><div className="vs-empty">{tr('Add a note or PDF to make your first quiz.', 'ضيف ملف أو PDF عشان تعمل أول اختبار.')}</div></div>}
                </section>
              </div>
              <div className="vs-col">
                <section>
                  <div className="vs-sec"><h2>{tr('Due', 'المستحق')}</h2><button onClick={() => setActiveTab('today')}>{tr('All due', 'الكل')}</button></div>
                  <div className="vs-panel">
                    {vsDue.length ? vsDue.map(td => {
                      const late = !!(td.dueDate && td.dueDate < vsToday);
                      return (
                        <div key={td.id} className="vs-row is-static">
                          <button className="pn-check" data-late={late ? '1' : undefined} aria-label="Mark as done" onClick={() => td.isHabit ? incrementHabit(td) : toggleTodo(td.id, td.completed)} />
                          <span className="vs-row-main"><span className="vs-row-title">{td.text}</span>
                            <span className={`vs-row-sub ${late ? 'vs-late' : ''}`}>{[td.isHabit ? 'Habit' : late ? 'Overdue' : 'Today', vsCatName(td.categoryId)].filter(Boolean).join(' · ')}</span></span>
                        </div>
                      );
                    }) : <div className="vs-empty">{tr('Nothing due today.', 'ما في شي مستحق اليوم.')}</div>}
                  </div>
                </section>
                <section>
                  <div className="vs-sec"><h2>{tr('This week', 'هالأسبوع')}</h2><button onClick={() => setActiveTab('stats')}>{tr('Progress', 'التقدم')}</button></div>
                  <div className="vs-panel">
                    <div className="vs-week">{vsWeek.map((d, i) => <div key={d.date} className="vs-bar-col"><div className={`vs-bar ${i === vsWeek.length - 1 ? 'is-today' : ''}`} style={{ height: `${Math.max(4, (d.count / vsWeekMax) * 100)}%` }} title={`${d.count} on ${d.label}`} /><span>{new Date(d.date).toLocaleDateString(locale === 'ar' ? 'ar' : 'en-GB', { weekday: 'narrow' })}</span></div>)}</div>
                    <div className="vs-stats">
                      <div><b>{todos.filter(td => td.completed).length}</b><span>{tr('tasks done', 'مهام منجزة')}</span></div>
                      <div><b>{vsWords >= 1000 ? `${(vsWords / 1000).toFixed(1)}k` : vsWords}</b><span>{tr('words in vault', 'كلمة بالمكتبة')}</span></div>
                      <div><b>{studyStreak}</b><span>{tr('day streak', 'أيام متتالية')}</span></div>
                    </div>
                  </div>
                </section>
                <ExamCountdown />
                <section>
                  <div className="vs-sec"><h2>{tr('Lists', 'القوائم')}</h2><button onClick={() => { setActiveTab('lists'); setIsListView(true); }}>{tr('All', 'الكل')}</button></div>
                  <div className="vs-panel">
                    {categories.map(c => (
                      <button key={c.id} className="vs-row" onClick={() => { setActiveTab('lists'); handleCategoryClick(c); }}>
                        <span className={`vs-dot ${c.type === 'study' ? 'is-study' : ''}`} />
                        <span className="vs-row-main"><span className="vs-row-title">{c.name}</span><span className="vs-row-sub">{c.type === 'study' ? tr('Study', 'دراسة') : tr(`${todos.filter(td => td.categoryId === c.id && !td.completed).length} open`, `${todos.filter(td => td.categoryId === c.id && !td.completed).length} مفتوحة`)}</span></span>
                        <ChevronRight size={16} className="vs-chev" />
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          </div>
        ) : activeTab === 'library' ? (
          studyReader || (() => {
            const q = libQuery.trim().toLowerCase();
            const visible = vaultNotes.filter(n => !libHidden.includes(n.id));
            const folders = Array.from(new Set([...visible.map(n => n.folder || 'Root'), ...libSavedFolders])).sort((a, b) => a.localeCompare(b));
            const rows: ObsidianNoteSummary[] = [...visible]
              .filter(n => libFolder === 'all' || (n.folder || 'Root') === libFolder)
              .filter(n => libFilter === 'all' || (libFilter === 'pdf' ? vsIsPdf(n) : !vsIsPdf(n)))
              .filter(n => !q || n.title.toLowerCase().includes(q) || (n.folder || '').toLowerCase().includes(q) || (n.tags || []).some(tg => tg.toLowerCase().includes(q)));
            const opened = recentOpens(); const openedAt = (n: ObsidianNoteSummary) => opened.find(r => r.path === n.relativePath)?.at || 0;
            const cmp: Record<LibView['sort'], (a: ObsidianNoteSummary, b: ObsidianNoteSummary) => number> = {
              updated: (a, b) => (b.lastModifiedMs || 0) - (a.lastModifiedMs || 0),
              name: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }),
              size: (a, b) => (b.wordCount || 0) - (a.wordCount || 0),
              opened: (a, b) => openedAt(b) - openedAt(a),
            };
            rows.sort((a, b) => (Number(isPinned(b)) - Number(isPinned(a))) || cmp[libView.sort](a, b));
            const recents = libTab === 'docs' && libFolder === 'all' && !q ? opened.map(r => visible.find(n => n.relativePath === r.path)).filter(Boolean).slice(0, 6) as ObsidianNoteSummary[] : [];
            void libCoverTick;
            const fromLibMenu = (e: React.SyntheticEvent) => !!(e.target as Element).closest?.('.lb-menu-wrap, .lb-card-menu, .ls-menu');
            const docMenu = (n: ObsidianNoteSummary) => <LibraryRowMenu title={n.title.replace(/\.pdf$/i, '')} folder={n.folder || 'Root'} folders={folders} icon={docIcon(n)} pinned={isPinned(n)} onPin={() => libTogglePin(n)} onMove={f => libMove(n, f)} onRename={t => libRename(n, t)} onIcon={i => libSetIcon(n, i)} onDelete={() => setLibConfirm(n)} />;
            const cover = (n: ObsidianNoteSummary) => { const c = vsIsPdf(n) ? getCover(n.relativePath) : null; return c ? <img src={c} alt="" loading="lazy" /> : <span className="lb-cover-ph">{parseDocIcon(docIcon(n)) ? <DocBadge value={docIcon(n)} size={56} /> : (vsIsPdf(n) ? 'PDF' : 'MD')}</span>; };
            return (
              <div className="vs-page lb-page"
                onDragOver={e => { if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setLibDrag(true); } }}
                onDragLeave={e => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setLibDrag(false); }}
                onDrop={e => { e.preventDefault(); setLibDrag(false); libUpload(Array.from(e.dataTransfer.files)); }}>
                {libDrag && <div className="lb-drop" aria-hidden><div>{tr('Drop PDFs to upload to ', 'أفلت الملفات للرفع إلى ')}<b>{libFolder === 'all' ? tr('Documents', 'الملفات') : libFolder}</b></div></div>}
                <header className="vs-head">
                  <div><h1 className="vs-h1">{locale === 'ar' ? 'المكتبة' : 'Library'}</h1><p className="vs-lede">{vaultNotes.length} {tr('documents', 'ملفات')} · {vsWords >= 1000 ? `${(vsWords / 1000).toFixed(1)}k` : vsWords} {tr('words', 'كلمة')}</p>
                    <div className="lb-tabs" role="tablist" aria-label="Library view">
                      <button role="tab" aria-selected={libTab === 'docs'} className={libTab === 'docs' ? 'is-on' : ''} onClick={() => setLibTab('docs')}>{tr('Documents', 'الملفات')}</button>
                      <button role="tab" aria-selected={libTab === 'highlights'} className={libTab === 'highlights' ? 'is-on' : ''} onClick={() => setLibTab('highlights')}>{tr('Highlights & notes', 'التظليل والملاحظات')}</button>
                    </div>
                  </div>
                  <div className="lb-head-actions">
                    <button className="vs-btn" onClick={() => libSync()} disabled={!!libBusy} title="Bring in the Markdown notes from an Obsidian vault folder on this device">{tr('Sync vault folder', 'مزامنة مجلد')}</button>
                    <button className="vs-btn is-primary" onClick={() => libFileRef.current?.click()} disabled={!!libBusy}><Plus size={14} /> {tr('Upload PDF', 'رفع PDF')}{libFolder !== 'all' ? <span className="lb-upload-to"> {tr('to', 'إلى')} {libFolder}</span> : ''}</button>
                  </div>
                  <input ref={libFileRef} type="file" accept="application/pdf,.pdf" multiple hidden onChange={e => { const f = Array.from(e.target.files || []); e.target.value = ''; libUpload(f); }} />
                  <input ref={libDirRef} type="file" hidden multiple {...({ webkitdirectory: '', directory: '' } as any)} onChange={e => { const fl = e.target.files; if (fl && fl.length) libSync(fl); e.target.value = ''; }} />
                </header>
                {false ? null : (
                  <>
                    <div className="vs-toolbar">
                      <div className="vs-search"><input value={libQuery} onChange={e => setLibQuery(e.target.value)} placeholder={libTab === 'docs' ? tr('Search by name, folder or tag', 'ابحث بالاسم أو المجلد') : tr('Search highlights and notes', 'ابحث بالتظليل والملاحظات')} aria-label="Search library" /></div>
                      {libTab === 'docs' && <>
                      <div className="vs-seg" role="tablist">
                        {(['all', 'pdf', 'note'] as const).map(f => <button key={f} role="tab" aria-selected={libFilter === f} className={libFilter === f ? 'is-on' : ''} onClick={() => setLibFilter(f)}>{f === 'all' ? tr('All', 'الكل') : f === 'pdf' ? 'PDF' : tr('Notes', 'ملاحظات')}</button>)}
                      </div>
                      <label className="lb-sort">{tr('Sort', 'ترتيب')}
                        <select value={libView.sort} onChange={e => setLibView({ sort: e.target.value as LibView['sort'] })} aria-label="Sort documents">
                          <option value="updated">{tr('Last updated', 'آخر تعديل')}</option><option value="opened">{tr('Last opened', 'آخر فتح')}</option><option value="name">{tr('Name', 'الاسم')}</option><option value="size">{tr('Longest first', 'الأطول أولاً')}</option>
                        </select>
                      </label>
                      <div className="vs-seg" role="tablist" aria-label="View">
                        <button role="tab" aria-selected={libView.mode === 'list'} className={libView.mode === 'list' ? 'is-on' : ''} onClick={() => setLibView({ mode: 'list' })}>{tr('List', 'قائمة')}</button>
                        <button role="tab" aria-selected={libView.mode === 'grid'} className={libView.mode === 'grid' ? 'is-on' : ''} onClick={() => setLibView({ mode: 'grid' })}>{tr('Grid', 'شبكة')}</button>
                      </div>
                      </>}
                    </div>
                    {recents.length > 0 && (
                      <section className="lb-recents" aria-label="Recently opened">
                        <h2>{tr('Recently opened', 'فتحتها مؤخراً')}</h2>
                        <div className="lb-recent-row">
                          {recents.map(n => (
                            <button key={n.id} className="lb-recent" onClick={() => vsOpen(n, 'library')} title={n.title}>
                              <span className="lb-cover">{cover(n)}</span><span className="lb-recent-t" dir="auto">{n.title.replace(/\.pdf$/i, '')}</span>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                    <LibraryFolders total={visible.length} active={libFolder} onSelect={setLibFolder}
                      folders={folders.map(f => ({ name: f, count: visible.filter(n => (n.folder || 'Root') === f).length }))}
                      onCreate={libCreateFolder} onRename={libRenameFolder} onRemove={libRemoveFolder} />
                    {libTab === 'highlights' ? (
                      <HighlightsView folder={libFolder} query={libQuery} busy={hlBusy}
                        onRebuild={session?.user?.id ? async () => { setHlBusy(true); try { await rebuildHighlightIndex(session.user.id, vaultNotes); } finally { setHlBusy(false); } } : undefined}
                        onOpen={item => { const n = vaultNotes.find(x => x.relativePath === item.path); if (!n) { setLibToast('That document is no longer in your library'); return; } setReaderPage([n.id, n.relativePath], item.page); vsOpen(n, 'library'); }} />
                    ) : libView.mode === 'grid' && rows.length > 0 ? (
                      <div className="lb-grid">
                        {rows.map(n => (
                          <div key={n.id} className="lb-card" role="button" tabIndex={0} onClick={e => { if (!fromLibMenu(e)) vsOpen(n, 'library'); }} onKeyDown={e => { if (e.key === 'Enter' && !fromLibMenu(e)) vsOpen(n, 'library'); }}>
                            <span className="lb-cover">{cover(n)}</span>
                            <div className="lb-card-meta">
                              <b dir="auto" className="lb-card-name"><DocBadge value={docIcon(n)} size={20} />{n.title.replace(/\.pdf$/i, '')}</b>
                              <span>{isPinned(n) && <Pin size={11} strokeWidth={2.2} className="lb-pin-inline" aria-label="Pinned" />}{n.folder || 'Root'}{n.wordCount ? ` · ${n.wordCount.toLocaleString()} words` : ''}</span>
                            </div>
                            <div className="lb-card-menu" onClick={e => e.stopPropagation()}>{docMenu(n)}</div>
                          </div>
                        ))}
                      </div>
                    ) : (
                    <div className="vs-table" role="table">
                      <div className="vs-tr vs-th" role="row"><span>{tr('Name', 'الاسم')}</span><span>{tr('Folder', 'المجلد')}</span><span className="vs-num">{tr('Words', 'كلمات')}</span><span className="vs-num">{tr('Updated', 'آخر تعديل')}</span><span aria-hidden /></div>
                      {vaultLoading && !vaultNotes.length ? Array.from({ length: 5 }).map((_, k) => <div key={k} className="vs-tr vs-skel" role="row"><span /><span /><span /><span /></div>) :
                        rows.length ? rows.map(n => (
                          <div key={n.id} className="vs-tr" role="row" tabIndex={0} onClick={e => { if (!fromLibMenu(e)) vsOpen(n, 'library'); }} onKeyDown={e => { if (e.key === 'Enter' && !fromLibMenu(e)) vsOpen(n, 'library'); }}>
                            <span className="vs-name">{parseDocIcon(docIcon(n)) ? <DocBadge value={docIcon(n)} size={28} /> : <FileText size={24} strokeWidth={1.6} className={`vs-doc-line ${vsIsPdf(n) ? 'is-pdf' : ''}`} aria-label={vsIsPdf(n) ? 'PDF' : 'Note'} />}<b dir="auto">{n.title.replace(/\.pdf$/i, '')}</b>{isPinned(n) && <span className="lb-pin" title="Pinned"><Pin size={13} strokeWidth={2} aria-label="Pinned" /></span>}
                              <button className="vs-row-quiz" onClick={e => { e.stopPropagation(); vsOpen(n, 'quizzes', true); }} title={tr('Quiz, flashcards and video overview', 'اختبار وبطاقات وفيديو')}>{tr('Study', 'ادرس')}</button></span>
                            <span className="vs-muted">{n.folder || '—'}</span>
                            <span className="vs-num vs-muted">{n.wordCount ? n.wordCount.toLocaleString() : '—'}</span>
                            <span className="vs-num vs-muted">{n.lastModifiedMs ? new Date(n.lastModifiedMs).toLocaleDateString(locale === 'ar' ? 'ar' : 'en-GB', { day: 'numeric', month: 'short' }) : '—'}</span>
                            {docMenu(n)}
                          </div>
                        )) : <div className="vs-empty">{vaultNotes.length ? (libFolder !== 'all' && !libQuery ? <>{tr('This folder is empty. ', 'هالمجلد فاضي. ')}<button onClick={() => libFileRef.current?.click()}>{tr('Upload a PDF', 'ارفع PDF')}</button>{tr(', or move documents in from their “…” menu.', '، أو انقل ملفات له من قائمة «…».')}</> : tr('Nothing matches that search.', 'ما في نتائج.')) : <>{tr('No documents yet. ', 'لسا ما في ملفات. ')}<button onClick={() => libFileRef.current?.click()}>{tr('Upload a PDF', 'ارفع PDF')}</button>.</>}</div>}
                    </div>
                    )}
                  </>
                )}
                {libConfirm && (
                  <div className="lb-scrim" onClick={() => setLibConfirm(null)}>
                    <div className="lb-dialog" role="alertdialog" aria-modal="true" aria-labelledby="lb-del-title" onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') setLibConfirm(null); }}>
                      <h2 id="lb-del-title">Delete “{libConfirm.title.replace(/\.pdf$/i, '')}”?</h2>
                      <p>{vsIsPdf(libConfirm) ? 'The PDF, its highlights and its page notes will be removed.' : 'The note and everything in it will be removed.'} You can undo for a few seconds.</p>
                      <div className="lb-dialog-actions">
                        <button className="vs-btn" autoFocus onClick={() => setLibConfirm(null)}>{tr('Cancel', 'إلغاء')}</button>
                        <button className="vs-btn lb-danger" onClick={() => libDelete(libConfirm)}>{tr('Delete', 'حذف')}</button>
                      </div>
                    </div>
                  </div>
                )}
                {(libUndo || libToast || libBusy) && (
                  <div className="lb-toast" role="status">
                    {libBusy ? <><span className="lb-spin" aria-hidden /><span>{libBusy}</span></> : libUndo ? <><span>{tr('Deleted', 'انحذف')} “{libUndo.note.title.replace(/\.pdf$/i, '')}”</span><button onClick={libUndoDelete}>{tr('Undo', 'تراجع')}</button></> : <span>{libToast}</span>}
                  </div>
                )}
              </div>
            );
          })()
        ) : activeTab === 'tutor' ? (
          studyReader || <TutorPage notes={vaultNotes.filter(n => !libHidden.includes(n.id))} apiKey={geminiApiKey} onOpenSource={openSourcePage} onOpenSettings={() => setActiveTab('settings')} />
        ) : activeTab === 'quizzes' ? (
          studyReader || (
            <div className="vs-page space-y-6">
              <header className="vs-head"><div><h1 className="vs-h1">{locale === 'ar' ? 'دراسة' : 'Study'}</h1><p className="vs-lede">{locale === 'ar' ? 'اختار ملف، وبعدها: اختبار، أو بطاقات مراجعة بتتكرر بوقتها، أو فيديو قصير بصوت بشرحلك الملف.' : 'Pick a document, then take a quiz, review flashcards that come back at the right time, or watch a short narrated video that explains it.'}</p></div></header>
              {!geminiApiKey && <div className="vs-panel"><div className="vs-empty">{tr('Add your Gemini API key in ', 'ضيف مفتاح Gemini من ')}<button onClick={() => setActiveTab('settings')}>{tr('Settings', 'الإعدادات')}</button>{tr(' to use the study tools.', ' عشان تستخدم أدوات الدراسة.')}</div></div>}
              {vaultNotes.length ? <StudyHome notes={vaultNotes} isPdf={vsIsPdf} onOpen={(n, tool) => { vsOpen(n, 'quizzes', true); setStudyTool(tool); }} /> : <div className="vs-panel"><div className="vs-empty">{tr('No documents yet. Add some in ', 'لسا ما في ملفات. ضيف من ')}<button onClick={() => setActiveTab('library')}>{tr('Library', 'المكتبة')}</button>.</div></div>}
            </div>
          )
        ) : activeTab === 'lists' && isListView ? (
          <ListsOverview categories={categories} todos={todos} actions={listActions} />
        ) : activeTab === 'stats' ? (
          (() => {
            const done = todos.filter(td => td.completed).length;
            const weeks = heatmapData.weeks;
            let lastLabel = -9; const monthLabels = weeks.map((w, k) => { const d = new Date(w[w.length - 1].date); const isNew = k === 0 || new Date(weeks[k - 1][weeks[k - 1].length - 1].date).getMonth() !== d.getMonth(); if (!isNew || k - lastLabel < 3) return ''; lastLabel = k; return d.toLocaleDateString(locale === 'ar' ? 'ar' : 'en-GB', { month: 'short' }); });
            const activeDays = weeks.flat().filter(d => d.count > 0).length;
            const docs = [...vaultNotes].sort((a, b) => (b.wordCount || 0) - (a.wordCount || 0)).slice(0, 8);
            const maxWords = Math.max(1, ...docs.map(d => d.wordCount || 0));
            const mood = autoMoodEnabled ? computeReactiveMood() : mascotExpression;
            return (
              <div className="vs-page">
                <header className="vs-head"><div><h1 className="vs-h1">{locale === 'ar' ? 'التقدم' : 'Progress'}</h1><p className="vs-lede">{locale === 'ar' ? `${activeDays} يوم نشاط بآخر ١٢ أسبوع.` : `${activeDays} active days in the last 12 weeks.`}</p></div></header>
                <div className="vs-kpis">
                  <div><span>{locale === 'ar' ? 'مهام منجزة' : 'Tasks done'}</span><b>{done}<small> / {todos.length}</small></b></div>
                  <div><span>{locale === 'ar' ? 'مهام مفتوحة' : 'Open tasks'}</span><b>{todos.length - done}</b></div>
                  <div><span>{locale === 'ar' ? 'أيام متتالية' : 'Streak'}</span><b>{studyStreak}<small> {locale === 'ar' ? 'يوم' : studyStreak === 1 ? 'day' : 'days'}</small></b></div>
                  <div><span>{locale === 'ar' ? 'المكتبة' : 'Library'}</span><b>{vaultNotes.length}<small> {locale === 'ar' ? 'ملف' : 'docs'} · {totalVaultWords >= 1000 ? `${(totalVaultWords / 1000).toFixed(1)}k` : totalVaultWords} {locale === 'ar' ? 'كلمة' : 'words'}</small></b></div>
                </div>
                <section className="vs-block">
                  <div className="vs-sec"><h2>{locale === 'ar' ? 'النشاط' : 'Activity'}</h2><span className="vs-muted">{heatmapData.totalContributions} {locale === 'ar' ? 'هالربع' : 'this quarter'}</span></div>
                  <div className="vs-heat-wrap">
                    <div className="vs-heat-months">{monthLabels.map((m, k) => <span key={k}>{m}</span>)}</div>
                    <div className="vs-heat">
                      {weeks.map((w, k) => <div key={k} className="vs-heat-col">{w.map(d => <i key={d.date} data-l={Math.min(4, d.count)} title={locale === 'ar' ? `${d.count} · ${d.label}` : `${d.count} on ${d.label}`} />)}</div>)}
                    </div>
                    <div className="vs-heat-legend"><span>{locale === 'ar' ? 'أقل' : 'Less'}</span>{[0, 1, 2, 3, 4].map(l => <i key={l} data-l={l} />)}<span>{locale === 'ar' ? 'أكثر' : 'More'}</span></div>
                  </div>
                </section>
                <div className="vs-grid">
                  <section className="vs-block">
                    <div className="vs-sec"><h2>{locale === 'ar' ? 'المكتبة حسب الحجم' : 'Library by size'}</h2><button onClick={() => setActiveTab('library')}>{locale === 'ar' ? 'افتح المكتبة' : 'Open library'}</button></div>
                    {docs.length ? <div className="vs-bars">{docs.map(n => (
                      <button key={n.id} className="vs-barrow" onClick={() => vsOpen(n, 'library')}>
                        <span className="vs-barrow-top"><b>{n.title.replace(/\.pdf$/i, '')}</b><span>{(n.wordCount || 0).toLocaleString()} {locale === 'ar' ? 'كلمة' : 'words'}</span></span>
                        <span className="vs-track"><i style={{ width: `${Math.max(2, ((n.wordCount || 0) / maxWords) * 100)}%` }} /></span>
                      </button>))}</div> : <div className="vs-empty">{locale === 'ar' ? 'لسا ما في ملفات.' : 'No documents yet.'}</div>}
                  </section>
                  <div className="vs-col">
                    <section className="vs-block">
                      <div className="vs-sec"><h2>{locale === 'ar' ? 'حسب المادة' : 'By subject'}</h2></div>
                      <div className="vs-bars">{categories.filter(c => c.type !== 'study').map(c => {
                        const all = todos.filter(td => td.categoryId === c.id); const d = all.filter(td => td.completed).length;
                        return (<button key={c.id} className="vs-barrow" onClick={() => { setActiveTab('lists'); handleCategoryClick(c); }}>
                          <span className="vs-barrow-top"><b>{c.name}</b><span>{d} / {all.length}</span></span>
                          <span className="vs-track"><i style={{ width: `${all.length ? (d / all.length) * 100 : 0}%` }} /></span></button>);
                      })}</div>
                    </section>
                  </div>
                </div>
              </div>
            );
          })()
          ) : activeTab === 'lists' && !isListView ? (
            /* Main Workspace View: Branching based on List Type (Study vs ToDo) */
            <div className={selectedNote ? "h-full flex flex-col min-h-0 flex-1" : ""}>
            {/* Study Workspace Scaffold for categories with type === 'study' */}
            {activeTab === 'lists' && activeCatObj.type === 'study' ? (
              <div className={selectedNote ? "h-full flex flex-col min-h-0 flex-1" : "space-y-5"}>
                {/* Study UI: Side-by-Side Dual-Pane Study View (PDF on Left, Quiz on Right) */}
                {selectedNote && showQuizSession ? (
                  <div className={`h-full flex flex-col flex-1 min-h-0 rounded-3xl overflow-hidden border shadow-2xl transition-all animate-in fade-in zoom-in-95 duration-500 relative ${
                    isDark ? 'border-[var(--theme-border)] bg-[var(--theme-surface)] backdrop-blur-xl' : 'border-purple-200 bg-white'
                  }`}>
                    {/* Dual-Pane Header */}
                    <div className={`px-4 py-3 border-b flex items-center justify-between shrink-0 ${
                      isDark ? 'border-[var(--theme-border)] bg-[var(--theme-surface-elevated)]' : 'border-gray-100 bg-gray-50'
                    }`}>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => setShowQuizSession(false)}
                          className={`p-2 rounded-xl transition-all active:scale-95 text-xs font-bold flex items-center gap-1.5 ${
                            isDark ? 'bg-[var(--theme-surface-subtle)] text-[var(--theme-text-primary)] hover:bg-[var(--theme-surface)] border border-[var(--theme-border)]' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                          }`}
                        >
                          <ArrowLeft size={14} />
                          <span>{tr('Exit Quiz', 'إنهاء الاختبار')}</span>
                        </button>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-[var(--theme-primary)]/20 text-[var(--theme-primary)] border border-[var(--theme-primary)]/30">
                            Study Mode
                          </span>
                          <h3 className={`text-sm font-bold truncate max-w-xs sm:max-w-md ${isDark ? 'text-[var(--theme-text-primary)]' : 'text-gray-900'}`}>
                            {selectedNote.title}
                          </h3>
                        </div>
                      </div>
                    </div>

                    {/* Responsive Dual-Pane Container */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 w-full h-full min-h-0 divide-y lg:divide-y-0 lg:divide-x divide-[var(--theme-border)] overflow-hidden">
                      {/* Left Pane: Visual PDF Document Viewer (58% width on desktop) */}
                      {quizBookOpen && (<div className="lg:col-span-7 h-full flex flex-col p-2 sm:p-4 overflow-hidden min-h-0">
                        <NoteViewer
                          note={selectedNote}
                          isDark={isDark}
                          isLoading={isFetchingNote}
                          hideTopHeader={true}
                          apiKey={geminiApiKey}
                          triggerMascot={triggerMascot}
                          onUpdateNote={handleUpdateNote}
                          mascotShape={heroShape}
                          mascotColor={heroColor}
                        />
                      </div>)}

                      {/* Right Pane: AI Interactive Quiz (42% width on desktop) */}
                      <div className={`${quizBookOpen ? 'lg:col-span-5' : 'lg:col-span-12 qz-closed-book'} h-full flex flex-col overflow-hidden min-h-0 bg-[var(--theme-surface-subtle)]`}>
                        <StudyPanel
                          note={selectedNote}
                          apiKey={geminiApiKey}
                          isDark={isDark}
                          bookOpen={quizBookOpen}
                          onBookOpenChange={setQuizBookOpen}
                          onOpenSource={openSourcePage}
                          onClose={() => setShowQuizSession(false)}
                          triggerMascot={triggerMascot}
                        />
                      </div>
                    </div>
                  </div>
                ) : selectedNote ? (
                  <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 h-full flex flex-col flex-1 min-h-0">
                    <NoteViewer 
                      note={selectedNote} 
                      isDark={isDark} 
                      isLoading={isFetchingNote}
                      apiKey={geminiApiKey}
                      triggerMascot={triggerMascot}
                      mascotShape={heroShape}
                      mascotColor={heroColor}
                      onClose={() => setSelectedNote(null)}
                      onStartQuiz={() => setShowQuizSession(true)}
                      onWikilinkClick={async (target) => {
                        // Quick search for the wikilink target
                        try {
                          setIsFetchingNote(true);
                          const res = await fetch(`/api/obsidian/search?q=${encodeURIComponent(target)}`);
                          const data = await res.json();
                          if (data.results && data.results.length > 0) {
                            handleSelectNote(data.results[0].note || data.results[0]);
                          } else {
                            alert(`Could not find note: ${target}`);
                            setIsFetchingNote(false);
                          }
                        } catch (e) {
                          setIsFetchingNote(false);
                        }
                      }}
                      onUpdateNote={handleUpdateNote}
                    />
                  </div>
                ) : showGraphView ? (
                  <div className="vs-panel sh-graph">
                    <button className="tk-back sh-graph-back" onClick={() => setShowGraphView(false)}><ArrowLeft size={14} /> {activeCatObj.name}</button>
                    <NoteGraph 
                      userId={session?.user?.id} 
                      isDark={isDark} 
                      onNodeClick={(n) => { 
                        setShowGraphView(false); 
                        setShowStudyExplorer(true); 
                        handleSelectNote({ id: n.id, title: n.name, relativePath: n.id, folder: n.folder, tags: [], wordCount: 0 }); 
                      }} 
                    />
                  </div>
                ) : showStudyExplorer ? (
                  <div className="vs-panel sh-explorer">
                    <div className="sh-bar">
                      <button className="tk-back" onClick={() => setShowStudyExplorer(false)}><ArrowLeft size={14} /> {activeCatObj.name}</button>
                      <span>{tr('Upload, sync or open a document', 'ارفع أو افتح ملف')}</span>
                    </div>
                    <div className="flex-1 overflow-hidden">
                      <NoteExplorer 
                        userId={session?.user?.id}
                        scopedFolder={activeCatObj?.vaultFolder}
                        scopedTags={activeCatObj?.studyTags}
                        onSelectNote={handleSelectNote}
                        isDark={isDark}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="sh-hub">
                    <div className="sh-actions">
                      <button className="vs-btn is-primary" onClick={() => setShowStudyExplorer(true)}><Plus size={14} /> Add or sync documents</button>
                      <button className="vs-btn" onClick={() => setShowGraphView(true)}><Network size={14} /> Graph</button>
                      <label className="vs-btn">
                        <FileText size={14} /> Open a text file
                        <input type="file" accept=".txt,.md,.csv" hidden onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            const text = ev.target?.result as string;
                            setSelectedNote({ id: file.name, title: file.name.replace(/\.[^/.]+$/, ''), relativePath: file.name, absolutePath: file.name, folder: 'Uploads', frontmatter: {}, tags: [], headings: [], wikilinks: [], rawContent: text, bodyContent: text, wordCount: text.split(/\s+/).length, lastModifiedMs: file.lastModified });
                          };
                          reader.readAsText(file);
                        }} />
                      </label>
                    </div>
                    {(() => {
                      const folder = activeCatObj.vaultFolder;
                      const tags = activeCatObj.studyTags || [];
                      const docs = vaultNotes
                        .filter(n => (!folder || (n.folder || '').startsWith(folder)) && (!tags.length || (n.tags || []).some(tg => tags.includes(tg))))
                        .sort((a, b) => (b.lastModifiedMs || 0) - (a.lastModifiedMs || 0));
                      return docs.length ? (
                        <div className="vs-panel">{docs.map(n => (
                          <div key={n.id} className="sh-doc">
                            <button className="vs-row" onClick={() => { setShowQuizSession(false); handleSelectNote(n); }}>
                              {vsIsPdf(n) ? <FileText size={16} className="vs-chev" /> : <BookOpen size={16} className="vs-chev" />}
                              <span className="vs-row-main"><span className="vs-row-title">{n.title}</span><span className="vs-row-sub">{[n.folder, n.wordCount ? tr(`${n.wordCount.toLocaleString()} words`, `${n.wordCount.toLocaleString()} كلمة`) : ''].filter(Boolean).join(' · ')}</span></span>
                            </button>
                            <button className="vs-btn sh-quiz" onClick={() => { handleSelectNote(n); setShowQuizSession(true); }} disabled={!geminiApiKey} title={geminiApiKey ? 'Quiz yourself on this' : 'Add a Gemini key in Settings first'}>Quiz</button>
                          </div>
                        ))}</div>
                      ) : (
                        <p className="tk-empty">No documents in {activeCatObj.name} yet. Add a PDF or a note, or sync your Obsidian vault.</p>
                      );
                    })()}
                  </div>
                )}
              </div>
            ) : (
              /* ToDo list view */
              <TaskList
                todos={filteredTodos}
                actions={taskActions}
                onQuickAdd={quickAddTodo}
                onOpenComposer={() => setShowAddModal(true)}
                lists={categories.filter(c => c.type !== 'study')}
              />
            )}
          </div>
        ) : null}
      </div>
      )}
      
      <CommandPalette commands={paletteCommands} onAddTask={(text) => optimistic({ type: 'ADD_TODO', id: `tmp-${Date.now()}`, text, categoryId: activeTab === 'lists' && !isListView ? activeCategory : 'default' })} />

      {/* Bottom Navigation */}
      {(() => {
        const activeColorHex = COLORS.find(c => c.id === mascotColor)?.hex;
        return (
          <nav className={`vt-dock fixed left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-md z-40 transition-all duration-300 ${isNavVisible && !selectedNote ? "bottom-4" : "-bottom-24"}`}>
            <div className="flex justify-between items-center text-xs font-medium">
              {([
                ['home', <Clock key="i" size={18} />, locale === 'ar' ? 'اليوم' : 'Today', () => { setActiveTab('home'); setSelectedNote(null); setShowQuizSession(false); }],
                ['library', <LibraryIcon key="i" size={18} />, locale === 'ar' ? 'المكتبة' : 'Library', () => { setActiveTab('library'); setSelectedNote(null); setShowQuizSession(false); }],
                ['quizzes', <Sparkles key="i" size={18} />, locale === 'ar' ? 'دراسة' : 'Study', () => { setActiveTab('quizzes'); setSelectedNote(null); setShowQuizSession(false); }],
                ['tutor', <GraduationCap key="i" size={18} />, locale === 'ar' ? 'المدرّس' : 'Tutor', () => { setActiveTab('tutor'); setSelectedNote(null); setShowQuizSession(false); }],
                ['lists', <ListTodo key="i" size={18} />, locale === 'ar' ? 'المهام' : 'Tasks', () => { setActiveTab('lists'); setIsListView(true); setSelectedNote(null); }],
                ['stats', <BarChart3 key="i" size={18} />, locale === 'ar' ? 'التقدم' : 'Progress', () => setActiveTab('stats')],
              ] as const).map(([id, icon, label, go]) => {
                const on = activeTab === id || (id === 'lists' && activeTab === 'today');
                return (
                  <button key={id} onClick={go as () => void} aria-current={on ? 'page' : undefined}
                    className={`vt-dock-btn relative flex-1 flex flex-col items-center gap-1 py-1.5 px-1 rounded-xl transition-colors active:scale-90 ${on ? 'is-on' : ''}`}
>
                    {on && <motion.span layoutId="vt-dock-pill" className="vt-dock-pill" transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }} />}
                    <span className="relative">{icon}</span>
                    <span className="relative text-[10px] font-mono tracking-wider">{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        );
      })()}
      
      {/* Padding for bottom nav */}
      {!selectedNote && <div className="h-20" />}

      {/* Install Guide Modal */}
      {showInstallGuide && (
        <div className="fixed inset-0 bg-black/40  z-50 flex items-center justify-center p-6"
          onClick={() => setShowInstallGuide(false)}>
          <div className={`rounded-3xl p-7 max-w-sm w-full shadow-2xl animate-pop-in ${isDark ? 'bg-slate-900 border border-slate-800 text-slate-100' : 'bg-white text-gray-900'}`}
            onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold">Install Guide</h2>
              <button onClick={() => setShowInstallGuide(false)} className={`p-1.5 rounded-full ${isDark ? 'bg-slate-800 text-slate-400 hover:text-white' : 'bg-gray-100 text-gray-400 hover:text-gray-700'}`}><X size={18}/></button>
            </div>
            <div className="space-y-4 text-sm">
              <p className={isDark ? 'text-slate-300' : 'text-gray-600'}>To add this app to your home screen so it behaves like a native app:</p>
              
              <div className="space-y-3 pt-2">
                <div className="flex gap-3 items-start">
                  <Smartphone size={20} className="text-blue-500 mt-1 flex-shrink-0" />
                  <div>
                    <h4 className="font-semibold">Safari on iPhone / iPad</h4>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>Tap the share button in the browser menu, then scroll down and select <span className="font-semibold">"Add to Home Screen"</span>.</p>
                  </div>
                </div>
                
                <div className="flex gap-3 items-start">
                  <Smartphone size={20} className="text-green-500 mt-1 flex-shrink-0" />
                  <div>
                    <h4 className="font-semibold">Android / Chrome / Brave</h4>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>Tap the menu dots in the top-right and select <span className="font-semibold">"Install App"</span> or <span className="font-semibold">"Add to Home Screen"</span>.</p>
                  </div>
                </div>

                <div className="flex gap-3 items-start">
                  <Monitor size={20} className="text-purple-500 mt-1 flex-shrink-0" />
                  <div>
                    <h4 className="font-semibold">Firefox / Other Browsers</h4>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>Look for the install or download icon in the URL search bar, or use Chrome/Brave/Edge to install as a desktop shortcut.</p>
                  </div>
                </div>
              </div>
            </div>
            
            <button onClick={() => setShowInstallGuide(false)} className="mt-6 w-full bg-blue-600 text-white font-semibold py-3.5 rounded-2xl shadow-md hover:bg-blue-700 transition-all active:scale-95">
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Download Menu Modal */}
      {showDownloadMenu && (
        <div className="fixed inset-0 bg-black/40  z-50 flex items-center justify-center p-6"
          onClick={() => setShowDownloadMenu(false)}>
          <div className={`rounded-3xl p-7 max-w-sm w-full shadow-2xl animate-pop-in ${isDark ? 'bg-slate-900 border border-slate-800 text-slate-100' : 'bg-white text-gray-900'}`}
            onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold">Download Shattib</h2>
              <button onClick={() => setShowDownloadMenu(false)} className={`p-1.5 rounded-full ${isDark ? 'bg-slate-800 text-slate-400 hover:text-white' : 'bg-gray-100 text-gray-400 hover:text-gray-700'}`}><X size={18}/></button>
            </div>
            
            <div className="space-y-3 pt-2">
              {/* Android APK Download Option */}
              <a 
                href="/downloads/Todos.apk" 
                download="Todos.apk"
                className={`w-full flex items-center justify-between py-3 px-4 rounded-2xl border transition-all font-semibold text-sm ${
                  isDark 
                    ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700' 
                    : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Smartphone size={18} className="text-green-500" />
                  Android Installer (APK)
                </span>
                <Download size={14} className="opacity-60" />
              </a>

              {/* Windows Setup Installer Option */}
              <a 
                href="/downloads/VibeTodosSetup.exe" 
                download="VibeTodosSetup.exe"
                className={`w-full flex items-center justify-between py-3 px-4 rounded-2xl border transition-all font-semibold text-sm ${
                  isDark 
                    ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700' 
                    : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Monitor size={18} className="text-blue-500" />
                  <span className="text-left">
                    Windows Setup Installer (EXE)
                    <span className="block text-[10px] font-normal opacity-60">Installs app, creates desktop & start menu shortcuts</span>
                  </span>
                </span>
                <Download size={14} className="opacity-60" />
              </a>

              {/* Web App PWA Installer Option */}
              <button 
                onClick={() => {
                  setShowDownloadMenu(false);
                  handleInstallClick();
                }}
                className={`w-full flex items-center justify-between py-3 px-4 rounded-2xl border transition-all font-semibold text-sm text-left ${
                  isDark 
                    ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700' 
                    : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Smartphone size={18} className="text-indigo-500" />
                  Install Web App (PWA Guide)
                </span>
                <ChevronRight size={14} className="opacity-60" />
              </button>

            </div>
          </div>
        </div>
      )}
      </main>
    </div>
  );
}
