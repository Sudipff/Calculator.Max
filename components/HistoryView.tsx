'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock3,
  Search,
  X,
  Ellipsis,
  EllipsisVertical,
  Star,
  Trash2,
  Copy,
  Check,
  Eye,
  FileText,
  Download,
  RefreshCw,
  Calculator,
  CreditCard,
  ArrowRightLeft,
  Percent,
  Scale,
  Target,
  Coins,
  CalendarDays,
  CloudOff,
  User,
  ListChecks,
  NotebookPen,
  Share2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import HorizontalFadeBar from './HorizontalFadeBar';
import { MAX_TITLE_WORDS, MAX_BODY_WORDS, clampToMaxWords } from '@/lib/wordLimit';
import { UI_INPUT_LIMITS, clampChars, handleClampedPaste } from '@/lib/inputLimits';
import { HistoryItem, parseSavedAmountFromText } from '../lib/historyStorage';
import { formatHistoryItemsForShare, shareTextContent } from '../lib/shareUtils';
import {
  getLocalNotes,
  saveLocalNotes,
  upsertNoteToSupabase,
  getLocalTasks,
  saveLocalTasks,
  upsertTaskToSupabase,
  getLocalTaskLists,
} from '../lib/notesTasksStorage';
import {
  checkStorageQuotaBeforeAdd,
  refreshLocalStorageSnapshot,
  triggerStorageFullPopup,
} from '../lib/storageSyncClient';
import type { NoteItem, TaskItem } from '../lib/types/notes-tasks';
import { OfflineWifiIndicator } from '@/components/PwaRuntime';
import FrostedMenuPortal from '@/components/FrostedMenuPortal';
import DownloadConfirmModal, { DownloadConfirmConfig } from '@/components/DownloadConfirmModal';
import { showNotification, suppressOfflineSyncNotifications } from '@/lib/notifications';
import { getBackupPermissions } from '../lib/backupPermissions';

export type HistoryCategoryFilter =
  | 'all'
  | 'favorites'
  | 'Calculator'
  | 'Unit'
  | 'EMI'
  | 'Discount'
  | 'Financial'
  | 'Age';

interface HistoryViewProps {
  history: HistoryItem[];
  currency: string;
  currentUser: any;
  onRefreshHistory: () => Promise<void> | void;
  onInspectItem: (item: HistoryItem) => void;
  onToggleFavorite: (itemId: string) => void;
  onRequestDeleteItem: (item: HistoryItem) => void;
  onRequestDeleteBatch?: (items: HistoryItem[]) => void;
  onRequestClearAll: () => void;
  onDownloadSinglePDF: (item: HistoryItem) => void;
  onDownloadAllPDF: (items: HistoryItem[]) => void;
  onExportCSV: (items: HistoryItem[]) => void;
  onRetrySyncItem: (item: HistoryItem) => void;
  onRemoveItemSilent?: (item: HistoryItem) => Promise<void> | void;
  onOpenProfile?: () => void;
  isActive?: boolean;
}

interface CategoryVisual {
  label: string;
  iconBg: string;
  iconText: string;
  labelText: string;
  Icon: React.ComponentType<{ className?: string }>;
}

function getCategoryVisual(type: string): CategoryVisual {
  switch (type) {
    case 'Calculator':
    case 'Basic':
      return {
        label: 'Scientific',
        iconBg: 'bg-gradient-to-br from-violet-500 to-purple-600 shadow-xs shadow-violet-500/25',
        iconText: 'text-white',
        labelText: 'text-violet-700',
        Icon: Calculator,
      };
    case 'EMI':
      return {
        label: 'EMI',
        iconBg: 'bg-gradient-to-br from-emerald-500 to-green-600 shadow-xs shadow-emerald-500/25',
        iconText: 'text-white',
        labelText: 'text-emerald-700',
        Icon: CreditCard,
      };
    case 'Unit':
      return {
        label: 'Unit',
        iconBg: 'bg-gradient-to-br from-amber-500 to-orange-500 shadow-xs shadow-amber-500/25',
        iconText: 'text-white',
        labelText: 'text-amber-700',
        Icon: ArrowRightLeft,
      };
    case 'Weight':
      return {
        label: 'Weight',
        iconBg: 'bg-gradient-to-br from-orange-500 to-amber-600 shadow-xs shadow-orange-500/25',
        iconText: 'text-white',
        labelText: 'text-orange-700',
        Icon: Scale,
      };
    case 'Discount':
      return {
        label: 'Discount',
        iconBg: 'bg-gradient-to-br from-rose-500 to-pink-600 shadow-xs shadow-rose-500/25',
        iconText: 'text-white',
        labelText: 'text-rose-700',
        Icon: Percent,
      };
    case 'Wishlist':
      return {
        label: 'Wishlist',
        iconBg: 'bg-gradient-to-br from-indigo-500 to-blue-600 shadow-xs shadow-indigo-500/25',
        iconText: 'text-white',
        labelText: 'text-indigo-700',
        Icon: Target,
      };
    case 'Currency':
      return {
        label: 'Currency',
        iconBg: 'bg-gradient-to-br from-teal-500 to-cyan-600 shadow-xs shadow-teal-500/25',
        iconText: 'text-white',
        labelText: 'text-teal-700',
        Icon: Coins,
      };
    case 'Age':
      return {
        label: 'Age',
        iconBg: 'bg-gradient-to-br from-sky-500 to-blue-600 shadow-xs shadow-sky-500/25',
        iconText: 'text-white',
        labelText: 'text-sky-700',
        Icon: CalendarDays,
      };
    default:
      return {
        label: type || 'Calculation',
        iconBg: 'bg-gradient-to-br from-slate-600 to-slate-700 shadow-xs',
        iconText: 'text-white',
        labelText: 'text-slate-700',
        Icon: Calculator,
      };
  }
}

