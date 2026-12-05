'use client';

import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Pin,
  CheckSquare,
  Square,
  Plus,
  Trash2,
  Tag,
  BellRing,
  Palette,
  Search,
  X,
  Clock3,
  AlertTriangle,
  RefreshCw,
  NotebookPen,
  Check,
  ArrowLeft,
  CheckCircle2,
  EllipsisVertical,
  Ellipsis,
  Save,
  User,
  ChevronRight,
  History,
  Share2,
  CloudOff,
  ListChecks,
  Edit3,
} from 'lucide-react';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { NoteItem, NOTE_COLORS, type SourceHistoryMeta } from '@/lib/types/notes-tasks';
import { formatNotesForShare, shareTextContent } from '@/lib/shareUtils';
import { showNotification, suppressOfflineSyncNotifications } from '@/lib/notifications';
import { scheduleBackgroundSync } from '@/lib/cacheFirst';
import {
  MAX_TITLE_WORDS,
  MAX_BODY_WORDS,
  countWords,
  clampToMaxWords,
  shouldBlockWordLimitInput,
  enforceWordLimitEdit,
} from '@/lib/wordLimit';
import {
  captureAncestorScrolls,
  resizeTextareaPreservingScroll,
  lockCursorAndScroll,
} from '@/lib/textareaStability';
import AnimatedDeleteButton from '../AnimatedDeleteButton';
import HorizontalFadeBar from '../HorizontalFadeBar';
import {
  fetchNotes,
  getLocalNotes,
  saveLocalNotes,
  upsertNoteToSupabase,
  deleteNoteFromSupabase,
  deleteNotesBatchFromSupabase,
} from '@/lib/notesTasksStorage';
import {
  checkAndFireDueReminders,
  requestNotificationPermission,
} from '@/lib/reminderService';
import { useTheme } from '@/components/ThemeProvider';
import { OfflineWifiIndicator } from '@/components/PwaRuntime';
import {
  checkStorageQuotaBeforeAdd,
  refreshLocalStorageSnapshot,
  triggerStorageFullPopup,
} from '@/lib/storageSyncClient';
import { resolveNoteSourceHistory, formatCleanBodyText } from '@/lib/historyProvenance';
import { getBackupPermissions } from '@/lib/backupPermissions';
import FrostedMenuPortal from '@/components/FrostedMenuPortal';
import { LinkifiedText } from '@/components/LinkifiedText';
import { UI_INPUT_LIMITS, clampChars, handleClampedPaste } from '@/lib/inputLimits';

interface NotesViewProps {
  currentUser: any;
  triggerVibration?: (type: 'success' | 'error' | 'click' | 'reset') => void;
  onFullScreenChange?: (isFullscreen: boolean) => void;
  onSubOverlayChange?: (hasOverlay: boolean) => void;
  closeEditorSignal?: number;
  refreshSignal?: number;
  onOpenProfile?: () => void;
  onBack?: () => void;
  onReturnToHistory?: (source: SourceHistoryMeta, note: NoteItem) => Promise<void> | void;
  isActive?: boolean;
}

function getCompactNoteSurface(
  colorId: string,
  isDark = false,
  translucent = true
): { bg: string; border: string } {
  if (isDark) {
    if (translucent) {
      switch (colorId) {
        case 'mint':
        case 'sage':
          return { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(52, 211, 153, 0.48)' };
        case 'coral':
        case 'blossom':
        case 'peach':
          return { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(251, 113, 133, 0.48)' };
        case 'sky':
        case 'dusk':
          return { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(96, 165, 250, 0.48)' };
        case 'lavender':
          return { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(167, 139, 250, 0.50)' };
        case 'sand':
          return { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(251, 191, 36, 0.48)' };
        case 'clay':
        case 'charcoal':
        default:
          return { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(148, 163, 184, 0.34)' };
      }
    }
    switch (colorId) {
      case 'mint':
      case 'sage':
        return { bg: '#0f3b2e', border: '#10b981' };
      case 'coral':
      case 'blossom':
      case 'peach':
        return { bg: '#441a24', border: '#f43f5e' };
      case 'sky':
      case 'dusk':
        return { bg: '#122d4e', border: '#3b82f6' };
      case 'lavender':
        return { bg: '#2e1f4e', border: '#a855f7' };
      case 'sand':
        return { bg: '#3e2e12', border: '#f59e0b' };
      case 'clay':
      case 'charcoal':
      default:
        return { bg: '#1e293b', border: '#475569' };
    }
  }
  if (translucent) {
    switch (colorId) {
      case 'mint':
      case 'sage':
        return { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(52, 211, 153, 0.62)' };
      case 'coral':
      case 'blossom':
      case 'peach':
        return { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(251, 113, 133, 0.60)' };
      case 'sky':
      case 'dusk':
        return { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(56, 189, 248, 0.60)' };
      case 'lavender':
        return { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(192, 132, 252, 0.60)' };
      case 'sand':
        return { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(251, 191, 36, 0.62)' };
      case 'clay':
      case 'charcoal':
        return { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(148, 163, 184, 0.65)' };
      default:
        return { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(255, 255, 255, 0.90)' };
    }
  }
  switch (colorId) {
    case 'mint':
    case 'sage':
      return { bg: '#d1fae5', border: '#6ee7b7' };
    case 'coral':
    case 'blossom':
    case 'peach':
      return { bg: '#ffe4e6', border: '#fda4af' };
    case 'sky':
    case 'dusk':
      return { bg: '#e0f2fe', border: '#7dd3fc' };
    case 'lavender':
      return { bg: '#f3e8ff', border: '#d8b4fe' };
    case 'sand':
      return { bg: '#fef3c7', border: '#fcd34d' };
    case 'clay':
    case 'charcoal':
      return { bg: '#e2e8f0', border: '#94a3b8' };
    default:
      return { bg: '#ffffff', border: '#cbd5e1' };
  }
}

const TAG_COLOR_PALETTES = [
  'bg-emerald-200 text-emerald-950 border border-emerald-300', // Vivid emerald (Food / Store)
  'bg-rose-200 text-rose-950 border border-rose-300', // Vivid coral (Shopping)
  'bg-sky-200 text-sky-950 border border-sky-300', // Vivid sky (Work / Finance)
  'bg-purple-200 text-purple-950 border border-purple-300', // Vivid violet (Personal / Vendors)
  'bg-amber-200 text-amber-950 border border-amber-300', // Vivid amber (Math / Ideas)
  'bg-teal-200 text-teal-950 border border-teal-300', // Vivid teal
];

function getTagColorClass(label: string): string {
  const lower = label.trim().toLowerCase();
  if (lower.includes('food') || lower.includes('grocery') || lower.includes('store')) {
    return TAG_COLOR_PALETTES[0];
  }
  if (lower.includes('shop') || lower.includes('gift') || lower.includes('b-day')) {
    return TAG_COLOR_PALETTES[1];
  }
  if (lower.includes('work') || lower.includes('finan') || lower.includes('calc') || lower.includes('unit')) {
    return TAG_COLOR_PALETTES[2];
  }
  if (lower.includes('personal') || lower.includes('goal') || lower.includes('vendor')) {
    return TAG_COLOR_PALETTES[3];
  }
  if (lower.includes('math') || lower.includes('idea') || lower.includes('formula')) {
    return TAG_COLOR_PALETTES[4];
  }
  let hash = 0;
  for (let i = 0; i < lower.length; i++) {
    hash = (hash * 31 + lower.charCodeAt(i)) >>> 0;
  }
  return TAG_COLOR_PALETTES[hash % TAG_COLOR_PALETTES.length];
}

function formatDynamicItemDateTime(isoString?: string | null, fallbackMs?: number): string {
  const rawDate = isoString ? new Date(isoString) : new Date(fallbackMs ?? Date.now());
  const validDate = Number.isNaN(rawDate.getTime()) ? new Date(fallbackMs ?? Date.now()) : rawDate;
  const datePart = validDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = validDate.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} • ${timePart}`;
}

export default function NotesView({
  currentUser,
  triggerVibration,
  onFullScreenChange,
  onSubOverlayChange,
  closeEditorSignal = 0,
  refreshSignal = 0,
  onOpenProfile,
  onBack,
  onReturnToHistory,
  isActive = true,
}: NotesViewProps) {
  const { isDark } = useTheme();
  const [isMounted, setIsMounted] = useState(false);
  const [notes, setNotes] = useState<NoteItem[]>(() => getLocalNotes(currentUser?.id));
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [onlyPinned, setOnlyPinned] = useState(false);

  // Batch Selection State (Activated by Long-Press)
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);

  // Deletion Safeguard Modal State
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<
    { type: 'single'; note: NoteItem } | { type: 'batch'; ids: string[] } | null
  >(null);
  const [isReturningToHistory, setIsReturningToHistory] = useState(false);

  // Unified Full-Page Note Editing View State
  const [editingNote, setEditingNote] = useState<NoteItem | null>(null);
  const [isEditingNoteContent, setIsEditingNoteContent] = useState(false);
  const [isNewDraft, setIsNewDraft] = useState(false);
  const [hasSavedCurrentNote, setHasSavedCurrentNote] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [showThreeDotMenu, setShowThreeDotMenu] = useState(false);
  const [showColorPaletteSubmenu, setShowColorPaletteSubmenu] = useState(false);
  const [checklistDraftItem, setChecklistDraftItem] = useState('');
  const [fullPageNewTag, setFullPageNewTag] = useState('');
  const [showFullPageTagInput, setShowFullPageTagInput] = useState(false);
  const [showFullPageReminder, setShowFullPageReminder] = useState(false);
  const [showManagerMenu, setShowManagerMenu] = useState(false);
  const [notificationPerm, setNotificationPerm] = useState<NotificationPermission | 'unsupported'>('default');
  const [liveClockMs, setLiveClockMs] = useState<number>(() => Date.now());

  const managerMenuBtnRef = useRef<HTMLButtonElement>(null);
  const threeDotMenuBtnRef = useRef<HTMLButtonElement>(null);
  const noteTitleRef = useRef<HTMLTextAreaElement>(null);
  const noteContentRef = useRef<HTMLTextAreaElement>(null);
  const onFullScreenChangeRef = useRef(onFullScreenChange);
  onFullScreenChangeRef.current = onFullScreenChange;
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressFiredRef = useRef<boolean>(false);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);

  // Hydration mount & notification permission tracker
  useEffect(() => {
    setIsMounted(true);
    const updatePerm = () => {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setNotificationPerm(Notification.permission);
      } else {
        setNotificationPerm('unsupported');
      }
    };
    updatePerm();
    window.addEventListener('focus', updatePerm);
    return () => window.removeEventListener('focus', updatePerm);
  }, []);

  // Layout Optimization: Hide Main Header while full-screen note editor is open and lock background scroll.
  // Depend strictly on primitive `isEditingNoteOpen` so typing in the note never toggles overflow or resets scroll.
  const isEditingNoteOpen = Boolean(editingNote);
  useEffect(() => {
    if (isActive && isEditingNoteOpen) {
      onFullScreenChangeRef.current?.(true);
      const originalBodyOverflow = document.body.style.overflow;
      const originalHtmlOverflow = document.documentElement.style.overflow;
      const originalBodyOverscroll = document.body.style.overscrollBehavior;
      const originalHtmlOverscroll = document.documentElement.style.overscrollBehavior;

      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overscrollBehavior = 'none';
      document.documentElement.style.overscrollBehavior = 'none';

      return () => {
        onFullScreenChangeRef.current?.(false);
        document.body.style.overflow = originalBodyOverflow;
        document.documentElement.style.overflow = originalHtmlOverflow;
        document.body.style.overscrollBehavior = originalBodyOverscroll;
        document.documentElement.style.overscrollBehavior = originalHtmlOverscroll;
      };
    } else {
      onFullScreenChangeRef.current?.(false);
    }
  }, [isActive, isEditingNoteOpen]);

  // Keep dynamic timestamp fresh while full-page note editor is open and active
  useEffect(() => {
    if (!isActive || !isEditingNoteOpen) return;
    setLiveClockMs(Date.now());
    const interval = setInterval(() => {
      setLiveClockMs(Date.now());
    }, 15000);
    return () => clearInterval(interval);
  }, [isActive, isEditingNoteOpen]);

  // Scroll-preserving auto-resize for note title & body textareas (prevents jump-to-top on long edits)
  const editingNoteTitleValue = editingNote?.title ?? '';
  const editingNoteContentValue = editingNote?.content ?? '';
  const editingNoteIsChecklist = Boolean(editingNote?.isChecklist);
  const editingNoteIdValue = editingNote?.id ?? '';

  useLayoutEffect(() => {
    const el = noteTitleRef.current;
    if (!el || !isEditingNoteOpen || !isEditingNoteContent) return;
    const syncHeight = () => resizeTextareaPreservingScroll(el, 0);
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [isEditingNoteOpen, isEditingNoteContent, editingNoteIdValue, editingNoteTitleValue]);

  useLayoutEffect(() => {
    const el = noteContentRef.current;
    if (!el || !isEditingNoteOpen || !isEditingNoteContent || editingNoteIsChecklist) return;
    const syncHeight = () => resizeTextareaPreservingScroll(el, 280);
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [isEditingNoteOpen, isEditingNoteContent, editingNoteIdValue, editingNoteIsChecklist, editingNoteContentValue]);

  const hasOpenSubOverlay = Boolean(editingNote || confirmDeleteTarget || selectedNoteIds.length > 0);
  useEffect(() => {
    onSubOverlayChange?.(isActive && hasOpenSubOverlay);
    return () => {
      onSubOverlayChange?.(false);
    };
  }, [isActive, hasOpenSubOverlay, onSubOverlayChange]);

  const lastCloseSignalRef = useRef(closeEditorSignal);
  const handleCloseEditorRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (closeEditorSignal > lastCloseSignalRef.current) {
      lastCloseSignalRef.current = closeEditorSignal;
      if (confirmDeleteTarget) {
        setConfirmDeleteTarget(null);
      } else if (showThreeDotMenu) {
        setShowThreeDotMenu(false);
        setShowColorPaletteSubmenu(false);
      } else if (editingNote) {
        handleCloseEditorRef.current?.();
      } else if (selectedNoteIds.length > 0) {
        setSelectedNoteIds([]);
      }
    }
  }, [closeEditorSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep local notes synchronously updated whenever user scope changes (zero loader flash)
  useLayoutEffect(() => {
    const localNotes = getLocalNotes(currentUser?.id);
    setNotes(localNotes);
    setLoading(false);
  }, [currentUser?.id]);

  // Seamless non-blocking background sync after paint & subscribe to offline sync updates
  useEffect(() => {
    let isSubscribed = true;
    const cancelBg = scheduleBackgroundSync(() => {
      if (!isSubscribed) return;
      void fetchNotes(currentUser?.id).then((data) => {
        if (isSubscribed) {
          setNotes(data);
          setLoading(false);
        }
      });
    }, 250);

    const handleSyncUpdated = () => {
      const freshLocal = getLocalNotes(currentUser?.id);
      setNotes(freshLocal);
    };

    window.addEventListener('calcmax:sync-updated', handleSyncUpdated);
    window.addEventListener('calcmax:notes-tasks-updated', handleSyncUpdated);
    return () => {
      isSubscribed = false;
      cancelBg();
      window.removeEventListener('calcmax:sync-updated', handleSyncUpdated);
      window.removeEventListener('calcmax:notes-tasks-updated', handleSyncUpdated);
    };
  }, [currentUser?.id]);

  // Trigger unified Service Worker reminder check when notes update
  useEffect(() => {
    if (notes.some((n) => Boolean(n.reminderAt))) {
      void checkAndFireDueReminders();
    }
  }, [notes]);

  // Long-press detection helpers for touch and desktop
  const handleStartLongPress = (id: string, clientX?: number, clientY?: number) => {
    if (selectedNoteIds.length > 0) return; // In selection mode already
    isLongPressFiredRef.current = false;
    if (clientX !== undefined && clientY !== undefined) {
      touchStartPosRef.current = { x: clientX, y: clientY };
    }
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      isLongPressFiredRef.current = true;
      setSelectedNoteIds([id]);
    }, 500);
  };

  const handleCancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartPosRef.current && e.touches[0]) {
      const dx = Math.abs(e.touches[0].clientX - touchStartPosRef.current.x);
      const dy = Math.abs(e.touches[0].clientY - touchStartPosRef.current.y);
      if (dx > 10 || dy > 10) {
        handleCancelLongPress();
      }
    }
  };

  // Pull-to-refresh / external signal scoped purely to Notes Manager
  const handleManualRefresh = async () => {
    try {
      const freshNotes = await fetchNotes(currentUser?.id, { force: true });
      setNotes(freshNotes);
      showNotification({
        id: 'notes-refresh',
        message: 'Notes updated',
        type: 'success',
        duration: 2200,
      });
    } catch (err) {
      console.warn('Notes refresh notice:', err);
    }
  };

  const lastRefreshSignalRef = useRef(0);
  useEffect(() => {
    if (refreshSignal > lastRefreshSignalRef.current) {
      lastRefreshSignalRef.current = refreshSignal;
      void handleManualRefresh();
    }
  }, [refreshSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  const openNewNoteEditor = () => {
    const quota = checkStorageQuotaBeforeAdd(currentUser?.id);
    if (!quota.allowed) {
      triggerStorageFullPopup(quota.snapshot, currentUser?.id);
      return;
    }

    const nowIso = new Date().toISOString();
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const notesBackupEnabled = currentUser?.id ? getBackupPermissions(currentUser.id).notes : false;
    const blankDraft: NoteItem = {
      id: 'note-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      userId: currentUser?.id,
      title: '',
      content: '',
      color: 'default',
      isPinned: false,
      isChecklist: false,
      checklistItems: [],
      labels: [],
      reminderAt: null,
      isEmergency: false,
      syncStatus: currentUser?.id && !isOffline && notesBackupEnabled ? 'synced' : 'unsynced',
      createdOffline: isOffline,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setEditingNote(blankDraft);
    setIsEditingNoteContent(true);
    setIsNewDraft(true);
    setHasSavedCurrentNote(false);
    setHasUnsavedChanges(false);
    setShowThreeDotMenu(false);
    setChecklistDraftItem('');
    setFullPageNewTag('');
    setShowFullPageTagInput(false);
    setShowFullPageReminder(false);
  };

  const openExistingNoteEditor = (note: NoteItem) => {
    const isImportedFromHistory = Boolean(resolveNoteSourceHistory(note));
    const displayContent = isImportedFromHistory ? formatCleanBodyText(note.content) : note.content;
    setEditingNote({
      ...note,
      content: displayContent,
      checklistItems: note.checklistItems.map((ci) => ({ ...ci })),
      labels: [...note.labels],
      sourceHistory: note.sourceHistory ? { ...note.sourceHistory } : null,
    });
    setIsEditingNoteContent(false);
    setIsNewDraft(false);
    setHasSavedCurrentNote(true);
    setHasUnsavedChanges(false);
    setShowThreeDotMenu(false);
    setShowColorPaletteSubmenu(false);
    setChecklistDraftItem('');
    setFullPageNewTag('');
    setShowFullPageTagInput(false);
    setShowFullPageReminder(false);
  };

  const updateEditingNote = (updater: (prev: NoteItem) => NoteItem) => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    setLiveClockMs(nowMs);
    setEditingNote((prev) => {
      if (!prev) return prev;
      return {
        ...updater(prev),
        updatedAt: nowIso,
      };
    });
    setHasUnsavedChanges(true);
  };

  // Deletion Safeguards (Requires explicit confirmation modal)
  const promptDeleteSingle = (note: NoteItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setConfirmDeleteTarget({ type: 'single', note });
  };

  const promptDeleteBatch = () => {
    if (selectedNoteIds.length === 0) return;
    setConfirmDeleteTarget({ type: 'batch', ids: selectedNoteIds });
  };

  const executeConfirmedDeletion = () => {
    if (!confirmDeleteTarget) return;
    const target = confirmDeleteTarget;
    const activeUserId = currentUser?.id;

    if (target.type === 'single') {
      const noteId = target.note.id;
      const updated = notes.filter((n) => n.id !== noteId);
      setNotes(updated);
      saveLocalNotes(updated, activeUserId);

      if (editingNote?.id === noteId) {
        setEditingNote(null);
      }
      setSelectedNoteIds((prev) => prev.filter((id) => id !== noteId));

      if (activeUserId) {
        void deleteNoteFromSupabase(noteId, activeUserId).catch(() => {});
      }
    } else {
      const idsToDelete = target.ids;
      const updated = notes.filter((n) => !idsToDelete.includes(n.id));
      setNotes(updated);
      saveLocalNotes(updated, activeUserId);

      if (editingNote && idsToDelete.includes(editingNote.id)) {
        setEditingNote(null);
      }
      setSelectedNoteIds([]);

      if (activeUserId) {
        void deleteNotesBatchFromSupabase(idsToDelete, activeUserId).catch(() => {});
      }
    }

    const deletedCount = target.type === 'single' ? 1 : target.ids.length;
    setConfirmDeleteTarget(null);
    refreshLocalStorageSnapshot(activeUserId);
    showNotification({
      id: 'notes-delete',
      message: deletedCount === 1 ? 'Note deleted' : `Deleted ${deletedCount} notes`,
      type: 'success',
      duration: 2200,
    });
  };

  // Batch Selection Handlers
  const handleToggleSelectNote = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedNoteIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleShareNotes = async (targetNotes: NoteItem[], _inEditor = false) => {
    if (targetNotes.length === 0) return;
    const payload = formatNotesForShare(targetNotes);
    const outcome = await shareTextContent(payload);
    if (outcome === 'shared' || outcome === 'copied') {
      const msg = outcome === 'shared' ? 'Shared' : 'Copied to share';
      showNotification({
        id: 'notes-share',
        message: msg,
        type: 'success',
        duration: 2000,
      });
    }
  };

  const handleSelectAll = () => {
    const allFilteredIds = filteredNotes.map((n) => n.id);
    if (selectedNoteIds.length === allFilteredIds.length) {
      setSelectedNoteIds([]);
    } else {
      setSelectedNoteIds(allFilteredIds);
    }
  };

  const handleCancelSelection = () => {
    setSelectedNoteIds([]);
  };

  const handleTogglePin = async (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    suppressOfflineSyncNotifications(3000);
    const updated = notes.map((n) =>
      n.id === id ? { ...n, isPinned: !n.isPinned, updatedAt: new Date().toISOString() } : n
    );
    setNotes(updated);
    saveLocalNotes(updated, currentUser?.id);

    const target = updated.find((n) => n.id === id);
    if (target) {
      showNotification({
        id: 'notes-pin',
        message: target.isPinned ? 'Note pinned' : 'Note unpinned',
        type: 'info',
        duration: 1800,
      });
    }
    if (target && currentUser?.id) {
      const res = await upsertNoteToSupabase(target, currentUser.id);
      if (res.success) {
        setNotes((prev) =>
          prev.map((n) =>
            n.id === id ? { ...n, syncStatus: 'synced', createdOffline: false } : n
          )
        );
      }
    }
  };

  const handleBatchUpdateColor = async (newColor: string) => {
    if (selectedNoteIds.length === 0) return;
    const nowIso = new Date().toISOString();
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const notesBackupEnabled = currentUser?.id ? getBackupPermissions(currentUser.id).notes : false;
    const updated = notes.map((n) =>
      selectedNoteIds.includes(n.id)
        ? {
            ...n,
            color: newColor,
            syncStatus:
              isOffline || !currentUser?.id || !notesBackupEnabled
                ? ('unsynced' as const)
                : (n.syncStatus ?? ('synced' as const)),
            updatedAt: nowIso,
          }
        : n
    );
    setNotes(updated);
    saveLocalNotes(updated, currentUser?.id);

    for (const id of selectedNoteIds) {
      const target = updated.find((n) => n.id === id);
      if (target && currentUser?.id) {
        const res = await upsertNoteToSupabase(target, currentUser.id);
        setNotes((prev) => {
          const next = prev.map((n) =>
            n.id === id
              ? {
                  ...n,
                  syncStatus: res.syncStatus,
                  createdOffline: res.success ? false : n.createdOffline,
                }
              : n
          );
          if (!res.success) {
            saveLocalNotes(next, currentUser.id);
          }
          return next;
        });
      }
    }
  };

  const handleAddChecklistItemToEditor = () => {
    if (!editingNote || !checklistDraftItem.trim()) return;
    const existingChecklistWords = editingNote.checklistItems.reduce(
      (acc, item) => acc + countWords(item.text),
      0
    );
    const remainingWords = Math.max(0, MAX_BODY_WORDS - existingChecklistWords);
    if (remainingWords === 0) {
      showNotification({
        id: 'notes-body-limit',
        message: `Note content is limited to ${MAX_BODY_WORDS} words max`,
        type: 'warning',
        duration: 2400,
      });
      return;
    }
    const clamped = clampToMaxWords(checklistDraftItem.trim(), remainingWords);
    const textToAdd = clamped.value.trim();
    if (!textToAdd) return;
    if (clamped.truncated) {
      showNotification({
        id: 'notes-body-limit',
        message: `Checklist trimmed to ${MAX_BODY_WORDS} words max`,
        type: 'warning',
        duration: 2400,
      });
    }
    updateEditingNote((prev) => ({
      ...prev,
      checklistItems: [
        ...prev.checklistItems,
        { id: 'item-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5), text: textToAdd, completed: false },
      ],
    }));
    setChecklistDraftItem('');
  };

  const handleAddTagInEditor = (tagText?: string) => {
    if (!editingNote) return;
    const tag = clampChars((tagText ?? fullPageNewTag).trim(), UI_INPUT_LIMITS.noteLabelChars);
    if (!tag) return;
    if (editingNote.labels.length >= 20) {
      showNotification({
        id: 'notes-tag-count-limit',
        message: 'Maximum 20 tags per note',
        type: 'warning',
        duration: 2000,
      });
      return;
    }
    if (!editingNote.labels.includes(tag)) {
      updateEditingNote((prev) => ({
        ...prev,
        labels: [...prev.labels, tag],
      }));
    }
    if (!tagText) {
      setFullPageNewTag('');
    }
  };

  // Unified Persist Action (keeps editor open so user sees Saved badge & 3-dot Color Menu)
  const persistNoteInEditor = async (closeAfter: boolean = false) => {
    if (!editingNote) return;

    const isBlankDraft =
      !editingNote.title.trim() &&
      !editingNote.content.trim() &&
      editingNote.checklistItems.length === 0 &&
      editingNote.labels.length === 0 &&
      !editingNote.reminderAt;

    if (isNewDraft && !hasSavedCurrentNote && isBlankDraft && closeAfter) {
      setEditingNote(null);
      setShowThreeDotMenu(false);
      return;
    }

    const clampedTitle = clampChars(
      clampToMaxWords(editingNote.title, MAX_TITLE_WORDS).value,
      UI_INPUT_LIMITS.noteTitleChars,
      true
    ).trim();
    const clampedContent = clampChars(
      clampToMaxWords(editingNote.content, MAX_BODY_WORDS).value,
      UI_INPUT_LIMITS.noteContentChars,
      true
    );
    const clampedChecklistItems = editingNote.checklistItems.map((ci) => ({
      ...ci,
      text: clampChars(ci.text, UI_INPUT_LIMITS.noteChecklistItemChars),
    }));
    const clampedLabels = editingNote.labels
      .map((lbl) => clampChars(lbl.trim(), UI_INPUT_LIMITS.noteLabelChars))
      .filter(Boolean)
      .slice(0, 20);
    const normalizedTitle =
      clampedTitle || (!closeAfter && isBlankDraft ? 'Untitled Note' : clampedTitle);
    const existingNote = notes.find((n) => n.id === editingNote.id);
    const isPinOnlyEdit = Boolean(
      existingNote &&
        existingNote.title === normalizedTitle &&
        existingNote.content === clampedContent &&
        existingNote.color === editingNote.color &&
        existingNote.isChecklist === editingNote.isChecklist &&
        existingNote.reminderAt === editingNote.reminderAt &&
        Boolean(existingNote.isEmergency) === Boolean(editingNote.isEmergency) &&
        JSON.stringify(existingNote.checklistItems) === JSON.stringify(clampedChecklistItems) &&
        JSON.stringify(existingNote.labels) === JSON.stringify(clampedLabels)
    );
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const notesBackupEnabled = currentUser?.id ? getBackupPermissions(currentUser.id).notes : false;
    const nextSyncStatus: 'synced' | 'unsynced' = isPinOnlyEdit
      ? (existingNote?.syncStatus ?? 'synced')
      : isOffline || !currentUser?.id || !notesBackupEnabled
        ? 'unsynced'
        : (existingNote?.syncStatus ?? 'synced');
    const nextCreatedOffline = isPinOnlyEdit
      ? Boolean(existingNote?.createdOffline)
      : Boolean(existingNote?.createdOffline || isOffline);

    const noteToSave: NoteItem = {
      ...editingNote,
      title: normalizedTitle,
      content: clampedContent,
      checklistItems: clampedChecklistItems,
      labels: clampedLabels,
      syncStatus: nextSyncStatus,
      createdOffline: nextCreatedOffline,
      updatedAt: new Date().toISOString(),
    };

    if (isNewDraft && !hasSavedCurrentNote) {
      const quota = checkStorageQuotaBeforeAdd(currentUser?.id, noteToSave);
      if (!quota.allowed) {
        triggerStorageFullPopup(quota.snapshot, currentUser?.id);
        return;
      }
    }

    const updated = [
      noteToSave,
      ...notes.filter((n) => n.id !== noteToSave.id),
    ];

    setNotes(updated);
    saveLocalNotes(updated, currentUser?.id);
    refreshLocalStorageSnapshot(currentUser?.id);
    setIsNewDraft(false);
    setHasSavedCurrentNote(true);
    setHasUnsavedChanges(false);

    if (closeAfter) {
      setEditingNote(null);
      setShowThreeDotMenu(false);
    } else {
      setEditingNote(noteToSave);
    }

    if (currentUser?.id) {
      const res = await upsertNoteToSupabase(noteToSave, currentUser.id);
      if (res.success || !isPinOnlyEdit) {
        const finalSyncStatus = res.success ? 'synced' : res.syncStatus;
        const finalCreatedOffline = res.success ? false : nextCreatedOffline;
        setNotes((prev) => {
          const next = prev.map((n) =>
            n.id === noteToSave.id
              ? { ...n, syncStatus: finalSyncStatus, createdOffline: finalCreatedOffline }
              : n
          );
          if (!res.success) {
            saveLocalNotes(next, currentUser.id);
          }
          return next;
        });
        if (!closeAfter) {
          setEditingNote((prev) =>
            prev && prev.id === noteToSave.id
              ? { ...prev, syncStatus: finalSyncStatus, createdOffline: finalCreatedOffline }
              : prev
          );
        }
      }
    }
  };

  const handleChangeSavedNoteColor = async (colorId: string) => {
    if (!editingNote) return;
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const notesBackupEnabled = currentUser?.id ? getBackupPermissions(currentUser.id).notes : false;
    const updatedNote: NoteItem = {
      ...editingNote,
      color: colorId,
      syncStatus:
        isOffline || !currentUser?.id || !notesBackupEnabled
          ? 'unsynced'
          : (editingNote.syncStatus ?? 'synced'),
      updatedAt: new Date().toISOString(),
    };

    const updated = [
      updatedNote,
      ...notes.filter((n) => n.id !== updatedNote.id),
    ];

    setEditingNote(updatedNote);
    setNotes(updated);
    saveLocalNotes(updated, currentUser?.id);
    setHasUnsavedChanges(false);
    setShowColorPaletteSubmenu(false);
    setShowThreeDotMenu(false);
    showNotification({
      id: 'notes-color',
      message: 'Note color updated',
      type: 'success',
      duration: 1800,
    });

    if (currentUser?.id) {
      const res = await upsertNoteToSupabase(updatedNote, currentUser.id);
      const finalCreatedOffline = res.success ? false : updatedNote.createdOffline;
      setNotes((prev) => {
        const next = prev.map((n) =>
          n.id === updatedNote.id
            ? { ...n, syncStatus: res.syncStatus, createdOffline: finalCreatedOffline }
            : n
        );
        if (!res.success) {
          saveLocalNotes(next, currentUser.id);
        }
        return next;
      });
      setEditingNote((prev) =>
        prev && prev.id === updatedNote.id
          ? { ...prev, syncStatus: res.syncStatus, createdOffline: finalCreatedOffline }
          : prev
      );
    }
  };

  const activeNoteSourceHistory = useMemo(
    () => resolveNoteSourceHistory(editingNote),
    [editingNote]
  );

  const handleReturnNoteToHistory = async () => {
    if (!editingNote || !activeNoteSourceHistory || isReturningToHistory) return;

    const source = activeNoteSourceHistory;
    const noteSnapshot = editingNote;

    const restoredCandidate = {
      id: source.id || 'item-' + Date.now(),
      type: source.type,
      details: source.details,
      result: source.result,
      savedAmount: source.savedAmount,
      isFavorite: Boolean(source.isFavorite),
      createdAt: source.createdAt || new Date().toISOString(),
      timestamp:
        source.timestamp ||
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const quota = checkStorageQuotaBeforeAdd(currentUser?.id, restoredCandidate, noteSnapshot);
    if (!quota.allowed) {
      triggerStorageFullPopup(quota.snapshot, currentUser?.id);
      return;
    }

    setIsReturningToHistory(true);
    suppressOfflineSyncNotifications(5000);
    try {
      const updated = notes.filter((n) => n.id !== noteSnapshot.id);
      setNotes(updated);
      saveLocalNotes(updated, currentUser?.id);
      setSelectedNoteIds((prev) => prev.filter((id) => id !== noteSnapshot.id));
      setShowThreeDotMenu(false);
      setEditingNote(null);
      setIsNewDraft(false);
      setHasSavedCurrentNote(false);
      setHasUnsavedChanges(false);

      if (currentUser?.id) {
        await deleteNoteFromSupabase(noteSnapshot.id, currentUser.id);
      }
      refreshLocalStorageSnapshot(currentUser?.id);

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('calcmax:notes-tasks-updated'));
      }

      triggerVibration?.('success');
      if (onReturnToHistory) {
        await onReturnToHistory(source, noteSnapshot);
      } else {
        showNotification({
          id: 'notes-return-history',
          message: 'Returned to History',
          type: 'success',
          duration: 2200,
        });
      }
    } finally {
      setIsReturningToHistory(false);
    }
  };

  const handleCloseEditor = () => {
    if (!editingNote) return;
    const isBlankDraft =
      isNewDraft &&
      !hasSavedCurrentNote &&
      !editingNote.title.trim() &&
      !editingNote.content.trim() &&
      editingNote.checklistItems.length === 0 &&
      editingNote.labels.length === 0 &&
      !editingNote.reminderAt;

    if (isBlankDraft) {
      setEditingNote(null);
      setShowThreeDotMenu(false);
      return;
    }

    if (hasUnsavedChanges || !hasSavedCurrentNote) {
      void persistNoteInEditor(true);
    } else {
      setEditingNote(null);
      setShowThreeDotMenu(false);
    }
  };

  handleCloseEditorRef.current = handleCloseEditor;

  // Distinct labels across all notes
  const allLabels = useMemo(() => {
    const set = new Set<string>();
    notes.forEach((n) => n.labels.forEach((l) => set.add(l)));
    return Array.from(set);
  }, [notes]);

  // Filter & sort notes (Pinned first for unified compact multi-column grid)
  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes
      .filter((n) => {
        const matchPinned = onlyPinned ? n.isPinned : true;
        const matchSearch =
          q === '' ||
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          n.labels.some((lbl) => lbl.toLowerCase().includes(q)) ||
          n.checklistItems.some((ci) => ci.text.toLowerCase().includes(q));
        const matchLabel = selectedLabel === null || n.labels.includes(selectedLabel);
        return matchPinned && matchSearch && matchLabel;
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) {
          return a.isPinned ? -1 : 1;
        }
        const timeA = Math.max(
          new Date(a.createdAt || 0).getTime() || 0,
          new Date(a.updatedAt || 0).getTime() || 0
        );
        const timeB = Math.max(
          new Date(b.createdAt || 0).getTime() || 0,
          new Date(b.updatedAt || 0).getTime() || 0
        );
        return timeB - timeA;
      });
  }, [notes, searchQuery, selectedLabel, onlyPinned]);

  const editingColorTheme = editingNote
    ? NOTE_COLORS.find((c) => c.id === editingNote.color) || NOTE_COLORS[0]
    : NOTE_COLORS[0];

  return (
    <div data-manager-view="notes" className="w-full max-w-full min-w-0 space-y-3 pb-4 overflow-x-clip overflow-y-visible">
      {/* Sticky Header: Back + Title + Profile Avatar, Search Bar + Three-Dot Menu, and Filter Chips */}
      <div
        data-sticky-secondary-header="notes"
        className="sticky top-0 z-40 w-full pt-2 pb-3 bg-transparent transition-colors"
      >
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 space-y-2.5">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            {onBack && (
              <button
                type="button"
                data-glass="back-btn"
                onClick={onBack}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl text-slate-800 active:scale-95 transition-all cursor-pointer shrink-0"
                aria-label="Back"
                title="Back"
              >
                <ArrowLeft className="w-[22px] h-[22px] stroke-[2.25]" />
              </button>
            )}
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight uppercase truncate">
              Notes Manager
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <OfflineWifiIndicator />
            <motion.button
              type="button"
              data-glass="profile-icon"
              whileTap={{ scale: 0.92 }}
              whileHover={{ scale: 1.04 }}
              onClick={() => onOpenProfile?.()}
              className="w-[44px] h-[44px] min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 shrink-0"
              aria-label="Open Profile & Account Settings"
              title={
                currentUser
                  ? `Profile: ${currentUser.user_metadata?.full_name || currentUser.email}`
                  : 'Profile & Account Settings'
              }
            >
              {currentUser?.user_metadata?.avatar_url ? (
                <img
                  src={currentUser.user_metadata.avatar_url}
                  alt={currentUser.user_metadata?.full_name || 'Profile'}
                  className="w-8 h-8 rounded-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : currentUser ? (
                <span className="font-extrabold text-[15px] leading-none">
                  {(
                    (currentUser.user_metadata?.full_name || currentUser.email || 'U')[0] ||
                    'U'
                  ).toUpperCase()}
                </span>
              ) : (
                <User className="w-5 h-5 stroke-[2.2]" />
              )}
            </motion.button>
          </div>
        </div>

        {/* Shortened Search Bar + Three-Dot Overflow Menu */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-[18px] h-[18px] stroke-[2.15] text-slate-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-glass="search"
              maxLength={UI_INPUT_LIMITS.searchChars}
              value={searchQuery}
              onChange={(e) => setSearchQuery(clampChars(e.target.value, UI_INPUT_LIMITS.searchChars))}
              onPaste={(e) =>
                handleClampedPaste(e, setSearchQuery, (v) =>
                  clampChars(v, UI_INPUT_LIMITS.searchChars)
                )
              }
              placeholder="Search your notes..."
              aria-label="Search your notes"
              className="w-full min-h-[46px] bg-white/70 backdrop-blur-[10px] border border-slate-400/70 text-slate-950 font-medium text-[15px] sm:text-base rounded-2xl py-2.5 pl-11 pr-10 shadow-[0_2px_8px_rgba(15,23,42,0.06)] placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-600 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1.5 cursor-pointer"
                aria-label="Clear notes search"
              >
                <X className="w-4 h-4 stroke-[2.25]" />
              </button>
            )}
          </div>

          <div className="relative shrink-0">
            <button
              ref={managerMenuBtnRef}
              type="button"
              id="notes-header-menu-btn"
              data-glass={showManagerMenu ? 'control-active' : 'control'}
              onClick={() => setShowManagerMenu((prev) => !prev)}
              className="relative min-w-[46px] min-h-[46px] rounded-2xl text-slate-700 active:scale-95 flex items-center justify-center transition-all cursor-pointer"
              aria-label="Notes actions menu"
              aria-expanded={showManagerMenu}
              title="Notes actions"
            >
              <EllipsisVertical className="w-5 h-5 stroke-[2.2]" />
              {selectedNoteIds.length > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-amber-500 text-white text-[11px] font-extrabold flex items-center justify-center shadow-sm">
                  {selectedNoteIds.length}
                </span>
              )}
            </button>

            <FrostedMenuPortal
              open={showManagerMenu}
              anchorRef={managerMenuBtnRef}
              onClose={() => setShowManagerMenu(false)}
              widthClassName="w-[min(15.5rem,calc(100vw-1.25rem))] sm:w-64"
              offsetY={8}
              zIndexClassName="z-[100030]"
              ariaLabel="Notes actions"
            >
              {/* 1. Select All */}
              <button
                type="button"
                disabled={filteredNotes.length === 0}
                onClick={() => {
                  setShowManagerMenu(false);
                  handleSelectAll();
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2.5 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <ListChecks className="w-[18px] h-[18px] stroke-[2.1] text-slate-500 shrink-0" />
                  <span>
                    {filteredNotes.length > 0 && selectedNoteIds.length === filteredNotes.length
                      ? 'Deselect All'
                      : 'Select All'}
                  </span>
                </span>
                {selectedNoteIds.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 text-xs font-bold">
                    {selectedNoteIds.length}
                  </span>
                )}
              </button>

              {/* 2. Share */}
              <button
                type="button"
                disabled={filteredNotes.length === 0}
                onClick={() => {
                  setShowManagerMenu(false);
                  const targetNotes =
                    selectedNoteIds.length > 0
                      ? notes.filter((n) => selectedNoteIds.includes(n.id))
                      : filteredNotes;
                  void handleShareNotes(targetNotes, false);
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2.5 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Share2 className="w-[18px] h-[18px] stroke-[2.1] text-sky-600 shrink-0" />
                  <span>Share</span>
                </span>
                {selectedNoteIds.length > 0 && (
                  <span className="text-xs font-bold text-slate-400">
                    ({selectedNoteIds.length})
                  </span>
                )}
              </button>

              {/* 3. Delete */}
              <button
                type="button"
                disabled={filteredNotes.length === 0 && selectedNoteIds.length === 0}
                onClick={() => {
                  setShowManagerMenu(false);
                  if (selectedNoteIds.length > 0) {
                    promptDeleteBatch();
                  } else if (filteredNotes.length === 1) {
                    promptDeleteSingle(filteredNotes[0]);
                  } else if (filteredNotes.length > 1) {
                    setConfirmDeleteTarget({
                      type: 'batch',
                      ids: filteredNotes.map((n) => n.id),
                    });
                  }
                }}
                className="w-full px-4 py-3 text-left text-sm font-bold text-rose-600 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2.5 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Trash2 className="w-[18px] h-[18px] stroke-[2.1] shrink-0" />
                  <span>Delete</span>
                </span>
                {selectedNoteIds.length > 0 && (
                  <span className="text-xs font-extrabold text-rose-600">
                    ({selectedNoteIds.length})
                  </span>
                )}
              </button>

              <div className="my-1 border-t border-slate-100" />

              <button
                type="button"
                onClick={() => {
                  setShowManagerMenu(false);
                  setOnlyPinned((prev) => !prev);
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center justify-between gap-2.5 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Pin className="w-[18px] h-[18px] stroke-[2.1] text-slate-500 shrink-0" />
                  <span>Pinned Only</span>
                </span>
                {onlyPinned && <Check className="w-[18px] h-[18px] stroke-[2.4] text-blue-600 shrink-0" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowManagerMenu(false);
                  void handleManualRefresh();
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
              >
                <RefreshCw className="w-[18px] h-[18px] stroke-[2.1] text-slate-500 shrink-0" />
                <span>Sync & Refresh Notes</span>
              </button>
            </FrostedMenuPortal>
          </div>
        </div>

        {/* Interactive Filter Pills: All Notes, Pinned, + Labels with Horizontal Edge Fade */}
        <HorizontalFadeBar
          ariaLabel="Filter notes by category"
          showScrollButton
          scrollStep={150}
          watchKey={allLabels.length}
          className="min-h-[38px]"
          trackClassName="gap-2 min-h-[38px]"
        >
          <button
            type="button"
            data-glass={selectedLabel === null && !onlyPinned ? 'category-active' : 'category'}
            onClick={() => {
              setSelectedLabel(null);
              setOnlyPinned(false);
            }}
            className={`px-4 py-2 min-h-[38px] rounded-full text-[13.5px] sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer border ${
              selectedLabel === null && !onlyPinned
                ? 'bg-slate-900/80 text-white font-bold border-white/25'
                : 'bg-white/70 text-slate-700 border-white/80'
            }`}
          >
            All Notes
          </button>

          <button
            type="button"
            data-glass={onlyPinned ? 'category-active' : 'category'}
            onClick={() => setOnlyPinned((prev) => !prev)}
            className={`px-4 py-2 min-h-[38px] rounded-full text-[13.5px] sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 border ${
              onlyPinned
                ? 'bg-slate-900/80 text-white border-white/25'
                : 'bg-white/70 text-slate-700 border-white/80'
            }`}
          >
            <Pin className={`w-4 h-4 stroke-[2.15] ${onlyPinned ? 'fill-white text-white' : 'text-slate-700 fill-slate-700'}`} />
            <span>Pinned</span>
          </button>

          {allLabels.map((lbl) => (
            <button
              key={lbl}
              type="button"
              data-glass={selectedLabel === lbl ? 'category-active' : 'category'}
              onClick={() => setSelectedLabel(selectedLabel === lbl ? null : lbl)}
              className={`px-4 py-2 min-h-[38px] rounded-full text-[13.5px] sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer border ${
                selectedLabel === lbl
                  ? 'bg-slate-900/80 text-white border-white/25'
                  : 'bg-white/70 text-slate-700 border-white/80'
              }`}
            >
              {lbl}
            </button>
          ))}
        </HorizontalFadeBar>
        </div>
      </div>

      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 overflow-visible">
      {/* Responsive Notes Grid (1-col mobile, 2-col tablet, 3-col desktop) */}
      {loading ? (
        <div
          aria-busy="true"
          aria-label="Loading notes"
          className="min-h-[420px] grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 w-full min-w-0 items-start"
        >
          {[0, 1, 2, 3].map((slot) => (
            <div
              key={slot}
              data-glass="surface"
              className="rounded-2xl p-4 sm:p-5 border border-white/90 dark:border-slate-700/70 bg-white/80 dark:bg-slate-900/75 backdrop-blur-[16px] animate-pulse flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="h-5 w-24 rounded-md bg-slate-200/80 dark:bg-slate-700/70" />
                <div className="h-4 w-16 rounded-md bg-slate-200/60 dark:bg-slate-800/70" />
              </div>
              <div className="h-5 w-3/4 rounded-md bg-slate-200/80 dark:bg-slate-700/70" />
              <div className="h-3.5 w-full rounded-md bg-slate-100 dark:bg-slate-800/80" />
            </div>
          ))}
        </div>
      ) : filteredNotes.length === 0 ? (
        <div data-glass="surface" className="min-h-[360px] flex flex-col items-center justify-center py-14 text-center max-w-sm mx-auto space-y-3 bg-white/80 dark:bg-slate-900/75 backdrop-blur-[16px] rounded-2xl border border-white/90 dark:border-slate-700/70 p-6">
          <div className="w-15 h-15 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center mx-auto shadow-md shadow-amber-500/25">
            <NotebookPen className="w-7 h-7 stroke-[2.1]" />
          </div>
          <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100">
            {searchQuery || selectedLabel || onlyPinned ? 'No matching notes found' : 'No notes yet'}
          </h3>
          <p className="text-[15px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {searchQuery || selectedLabel || onlyPinned
              ? 'Try clearing your search or filter selection.'
              : 'Tap the + button below to capture formulas, shopping lists, or quick notes.'}
          </p>
        </div>
      ) : (
        <LayoutGroup id="notes-list">
          <motion.div
            layout
            className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 w-full min-w-0 items-start"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {filteredNotes.map((note) => renderNoteCard(note))}
            </AnimatePresence>
          </motion.div>
        </LayoutGroup>
      )}
      </div>

      {/* Large Fixed Floating + Action Button (Portaled to body so parent transforms never unpin it; strictly visible only inside active Notes list view) */}
      {isActive &&
        isMounted &&
        typeof document !== 'undefined' &&
        !editingNote &&
        selectedNoteIds.length === 0 &&
        !confirmDeleteTarget &&
        createPortal(
          <button
            type="button"
            data-glass="fab"
            data-fab-tone="amber"
            onClick={openNewNoteEditor}
            aria-label="Create new note"
            title="New Note"
            className="fixed bottom-24 lg:bottom-28 right-4 sm:right-6 lg:right-10 z-[90] w-14 h-14 sm:w-16 sm:h-16 min-w-[56px] min-h-[56px] rounded-full active:scale-95 flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <Plus className="w-7 h-7 stroke-[2.75]" />
          </button>,
          document.body
        )}

      {/* UNIFIED MINIMALIST NOTE EDITING VIEW (Clutter-free workspace with Back Button, Tag Chips, and Three-Dot Action Menu) */}
      {isMounted && typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isActive && editingNote && (
            <motion.div
              key={editingNote.id}
              initial={{ opacity: 0, x: '100%' }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: '100%' }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              data-note-card="true"
              data-note-editor="true"
              data-note-color={editingNote.color || 'default'}
              style={{
                ...(editingNote.color && editingNote.color !== 'default'
                  ? { backgroundColor: getCompactNoteSurface(editingNote.color, isDark, false).bg }
                  : {}),
                willChange: 'transform, opacity',
              }}
              className="fixed inset-0 z-[99999] w-full h-[100dvh] flex flex-col overflow-hidden overscroll-none select-text touch-manipulation transition-colors duration-200 isolate"
            >
          {/* Minimalist Top Bar: Frosted Back Button + Dynamic Date & 12h AM/PM Timestamp on Left, Frosted Three-Dot Menu Trigger on Right */}
          <header
            data-glass="header"
            className="sticky top-0 z-[60] px-3 sm:px-6 pt-3 pb-3 bg-transparent shrink-0"
          >
            <div className="w-full max-w-3xl lg:max-w-4xl mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                data-glass="back-btn"
                onClick={handleCloseEditor}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl text-slate-800 transition-all cursor-pointer active:scale-95 shrink-0"
                aria-label="Back to notes"
                title="Back to notes"
              >
                <ArrowLeft className="w-[22px] h-[22px] stroke-[2.25]" />
              </button>

              <time
                dateTime={editingNote.updatedAt || editingNote.createdAt || undefined}
                data-item-edit-timestamp="note"
                className={`text-[15.5px] sm:text-base font-semibold tabular-nums tracking-tight truncate select-none ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {formatDynamicItemDateTime(
                  isNewDraft || hasUnsavedChanges
                    ? new Date(liveClockMs).toISOString()
                    : editingNote.updatedAt || editingNote.createdAt,
                  liveClockMs
                )}
              </time>
            </div>

            {/* Right Controls: Edit / Done toggle + Three-Dot Overflow Menu */}
            <div className="flex items-center gap-2 shrink-0">
              {isEditingNoteContent ? (
                <button
                  type="button"
                  onClick={async () => {
                    if (hasUnsavedChanges) {
                      await persistNoteInEditor(false);
                    }
                    setIsEditingNoteContent(false);
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-base font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer active:scale-95"
                >
                  <Check className="w-[18px] h-[18px] stroke-[2.6]" />
                  <span>Done</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-glass="control"
                  onClick={() => setIsEditingNoteContent(true)}
                  className="min-h-[42px] px-3.5 rounded-2xl text-slate-800 text-[15px] font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  aria-label="Edit note"
                  title="Edit note"
                >
                  <Edit3 className="w-[17px] h-[17px] stroke-[2.2]" />
                  <span>Edit</span>
                </button>
              )}

            <div className="relative z-10 shrink-0">
              <button
                ref={threeDotMenuBtnRef}
                type="button"
                id="note-edit-three-dot-btn"
                onClick={() => {
                  setShowThreeDotMenu((prev) => {
                    const next = !prev;
                    if (!next) setShowColorPaletteSubmenu(false);
                    return next;
                  });
                }}
                aria-label="Note actions menu"
                data-glass={showThreeDotMenu ? 'control-active' : 'control'}
                aria-expanded={showThreeDotMenu}
                title="More actions"
                className="min-h-[44px] min-w-[44px] rounded-2xl flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95"
              >
                <Ellipsis className="w-[22px] h-[22px] stroke-[2.2]" />
              </button>

              <FrostedMenuPortal
                open={showThreeDotMenu}
                anchorRef={threeDotMenuBtnRef}
                onClose={() => {
                  setShowThreeDotMenu(false);
                  setShowColorPaletteSubmenu(false);
                }}
                widthClassName="w-[min(18.5rem,calc(100vw-1.25rem))] sm:w-80"
                offsetY={10}
                zIndexClassName="z-[100030]"
                composite
                ariaLabel="Note actions"
              >
                <div
                  role="menu"
                  data-frosted-glass="true"
                  data-glass="dropdown"
                  className="rounded-2xl overflow-hidden divide-y divide-slate-200/70"
                >
                  {/* 1. Delete */}
                  <button
                    type="button"
                    onClick={(e) => {
                      setShowThreeDotMenu(false);
                      setShowColorPaletteSubmenu(false);
                      const isBlankUnsavedDraft =
                        isNewDraft &&
                        !hasSavedCurrentNote &&
                        !editingNote.title.trim() &&
                        !editingNote.content.trim() &&
                        editingNote.checklistItems.length === 0;
                      if (isBlankUnsavedDraft) {
                        setEditingNote(null);
                        return;
                      }
                      promptDeleteSingle(editingNote, e);
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-rose-600 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-5 h-5 stroke-[2.1] shrink-0" />
                    <span>Delete</span>
                  </button>

                  {/* 2. Pin */}
                  <button
                    type="button"
                    onClick={() => {
                      updateEditingNote((prev) => ({ ...prev, isPinned: !prev.isPinned }));
                      setShowThreeDotMenu(false);
                      setShowColorPaletteSubmenu(false);
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-slate-800 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <Pin
                        className={`w-5 h-5 stroke-[2.1] rotate-45 shrink-0 ${
                          editingNote.isPinned ? 'fill-current' : ''
                        }`}
                      />
                      <span>{editingNote.isPinned ? 'Unpin' : 'Pin'}</span>
                    </span>
                    {editingNote.isPinned && <Check className="w-5 h-5 stroke-[2.4] text-blue-600 shrink-0" />}
                  </button>

                  {/* 3. Save */}
                  <button
                    type="button"
                    onClick={async () => {
                      await persistNoteInEditor(false);
                      setShowThreeDotMenu(false);
                      setShowColorPaletteSubmenu(false);
                      showNotification({
                        id: 'notes-save',
                        message: 'Note saved',
                        type: 'success',
                        duration: 2000,
                      });
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-slate-800 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <Save className="w-5 h-5 stroke-[2.1] shrink-0" />
                      <span>{!hasSavedCurrentNote || hasUnsavedChanges ? 'Save' : 'Saved'}</span>
                    </span>
                    {hasSavedCurrentNote && !hasUnsavedChanges && (
                      <Check className="w-5 h-5 stroke-[2.4] text-emerald-600 shrink-0" />
                    )}
                  </button>

                  {/* 4. Share */}
                  <button
                    type="button"
                    onClick={() => {
                      setShowThreeDotMenu(false);
                      setShowColorPaletteSubmenu(false);
                      void handleShareNotes([editingNote], true);
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-slate-800 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-5 h-5 stroke-[2.1] text-sky-600 shrink-0" />
                    <span>Share</span>
                  </button>

                  {/* 5. Add Label/Tags */}
                  <button
                    type="button"
                    onClick={() => {
                      setShowFullPageTagInput(true);
                      setShowThreeDotMenu(false);
                      setShowColorPaletteSubmenu(false);
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-slate-800 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <Tag className="w-5 h-5 stroke-[2.1] shrink-0" />
                      <span>Add Label/Tags</span>
                    </span>
                    {editingNote.labels.length > 0 && (
                      <span className="text-sm font-bold text-slate-500">
                        {editingNote.labels.length}
                      </span>
                    )}
                  </button>

                  {/* 6. Set Reminder */}
                  <button
                    type="button"
                    onClick={async () => {
                      const perm = await requestNotificationPermission(currentUser?.id);
                      setNotificationPerm(perm);
                      setShowFullPageReminder(true);
                      setShowThreeDotMenu(false);
                      setShowColorPaletteSubmenu(false);
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-slate-800 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <BellRing className="w-5 h-5 stroke-[2.1] shrink-0" />
                      <span>{editingNote.reminderAt ? 'Edit Reminder' : 'Set Reminder'}</span>
                    </span>
                    {editingNote.reminderAt && <Check className="w-5 h-5 stroke-[2.4] text-amber-600 shrink-0" />}
                  </button>

                  {/* 7. Note Color Submenu Trigger */}
                  <button
                    type="button"
                    onClick={() => setShowColorPaletteSubmenu((prev) => !prev)}
                    aria-expanded={showColorPaletteSubmenu}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-slate-800 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <Palette className="w-5 h-5 stroke-[2.1] shrink-0" />
                      <span>Note Color</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span
                        style={{ backgroundColor: getCompactNoteSurface(editingNote.color, false).bg }}
                        className="w-4 h-4 rounded-full border border-slate-300"
                      />
                      <ChevronRight
                        className={`w-5 h-5 text-slate-400 transition-transform duration-150 ${
                          showColorPaletteSubmenu ? 'rotate-90' : ''
                        }`}
                      />
                    </span>
                  </button>

                  {/* 8. Checklist Toggle */}
                  <button
                    type="button"
                    onClick={() => {
                      updateEditingNote((prev) => ({ ...prev, isChecklist: !prev.isChecklist }));
                      setShowThreeDotMenu(false);
                      setShowColorPaletteSubmenu(false);
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-slate-800 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <ListChecks className="w-5 h-5 stroke-[2.1] shrink-0" />
                    <span>{editingNote.isChecklist ? 'Switch to Text Note' : 'Switch to Checklist'}</span>
                  </button>

                  {/* 9. Conditional Return to History (Only for notes imported from History) */}
                  {activeNoteSourceHistory && (
                    <button
                      type="button"
                      onClick={() => void handleReturnNoteToHistory()}
                      disabled={isReturningToHistory}
                      className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-blue-700 flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <History className="w-5 h-5 stroke-[2.1] text-blue-600 shrink-0" />
                      <span>{isReturningToHistory ? 'Returning...' : 'Return to History'}</span>
                    </button>
                  )}
                </div>

                {/* Floating Note Color Sub-Card */}
                <AnimatePresence>
                  {showColorPaletteSubmenu && (
                    <motion.div
                      initial={{ opacity: 0, y: -4, scale: 0.92 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.92 }}
                      transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                      data-frosted-glass="true"
                      data-glass="dropdown"
                      className="rounded-2xl p-3.5 space-y-2.5 origin-top-right"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[15px] font-bold text-slate-900 dark:text-slate-100">Note Color</span>
                        <span className="text-sm font-medium text-slate-500 dark:text-slate-300">
                          {editingColorTheme.name}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2.5 place-items-center">
                        {NOTE_COLORS.map((c) => {
                          const isSelectedColor = editingNote.color === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => void handleChangeSavedNoteColor(c.id)}
                              style={{ backgroundColor: c.hex }}
                              className={`w-9 h-9 rounded-full border-2 transition-transform hover:scale-110 cursor-pointer flex items-center justify-center shadow-sm ${
                                isSelectedColor
                                  ? 'border-slate-900 scale-105'
                                  : 'border-slate-300/90'
                              }`}
                              title={c.name}
                              aria-label={`Set note color to ${c.name}`}
                            >
                              {isSelectedColor && <Check className="w-4 h-4 text-slate-900 stroke-[3]" />}
                            </button>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </FrostedMenuPortal>
            </div>
            </div>
            </div>
          </header>

          {/* Scrollable Note Content Workspace with Top Padding Matching Task View Layout */}
          <div className="relative z-0 flex-1 min-h-0 overflow-y-auto overscroll-contain w-full max-w-full px-4 sm:px-6 pt-6 sm:pt-8 pb-[42vh] sm:pb-28">
            <div className="w-full max-w-3xl lg:max-w-4xl mx-auto flex flex-col gap-3 min-h-full">
            {/* Tag Chips & Inline Tag Input Inside Top-Padded Note Workspace */}
            {(editingNote.labels.length > 0 || showFullPageTagInput) && (
              <div className="w-full pb-1 shrink-0 space-y-2">
                {editingNote.labels.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {editingNote.labels.map((lbl) => (
                      <span
                        key={lbl}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm sm:text-[15px] font-bold shadow-sm ${getTagColorClass(
                          lbl
                        )}`}
                      >
                        <span>{lbl}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateEditingNote((prev) => ({
                              ...prev,
                              labels: prev.labels.filter((l) => l !== lbl),
                            }))
                          }
                          aria-label={`Remove tag ${lbl}`}
                          className="hover:opacity-70 cursor-pointer p-0.5"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {showFullPageTagInput && (
                  <div
                    className={`w-full max-w-md rounded-2xl border p-3.5 space-y-3 shadow-sm ${
                      isDark
                        ? 'bg-slate-800/85 border-slate-700/80 text-slate-100'
                        : 'bg-white/90 border-black/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[15px] font-bold flex items-center gap-1.5 ${
                          isDark ? 'text-slate-100' : 'text-slate-700'
                        }`}
                      >
                        <Tag className={`w-4 h-4 ${isDark ? 'text-slate-300' : 'text-slate-500'}`} />
                        <span>Add Label / Tags</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowFullPageTagInput(false)}
                        className={`text-[15px] font-bold px-2.5 py-1 rounded-lg cursor-pointer ${
                          isDark
                            ? 'text-sky-400 hover:bg-sky-950/60'
                            : 'text-blue-700 hover:bg-blue-50'
                        }`}
                      >
                        Done
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        autoFocus
                        maxLength={UI_INPUT_LIMITS.noteLabelChars}
                        value={fullPageNewTag}
                        onChange={(e) =>
                          setFullPageNewTag(clampChars(e.target.value, UI_INPUT_LIMITS.noteLabelChars))
                        }
                        onPaste={(e) =>
                          handleClampedPaste(e, setFullPageNewTag, (v) =>
                            clampChars(v, UI_INPUT_LIMITS.noteLabelChars)
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddTagInEditor();
                          }
                        }}
                        placeholder="Type tag name (e.g. Work, Math, Shopping)"
                        className={`flex-1 min-w-0 min-h-[44px] border rounded-xl px-3.5 text-[15px] sm:text-base font-medium focus:outline-none ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-700 text-slate-100 placeholder:text-slate-400 focus:border-sky-400'
                            : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-slate-400'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => handleAddTagInEditor()}
                        disabled={!fullPageNewTag.trim()}
                        className={`min-h-[44px] px-4 text-[15px] font-bold rounded-xl cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                          isDark
                            ? 'bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 text-white'
                            : 'bg-slate-900 disabled:bg-slate-200 disabled:text-slate-400 text-white'
                        }`}
                      >
                        Add
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {['Work', 'Personal', 'Shopping', 'Food', 'Math']
                        .filter((preset) => !editingNote.labels.includes(preset))
                        .map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleAddTagInEditor(preset)}
                            className={`px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${
                              isDark
                                ? 'bg-slate-700/80 hover:bg-slate-600 text-slate-100'
                                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            }`}
                          >
                            + {preset}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <section className="space-y-3 flex-1 flex flex-col min-w-0">
              {(() => {
                const titleWords = countWords(editingNote.title);
                const bodyWords = editingNote.isChecklist
                  ? editingNote.checklistItems.reduce((acc, ci) => acc + countWords(ci.text), 0)
                  : countWords(editingNote.content);
                const notifyTitleLimit = (isCharLimit = false) => {
                  showNotification({
                    id: 'notes-title-limit',
                    message: isCharLimit
                      ? `Title is limited to ${UI_INPUT_LIMITS.noteTitleChars} characters max`
                      : `Title is limited to ${MAX_TITLE_WORDS} words max`,
                    type: 'warning',
                    duration: 2200,
                  });
                };
                const notifyBodyLimit = (isCharLimit = false) => {
                  showNotification({
                    id: 'notes-body-limit',
                    message: isCharLimit
                      ? `Note body is limited to ${UI_INPUT_LIMITS.noteContentChars} characters max`
                      : `Note body is limited to ${MAX_BODY_WORDS} words max`,
                    type: 'warning',
                    duration: 2200,
                  });
                };
                return (
                  <>
                    <div className="space-y-1">
                      {isEditingNoteContent ? (
                        <>
                          <textarea
                            ref={noteTitleRef}
                            rows={1}
                            autoFocus={isNewDraft}
                            maxLength={UI_INPUT_LIMITS.noteTitleChars}
                            value={editingNote.title}
                            onKeyDown={(e) => {
                              if (e.ctrlKey || e.metaKey || e.altKey) return;
                              const insertChar =
                                e.key === 'Enter' ? '\n' : e.key === 'Tab' ? ' ' : e.key.length === 1 ? e.key : '';
                              if (!insertChar) return;
                              const target = e.currentTarget;
                              if (
                                shouldBlockWordLimitInput(
                                  editingNote.title,
                                  target.selectionStart,
                                  target.selectionEnd,
                                  insertChar,
                                  MAX_TITLE_WORDS,
                                  UI_INPUT_LIMITS.noteTitleChars
                                )
                              ) {
                                e.preventDefault();
                                notifyTitleLimit(editingNote.title.length >= UI_INPUT_LIMITS.noteTitleChars);
                              }
                            }}
                            onBeforeInput={(e) => {
                              const data = (e as unknown as InputEvent).data;
                              if (!data) return;
                              const target = e.currentTarget;
                              if (
                                shouldBlockWordLimitInput(
                                  editingNote.title,
                                  target.selectionStart,
                                  target.selectionEnd,
                                  data,
                                  MAX_TITLE_WORDS,
                                  UI_INPUT_LIMITS.noteTitleChars
                                )
                              ) {
                                e.preventDefault();
                                notifyTitleLimit(editingNote.title.length >= UI_INPUT_LIMITS.noteTitleChars);
                              }
                            }}
                            onPaste={(e) => {
                              const pasted = e.clipboardData?.getData('text/plain');
                              if (typeof pasted !== 'string') return;
                              e.preventDefault();
                              const target = e.currentTarget;
                              const start = target.selectionStart ?? editingNote.title.length;
                              const end = target.selectionEnd ?? start;
                              const scrollSnaps = captureAncestorScrolls(target);
                              const candidate =
                                editingNote.title.slice(0, start) + pasted + editingNote.title.slice(end);
                              const result = enforceWordLimitEdit(
                                editingNote.title,
                                candidate,
                                MAX_TITLE_WORDS,
                                start + pasted.length,
                                UI_INPUT_LIMITS.noteTitleChars
                              );
                              if (result.blocked) {
                                notifyTitleLimit(Boolean(result.charLimitBlocked));
                                lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                              }
                              if (result.value !== editingNote.title) {
                                updateEditingNote((prev) => ({ ...prev, title: result.value }));
                              }
                            }}
                            onChange={(e) => {
                              const target = e.target;
                              const scrollSnaps = captureAncestorScrolls(target);
                              const result = enforceWordLimitEdit(
                                editingNote.title,
                                target.value,
                                MAX_TITLE_WORDS,
                                target.selectionEnd,
                                UI_INPUT_LIMITS.noteTitleChars
                              );
                              if (result.blocked) {
                                notifyTitleLimit(Boolean(result.charLimitBlocked));
                                lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                              }
                              if (result.value !== editingNote.title) {
                                updateEditingNote((prev) => ({ ...prev, title: result.value }));
                              }
                            }}
                            placeholder="Title"
                            aria-label="Note title"
                            className={`w-full bg-transparent font-black text-[28px] sm:text-[34px] leading-snug py-0.5 placeholder:text-slate-400 focus:outline-none tracking-tight resize-none overflow-hidden whitespace-pre-wrap break-words ${
                              isDark ? 'text-slate-100' : 'text-slate-900'
                            }`}
                          />
                          <div className="flex items-center justify-between gap-2 text-sm sm:text-[15px] font-semibold tabular-nums">
                            <span
                              className={
                                titleWords >= MAX_TITLE_WORDS || editingNote.title.length >= UI_INPUT_LIMITS.noteTitleChars
                                  ? 'text-rose-600'
                                  : titleWords >= Math.floor(MAX_TITLE_WORDS * 0.85)
                                  ? 'text-amber-600'
                                  : isDark
                                  ? 'text-slate-400'
                                  : 'text-slate-500'
                              }
                            >
                              Title: {titleWords} / {MAX_TITLE_WORDS} words
                            </span>
                            <span
                              className={
                                bodyWords >= MAX_BODY_WORDS || editingNote.content.length >= UI_INPUT_LIMITS.noteContentChars
                                  ? 'text-rose-600'
                                  : bodyWords >= Math.floor(MAX_BODY_WORDS * 0.85)
                                  ? 'text-amber-600'
                                  : isDark
                                  ? 'text-slate-400'
                                  : 'text-slate-500'
                              }
                            >
                              Body: {bodyWords} / {MAX_BODY_WORDS} words
                            </span>
                          </div>
                        </>
                      ) : (
                        <h2
                          onClick={() => setIsEditingNoteContent(true)}
                          className={`w-full font-black text-[28px] sm:text-[34px] leading-snug py-0.5 tracking-tight whitespace-pre-wrap break-words cursor-text ${
                            isDark ? 'text-slate-100' : 'text-slate-900'
                          }`}
                        >
                          {editingNote.title ? (
                            <LinkifiedText text={editingNote.title} stopPropagation />
                          ) : (
                            <span className="text-slate-400">Title</span>
                          )}
                        </h2>
                      )}
                    </div>

                    {!editingNote.isChecklist ? (
                      isEditingNoteContent ? (
                        <textarea
                          ref={noteContentRef}
                          maxLength={UI_INPUT_LIMITS.noteContentChars}
                          value={editingNote.content}
                          onKeyDown={(e) => {
                            if (e.ctrlKey || e.metaKey || e.altKey) return;
                            const insertChar =
                              e.key === 'Enter' ? '\n' : e.key === 'Tab' ? ' ' : e.key.length === 1 ? e.key : '';
                            if (!insertChar) return;
                            const target = e.currentTarget;
                            if (
                              shouldBlockWordLimitInput(
                                editingNote.content,
                                target.selectionStart,
                                target.selectionEnd,
                                insertChar,
                                MAX_BODY_WORDS,
                                UI_INPUT_LIMITS.noteContentChars
                              )
                            ) {
                              e.preventDefault();
                              notifyBodyLimit(editingNote.content.length >= UI_INPUT_LIMITS.noteContentChars);
                            }
                          }}
                          onBeforeInput={(e) => {
                            const data = (e as unknown as InputEvent).data;
                            if (!data) return;
                            const target = e.currentTarget;
                            if (
                              shouldBlockWordLimitInput(
                                editingNote.content,
                                target.selectionStart,
                                target.selectionEnd,
                                data,
                                MAX_BODY_WORDS,
                                UI_INPUT_LIMITS.noteContentChars
                              )
                            ) {
                              e.preventDefault();
                              notifyBodyLimit(editingNote.content.length >= UI_INPUT_LIMITS.noteContentChars);
                            }
                          }}
                          onPaste={(e) => {
                            const pasted = e.clipboardData?.getData('text/plain');
                            if (typeof pasted !== 'string') return;
                            e.preventDefault();
                            const target = e.currentTarget;
                            const start = target.selectionStart ?? editingNote.content.length;
                            const end = target.selectionEnd ?? start;
                            const scrollSnaps = captureAncestorScrolls(target);
                            const candidate =
                              editingNote.content.slice(0, start) + pasted + editingNote.content.slice(end);
                            const result = enforceWordLimitEdit(
                              editingNote.content,
                              candidate,
                              MAX_BODY_WORDS,
                              start + pasted.length,
                              UI_INPUT_LIMITS.noteContentChars
                            );
                            if (result.blocked) {
                              notifyBodyLimit(Boolean(result.charLimitBlocked));
                              lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                            }
                            if (result.value !== editingNote.content) {
                              updateEditingNote((prev) => ({ ...prev, content: result.value }));
                            }
                          }}
                          onChange={(e) => {
                            const target = e.target;
                            const scrollSnaps = captureAncestorScrolls(target);
                            const result = enforceWordLimitEdit(
                              editingNote.content,
                              target.value,
                              MAX_BODY_WORDS,
                              target.selectionEnd,
                              UI_INPUT_LIMITS.noteContentChars
                            );
                            if (result.blocked) {
                              notifyBodyLimit(Boolean(result.charLimitBlocked));
                              lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                            }
                            if (result.value !== editingNote.content) {
                              updateEditingNote((prev) => ({ ...prev, content: result.value }));
                            }
                          }}
                          placeholder="Start writing your note..."
                          rows={10}
                          className={`w-full min-h-[280px] bg-transparent text-[21px] sm:text-[23px] placeholder:text-slate-400 focus:outline-none resize-none overflow-hidden leading-[1.65] whitespace-pre-wrap break-words ${
                            isDark ? 'text-slate-100' : 'text-slate-800'
                          }`}
                        />
                      ) : (
                        <div
                          onClick={() => setIsEditingNoteContent(true)}
                          className={`w-full min-h-[280px] text-[21px] sm:text-[23px] leading-[1.65] whitespace-pre-wrap break-words cursor-text ${
                            isDark ? 'text-slate-100' : 'text-slate-800'
                          }`}
                        >
                          {editingNote.content ? (
                            <LinkifiedText text={editingNote.content} stopPropagation />
                          ) : (
                            <span className="text-slate-400">Tap to start writing your note...</span>
                          )}
                        </div>
                      )
                    ) : (
                      <div
                        className={`rounded-2xl border divide-y overflow-hidden shadow-[0_1px_4px_rgba(15,23,42,0.03)] ${
                          isDark
                            ? 'bg-slate-800/85 border-slate-700/80 divide-slate-700/70'
                            : 'bg-white/85 border-black/10 divide-black/5'
                        }`}
                      >
                        {editingNote.checklistItems.map((ci) => {
                          const otherWords = editingNote.checklistItems
                            .filter((item) => item.id !== ci.id)
                            .reduce((acc, item) => acc + countWords(item.text), 0);
                          const allowedForThisItem = Math.max(0, MAX_BODY_WORDS - otherWords);
                          return (
                            <div key={ci.id} className="flex items-center gap-2 px-3 py-2.5 group">
                              <button
                                type="button"
                                onClick={() => {
                                  updateEditingNote((prev) => ({
                                    ...prev,
                                    checklistItems: prev.checklistItems.map((item) =>
                                      item.id === ci.id ? { ...item, completed: !item.completed } : item
                                    ),
                                  }));
                                }}
                                className={`min-h-[38px] min-w-[38px] flex items-center justify-center cursor-pointer shrink-0 ${
                                  isDark
                                    ? 'text-slate-300 hover:text-sky-400'
                                    : 'text-slate-600 hover:text-blue-600'
                                }`}
                                aria-label={ci.completed ? 'Mark incomplete' : 'Mark complete'}
                              >
                                {ci.completed ? (
                                  <CheckSquare
                                    className={`w-5 h-5 stroke-[2.15] ${
                                      isDark ? 'text-sky-400' : 'text-blue-600'
                                    }`}
                                  />
                                ) : (
                                  <Square className="w-5 h-5 stroke-[2.15]" />
                                )}
                              </button>
                              {isEditingNoteContent ? (
                                <>
                                  <input
                                    type="text"
                                    maxLength={UI_INPUT_LIMITS.noteChecklistItemChars}
                                    value={ci.text}
                                    onKeyDown={(e) => {
                                      if (e.ctrlKey || e.metaKey || e.altKey) return;
                                      const insertChar =
                                        e.key === 'Tab' ? ' ' : e.key.length === 1 ? e.key : '';
                                      if (!insertChar) return;
                                      const target = e.currentTarget;
                                      if (
                                        shouldBlockWordLimitInput(
                                          ci.text,
                                          target.selectionStart,
                                          target.selectionEnd,
                                          insertChar,
                                          allowedForThisItem,
                                          UI_INPUT_LIMITS.noteChecklistItemChars
                                        )
                                      ) {
                                        e.preventDefault();
                                        notifyBodyLimit(ci.text.length >= UI_INPUT_LIMITS.noteChecklistItemChars);
                                      }
                                    }}
                                    onBeforeInput={(e) => {
                                      const data = (e as unknown as InputEvent).data;
                                      if (!data) return;
                                      const target = e.currentTarget;
                                      if (
                                        shouldBlockWordLimitInput(
                                          ci.text,
                                          target.selectionStart,
                                          target.selectionEnd,
                                          data,
                                          allowedForThisItem,
                                          UI_INPUT_LIMITS.noteChecklistItemChars
                                        )
                                      ) {
                                        e.preventDefault();
                                        notifyBodyLimit(ci.text.length >= UI_INPUT_LIMITS.noteChecklistItemChars);
                                      }
                                    }}
                                    onPaste={(e) => {
                                      const pasted = e.clipboardData?.getData('text/plain');
                                      if (typeof pasted !== 'string') return;
                                      e.preventDefault();
                                      const target = e.currentTarget;
                                      const start = target.selectionStart ?? ci.text.length;
                                      const end = target.selectionEnd ?? start;
                                      const scrollSnaps = captureAncestorScrolls(target);
                                      const candidate = ci.text.slice(0, start) + pasted + ci.text.slice(end);
                                      const result = enforceWordLimitEdit(
                                        ci.text,
                                        candidate,
                                        allowedForThisItem,
                                        start + pasted.length,
                                        UI_INPUT_LIMITS.noteChecklistItemChars
                                      );
                                      if (result.blocked) {
                                        notifyBodyLimit(Boolean(result.charLimitBlocked));
                                        lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                                      }
                                      if (result.value !== ci.text) {
                                        updateEditingNote((prev) => ({
                                          ...prev,
                                          checklistItems: prev.checklistItems.map((item) =>
                                            item.id === ci.id ? { ...item, text: result.value } : item
                                          ),
                                        }));
                                      }
                                    }}
                                    onChange={(e) => {
                                      const target = e.target;
                                      const scrollSnaps = captureAncestorScrolls(target);
                                      const result = enforceWordLimitEdit(
                                        ci.text,
                                        target.value,
                                        allowedForThisItem,
                                        target.selectionEnd,
                                        UI_INPUT_LIMITS.noteChecklistItemChars
                                      );
                                      if (result.blocked) {
                                        notifyBodyLimit(Boolean(result.charLimitBlocked));
                                        lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                                      }
                                      if (result.value !== ci.text) {
                                        updateEditingNote((prev) => ({
                                          ...prev,
                                          checklistItems: prev.checklistItems.map((item) =>
                                            item.id === ci.id ? { ...item, text: result.value } : item
                                          ),
                                        }));
                                      }
                                    }}
                                    className={`flex-1 min-w-0 bg-transparent text-[20px] sm:text-[22px] leading-snug focus:outline-none ${
                                      ci.completed
                                        ? 'line-through text-slate-400'
                                        : isDark
                                        ? 'text-slate-100 font-medium'
                                        : 'text-slate-900 font-medium'
                                    }`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateEditingNote((prev) => ({
                                        ...prev,
                                        checklistItems: prev.checklistItems.filter((item) => item.id !== ci.id),
                                      }));
                                    }}
                                    className={`min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer shrink-0 ${
                                      isDark
                                        ? 'text-slate-400 hover:text-rose-400'
                                        : 'text-slate-400 hover:text-rose-600'
                                    }`}
                                    aria-label="Remove checklist item"
                                  >
                                    <X className="w-[18px] h-[18px] stroke-[2.2]" />
                                  </button>
                                </>
                              ) : (
                                <span
                                  onClick={() => setIsEditingNoteContent(true)}
                                  className={`flex-1 min-w-0 text-[20px] sm:text-[22px] leading-snug break-words cursor-text ${
                                    ci.completed
                                      ? 'line-through text-slate-400'
                                      : isDark
                                      ? 'text-slate-100 font-medium'
                                      : 'text-slate-900 font-medium'
                                  }`}
                                >
                                  {ci.text ? (
                                    <LinkifiedText text={ci.text} stopPropagation />
                                  ) : (
                                    <span className="text-slate-400">Empty item</span>
                                  )}
                                </span>
                              )}
                            </div>
                          );
                        })}

                        <div
                          className={`flex items-center gap-2 px-3 py-2.5 ${
                            isDark ? 'bg-slate-900/75' : 'bg-slate-50/70'
                          }`}
                        >
                          <Plus className="w-[18px] h-[18px] stroke-[2.2] text-slate-400 shrink-0 ml-2" />
                          <input
                            type="text"
                            maxLength={UI_INPUT_LIMITS.noteChecklistItemChars}
                            value={checklistDraftItem}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddChecklistItemToEditor();
                                return;
                              }
                              if (e.ctrlKey || e.metaKey || e.altKey) return;
                              const insertChar = e.key.length === 1 ? e.key : '';
                              if (!insertChar) return;
                              const remaining = Math.max(0, MAX_BODY_WORDS - bodyWords);
                              const target = e.currentTarget;
                              if (
                                shouldBlockWordLimitInput(
                                  checklistDraftItem,
                                  target.selectionStart,
                                  target.selectionEnd,
                                  insertChar,
                                  remaining,
                                  UI_INPUT_LIMITS.noteChecklistItemChars
                                )
                              ) {
                                e.preventDefault();
                                notifyBodyLimit(checklistDraftItem.length >= UI_INPUT_LIMITS.noteChecklistItemChars);
                              }
                            }}
                            onBeforeInput={(e) => {
                              const data = (e as unknown as InputEvent).data;
                              if (!data) return;
                              const remaining = Math.max(0, MAX_BODY_WORDS - bodyWords);
                              const target = e.currentTarget;
                              if (
                                shouldBlockWordLimitInput(
                                  checklistDraftItem,
                                  target.selectionStart,
                                  target.selectionEnd,
                                  data,
                                  remaining,
                                  UI_INPUT_LIMITS.noteChecklistItemChars
                                )
                              ) {
                                e.preventDefault();
                                notifyBodyLimit(checklistDraftItem.length >= UI_INPUT_LIMITS.noteChecklistItemChars);
                              }
                            }}
                            onPaste={(e) => {
                              const pasted = e.clipboardData?.getData('text/plain');
                              if (typeof pasted !== 'string') return;
                              e.preventDefault();
                              const remaining = Math.max(0, MAX_BODY_WORDS - bodyWords);
                              const target = e.currentTarget;
                              const start = target.selectionStart ?? checklistDraftItem.length;
                              const end = target.selectionEnd ?? start;
                              const scrollSnaps = captureAncestorScrolls(target);
                              const candidate =
                                checklistDraftItem.slice(0, start) + pasted + checklistDraftItem.slice(end);
                              const result = enforceWordLimitEdit(
                                checklistDraftItem,
                                candidate,
                                remaining,
                                start + pasted.length,
                                UI_INPUT_LIMITS.noteChecklistItemChars
                              );
                              if (result.blocked) {
                                notifyBodyLimit(Boolean(result.charLimitBlocked));
                                lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                              }
                              if (result.value !== checklistDraftItem) {
                                setChecklistDraftItem(result.value);
                              }
                            }}
                            onChange={(e) => {
                              const remaining = Math.max(0, MAX_BODY_WORDS - bodyWords);
                              const target = e.target;
                              const scrollSnaps = captureAncestorScrolls(target);
                              const result = enforceWordLimitEdit(
                                checklistDraftItem,
                                target.value,
                                remaining,
                                target.selectionEnd,
                                UI_INPUT_LIMITS.noteChecklistItemChars
                              );
                              if (result.blocked) {
                                notifyBodyLimit(Boolean(result.charLimitBlocked));
                                lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                              }
                              if (result.value !== checklistDraftItem) {
                                setChecklistDraftItem(result.value);
                              }
                            }}
                            placeholder={
                              bodyWords >= MAX_BODY_WORDS
                                ? `Reached ${MAX_BODY_WORDS}-word limit`
                                : 'Add list item...'
                            }
                            className={`flex-1 min-w-0 bg-transparent text-[19px] sm:text-[21px] focus:outline-none py-1.5 ${
                              isDark
                                ? 'text-slate-100 placeholder:text-slate-400'
                                : 'text-slate-900 placeholder:text-slate-400'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={handleAddChecklistItemToEditor}
                            disabled={!checklistDraftItem.trim() || bodyWords >= MAX_BODY_WORDS}
                            className={`min-h-[40px] px-4 rounded-lg text-[15.5px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                              isDark
                                ? 'bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 text-white'
                                : 'bg-slate-900 disabled:bg-slate-200 disabled:text-slate-400 text-white'
                            }`}
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* Contextual Reminder Strip (Only displayed when a reminder is active or user opened Set Reminder from 3-dot menu) */}
              {(editingNote.reminderAt || showFullPageReminder) && (
                <div className="pt-1.5 space-y-2.5">
                  {editingNote.reminderAt && (
                    <div
                      className={`flex items-center justify-between gap-2 p-3.5 rounded-xl border text-[15.5px] sm:text-base font-semibold ${
                        isDark
                          ? 'bg-amber-950/65 text-amber-100 border-amber-500/40'
                          : 'bg-amber-50/95 text-amber-950 border-amber-200/90'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Clock3
                          className={`w-5 h-5 stroke-[2.15] shrink-0 ${
                            isDark ? 'text-amber-400' : 'text-amber-700'
                          }`}
                        />
                        <span className="truncate">
                          {new Date(editingNote.reminderAt).toLocaleString([], {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </span>
                        {editingNote.isEmergency && (
                          <span className={`font-bold shrink-0 ${isDark ? 'text-rose-400' : 'text-rose-700'}`}>
                            · Urgent
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateEditingNote((prev) => ({ ...prev, reminderAt: null, isEmergency: false }))
                        }
                        className={`text-[15px] font-bold px-2.5 py-1 rounded-lg cursor-pointer shrink-0 ${
                          isDark
                            ? 'text-rose-400 hover:text-rose-300 hover:bg-rose-950/60'
                            : 'text-rose-600 hover:text-rose-700 hover:bg-rose-50'
                        }`}
                      >
                        Remove
                      </button>
                    </div>
                  )}

                  {showFullPageReminder && (
                    <div
                      className={`rounded-2xl border p-4 space-y-3 shadow-sm ${
                        isDark
                          ? 'bg-slate-800/85 border-slate-700/80'
                          : 'bg-white/90 border-black/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-base font-bold flex items-center gap-2 ${
                            isDark ? 'text-slate-100' : 'text-slate-700'
                          }`}
                        >
                          <BellRing
                            className={`w-[18px] h-[18px] stroke-[2.15] ${
                              isDark ? 'text-slate-300' : 'text-slate-500'
                            }`}
                          />
                          <span>Set Reminder</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowFullPageReminder(false)}
                          className={`text-base font-bold px-2.5 py-1 rounded-lg cursor-pointer ${
                            isDark
                              ? 'text-sky-400 hover:bg-sky-950/60'
                              : 'text-blue-700 hover:bg-blue-50'
                          }`}
                        >
                          Done
                        </button>
                      </div>

                      {notificationPerm !== 'granted' && notificationPerm !== 'unsupported' && (
                        <div
                          className={`flex items-center justify-between gap-2 p-3 rounded-xl border text-sm ${
                            isDark
                              ? 'bg-indigo-950/70 text-indigo-100 border-indigo-500/40'
                              : 'bg-indigo-50/90 text-indigo-950 border-indigo-200/80'
                          }`}
                        >
                          <span className="font-medium leading-snug">
                            {notificationPerm === 'denied'
                              ? 'Notifications are blocked in browser settings.'
                              : 'Allow push notifications so reminders alert you offline.'}
                          </span>
                          {notificationPerm !== 'denied' && (
                            <button
                              type="button"
                              onClick={async () => {
                                const perm = await requestNotificationPermission(currentUser?.id);
                                setNotificationPerm(perm);
                              }}
                              className={`px-3 py-1.5 rounded-lg font-bold text-sm shrink-0 cursor-pointer ${
                                isDark
                                  ? 'bg-blue-600 hover:bg-blue-500 text-white'
                                  : 'bg-slate-900 text-white'
                              }`}
                            >
                              Allow
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <input
                          type="datetime-local"
                          value={editingNote.reminderAt ? editingNote.reminderAt.substring(0, 16) : ''}
                          onChange={async (e) => {
                            const perm = await requestNotificationPermission(currentUser?.id);
                            setNotificationPerm(perm);
                            updateEditingNote((prev) => ({
                              ...prev,
                              reminderAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                            }));
                          }}
                          className={`flex-1 min-h-[46px] border rounded-xl px-3.5 py-2 text-[15px] sm:text-base font-semibold focus:outline-none ${
                            isDark
                              ? 'bg-slate-900/90 border-slate-700 text-slate-100 focus:border-sky-400'
                              : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-slate-400'
                          }`}
                        />
                        <label
                          className={`flex items-center gap-2 text-[15px] font-semibold cursor-pointer select-none min-h-[40px] ${
                            isDark ? 'text-rose-400' : 'text-rose-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={!!editingNote.isEmergency}
                            onChange={(e) =>
                              updateEditingNote((prev) => ({ ...prev, isEmergency: e.target.checked }))
                            }
                            className="w-4 h-4 rounded text-rose-600"
                          />
                          <span>Emergency Alarm</span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
            </div>
          </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* EXPLICIT CONFIRMATION DIALOG (DELETION SAFEGUARD, Portaled to document.body at z-[100000]) */}
      {isMounted && typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isActive && confirmDeleteTarget && (
            <motion.div
              key="notes-delete-confirm-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              data-glass="backdrop"
              className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xl"
            >
              <motion.div
                data-delete-modal="true"
                data-glass="modal"
                initial={{ opacity: 0, scale: 0.94, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.92, y: 10 }}
                transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                className="relative w-full max-w-md bg-white/75 rounded-3xl p-6 shadow-2xl border border-white/85 space-y-4 overflow-hidden isolate"
              >
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-100 overflow-hidden">
                    <AlertTriangle className="w-5 h-5 text-rose-600" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900">
                      {confirmDeleteTarget.type === 'single'
                        ? 'Delete Note Permanently?'
                        : `Delete ${confirmDeleteTarget.ids.length} Selected Notes?`}
                    </h3>
                    <p className="text-sm text-slate-500">
                      This action requires explicit approval and cannot be reversed.
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 text-[15px] text-slate-600 leading-relaxed overflow-hidden">
                  {confirmDeleteTarget.type === 'single' ? (
                    <span>
                      Are you sure you want to delete{' '}
                      <strong className="text-slate-900 font-bold">
                        &quot;{confirmDeleteTarget.note.title || 'Untitled Note'}&quot;
                      </strong>
                      ? It will be permanently removed from your device storage and cloud database.
                    </span>
                  ) : (
                    <span>
                      Are you sure you want to delete all{' '}
                      <strong className="text-rose-700 font-bold">{confirmDeleteTarget.ids.length}</strong> selected
                      notes? All their contents, checklists, and labels will be deleted permanently.
                    </span>
                  )}
                </div>

                <div className="relative flex items-center justify-end gap-3 pt-2 pb-1 -mb-1 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTarget(null)}
                    className="px-4 py-2.5 text-[15px] font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer min-h-[44px]"
                  >
                    Cancel
                  </button>
                  <AnimatedDeleteButton
                    onConfirm={executeConfirmedDeletion}
                    label="Delete"
                  />
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );

  function renderNoteCard(note: NoteItem) {
    const surface = getCompactNoteSurface(note.color, isDark);
    const isOverdue = note.reminderAt && new Date(note.reminderAt) < new Date();
    const isSelected = selectedNoteIds.includes(note.id);
    const normalizedTitle = (note.title || '').replace(/\s+/g, ' ').trim() || 'Untitled Note';

    const rawPreviewText = note.isChecklist
      ? note.checklistItems.length > 0
        ? note.checklistItems
            .slice(0, 2)
            .map((ci) => `${ci.completed ? '✓' : '○'} ${(ci.text || '').replace(/\s+/g, ' ').trim()}`)
            .join('\n')
        : 'Empty checklist'
      : formatCleanBodyText(note.content).replace(/\n{2,}/g, '\n') || 'Tap to add details...';

    const primaryLabel = note.labels[0] || null;
    const extraLabelsCount = note.labels.length > 1 ? note.labels.length - 1 : 0;
    const timestampLabel = note.updatedAt
      ? new Date(note.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })
      : '';

    return (
      <motion.article
        key={note.id}
        layout
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0, scale: isSelected ? 1.005 : 1 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{
          layout: { type: 'spring', stiffness: 420, damping: 34, mass: 0.85 },
          opacity: { duration: 0.16 },
          scale: { duration: 0.16 },
        }}
        data-note-card="true"
        data-note-color={note.color || 'default'}
        onTouchStart={(e) => handleStartLongPress(note.id, e.touches[0]?.clientX, e.touches[0]?.clientY)}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleCancelLongPress}
        onMouseDown={(e) => handleStartLongPress(note.id, e.clientX, e.clientY)}
        onMouseUp={handleCancelLongPress}
        onMouseLeave={handleCancelLongPress}
        onClick={(e) => {
          if (isLongPressFiredRef.current) {
            isLongPressFiredRef.current = false;
            return;
          }
          if (selectedNoteIds.length > 0) {
            handleToggleSelectNote(note.id, e);
          } else {
            openExistingNoteEditor(note);
          }
        }}
        style={{
          backgroundColor: surface.bg,
          borderColor: isSelected ? '#3b82f6' : surface.border,
          borderRadius: 16,
        }}
        className={`group relative w-full max-h-[188px] sm:max-h-[196px] rounded-2xl p-4 border backdrop-blur-[16px] transition-shadow duration-150 hover:shadow-md cursor-pointer flex flex-col gap-2 shadow-[0_2px_8px_rgba(15,23,42,0.04)] select-none overflow-hidden ${
          isSelected ? 'ring-2 ring-blue-500 shadow-md' : ''
        }`}
      >
        {/* Top Metadata Row (Strictly Single-Line) */}
        <div className="flex items-center justify-between gap-2 min-w-0 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-nowrap overflow-hidden">
            {selectedNoteIds.length > 0 && (
              <button
                type="button"
                onClick={(e) => handleToggleSelectNote(note.id, e)}
                className={`rounded-md transition-transform hover:scale-110 cursor-pointer shrink-0 ${
                  isSelected ? 'text-blue-600' : 'text-slate-500 hover:text-slate-700'
                }`}
                aria-label={isSelected ? 'Deselect note' : 'Select note'}
              >
                {isSelected ? (
                  <CheckCircle2 className="w-5 h-5 fill-blue-600 text-white" />
                ) : (
                  <Square className="w-5 h-5 bg-white/90 rounded-sm" />
                )}
              </button>
            )}

            <span className="w-8 h-8 rounded-xl bg-amber-100/90 text-amber-700 flex items-center justify-center shrink-0">
              <NotebookPen className="w-4 h-4 stroke-[2.15]" />
            </span>

            {primaryLabel ? (
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs sm:text-[13px] font-bold truncate max-w-[160px] ${getTagColorClass(
                  primaryLabel
                )}`}
              >
                {primaryLabel}
              </span>
            ) : (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs sm:text-[13px] font-bold bg-slate-900/8 text-slate-700 truncate">
                {note.isChecklist ? 'Checklist' : 'Note'}
              </span>
            )}

            {extraLabelsCount > 0 && (
              <span className="text-xs font-bold text-slate-500 shrink-0">
                +{extraLabelsCount}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {timestampLabel && (
              <span className={`text-[13px] sm:text-[13.5px] font-semibold tabular-nums ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {timestampLabel}
              </span>
            )}
            {note.reminderAt && (
              <span
                className={`shrink-0 ${
                  note.isEmergency
                    ? 'text-rose-600'
                    : isOverdue
                    ? 'text-amber-600'
                    : 'text-blue-600'
                }`}
                title={`Reminder: ${new Date(note.reminderAt).toLocaleString([], {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}`}
              >
                <BellRing className="w-4 h-4 stroke-[2.15]" />
              </span>
            )}
            {(currentUser?.id ? note.syncStatus === 'unsynced' : Boolean(note.createdOffline)) && (
              <span
                title="Not backed up to cloud"
                aria-label="Not backed up to cloud"
                className="text-red-500 flex items-center justify-center shrink-0"
              >
                <CloudOff className="w-4 h-4 stroke-[2.15]" />
              </span>
            )}
            <button
              type="button"
              onClick={(e) => handleTogglePin(note.id, e)}
              aria-label={note.isPinned ? 'Unpin note' : 'Pin note'}
              title={note.isPinned ? 'Unpin note' : 'Pin note'}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-all shrink-0 cursor-pointer active:scale-90 ${
                note.isPinned
                  ? 'text-slate-900 hover:bg-black/5'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-black/5'
              }`}
            >
              <Pin
                className={`w-4 h-4 stroke-[2.15] rotate-45 transition-transform ${
                  note.isPinned
                    ? 'fill-slate-900 text-slate-900'
                    : 'fill-slate-300/75 text-slate-400'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Main Content: Strictly Clamped 2-Line Title + 2-Line Preview */}
        <div className="min-w-0 flex-1 overflow-hidden space-y-1">
          <h4
            className={`font-extrabold text-[18px] sm:text-[19px] tracking-tight leading-snug line-clamp-2 break-words ${
              isDark ? 'text-slate-100' : 'text-slate-900'
            }`}
          >
            <LinkifiedText text={normalizedTitle} stopPropagation />
          </h4>

          <p
            className={`text-[15px] sm:text-base leading-snug whitespace-pre-line line-clamp-2 break-words font-normal ${
              isDark ? 'text-slate-300' : 'text-slate-700'
            }`}
          >
            <LinkifiedText text={rawPreviewText} stopPropagation />
          </p>
        </div>
      </motion.article>
    );
  }
}