function resolveItemDate(item: HistoryItem): Date | null {
  if (item.createdAt) {
    const parsed = new Date(item.createdAt);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const idMatch = item.id?.match(/(\d{13})/);
  if (idMatch) {
    const ms = Number(idMatch[1]);
    if (!Number.isNaN(ms) && ms > 1500000000000) {
      return new Date(ms);
    }
  }
  return null;
}

function getDateGroupMeta(item: HistoryItem): {
  groupKey: string;
  groupLabel: string;
  isToday: boolean;
  displayTime: string;
  sortMs: number;
} {
  const dateObj = resolveItemDate(item);
  if (!dateObj) {
    return {
      groupKey: 'today',
      groupLabel: 'Today',
      isToday: true,
      displayTime: item.timestamp || '',
      sortMs: Date.now(),
    };
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const startOfItemDay = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()).getTime();

  const timeStr =
    item.timestamp ||
    dateObj.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

  if (startOfItemDay === startOfToday) {
    return {
      groupKey: `day-${startOfItemDay}`,
      groupLabel: 'Today',
      isToday: true,
      displayTime: timeStr,
      sortMs: dateObj.getTime(),
    };
  }

  if (startOfItemDay === startOfYesterday) {
    return {
      groupKey: `day-${startOfItemDay}`,
      groupLabel: 'Yesterday',
      isToday: false,
      displayTime: `Yesterday, ${timeStr}`,
      sortMs: dateObj.getTime(),
    };
  }

  const sameYear = dateObj.getFullYear() === now.getFullYear();
  const formattedDate = dateObj.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });

  return {
    groupKey: `day-${startOfItemDay}`,
    groupLabel: formattedDate,
    isToday: false,
    displayTime: `${formattedDate}, ${timeStr}`,
    sortMs: dateObj.getTime(),
  };
}

function formatCleanResult(rawResult: string): string {
  const cleaned = (rawResult || '').replace(/^Converted Result:\s*/i, '').trim();
  if (!cleaned) return '=';

  const qtyMatch = cleaned.match(/^(?:Calculated Purchase Quantity:\s*|Quantity\s*=\s*)(.+)$/i);
  if (qtyMatch) {
    return `Quantity = ${qtyMatch[1].trim()}`;
  }

  const priceMatch = cleaned.match(/^(?:Calculated Total Price:\s*|Price\s*=\s*)(.+)$/i);
  if (priceMatch) {
    return `Price = ${priceMatch[1].trim()}`;
  }

  return cleaned.startsWith('=') ? cleaned : `= ${cleaned}`;
}

export default function HistoryView({
  history,
  currency,
  currentUser,
  onRefreshHistory,
  onInspectItem,
  onToggleFavorite,
  onRequestDeleteItem,
  onRequestDeleteBatch,
  onRequestClearAll,
  onDownloadSinglePDF,
  onDownloadAllPDF,
  onExportCSV,
  onRetrySyncItem,
  onRemoveItemSilent,
  onOpenProfile,
  isActive = true,
}: HistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<HistoryCategoryFilter>('all');
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingDownload, setPendingDownload] = useState<DownloadConfirmConfig | null>(null);
  const [transferringState, setTransferringState] = useState<{
    itemId: string;
    kind: 'note' | 'task';
  } | null>(null);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
    };
  }, []);

  const showActionToast = (message: string, kind: 'note' | 'task' | 'share') => {
    showNotification({
      id: `history-${kind}`,
      message,
      type: 'success',
      duration: 2000,
    });
  };

  const handleShareHistoryItems = async (items: HistoryItem[]) => {
    if (items.length === 0) return;
    const payload = formatHistoryItemsForShare(
      items,
      (item) => {
        const visual = getCategoryVisual(item.type);
        const cleanResult = formatCleanResult(item.result);
        const savings =
          item.savedAmount !== undefined
            ? item.savedAmount
            : parseSavedAmountFromText(item.type, item.details, item.result);
        const dt = item.createdAt ? new Date(item.createdAt) : null;
        const displayTime =
          dt && !isNaN(dt.getTime())
            ? dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : item.timestamp || '';
        return { label: visual.label, cleanResult, displayTime, savings };
      },
      currency
    );
    const outcome = await shareTextContent(payload);
    if (outcome === 'shared') {
      showActionToast('Shared', 'share');
    } else if (outcome === 'copied') {
      showActionToast('Copied to share', 'share');
    }
  };

  const handleAddHistoryToNote = async (
    item: HistoryItem,
    cleanResult: string,
    displayTime: string,
    visualLabel: string,
    itemSavings: number
  ) => {
    setOpenCardMenuId(null);
    if (transferringState) return;

    const uid = currentUser?.id;
    const nowIso = new Date().toISOString();
    const formattedDetailLines = (item.details || '')
      .split(/\r?\n/)
      .flatMap((line) => line.split(/\s*\|\s*/))
      .map((line) => line.trim())
      .filter(Boolean);
    const lines = [
      ...formattedDetailLines,
      '',
      `Result: ${cleanResult}`,
      ...(itemSavings > 0
        ? [
            `Saved: ${currency}${itemSavings.toLocaleString(undefined, {
              minimumFractionDigits: 0,
              maximumFractionDigits: 2,
            })}`,
          ]
        : []),
      `Recorded: ${displayTime}`,
    ];

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const notesBackupEnabled = uid ? getBackupPermissions(uid).notes : false;
    const newNote: NoteItem = {
      id: 'note-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      userId: uid,
      title: clampToMaxWords(`${visualLabel} Calculation`, MAX_TITLE_WORDS).value,
      content: clampToMaxWords(lines.join('\n'), MAX_BODY_WORDS).value,
      color: 'sky',
      isPinned: false,
      isChecklist: false,
      checklistItems: [],
      labels: [visualLabel],
      reminderAt: null,
      isEmergency: false,
      sourceHistory: {
        id: item.id,
        dbId: item.dbId ?? null,
        type: item.type,
        details: item.details,
        result: item.result,
        savedAmount: item.savedAmount,
        isFavorite: Boolean(item.isFavorite),
        createdAt: item.createdAt || nowIso,
        timestamp: item.timestamp || displayTime,
      },
      syncStatus: isOffline || !uid || !notesBackupEnabled ? 'unsynced' : 'synced',
      createdOffline: isOffline,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const quota = checkStorageQuotaBeforeAdd(uid, newNote, item);
    if (!quota.allowed) {
      triggerStorageFullPopup(quota.snapshot, uid);
      return;
    }

    if (uid) {
      suppressOfflineSyncNotifications(5000);
    }

    const existingNotes = getLocalNotes(uid);
    const updatedNotes = [newNote, ...existingNotes];
    saveLocalNotes(updatedNotes, uid);

    // Immediately remove from History cleanly, stay on History view, and show confirmation toast
    setTransferringState({ itemId: item.id, kind: 'note' });
    const removePromise = Promise.resolve(onRemoveItemSilent?.(item));
    refreshLocalStorageSnapshot(uid);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('calcmax:notes-tasks-updated'));
    }

    showActionToast('Saved to Note', 'note');

    if (navTimerRef.current) clearTimeout(navTimerRef.current);
    navTimerRef.current = setTimeout(() => {
      setTransferringState(null);
    }, 260);

    if (uid) {
      const [, upsertRes] = await Promise.all([removePromise, upsertNoteToSupabase(newNote, uid)]);
      if (!upsertRes.success) {
        const latestNotes = getLocalNotes(uid);
        saveLocalNotes(
          latestNotes.map((n) => (n.id === newNote.id ? { ...n, syncStatus: 'unsynced' } : n)),
          uid
        );
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('calcmax:notes-tasks-updated'));
        }
      }
    }
  };

  const handleAddHistoryToTask = async (
    item: HistoryItem,
    cleanResult: string,
    displayTime: string,
    visualLabel: string,
    itemSavings: number
  ) => {
    setOpenCardMenuId(null);
    if (transferringState) return;

    const uid = currentUser?.id;
    const nowIso = new Date().toISOString();
    const lists = getLocalTaskLists(uid);
    const targetListId = lists[0]?.id || 'default-my-tasks';

    const formattedTaskDetails = (item.details || '')
      .split(/\r?\n/)
      .flatMap((line) => line.split(/\s*\|\s*/))
      .map((line) => line.trim())
      .filter(Boolean);
    const descLines = [
      ...formattedTaskDetails,
      ...(itemSavings > 0
        ? [
            `Saved: ${currency}${itemSavings.toLocaleString(undefined, {
              minimumFractionDigits: 0,
              maximumFractionDigits: 2,
            })}`,
          ]
        : []),
      `Recorded: ${displayTime}`,
    ];

    const newTask: TaskItem = {
      id: 'task-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      userId: uid,
      listId: targetListId,
      parentId: null,
      title: clampToMaxWords(`${visualLabel}: ${cleanResult}`, MAX_TITLE_WORDS).value,
      description: clampToMaxWords(descLines.join('\n'), MAX_BODY_WORDS).value,
      completed: false,
      isStarred: false,
      priority: 'medium',
      dueDate: null,
      reminderAt: null,
      sourceHistory: {
        id: item.id,
        dbId: item.dbId ?? null,
        type: item.type,
        details: item.details,
        result: item.result,
        savedAmount: item.savedAmount,
        isFavorite: Boolean(item.isFavorite),
        createdAt: item.createdAt || nowIso,
        timestamp: item.timestamp || displayTime,
      },
      syncStatus: 'unsynced',
      createdAt: nowIso,
      updatedAt: nowIso,
      subtasks: [],
    };

    const quota = checkStorageQuotaBeforeAdd(uid, newTask, item);
    if (!quota.allowed) {
      triggerStorageFullPopup(quota.snapshot, uid);
      return;
    }

    if (uid) {
      suppressOfflineSyncNotifications(5000);
    }

    const existingTasks = getLocalTasks(uid);
    const updatedTasks = [newTask, ...existingTasks];
    saveLocalTasks(updatedTasks, uid);

    // Immediately remove from History cleanly, stay on History view, and show confirmation toast
    setTransferringState({ itemId: item.id, kind: 'task' });
    const removePromise = Promise.resolve(onRemoveItemSilent?.(item));
    refreshLocalStorageSnapshot(uid);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('calcmax:notes-tasks-updated'));
    }

    showActionToast('Saved to Task', 'task');

    if (navTimerRef.current) clearTimeout(navTimerRef.current);
    navTimerRef.current = setTimeout(() => {
      setTransferringState(null);
    }, 260);

    if (uid) {
      await Promise.all([removePromise, upsertTaskToSupabase(newTask, uid)]);
    }
  };

  // Batch Selection State (Activated by Long-Press)
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const isLongPressFiredRef = useRef(false);

  const headerMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const openCardMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  // Prune stale selected IDs if history items are deleted
  useEffect(() => {
    const validIds = new Set(history.map((item) => item.id));
    setSelectedItemIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [history]);

  // Close transient menus and stop Escape handling when hidden in keep-alive pool
  useEffect(() => {
    if (!isActive) {
      setIsHeaderMenuOpen(false);
      setOpenCardMenuId(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedItemIds([]);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isActive]);

  // Long-press detection helpers for touch and mouse
  const handleStartLongPress = (id: string, clientX?: number, clientY?: number) => {
    if (selectedItemIds.length > 0) return;
    isLongPressFiredRef.current = false;
    if (clientX !== undefined && clientY !== undefined) {
      touchStartPosRef.current = { x: clientX, y: clientY };
    }
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      isLongPressFiredRef.current = true;
      setOpenCardMenuId(null);
      setSelectedItemIds([id]);
    }, 450);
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

  const handleToggleSelectItem = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedItemIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCancelSelection = () => {
    setSelectedItemIds([]);
  };

  const favoritesCount = useMemo(
    () => history.filter((item) => Boolean(item.isFavorite)).length,
    [history]
  );

  const categoryChips: {
    id: HistoryCategoryFilter;
    label: string;
    activeClass: string;
    inactiveClass: string;
  }[] = [
    {
      id: 'all',
      label: 'All',
      activeClass: 'bg-slate-900/80 text-white border-white/25',
      inactiveClass: 'bg-white/70 text-slate-800 border-white/80',
    },
    {
      id: 'favorites',
      label: favoritesCount > 0 ? `Favorites (${favoritesCount})` : 'Favorites',
      activeClass: 'bg-amber-500/80 text-white border-amber-300/60',
      inactiveClass: 'bg-white/70 text-amber-800 border-amber-300/60',
    },
    {
      id: 'Calculator',
      label: 'Scientific',
      activeClass: 'bg-violet-600/80 text-white border-violet-300/60',
      inactiveClass: 'bg-white/70 text-violet-800 border-violet-300/60',
    },
    {
      id: 'Unit',
      label: 'Unit',
      activeClass: 'bg-amber-600/80 text-white border-amber-300/60',
      inactiveClass: 'bg-white/70 text-amber-800 border-amber-300/60',
    },
    {
      id: 'EMI',
      label: 'EMI',
      activeClass: 'bg-emerald-600/80 text-white border-emerald-300/60',
      inactiveClass: 'bg-white/70 text-emerald-800 border-emerald-300/60',
    },
    {
      id: 'Discount',
      label: 'Discount',
      activeClass: 'bg-rose-600/80 text-white border-rose-300/60',
      inactiveClass: 'bg-white/70 text-rose-800 border-rose-300/60',
    },
    {
      id: 'Financial',
      label: 'Financial',
      activeClass: 'bg-indigo-600/80 text-white border-indigo-300/60',
      inactiveClass: 'bg-white/70 text-indigo-800 border-indigo-300/60',
    },
    {
      id: 'Age',
      label: 'Age',
      activeClass: 'bg-sky-600/80 text-white border-sky-300/60',
      inactiveClass: 'bg-white/70 text-sky-800 border-sky-300/60',
    },
  ];

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter((item) => {
      if (selectedCategory === 'favorites' && !item.isFavorite) return false;
      if (selectedCategory === 'Calculator' && item.type !== 'Calculator' && item.type !== 'Basic') {
        return false;
      }
      if (selectedCategory === 'Unit' && item.type !== 'Unit' && item.type !== 'Weight') {
        return false;
      }
      if (selectedCategory === 'EMI' && item.type !== 'EMI') return false;
      if (selectedCategory === 'Discount' && item.type !== 'Discount') return false;
      if (
        selectedCategory === 'Financial' &&
        item.type !== 'Wishlist' &&
        item.type !== 'Currency' &&
        item.type !== 'Financial'
      ) {
        return false;
      }
      if (selectedCategory === 'Age' && item.type !== 'Age') return false;

      if (q !== '') {
        return (
          item.type.toLowerCase().includes(q) ||
          item.details.toLowerCase().includes(q) ||
          item.result.toLowerCase().includes(q) ||
          item.timestamp.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [history, searchQuery, selectedCategory]);

  // Group filtered items chronologically by calendar date
  const groupedHistory = useMemo(() => {
    const groupsMap = new Map<
      string,
      {
        key: string;
        label: string;
        sortMs: number;
        items: { item: HistoryItem; displayTime: string }[];
      }
    >();

    for (const item of filteredHistory) {
      const meta = getDateGroupMeta(item);
      const existing = groupsMap.get(meta.groupKey);
      if (existing) {
        existing.items.push({ item, displayTime: meta.displayTime });
      } else {
        groupsMap.set(meta.groupKey, {
          key: meta.groupKey,
          label: meta.groupLabel,
          sortMs: meta.sortMs,
          items: [{ item, displayTime: meta.displayTime }],
        });
      }
    }

    return Array.from(groupsMap.values()).sort((a, b) => b.sortMs - a.sortMs);
  }, [filteredHistory]);

  const handleCopyItem = async (item: HistoryItem) => {
    try {
      const text = `${item.details} ${formatCleanResult(item.result)}`;
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 1500);
      showNotification({
        id: 'history-copy',
        message: 'Copied to clipboard',
        type: 'success',
        duration: 1800,
      });
    } catch {
      showNotification({
        id: 'history-copy',
        message: 'Failed to copy result',
        type: 'error',
        duration: 2400,
      });
    }
    setOpenCardMenuId(null);
  };

  const handleMenuRefresh = async () => {
    setIsHeaderMenuOpen(false);
    await onRefreshHistory();
  };

  return (
    <div data-manager-view="history" className="w-full max-w-full min-w-0 space-y-3.5 sm:space-y-4 pb-6 overflow-x-clip overflow-y-visible">
      {/* Sticky Top Header: Title + Profile Avatar, Shortened Search Bar + 3-Dot Menu, and Category Filter Chips */}
      <div
        data-sticky-secondary-header="history"
        className="sticky top-0 z-40 w-full pt-2 pb-3 bg-transparent transition-colors"
      >
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 space-y-2.5">
        {/* Header Title + Top-Right Profile Avatar */}
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight uppercase truncate">
              Calculator History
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
        <div className="relative flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-[18px] h-[18px] stroke-[2.15] text-slate-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              maxLength={UI_INPUT_LIMITS.searchChars}
              data-glass="search"
              value={searchQuery}
              onChange={(e) =>
                setSearchQuery(clampChars(e.target.value, UI_INPUT_LIMITS.searchChars))
              }
              onPaste={(e) =>
                handleClampedPaste(
                  e,
                  searchQuery,
                  (raw) => clampChars(raw, UI_INPUT_LIMITS.searchChars),
                  setSearchQuery
                )
              }
              placeholder="Search calculations..."
              aria-label="Search calculation history"
              className="w-full min-h-[46px] bg-white/70 backdrop-blur-[10px] border border-slate-400/70 text-slate-950 font-medium text-[15px] sm:text-base rounded-2xl py-2.5 pl-11 pr-10 shadow-[0_2px_8px_rgba(15,23,42,0.06)] placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-100 focus:border-indigo-500 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[34px] min-h-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="Clear calculation search"
              >
                <X className="w-4 h-4 stroke-[2.25]" />
              </button>
            )}
          </div>

          {/* Three-Dot Overflow Action Menu replacing dedicated refresh & toolbar clutter */}
          <div className="relative shrink-0">
            <button
              ref={headerMenuBtnRef}
              type="button"
              id="history-header-menu-btn"
              data-glass={isHeaderMenuOpen ? 'control-active' : 'control'}
              onClick={() => setIsHeaderMenuOpen((prev) => !prev)}
              className="relative min-w-[46px] min-h-[46px] rounded-2xl text-slate-700 active:scale-95 flex items-center justify-center transition-all cursor-pointer"
              aria-label="History actions menu"
              aria-expanded={isHeaderMenuOpen}
              title="More options"
            >
              <EllipsisVertical className="w-5 h-5 stroke-[2.2]" />
              {selectedItemIds.length > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-indigo-600 text-white text-[11px] font-extrabold flex items-center justify-center shadow-xs">
                  {selectedItemIds.length}
                </span>
              )}
            </button>

            <FrostedMenuPortal
              open={isHeaderMenuOpen}
              anchorRef={headerMenuBtnRef}
              onClose={() => setIsHeaderMenuOpen(false)}
              widthClassName="w-60"
              ariaLabel="History actions"
            >
              {/* 1. Select All */}
              <button
                type="button"
                disabled={filteredHistory.length === 0}
                onClick={() => {
                  setIsHeaderMenuOpen(false);
                  const allIds = filteredHistory.map((item) => item.id);
                  setSelectedItemIds((prev) =>
                    prev.length === allIds.length && allIds.length > 0 ? [] : allIds
                  );
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <ListChecks className="w-[18px] h-[18px] stroke-[2.1] text-slate-500" />
                  <span>
                    {filteredHistory.length > 0 && selectedItemIds.length === filteredHistory.length
                      ? 'Deselect All'
                      : 'Select All'}
                  </span>
                </span>
                {selectedItemIds.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-xs font-bold">
                    {selectedItemIds.length}
                  </span>
                )}
              </button>

              {/* 2. Share */}
              <button
                type="button"
                disabled={filteredHistory.length === 0}
                onClick={() => {
                  setIsHeaderMenuOpen(false);
                  const targetItems =
                    selectedItemIds.length > 0
                      ? history.filter((item) => selectedItemIds.includes(item.id))
                      : filteredHistory;
                  void handleShareHistoryItems(targetItems);
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Share2 className="w-[18px] h-[18px] stroke-[2.1] text-sky-600" />
                  <span>Share</span>
                </span>
                {selectedItemIds.length > 0 && (
                  <span className="text-xs font-bold text-slate-400">
                    ({selectedItemIds.length})
                  </span>
                )}
              </button>

              {/* 3. Delete */}
              <button
                type="button"
                disabled={history.length === 0}
                onClick={() => {
                  setIsHeaderMenuOpen(false);
                  if (selectedItemIds.length > 0) {
                    const selectedItems = history.filter((item) =>
                      selectedItemIds.includes(item.id)
                    );
                    if (selectedItems.length === 0) return;
                    if (onRequestDeleteBatch) {
                      onRequestDeleteBatch(selectedItems);
                    } else if (selectedItems.length === 1) {
                      onRequestDeleteItem(selectedItems[0]);
                    }
                    setSelectedItemIds([]);
                  } else {
                    onRequestClearAll();
                  }
                }}
                className="w-full px-4 py-3 text-left text-sm font-bold text-rose-600 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Trash2 className="w-[18px] h-[18px] stroke-[2.1]" />
                  <span>Delete</span>
                </span>
                {selectedItemIds.length > 0 && (
                  <span className="text-xs font-extrabold text-rose-600">
                    ({selectedItemIds.length})
                  </span>
                )}
              </button>

              <div className="my-1 border-t border-slate-100" />

              <button
                type="button"
                onClick={() => {
                  setSelectedCategory((prev) => (prev === 'favorites' ? 'all' : 'favorites'));
                  setIsHeaderMenuOpen(false);
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Star
                    className={`w-[18px] h-[18px] stroke-[2.1] ${
                      selectedCategory === 'favorites'
                        ? 'text-amber-500 fill-amber-400'
                        : 'text-slate-400'
                    }`}
                  />
                  <span>Favorites Only</span>
                </span>
                {selectedCategory === 'favorites' && <Check className="w-4 h-4 stroke-[2.4] text-indigo-600" />}
              </button>

              <button
                type="button"
                onClick={handleMenuRefresh}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
              >
                <RefreshCw className="w-[18px] h-[18px] stroke-[2.1] text-slate-500" />
                <span>Sync & Refresh View</span>
              </button>

              {filteredHistory.length > 0 && (
                <>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      const count = filteredHistory.length;
                      const today = new Date().toISOString().split('T')[0];
                      setPendingDownload({
                        title: 'Download PDF Report?',
                        subtitle: 'Confirm export of your calculation history to PDF',
                        fileKind: 'pdf',
                        fileName: `calculator-max-history-${today}.pdf`,
                        summary: `${count} ${count === 1 ? 'record' : 'records'}`,
                        description:
                          'Are you sure you want to download this PDF report to your device?',
                        confirmLabel: 'Download PDF',
                        onConfirm: () => {
                          onDownloadAllPDF(filteredHistory);
                        },
                      });
                    }}
                    className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                  >
                    <FileText className="w-[18px] h-[18px] stroke-[2.1] text-blue-600" />
                    <span>Download PDF Report</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      const count = filteredHistory.length;
                      const today = new Date().toISOString().split('T')[0];
                      setPendingDownload({
                        title: 'Export CSV Spreadsheet?',
                        subtitle: 'Confirm export of your calculation history to CSV',
                        fileKind: 'csv',
                        fileName: `retail_calculations_history_${today}.csv`,
                        summary: `${count} ${count === 1 ? 'record' : 'records'}`,
                        description:
                          'Are you sure you want to download this CSV spreadsheet to your device?',
                        confirmLabel: 'Download CSV',
                        onConfirm: () => {
                          onExportCSV(filteredHistory);
                        },
                      });
                    }}
                    className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Download className="w-[18px] h-[18px] stroke-[2.1] text-indigo-600" />
                    <span>Export CSV Spreadsheet</span>
                  </button>
                </>
              )}
            </FrostedMenuPortal>
          </div>
        </div>

        {/* Category Filter Chips (Horizontal Edge-Faded Scroll Strip with Non-Overlapping Right Chevron) */}
        <HorizontalFadeBar
          role="tablist"
          ariaLabel="Filter history by category"
          showScrollButton
          scrollStep={160}
          watchKey={categoryChips.length}
          trackClassName="gap-2 min-h-[40px]"
        >
          {categoryChips.map((chip) => {
            const isActive = selectedCategory === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-glass={isActive ? 'category-active' : 'category'}
                data-history-chip-active={isActive ? 'true' : undefined}
                onClick={() => setSelectedCategory(chip.id)}
                className={`px-4 py-2 min-h-[38px] rounded-full text-[13.5px] sm:text-sm font-semibold border transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                  isActive ? chip.activeClass : chip.inactiveClass
                }`}
              >
                {chip.id === 'favorites' && (
                  <Star
                    className={`w-4 h-4 stroke-[2.15] ${
                      isActive ? 'fill-white text-white' : 'fill-amber-400 text-amber-500'
                    }`}
                  />
                )}
                <span>{chip.label}</span>
              </button>
            );
          })}
        </HorizontalFadeBar>
        </div>
      </div>

      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 space-y-4 overflow-visible">
      {/* Empty States or Chronological Date-Grouped Cards */}
      {history.length === 0 && !transferringState ? (
        <div data-glass="surface" className="min-h-[360px] flex flex-col items-center justify-center bg-white/80 backdrop-blur-[16px] border border-white/90 rounded-3xl p-8 sm:p-10 text-center shadow-xs">
          <div className="w-14 h-14 bg-white/80 rounded-2xl flex items-center justify-center mx-auto mb-3 text-slate-400 border border-white/90">
            <Clock3 className="w-7 h-7 stroke-[2.15]" />
          </div>
          <p className="text-base font-bold text-slate-700">No calculation history yet</p>
          <p className="text-[15px] text-slate-500 mt-1.5 max-w-xs mx-auto leading-relaxed">
            Results from your Scientific Calculator, EMI, Discount, and Unit tools will be organized here by date.
          </p>
        </div>
      ) : filteredHistory.length === 0 && !transferringState ? (
        <div data-glass="surface" className="min-h-[360px] flex flex-col items-center justify-center bg-white/80 backdrop-blur-[16px] border border-white/90 rounded-3xl p-8 text-center shadow-xs space-y-3">
          <p className="text-base font-bold text-slate-700">
            {searchQuery
              ? `No calculations matching "${searchQuery}"`
              : 'No calculations in this category'}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedCategory('all');
            }}
            className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <AnimatePresence mode="popLayout" initial={false}>
            {groupedHistory.map((group) => (
              <motion.section
                key={group.key}
                layout
                exit={{ opacity: 0, scale: 0.96, y: -8 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                aria-label={group.label}
                className="space-y-3"
              >
                <h3 className="text-[13px] sm:text-sm font-extrabold uppercase tracking-wider text-slate-500 px-0.5">
                  {group.label}
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 min-w-0">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {group.items.map(({ item, displayTime }) => {
                      const visual = getCategoryVisual(item.type);
                      const IconComponent = visual.Icon;
                      const cleanResult = formatCleanResult(item.result);
                      const itemSavings =
                        item.savedAmount !== undefined
                          ? item.savedAmount
                          : parseSavedAmountFromText(item.type, item.details, item.result);
                      const isMenuOpen = openCardMenuId === item.id;
                      const isSelected = selectedItemIds.includes(item.id);

                      return (
                        <motion.article
                          key={item.id}
                          data-glass="list-item"
                          layout="position"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0, scale: 0.9, x: 28 }}
                          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      onTouchStart={(e) =>
                        handleStartLongPress(item.id, e.touches[0]?.clientX, e.touches[0]?.clientY)
                      }
                      onTouchMove={handleTouchMove}
                      onTouchEnd={handleCancelLongPress}
                      onMouseDown={(e) => handleStartLongPress(item.id, e.clientX, e.clientY)}
                      onMouseUp={handleCancelLongPress}
                      onMouseLeave={handleCancelLongPress}
                      onClick={(e) => {
                        if (isLongPressFiredRef.current) {
                          isLongPressFiredRef.current = false;
                          return;
                        }
                        if (selectedItemIds.length > 0) {
                          handleToggleSelectItem(item.id, e);
                          return;
                        }
                        onInspectItem(item);
                      }}
                      className={`min-w-0 bg-white/80 backdrop-blur-[16px] rounded-2xl p-4 sm:p-5 border shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition-all cursor-pointer flex flex-col justify-between gap-3 text-left relative select-none ${
                        isMenuOpen ? 'z-30' : 'z-0'
                      } ${
                        isSelected
                          ? 'border-indigo-600 ring-2 ring-indigo-600/30 bg-indigo-50/70'
                          : 'border-white/90 hover:border-slate-300/80 hover:shadow-md'
                      }`}
                    >
                      {/* Top Card Row: Selection Checkbox (when active) + Category Badge + Timestamp + Favorite Indicator + Card 3-Dot Menu */}
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {selectedItemIds.length > 0 && (
                            <button
                              type="button"
                              onClick={(e) => handleToggleSelectItem(item.id, e)}
                              aria-label={isSelected ? 'Deselect calculation' : 'Select calculation'}
                              className={`w-5 h-5 rounded-md flex items-center justify-center border transition-all shrink-0 cursor-pointer ${
                                isSelected
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white border-slate-300 text-transparent'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </button>
                          )}
                          <span
                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${visual.iconBg} ${visual.iconText}`}
                          >
                            <IconComponent className="w-[18px] h-[18px] stroke-[2.15]" />
                          </span>
                          <span className={`text-[13.5px] sm:text-sm font-bold truncate ${visual.labelText}`}>
                            {visual.label}
                          </span>
                          <span className="text-slate-300 text-sm" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[13px] sm:text-[13.5px] font-medium text-slate-500 truncate tabular-nums">
                            {displayTime}
                          </span>
                          {item.isFavorite && (
                            <Star
                              className="w-4 h-4 text-amber-500 fill-amber-400 shrink-0"
                              aria-label="Favorited calculation"
                            />
                          )}
                        </div>

                        {/* Card Three-Dot Action Menu */}
                        <div
                          className="relative shrink-0"
                          data-card-menu-root="true"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            data-glass={isMenuOpen ? 'control-active' : 'control'}
                            onClick={(e) => {
                              openCardMenuBtnRef.current = e.currentTarget;
                              setOpenCardMenuId((prev) => (prev === item.id ? null : item.id));
                            }}
                            className="w-10 h-10 -mr-1.5 -mt-1 rounded-full text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                            aria-label="Calculation actions"
                            aria-expanded={isMenuOpen}
                          >
                            <Ellipsis className="w-5 h-5 stroke-[2.2]" />
                          </button>

                          <FrostedMenuPortal
                            open={isMenuOpen}
                            anchorRef={openCardMenuBtnRef}
                            onClose={() => setOpenCardMenuId(null)}
                            widthClassName="w-56"
                            offsetY={6}
                            ariaLabel="Calculation actions"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onToggleFavorite(item.id);
                                setOpenCardMenuId(null);
                                showNotification({
                                  id: 'history-favorite',
                                  message: item.isFavorite
                                    ? 'Removed from favorites'
                                    : 'Added to favorites',
                                  type: 'info',
                                  duration: 1800,
                                });
                              }}
                              className="w-full px-4 py-2.5 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Star
                                className={`w-[18px] h-[18px] stroke-[2.1] ${
                                  item.isFavorite
                                    ? 'text-amber-500 fill-amber-400'
                                    : 'text-slate-400'
                                }`}
                              />
                              <span>{item.isFavorite ? 'Remove Favorite' : 'Favorite'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleCopyItem(item)}
                              className="w-full px-4 py-2.5 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                            >
                              {copiedId === item.id ? (
                                <Check className="w-[18px] h-[18px] stroke-[2.25] text-emerald-600" />
                              ) : (
                                <Copy className="w-[18px] h-[18px] stroke-[2.1] text-slate-500" />
                              )}
                              <span>{copiedId === item.id ? 'Copied!' : 'Copy Result'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                onInspectItem(item);
                              }}
                              className="w-full px-4 py-2.5 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Eye className="w-[18px] h-[18px] stroke-[2.1] text-slate-500" />
                              <span>View Details</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void handleAddHistoryToNote(
                                  item,
                                  cleanResult,
                                  displayTime,
                                  visual.label,
                                  itemSavings
                                )
                              }
                              className="w-full px-4 py-2.5 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                            >
                              <NotebookPen className="w-[18px] h-[18px] stroke-[2.1] text-emerald-600" />
                              <span>Add to Note</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void handleAddHistoryToTask(
                                  item,
                                  cleanResult,
                                  displayTime,
                                  visual.label,
                                  itemSavings
                                )
                              }
                              className="w-full px-4 py-2.5 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                            >
                              <ListChecks className="w-[18px] h-[18px] stroke-[2.1] text-indigo-600" />
                              <span>Add to Task</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                setPendingDownload({
                                  title: 'Download Calculation PDF?',
                                  subtitle: 'Confirm download of this calculation entry',
                                  fileKind: 'pdf',
                                  fileName: `${visual.label} · ${cleanResult}`,
                                  summary: formatCardTimestamp(item.timestamp),
                                  description:
                                    'Are you sure you want to download this calculation as a PDF file?',
                                  confirmLabel: 'Download PDF',
                                  onConfirm: () => {
                                    onDownloadSinglePDF(item);
                                  },
                                });
                              }}
                              className="w-full px-4 py-2.5 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                            >
                              <FileText className="w-[18px] h-[18px] stroke-[2.1] text-blue-600" />
                              <span>Download PDF</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                void handleShareHistoryItems([item]);
                              }}
                              className="w-full px-4 py-2.5 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Share2 className="w-[18px] h-[18px] stroke-[2.1] text-sky-600" />
                              <span>Share</span>
                            </button>

                            <div className="my-1 border-t border-slate-100" />

                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                onRequestDeleteItem(item);
                              }}
                              className="w-full px-4 py-2.5 text-left text-sm font-bold text-rose-600 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Trash2 className="w-[18px] h-[18px] stroke-[2.1]" />
                              <span>Delete</span>
                            </button>
                          </FrostedMenuPortal>
                        </div>
                      </div>

                      {/* Equation / Input Summary */}
                      <p className="min-w-0 text-[14.5px] sm:text-[15px] font-medium text-slate-600 line-clamp-2 leading-snug break-words">
                        {item.details}
                      </p>

                      {/* Primary Result Display */}
                      <div className="min-w-0 flex items-baseline justify-between gap-2 pt-0.5">
                        <p className="min-w-0 flex-1 text-lg sm:text-xl font-black text-slate-900 tabular-nums tracking-tight leading-snug break-words">
                          {cleanResult}
                        </p>

                        {copiedId === item.id && (
                          <span className="text-xs font-bold text-emerald-600 shrink-0">
                            Copied
                          </span>
                        )}
                      </div>

                      {/* Card Footer: Savings Information (left) & Cloud Sync Status Indicator (bottom right) */}
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs sm:text-[13px]">
                        <div className="min-w-0 flex items-center gap-1.5">
                          {itemSavings > 0 ? (
                            <span className="font-semibold text-emerald-700 tabular-nums truncate">
                              Saved {currency}
                              {itemSavings.toLocaleString(undefined, {
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 2,
                              })}
                            </span>
                          ) : (
                            <span className="text-slate-500 font-medium truncate text-xs">
                              {visual.label}
                            </span>
                          )}
                        </div>

                        {/* Small red cloud icon at bottom right only when not synced to cloud */}
                        {item.syncStatus !== 'synced' && item.syncStatus !== 'syncing' && (
                          <div className="shrink-0 flex items-center">
                            {item.syncStatus === 'error' && currentUser ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRetrySyncItem(item);
                                }}
                                className="text-red-500 hover:text-red-600 flex items-center justify-center p-0.5 rounded-md transition-colors cursor-pointer"
                                title="Not synced to cloud — tap to retry"
                                aria-label="Not synced to cloud — tap to retry"
                              >
                                <CloudOff className="w-4 h-4 stroke-[2.15]" />
                              </button>
                            ) : (
                              <span
                                className="text-red-500 flex items-center justify-center"
                                title={
                                  currentUser
                                    ? 'Not synced to cloud'
                                    : 'Saved locally on device'
                                }
                                aria-label="Not synced to cloud"
                              >
                                <CloudOff className="w-4 h-4 stroke-[2.15]" />
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </motion.article>
                  );
                })}
                  </AnimatePresence>
              </div>
            </motion.section>
          ))}
          </AnimatePresence>
        </div>
      )}

      {/* Footer Total Count matching Calculator Max layout */}
      <div className="pt-2 pb-4 text-center">
        <p className="text-[13.5px] font-semibold text-slate-500 tabular-nums">
          Total Items: {filteredHistory.length}
          {filteredHistory.length !== history.length ? ` of ${history.length}` : ''}
        </p>
      </div>
      </div>

      <DownloadConfirmModal
        config={pendingDownload}
        onClose={() => setPendingDownload(null)}
      />
    </div>
  );
}
