'use client';

import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Plus,
  Trash2,
  CalendarClock,
  Clock3,
  BellRing,
  BellOff,
  ListChecks,
  ChevronDown,
  ChevronUp,
  Check,
  X,
  FolderPlus,
  AlertTriangle,
  RefreshCw,
  Square,
  Search,
  ArrowLeft,
  FileText,
  Flag,
  EllipsisVertical,
  Ellipsis,
  Edit3,
  Save,
  CloudOff,
  User,
  History,
  Share2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { TaskItem, TaskList, TaskPriority, type SourceHistoryMeta } from '@/lib/types/notes-tasks';
import { formatTasksForShare, shareTextContent } from '@/lib/shareUtils';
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
  fetchTasks,
  getLocalTasks,
  saveLocalTasks,
  upsertTaskToSupabase,
  deleteTaskFromSupabase,
  deleteTasksBatchFromSupabase,
  fetchTaskLists,
  getLocalTaskLists,
  saveLocalTaskLists,
  upsertTaskListToSupabase,
  deleteTaskListFromSupabase,
} from '@/lib/notesTasksStorage';
import {
  checkStorageQuotaBeforeAdd,
  refreshLocalStorageSnapshot,
  triggerStorageFullPopup,
} from '@/lib/storageSyncClient';
import {
  checkAndFireDueReminders,
  playReminderChime,
  sendDeviceNotification,
  requestNotificationPermission,
} from '@/lib/reminderService';
import { useTheme } from '@/components/ThemeProvider';
import { OfflineWifiIndicator } from '@/components/PwaRuntime';
import { LinkifiedText } from '@/components/LinkifiedText';
import { UI_INPUT_LIMITS, clampChars, handleClampedPaste } from '@/lib/inputLimits';
import {
  resolveTaskSourceHistory,
  formatCleanBodyText,
  parseFormattedDetailLines,
} from '@/lib/historyProvenance';
import FrostedMenuPortal from '@/components/FrostedMenuPortal';

interface TasksViewProps {
  currentUser: any;
  triggerVibration?: (type: 'success' | 'error' | 'click' | 'reset') => void;
  onFullScreenChange?: (isFullscreen: boolean) => void;
  onSubOverlayChange?: (hasOverlay: boolean) => void;
  closeEditorSignal?: number;
  refreshSignal?: number;
  onOpenProfile?: () => void;
  onBack?: () => void;
  onReturnToHistory?: (source: SourceHistoryMeta, task: TaskItem) => Promise<void> | void;
  isActive?: boolean;
}

type TaskFilterTab = 'all' | 'active' | 'completed' | 'priority';

const ALERTS_STORAGE_KEY = 'retailcalc_tasks_alerts_enabled';

function resolvePriority(task: Pick<TaskItem, 'priority' | 'isStarred'>): TaskPriority {
  if (task.priority === 'high' || task.priority === 'medium' || task.priority === 'low') {
    return task.priority;
  }
  return task.isStarred ? 'high' : 'medium';
}

function getTaskCardSurface(
  priority: TaskPriority,
  completed: boolean,
  isDark = false,
  translucent = true
): { bg: string; border: string } {
  if (isDark) {
    if (completed) {
      return translucent
        ? { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(96, 165, 250, 0.48)' }
        : { bg: '#142a4a', border: '#3b82f6' };
    }
    switch (priority) {
      case 'high':
        return translucent
          ? { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(251, 113, 133, 0.48)' }
          : { bg: '#481622', border: '#f43f5e' };
      case 'low':
        return translucent
          ? { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(52, 211, 153, 0.48)' }
          : { bg: '#0f382a', border: '#10b981' };
      case 'medium':
      default:
        return translucent
          ? { bg: 'rgba(30, 41, 59, 0.8)', border: 'rgba(251, 191, 36, 0.48)' }
          : { bg: '#3e2e12', border: '#f59e0b' };
    }
  }
  if (completed) {
    return translucent
      ? { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(96, 165, 250, 0.58)' }
      : { bg: '#dbeafe', border: '#93c5fd' };
  }
  switch (priority) {
    case 'high':
      return translucent
        ? { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(251, 113, 133, 0.62)' }
        : { bg: '#ffe4e6', border: '#fda4af' };
    case 'low':
      return translucent
        ? { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(52, 211, 153, 0.62)' }
        : { bg: '#d1fae5', border: '#6ee7b7' };
    case 'medium':
    default:
      return translucent
        ? { bg: 'rgba(255, 255, 255, 0.8)', border: 'rgba(251, 191, 36, 0.62)' }
        : { bg: '#fef3c7', border: '#fcd34d' };
  }
}

function getPriorityBadgeConfig(priority: TaskPriority): { label: string; className: string } {
  switch (priority) {
    case 'high':
      return { label: 'High', className: 'bg-rose-500 text-white shadow-2xs' };
    case 'low':
      return { label: 'Low', className: 'bg-emerald-500 text-white shadow-2xs' };
    case 'medium':
    default:
      return { label: 'Medium', className: 'bg-amber-400 text-amber-950 shadow-2xs' };
  }
}

function formatDueDateShort(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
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

export default function TasksView({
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
}: TasksViewProps) {
  const { isDark } = useTheme();
  const [isMounted, setIsMounted] = useState(false);
  const [taskLists, setTaskLists] = useState<TaskList[]>(() => getLocalTaskLists(currentUser?.id));
  const [activeListId, setActiveListId] = useState<string>(() => {
    const initialLists = getLocalTaskLists(currentUser?.id);
    return initialLists.length > 0 ? initialLists[0].id : 'default-my-tasks';
  });
  const [tasks, setTasks] = useState<TaskItem[]>(() => getLocalTasks(currentUser?.id));
  const [loading, setLoading] = useState(false);

  // Search & Filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<TaskFilterTab>('all');

  // Batch Selection State (Activated by Long-Press)
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);

  // Deletion Safeguard Modal State
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<
    { type: 'single'; task: TaskItem } | { type: 'batch'; ids: string[] } | null
  >(null);
  const [isReturningToHistory, setIsReturningToHistory] = useState(false);

  // Reliable Notification Toggle State
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(true);

  // Quick Task Creator Modal (Triggered by Floating + FAB)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('medium');

  // Full-Page Task Detail & Editor Modal
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [isEditingDetail, setIsEditingDetail] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editPriority, setEditPriority] = useState<TaskPriority>('medium');
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [detailSubtaskTitle, setDetailSubtaskTitle] = useState('');
  const [isAddingNoteInDetail, setIsAddingNoteInDetail] = useState(false);
  const [detailQuickNote, setDetailQuickNote] = useState('');
  const [showDetailMenu, setShowDetailMenu] = useState(false);
  const [liveClockMs, setLiveClockMs] = useState<number>(() => Date.now());

  // New List Modal
  const [showNewListModal, setShowNewListModal] = useState(false);
  const [newListName, setNewListName] = useState('');

  const [showManagerMenu, setShowManagerMenu] = useState(false);

  // Long-press & auto-resize refs
  const managerMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const detailMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const detailTitleRef = useRef<HTMLTextAreaElement | null>(null);
  const detailDescRef = useRef<HTMLTextAreaElement | null>(null);
  const newTaskTitleRef = useRef<HTMLTextAreaElement | null>(null);
  const newTaskDescRef = useRef<HTMLTextAreaElement | null>(null);
  const onFullScreenChangeRef = useRef(onFullScreenChange);
  onFullScreenChangeRef.current = onFullScreenChange;
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressFiredRef = useRef<boolean>(false);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setIsMounted(true);
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem(ALERTS_STORAGE_KEY);
      if (stored !== null) {
        setAlertsEnabled(stored === 'true');
      }
    }
  }, []);

  const detailTask = useMemo(
    () => (detailTaskId ? tasks.find((t) => t.id === detailTaskId) || null : null),
    [detailTaskId, tasks]
  );

  // Sync full-screen overlay flag with app/page.tsx for hardware Back button & scroll lock.
  // Depend strictly on primitive `isDetailTaskOpen` so editing never toggles body overflow or jumps scroll.
  const isDetailTaskOpen = Boolean(detailTask);
  useEffect(() => {
    if (isActive && isDetailTaskOpen) {
      onFullScreenChangeRef.current?.(true);
      const originalBodyOverflow = document.body.style.overflow;
      const originalHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';

      return () => {
        onFullScreenChangeRef.current?.(false);
        document.body.style.overflow = originalBodyOverflow;
        document.documentElement.style.overflow = originalHtmlOverflow;
      };
    } else {
      onFullScreenChangeRef.current?.(false);
    }
  }, [isActive, isDetailTaskOpen]);

  // Keep dynamic timestamp fresh while full-page task detail/edit view is open and active
  useEffect(() => {
    if (!isActive || !isDetailTaskOpen) return;
    setLiveClockMs(Date.now());
    const interval = setInterval(() => {
      setLiveClockMs(Date.now());
    }, 15000);
    return () => clearInterval(interval);
  }, [isActive, isDetailTaskOpen, isEditingDetail]);

  // Scroll-preserving auto-resize hooks (independent per textarea so editing long text never jumps scroll)
  useLayoutEffect(() => {
    if (!isDetailTaskOpen || !isEditingDetail || !detailTitleRef.current) return;
    const el = detailTitleRef.current;
    const syncHeight = () => resizeTextareaPreservingScroll(el, 0);
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [isDetailTaskOpen, isEditingDetail, detailTaskId, editTitle]);

  useLayoutEffect(() => {
    if (!isDetailTaskOpen || !isEditingDetail || !detailDescRef.current) return;
    const el = detailDescRef.current;
    const syncHeight = () => resizeTextareaPreservingScroll(el, 140);
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [isDetailTaskOpen, isEditingDetail, detailTaskId, editDesc]);

  useLayoutEffect(() => {
    if (!isCreateModalOpen || !newTaskTitleRef.current) return;
    const el = newTaskTitleRef.current;
    const syncHeight = () => resizeTextareaPreservingScroll(el, 0);
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [isCreateModalOpen, newTaskTitle]);

  useLayoutEffect(() => {
    if (!isCreateModalOpen || !newTaskDescRef.current) return;
    const el = newTaskDescRef.current;
    const syncHeight = () => resizeTextareaPreservingScroll(el, 138);
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [isCreateModalOpen, newTaskDesc]);

  // Lock background scroll while full-page New Task view is open and support Escape to close
  useEffect(() => {
    if (!isActive || !isCreateModalOpen) return;
    const originalBodyOverflow = document.body.style.overflow;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        resetCreateModalRef.current?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overflow = originalHtmlOverflow;
    };
  }, [isActive, isCreateModalOpen]);

  const hasOpenSubOverlay = Boolean(
    detailTaskId || isCreateModalOpen || showNewListModal || confirmDeleteTarget || selectedTaskIds.length > 0
  );
  useEffect(() => {
    onSubOverlayChange?.(isActive && hasOpenSubOverlay);
    return () => {
      onSubOverlayChange?.(false);
    };
  }, [isActive, hasOpenSubOverlay, onSubOverlayChange]);

  const lastCloseSignalRef = useRef(closeEditorSignal);
  const handleCloseDetailFromBackRef = useRef<(() => void) | null>(null);
  const resetCreateModalRef = useRef<(() => void) | null>(null);

  // Close overlays cleanly when back navigation fires so user returns to Tasks Manager
  useEffect(() => {
    if (closeEditorSignal > lastCloseSignalRef.current) {
      lastCloseSignalRef.current = closeEditorSignal;
      if (confirmDeleteTarget) {
        setConfirmDeleteTarget(null);
      } else if (showDetailMenu) {
        setShowDetailMenu(false);
      } else if (showNewListModal) {
        setShowNewListModal(false);
      } else if (isCreateModalOpen) {
        resetCreateModalRef.current?.();
      } else if (detailTaskId) {
        handleCloseDetailFromBackRef.current?.();
      } else if (selectedTaskIds.length > 0) {
        setSelectedTaskIds([]);
      }
    }
  }, [closeEditorSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep local task lists & tasks synchronously updated on user scope change (zero loader flash)
  useLayoutEffect(() => {
    const localLists = getLocalTaskLists(currentUser?.id);
    const localTasks = getLocalTasks(currentUser?.id);
    setTaskLists(localLists);
    if (localLists.length > 0 && !localLists.some((l) => l.id === activeListId)) {
      setActiveListId(localLists[0].id);
    }
    setTasks(localTasks);
    setLoading(false);
  }, [currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Seamless non-blocking background sync after paint & subscribe to offline sync updates
  useEffect(() => {
    let isSubscribed = true;

    const cancelBg = scheduleBackgroundSync(() => {
      if (!isSubscribed) return;
      void Promise.all([fetchTaskLists(currentUser?.id), fetchTasks(currentUser?.id)]).then(
        ([listsData, tasksData]) => {
          if (isSubscribed) {
            setTaskLists(listsData);
            if (listsData.length > 0 && !listsData.some((l) => l.id === activeListId)) {
              setActiveListId(listsData[0].id);
            }
            setTasks(tasksData);
            setLoading(false);
          }
        }
      );
    }, 250);

    const handleSyncUpdated = () => {
      setTaskLists(getLocalTaskLists(currentUser?.id));
      setTasks(getLocalTasks(currentUser?.id));
    };

    window.addEventListener('calcmax:sync-updated', handleSyncUpdated);
    window.addEventListener('calcmax:notes-tasks-updated', handleSyncUpdated);
    return () => {
      isSubscribed = false;
      cancelBg();
      window.removeEventListener('calcmax:sync-updated', handleSyncUpdated);
      window.removeEventListener('calcmax:notes-tasks-updated', handleSyncUpdated);
    };
  }, [currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Trigger unified Service Worker due task alerts via unified bottom-center notification banner
  useEffect(() => {
    if (!alertsEnabled) return;

    const checkTasksNow = async () => {
      const fired = await checkAndFireDueReminders();
      const firstDueTask = fired.find((r) => r.sourceType === 'task');
      if (firstDueTask) {
        const dueDateObj = new Date(firstDueTask.remindAt);
        const dueStr = Number.isNaN(dueDateObj.getTime())
          ? 'Now'
          : dueDateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const cleanTitle = firstDueTask.title.replace(/^Task Due:\s*/i, '');
        showNotification({
          id: `task-due-${firstDueTask.sourceId}`,
          message: `Reminder (${dueStr}): ${cleanTitle}`,
          type: 'info',
          duration: 8000,
          actionLabel: 'Done',
          onAction: () => {
            void handleToggleComplete(firstDueTask.sourceId);
          },
        });
      }
    };

    void checkTasksNow();
  }, [tasks, alertsEnabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // Open Detail View for a task card
  const openTaskDetail = (task: TaskItem) => {
    const pri = resolvePriority(task);
    setDetailTaskId(task.id);
    setIsEditingDetail(false);
    setShowDetailMenu(false);
    setIsDescriptionExpanded(false);
    setEditTitle(task.title);
    setEditDesc(formatCleanBodyText(task.description || ''));
    setEditPriority(pri);
    setEditDueDate(task.dueDate ? new Date(task.dueDate).toISOString().slice(0, 16) : '');
    setDetailSubtaskTitle('');
    setIsAddingNoteInDetail(false);
    setDetailQuickNote('');
  };

  // Long-press helpers for Tasks
  const handleStartLongPress = (id: string, clientX?: number, clientY?: number) => {
    if (selectedTaskIds.length > 0) return;
    isLongPressFiredRef.current = false;
    if (clientX !== undefined && clientY !== undefined) {
      touchStartPosRef.current = { x: clientX, y: clientY };
    }
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      isLongPressFiredRef.current = true;
      setSelectedTaskIds([id]);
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

  // Scoped Real-Time Tasks Refresh (triggered via pull-to-refresh on Tasks view)
  const handleManualRefreshTasks = async () => {
    try {
      const [freshLists, freshTasks] = await Promise.all([
        fetchTaskLists(currentUser?.id, { force: true }),
        fetchTasks(currentUser?.id, { force: true }),
      ]);
      setTaskLists(freshLists);
      setTasks(freshTasks);
      showNotification({
        id: 'tasks-refresh',
        message: 'Tasks updated',
        type: 'success',
        duration: 2200,
      });
    } catch (err) {
      console.warn('Tasks refresh notice:', err);
    }
  };

  const lastRefreshSignalRef = useRef(0);
  useEffect(() => {
    if (refreshSignal > lastRefreshSignalRef.current) {
      lastRefreshSignalRef.current = refreshSignal;
      void handleManualRefreshTasks();
    }
  }, [refreshSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reliable Notification Toggle Switch Handler
  const handleToggleAlerts = async () => {
    if (!alertsEnabled) {
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission !== 'granted') {
        const res = await requestNotificationPermission(currentUser?.id);
        if (res === 'granted') {
          playReminderChime(false);
          sendDeviceNotification('Task Alerts Activated!', {
            body: 'Scheduled task reminders will fire via push alerts even offline.',
          });
        }
      } else {
        playReminderChime(false);
      }
      setAlertsEnabled(true);
      localStorage.setItem(ALERTS_STORAGE_KEY, 'true');
      showNotification({
        id: 'tasks-alerts',
        message: 'Task alerts enabled',
        type: 'success',
        duration: 2000,
      });
    } else {
      setAlertsEnabled(false);
      localStorage.setItem(ALERTS_STORAGE_KEY, 'false');
      showNotification({
        id: 'tasks-alerts',
        message: 'Task alerts paused',
        type: 'info',
        duration: 2000,
      });
    }
  };

  const formatLocalDateTimePreset = (daysOffset: number, hours: number, minutes = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    d.setHours(hours, minutes, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  // Reset Full-Page New Task View
  const resetCreateModal = () => {
    setNewTaskTitle('');
    setNewTaskDesc('');
    setNewTaskDueDate('');
    setNewTaskPriority('medium');
    setIsCreateModalOpen(false);
  };
  resetCreateModalRef.current = resetCreateModal;

  // Create Task immediately to localStorage, sync/queue with Supabase
  const handleCreateTask = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const safeTitle = clampChars(
      clampToMaxWords(newTaskTitle, MAX_TITLE_WORDS).value,
      UI_INPUT_LIMITS.taskTitleChars,
      true
    ).trim();
    const safeDesc = clampChars(
      clampToMaxWords(newTaskDesc, MAX_BODY_WORDS).value,
      UI_INPUT_LIMITS.taskDescChars,
      true
    ).trim();
    if (!safeTitle) return;

    if (newTaskDueDate && alertsEnabled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      void requestNotificationPermission(currentUser?.id);
    }

    const newTask: TaskItem = {
      id: 'task-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      userId: currentUser?.id,
      listId: activeListId,
      parentId: null,
      title: safeTitle,
      description: safeDesc,
      completed: false,
      isStarred: newTaskPriority === 'high',
      priority: newTaskPriority,
      dueDate: newTaskDueDate ? new Date(newTaskDueDate).toISOString() : null,
      reminderAt: newTaskDueDate ? new Date(newTaskDueDate).toISOString() : null,
      syncStatus: 'unsynced',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      subtasks: [],
    };

    const updated = [newTask, ...tasks];

    const quota = checkStorageQuotaBeforeAdd(currentUser?.id, newTask);
    if (!quota.allowed) {
      triggerStorageFullPopup(quota.snapshot, currentUser?.id);
      return;
    }

    setTasks(updated);
    saveLocalTasks(updated, currentUser?.id);
    refreshLocalStorageSnapshot(currentUser?.id);
    triggerVibration?.('success');
    resetCreateModal();
    showNotification({
      id: 'tasks-create',
      message: 'Task added',
      type: 'success',
      duration: 2000,
    });

    if (currentUser?.id) {
      const res = await upsertTaskToSupabase(newTask, currentUser.id);
      setTasks((prev) => prev.map((t) => (t.id === newTask.id ? { ...t, syncStatus: res.syncStatus } : t)));
    }
  };

  // Save changes from Detail View
  const handleSaveDetailChanges = async () => {
    const safeTitle = clampChars(
      clampToMaxWords(editTitle, MAX_TITLE_WORDS).value,
      UI_INPUT_LIMITS.taskTitleChars,
      true
    ).trim();
    const safeDesc = clampChars(
      clampToMaxWords(editDesc, MAX_BODY_WORDS).value,
      UI_INPUT_LIMITS.taskDescChars,
      true
    ).trim();
    if (!detailTask || !safeTitle) return;
    const dueIso = editDueDate ? new Date(editDueDate).toISOString() : null;
    if (dueIso && alertsEnabled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      void requestNotificationPermission(currentUser?.id);
    }
    const updatedTask: TaskItem = {
      ...detailTask,
      title: safeTitle,
      description: safeDesc,
      priority: editPriority,
      isStarred: editPriority === 'high',
      dueDate: dueIso,
      reminderAt: dueIso,
      syncStatus: 'unsynced',
      updatedAt: new Date().toISOString(),
    };

    const updated = tasks.map((t) => (t.id === detailTask.id ? updatedTask : t));
    setTasks(updated);
    saveLocalTasks(updated, currentUser?.id);
    setIsEditingDetail(false);
    triggerVibration?.('success');

    if (currentUser?.id) {
      const res = await upsertTaskToSupabase(updatedTask, currentUser.id);
      setTasks((prev) => prev.map((t) => (t.id === detailTask.id ? { ...t, syncStatus: res.syncStatus } : t)));
    }
  };

  handleCloseDetailFromBackRef.current = () => {
    if (isEditingDetail) {
      void handleSaveDetailChanges();
    }
    setShowDetailMenu(false);
    setDetailTaskId(null);
    setIsEditingDetail(false);
  };

  const activeTaskSourceHistory = useMemo(
    () => resolveTaskSourceHistory(detailTask),
    [detailTask]
  );

  const handleReturnTaskToHistory = async () => {
    if (!detailTask || !activeTaskSourceHistory || isReturningToHistory) return;

    const source = activeTaskSourceHistory;
    const taskSnapshot = detailTask;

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

    const quota = checkStorageQuotaBeforeAdd(currentUser?.id, restoredCandidate, taskSnapshot);
    if (!quota.allowed) {
      triggerStorageFullPopup(quota.snapshot, currentUser?.id);
      return;
    }

    setIsReturningToHistory(true);
    suppressOfflineSyncNotifications(5000);
    try {
      const updated = tasks.filter((t) => t.id !== taskSnapshot.id);
      setTasks(updated);
      saveLocalTasks(updated, currentUser?.id);
      setSelectedTaskIds((prev) => prev.filter((id) => id !== taskSnapshot.id));
      setShowDetailMenu(false);
      setIsEditingDetail(false);
      setDetailTaskId(null);

      if (currentUser?.id) {
        await deleteTaskFromSupabase(taskSnapshot.id, currentUser.id);
      }
      refreshLocalStorageSnapshot(currentUser?.id);

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('calcmax:notes-tasks-updated'));
      }

      triggerVibration?.('success');
      if (onReturnToHistory) {
        await onReturnToHistory(source, taskSnapshot);
      } else {
        showNotification({
          id: 'tasks-return-history',
          message: 'Returned to History',
          type: 'success',
          duration: 2200,
        });
      }
    } finally {
      setIsReturningToHistory(false);
    }
  };

  // Append quick note in Detail View
  const handleAppendNoteInDetail = async () => {
    if (!detailTask || !detailQuickNote.trim()) return;
    const rawCombined = detailTask.description?.trim()
      ? `${detailTask.description.trim()}\n\nNote: ${detailQuickNote.trim()}`
      : detailQuickNote.trim();
    const clamped = clampToMaxWords(rawCombined, MAX_BODY_WORDS);
    if (clamped.truncated) {
      showNotification({
        id: 'tasks-desc-limit',
        message: `Task description is limited to ${MAX_BODY_WORDS} words max`,
        type: 'warning',
        duration: 2400,
      });
    }
    const combinedDesc = clampChars(clamped.value, UI_INPUT_LIMITS.taskDescChars, true);

    const updatedTask: TaskItem = {
      ...detailTask,
      description: combinedDesc,
      syncStatus: 'unsynced',
      updatedAt: new Date().toISOString(),
    };

    const updated = tasks.map((t) => (t.id === detailTask.id ? updatedTask : t));
    setTasks(updated);
    saveLocalTasks(updated, currentUser?.id);
    setEditDesc(combinedDesc);
    setDetailQuickNote('');
    setIsAddingNoteInDetail(false);

    if (currentUser?.id) {
      const res = await upsertTaskToSupabase(updatedTask, currentUser.id);
      setTasks((prev) => prev.map((t) => (t.id === detailTask.id ? { ...t, syncStatus: res.syncStatus } : t)));
    }
  };

  // Update priority directly from Detail View
  const handleChangeDetailPriority = async (nextPriority: TaskPriority) => {
    setEditPriority(nextPriority);
    if (!detailTask) return;

    const updatedTask: TaskItem = {
      ...detailTask,
      priority: nextPriority,
      isStarred: nextPriority === 'high',
      syncStatus: 'unsynced',
      updatedAt: new Date().toISOString(),
    };
    const updated = tasks.map((t) => (t.id === detailTask.id ? updatedTask : t));
    setTasks(updated);
    saveLocalTasks(updated, currentUser?.id);

    if (currentUser?.id) {
      const res = await upsertTaskToSupabase(updatedTask, currentUser.id);
      setTasks((prev) => prev.map((t) => (t.id === detailTask.id ? { ...t, syncStatus: res.syncStatus } : t)));
    }
  };

  // Update due date directly from Three-Dot Menu
  const handleChangeDetailDueDate = async (nextLocalValue: string) => {
    setEditDueDate(nextLocalValue);
    if (!detailTask) return;
    const dueIso = nextLocalValue ? new Date(nextLocalValue).toISOString() : null;
    if (dueIso && alertsEnabled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      void requestNotificationPermission(currentUser?.id);
    }

    const updatedTask: TaskItem = {
      ...detailTask,
      dueDate: dueIso,
      reminderAt: dueIso,
      syncStatus: 'unsynced',
      updatedAt: new Date().toISOString(),
    };
    const updated = tasks.map((t) => (t.id === detailTask.id ? updatedTask : t));
    setTasks(updated);
    saveLocalTasks(updated, currentUser?.id);

    if (currentUser?.id) {
      const res = await upsertTaskToSupabase(updatedTask, currentUser.id);
      setTasks((prev) => prev.map((t) => (t.id === detailTask.id ? { ...t, syncStatus: res.syncStatus } : t)));
    }
  };

  // Toggle Complete (Main Task) without triggering unsynced cloud badge
  const handleToggleComplete = async (taskId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = tasks.map((t) => {
      if (t.id === taskId) {
        const nextCompleted = !t.completed;
        const updatedSubs = (t.subtasks || []).map((st) => ({ ...st, completed: nextCompleted }));
        return {
          ...t,
          completed: nextCompleted,
          subtasks: updatedSubs,
          updatedAt: new Date().toISOString(),
        };
      }
      return t;
    });

    setTasks(updated);
    saveLocalTasks(updated, currentUser?.id);
    triggerVibration?.('click');

    const target = updated.find((t) => t.id === taskId);
    if (target) {
      showNotification({
        id: 'tasks-complete',
        message: target.completed ? 'Task completed' : 'Task reopened',
        type: 'success',
        duration: 1800,
      });
    }
    if (target && currentUser?.id) {
      const res = await upsertTaskToSupabase(target, currentUser.id);
      if (res.success) {
        setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, syncStatus: 'synced' } : t)));
      }
    }
  };

  // Safe Deletion Handlers (Requires explicit confirmation modal)
  const promptDeleteSingle = (task: TaskItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setConfirmDeleteTarget({ type: 'single', task });
  };

  const promptDeleteBatch = () => {
    if (selectedTaskIds.length === 0) return;
    setConfirmDeleteTarget({ type: 'batch', ids: selectedTaskIds });
  };

  const executeConfirmedDeletion = () => {
    if (!confirmDeleteTarget) return;
    const target = confirmDeleteTarget;
    const activeUserId = currentUser?.id;

    if (target.type === 'single') {
      const taskId = target.task.id;
      const updated = tasks.filter((t) => t.id !== taskId);
      setTasks(updated);
      saveLocalTasks(updated, activeUserId);
      setSelectedTaskIds((prev) => prev.filter((id) => id !== taskId));
      if (detailTaskId === taskId) {
        setDetailTaskId(null);
      }

      if (activeUserId) {
        void deleteTaskFromSupabase(taskId, activeUserId).catch(() => {});
      }
    } else {
      const idsToDelete = target.ids;
      const updated = tasks.filter((n) => !idsToDelete.includes(n.id));
      setTasks(updated);
      saveLocalTasks(updated, activeUserId);
      setSelectedTaskIds([]);
      if (detailTaskId && idsToDelete.includes(detailTaskId)) {
        setDetailTaskId(null);
      }

      if (activeUserId) {
        void deleteTasksBatchFromSupabase(idsToDelete, activeUserId).catch(() => {});
      }
    }

    const deletedCount = target.type === 'single' ? 1 : target.ids.length;
    setConfirmDeleteTarget(null);
    refreshLocalStorageSnapshot(activeUserId);
    showNotification({
      id: 'tasks-delete',
      message: deletedCount === 1 ? 'Task deleted' : `Deleted ${deletedCount} tasks`,
      type: 'success',
      duration: 2200,
    });
  };

  // Batch Selection Handlers
  const handleToggleSelectTask = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedTaskIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleShareTasks = async (targetTasks: TaskItem[], _inDetail = false) => {
    if (targetTasks.length === 0) return;
    const payload = formatTasksForShare(targetTasks);
    const outcome = await shareTextContent(payload);
    if (outcome === 'shared' || outcome === 'copied') {
      const msg = outcome === 'shared' ? 'Shared' : 'Copied to share';
      showNotification({
        id: 'tasks-share',
        message: msg,
        type: 'success',
        duration: 2000,
      });
    }
  };

  const handleSelectAll = () => {
    const allFilteredIds = filteredTasks.map((t) => t.id);
    if (selectedTaskIds.length === allFilteredIds.length) {
      setSelectedTaskIds([]);
    } else {
      setSelectedTaskIds(allFilteredIds);
    }
  };

  const handleCancelSelection = () => {
    setSelectedTaskIds([]);
  };

  // Add Subtask with real-time Supabase sync
  const handleAddSubtask = async (parentId: string, titleValue: string) => {
    const safeSubtaskTitle = clampChars(titleValue.trim(), UI_INPUT_LIMITS.taskSubtaskChars);
    if (!safeSubtaskTitle) return;

    const newSubtask: TaskItem = {
      id: 'sub-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      userId: currentUser?.id,
      listId: activeListId,
      parentId,
      title: safeSubtaskTitle,
      completed: false,
      isStarred: false,
      syncStatus: currentUser?.id ? 'synced' : 'unsynced',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const quota = checkStorageQuotaBeforeAdd(currentUser?.id, newSubtask);
    if (!quota.allowed) {
      triggerStorageFullPopup(quota.snapshot, currentUser?.id);
      return;
    }

    const updated = tasks.map((t) => {
      if (t.id === parentId) {
        return {
          ...t,
          subtasks: [newSubtask, ...(t.subtasks || [])],
          updatedAt: new Date().toISOString(),
        };
      }
      return t;
    });

    setTasks(updated);
    saveLocalTasks(updated, currentUser?.id);
    refreshLocalStorageSnapshot(currentUser?.id);
    setDetailSubtaskTitle('');

    const parentTask = updated.find((t) => t.id === parentId);
    if (parentTask && currentUser?.id) {
      const res = await upsertTaskToSupabase(parentTask, currentUser.id);
      setTasks((prev) => prev.map((t) => (t.id === parentId ? { ...t, syncStatus: res.syncStatus } : t)));
    }
  };

  // Toggle Subtask with real-time Supabase sync
  const handleToggleSubtask = async (parentId: string, subtaskId: string) => {
    const updated = tasks.map((t) => {
      if (t.id === parentId) {
        const subs = (t.subtasks || []).map((s) => (s.id === subtaskId ? { ...s, completed: !s.completed } : s));
        return { ...t, subtasks: subs, updatedAt: new Date().toISOString() };
      }
      return t;
    });

    setTasks(updated);
    saveLocalTasks(updated, currentUser?.id);

    const parentTask = updated.find((t) => t.id === parentId);
    if (parentTask && currentUser?.id) {
      const res = await upsertTaskToSupabase(parentTask, currentUser.id);
      if (res.success) {
        setTasks((prev) => prev.map((t) => (t.id === parentId ? { ...t, syncStatus: 'synced' } : t)));
      }
    }
  };

  // Delete Subtask with real-time Supabase sync
  const handleDeleteSubtask = async (parentId: string, subtaskId: string) => {
    const updated = tasks.map((t) => {
      if (t.id === parentId) {
        const subs = (t.subtasks || []).filter((s) => s.id !== subtaskId);
        return { ...t, subtasks: subs, updatedAt: new Date().toISOString() };
      }
      return t;
    });

    setTasks(updated);
    saveLocalTasks(updated, currentUser?.id);

    const parentTask = updated.find((t) => t.id === parentId);
    if (parentTask && currentUser?.id) {
      await upsertTaskToSupabase(parentTask, currentUser.id);
    }
    if (currentUser?.id) {
      await deleteTaskFromSupabase(subtaskId, currentUser.id);
    }
  };

  // Create Custom Task List with real-time Supabase sync
  const handleCreateList = async () => {
    const safeListName = clampChars(newListName.trim(), UI_INPUT_LIMITS.taskListNameChars);
    if (!safeListName) return;

    const newList: TaskList = {
      id: 'list-' + Date.now(),
      userId: currentUser?.id,
      name: safeListName,
      color: 'blue',
      isDefault: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const quota = checkStorageQuotaBeforeAdd(currentUser?.id, newList);
    if (!quota.allowed) {
      triggerStorageFullPopup(quota.snapshot, currentUser?.id);
      return;
    }

    const updatedLists = [...taskLists, newList];
    setTaskLists(updatedLists);
    saveLocalTaskLists(updatedLists, currentUser?.id);
    refreshLocalStorageSnapshot(currentUser?.id);
    setActiveListId(newList.id);
    setNewListName('');
    setShowNewListModal(false);

    if (currentUser?.id) {
      await upsertTaskListToSupabase(newList, currentUser.id);
    }
  };

  // Delete Custom List with real-time Supabase sync
  const handleDeleteList = async (listId: string) => {
    if (taskLists.length <= 1) return;

    const updatedLists = taskLists.filter((l) => l.id !== listId);
    setTaskLists(updatedLists);
    saveLocalTaskLists(updatedLists, currentUser?.id);

    if (activeListId === listId) {
      setActiveListId(updatedLists[0].id);
    }

    if (currentUser?.id) {
      await deleteTaskListFromSupabase(listId, currentUser.id);
    }
  };

  // Filter & sort tasks for compact multi-column grid
  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const priorityRank: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 };

    return tasks
      .filter((t) => {
        const matchList = t.listId === activeListId || (!t.listId && activeListId === 'default-my-tasks');
        if (!matchList) return false;

        const pri = resolvePriority(t);
        if (activeFilter === 'active' && t.completed) return false;
        if (activeFilter === 'completed' && !t.completed) return false;
        if (activeFilter === 'priority' && pri !== 'high') return false;

        if (q !== '') {
          const matchesSub = (t.subtasks || []).some((st) => st.title.toLowerCase().includes(q));
          const matchText =
            t.title.toLowerCase().includes(q) ||
            (t.description || '').toLowerCase().includes(q) ||
            pri.includes(q) ||
            matchesSub;
          if (!matchText) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (activeFilter === 'priority') {
          const rankDiff = priorityRank[resolvePriority(a)] - priorityRank[resolvePriority(b)];
          if (rankDiff !== 0) return rankDiff;
        }
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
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
  }, [tasks, activeListId, activeFilter, searchQuery]);

  return (
    <div data-manager-view="tasks" className="w-full max-w-full min-w-0 space-y-3 pb-4 overflow-x-clip overflow-y-visible">
      {/* Sticky Header: Back + Title + Profile Avatar, Search Bar + Three-Dot Menu (with Alert Toggle), Filter Chips, and List Tabs */}
      <div
        data-sticky-secondary-header="tasks"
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
              Tasks Manager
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

        {/* Shortened Search Bar + Three-Dot Overflow Menu (contains Alert Toggle) */}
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
              placeholder="Search tasks..."
              aria-label="Search tasks"
              className="w-full min-h-[46px] bg-white/70 backdrop-blur-[10px] border border-slate-400/70 text-slate-950 font-medium text-[15px] sm:text-base rounded-2xl py-2.5 pl-11 pr-10 shadow-[0_2px_8px_rgba(15,23,42,0.06)] placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-600 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1.5 cursor-pointer"
                aria-label="Clear task search"
              >
                <X className="w-4 h-4 stroke-[2.25]" />
              </button>
            )}
          </div>

          <div className="relative shrink-0">
            <button
              ref={managerMenuBtnRef}
              type="button"
              id="tasks-header-menu-btn"
              data-glass={showManagerMenu ? 'control-active' : 'control'}
              onClick={() => setShowManagerMenu((prev) => !prev)}
              className="relative min-w-[46px] min-h-[46px] rounded-2xl text-slate-700 active:scale-95 flex items-center justify-center transition-all cursor-pointer"
              aria-label="Tasks actions menu"
              aria-expanded={showManagerMenu}
              title="Tasks actions"
            >
              <EllipsisVertical className="w-5 h-5 stroke-[2.2]" />
              {selectedTaskIds.length > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-blue-600 text-white text-[11px] font-extrabold flex items-center justify-center shadow-xs">
                  {selectedTaskIds.length}
                </span>
              )}
            </button>

            <FrostedMenuPortal
              open={showManagerMenu}
              anchorRef={managerMenuBtnRef}
              onClose={() => setShowManagerMenu(false)}
              widthClassName="w-60"
              ariaLabel="Tasks actions"
            >
              {/* 1. Select All */}
              <button
                type="button"
                disabled={filteredTasks.length === 0}
                onClick={() => {
                  setShowManagerMenu(false);
                  handleSelectAll();
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2.5 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <ListChecks className="w-[18px] h-[18px] stroke-[2.1] text-slate-500 shrink-0" />
                  <span>
                    {filteredTasks.length > 0 && selectedTaskIds.length === filteredTasks.length
                      ? 'Deselect All'
                      : 'Select All'}
                  </span>
                </span>
                {selectedTaskIds.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-xs font-bold">
                    {selectedTaskIds.length}
                  </span>
                )}
              </button>

              {/* 2. Share */}
              <button
                type="button"
                disabled={filteredTasks.length === 0}
                onClick={() => {
                  setShowManagerMenu(false);
                  const targetTasks =
                    selectedTaskIds.length > 0
                      ? tasks.filter((t) => selectedTaskIds.includes(t.id))
                      : filteredTasks;
                  void handleShareTasks(targetTasks, false);
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2.5 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Share2 className="w-[18px] h-[18px] stroke-[2.1] text-sky-600 shrink-0" />
                  <span>Share</span>
                </span>
                {selectedTaskIds.length > 0 && (
                  <span className="text-xs font-bold text-slate-400">
                    ({selectedTaskIds.length})
                  </span>
                )}
              </button>

              {/* 3. Delete */}
              <button
                type="button"
                disabled={filteredTasks.length === 0 && selectedTaskIds.length === 0}
                onClick={() => {
                  setShowManagerMenu(false);
                  if (selectedTaskIds.length > 0) {
                    promptDeleteBatch();
                  } else if (filteredTasks.length === 1) {
                    promptDeleteSingle(filteredTasks[0]);
                  } else if (filteredTasks.length > 1) {
                    setConfirmDeleteTarget({
                      type: 'batch',
                      ids: filteredTasks.map((t) => t.id),
                    });
                  }
                }}
                className="w-full px-4 py-3 text-left text-sm font-bold text-rose-600 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2.5 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Trash2 className="w-[18px] h-[18px] stroke-[2.1] shrink-0" />
                  <span>Delete</span>
                </span>
                {selectedTaskIds.length > 0 && (
                  <span className="text-xs font-extrabold text-rose-600">
                    ({selectedTaskIds.length})
                  </span>
                )}
              </button>

              <div className="my-1 border-t border-slate-100" />

              {/* Relocated Alert Toggle inside Three-Dot Menu */}
              <button
                type="button"
                id="tasks-notification-toggle-btn"
                onClick={() => {
                  void handleToggleAlerts();
                  setShowManagerMenu(false);
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center justify-between gap-2.5 cursor-pointer"
                title={`Click to ${alertsEnabled ? 'disable' : 'enable'} task push alerts`}
              >
                <span className="flex items-center gap-2.5">
                  {alertsEnabled ? (
                    <BellRing className="w-[18px] h-[18px] stroke-[2.1] text-emerald-600 shrink-0" />
                  ) : (
                    <BellOff className="w-[18px] h-[18px] stroke-[2.1] text-slate-400 shrink-0" />
                  )}
                  <span>{alertsEnabled ? 'Alerts On' : 'Alerts Off'}</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                    alertsEnabled
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-500 border border-slate-200'
                  }`}
                >
                  {alertsEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowManagerMenu(false);
                  setShowNewListModal(true);
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
              >
                <FolderPlus className="w-[18px] h-[18px] stroke-[2.1] text-slate-500 shrink-0" />
                <span>New Task List</span>
              </button>

              <div className="my-1 border-t border-slate-100" />

              <button
                type="button"
                onClick={() => {
                  setShowManagerMenu(false);
                  void handleManualRefreshTasks();
                }}
                className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
              >
                <RefreshCw className="w-[18px] h-[18px] stroke-[2.1] text-slate-500 shrink-0" />
                <span>Sync & Refresh Tasks</span>
              </button>
            </FrostedMenuPortal>
          </div>
        </div>

        {/* Interactive Status & Priority Filter Bar: All, Active, Completed, Priority (Horizontal Edge Fade) */}
        <HorizontalFadeBar
          ariaLabel="Filter tasks by status"
          showScrollButton={false}
          className="min-h-[38px]"
          trackClassName="gap-2 pb-0.5 min-h-[38px]"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'completed', label: 'Completed' },
              { id: 'priority', label: 'Priority' },
            ] as { id: TaskFilterTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-glass={activeFilter === tab.id ? 'category-active' : 'category'}
              onClick={() => setActiveFilter(tab.id)}
              className={`px-4 py-2 min-h-[38px] rounded-full text-[13.5px] sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer border ${
                activeFilter === tab.id
                  ? 'bg-slate-900/80 text-white font-bold border-white/25'
                  : 'bg-white/70 text-slate-700 border-white/80'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </HorizontalFadeBar>

        {/* Compact Task List Tabs Strip with Horizontal Edge Fade & Non-Overlapping Right Chevron */}
        <HorizontalFadeBar
          ariaLabel="Task lists"
          showScrollButton
          scrollStep={150}
          watchKey={taskLists.length}
          className="min-h-[38px]"
          trackClassName="gap-2 min-h-[38px]"
        >
          {taskLists.map((list) => (
            <div
              key={list.id}
              data-glass={activeListId === list.id ? 'tab-active' : 'tab'}
              className={`shrink-0 inline-flex items-center rounded-xl text-[13px] sm:text-[13.5px] font-bold transition-all border ${
                activeListId === list.id
                  ? 'text-blue-800 border-blue-300/70'
                  : 'text-slate-600 border-white/80'
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveListId(list.id)}
                className={`py-2 cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  !list.isDefault ? 'pl-3 pr-1.5' : 'px-3'
                }`}
              >
                <span>{list.name}</span>
              </button>
              {!list.isDefault && (
                <button
                  type="button"
                  onClick={() => handleDeleteList(list.id)}
                  className="mr-1.5 p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                  aria-label={`Delete ${list.name} list`}
                  title="Delete list"
                >
                  <X className="w-3.5 h-3.5 stroke-[2.2]" />
                </button>
              )}
            </div>
          ))}

          <button
            type="button"
            data-glass="control"
            onClick={() => setShowNewListModal(true)}
            className="px-3 py-2 text-slate-700 font-bold text-[13px] sm:text-[13.5px] rounded-xl transition-all shrink-0 cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4 stroke-[2.15] text-blue-600" />
            <span>+ List</span>
          </button>
        </HorizontalFadeBar>
        </div>
      </div>

      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 overflow-visible">
      {/* Responsive Tasks Grid (1-col mobile, 2-col tablet, 3-col desktop) */}
      {loading ? (
        <div
          aria-busy="true"
          aria-label="Loading tasks"
          className="min-h-[420px] grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 w-full min-w-0 items-start"
        >
          {[0, 1, 2, 3].map((slot) => (
            <div
              key={slot}
              data-glass="surface"
              className="rounded-2xl p-4 sm:p-5 border border-white/90 dark:border-slate-700/70 bg-white/80 dark:bg-slate-900/75 backdrop-blur-[16px] animate-pulse flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="h-5 w-20 rounded-md bg-slate-200/80 dark:bg-slate-700/70" />
                <div className="h-4 w-16 rounded-md bg-slate-200/60 dark:bg-slate-800/70" />
              </div>
              <div className="h-5 w-3/4 rounded-md bg-slate-200/80 dark:bg-slate-700/70" />
              <div className="h-3.5 w-full rounded-md bg-slate-100 dark:bg-slate-800/80" />
            </div>
          ))}
        </div>
      ) : filteredTasks.length === 0 ? (
        <div
          data-glass="surface"
          className="min-h-[360px] flex flex-col items-center justify-center py-14 text-center max-w-sm mx-auto space-y-3 bg-white/80 dark:bg-slate-900/75 backdrop-blur-[16px] rounded-2xl border border-white/90 dark:border-slate-700/70 p-6"
        >
          <div className="w-15 h-15 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center mx-auto shadow-md shadow-blue-500/25">
            <ListChecks className="w-7 h-7 stroke-[2.15]" />
          </div>
          <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100">
            {searchQuery || activeFilter !== 'all' ? 'No matching tasks' : 'No tasks in this list'}
          </h3>
          <p className="text-[15px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {searchQuery || activeFilter !== 'all'
              ? 'Try clearing your search or switching the active filter.'
              : 'Tap the + button below to create a task with priority and due date.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 w-full min-w-0 items-start">
          {filteredTasks.map((task) => renderTaskCard(task))}
        </div>
      )}
      </div>

      {/* Large Fixed Floating + Action Button (Portaled to body so parent transforms never unpin it; strictly visible only inside active Tasks list view) */}
      {isActive &&
        isMounted &&
        typeof document !== 'undefined' &&
        !detailTask &&
        !isCreateModalOpen &&
        !showNewListModal &&
        !confirmDeleteTarget &&
        selectedTaskIds.length === 0 &&
        createPortal(
          <button
            type="button"
            data-glass="fab"
            data-fab-tone="blue"
            onClick={() => {
              const quota = checkStorageQuotaBeforeAdd(currentUser?.id);
              if (!quota.allowed) {
                triggerStorageFullPopup(quota.snapshot, currentUser?.id);
                return;
              }
              setIsCreateModalOpen(true);
            }}
            aria-label="Create new task"
            title="New Task"
            className="fixed bottom-24 lg:bottom-28 right-4 sm:right-6 lg:right-10 z-[90] w-14 h-14 sm:w-16 sm:h-16 min-w-[56px] min-h-[56px] rounded-full active:scale-95 flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Plus className="w-7 h-7 stroke-[2.75]" />
          </button>,
          document.body
        )}

      {/* FULL-PAGE NEW TASK CREATION VIEW (Keyboard-Safe Dedicated Screen) */}
      {isMounted && typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isActive && isCreateModalOpen && (
            <motion.form
              key="new-task-full-page"
              data-task-create="true"
              initial={{ opacity: 0, x: '100%' }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: '100%' }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              onSubmit={handleCreateTask}
              className={`fixed inset-0 z-[99999] w-full h-[100dvh] flex flex-col overflow-hidden overscroll-none touch-manipulation ${
                isDark ? 'text-slate-100' : 'text-slate-900'
              }`}
            >
              {/* Sticky Top Bar: Frosted Back Button + Title + Always-Reachable Add Task Action */}
              <div
                data-glass="header"
                className="shrink-0 px-4 sm:px-6 pb-3"
              >
                <div className="max-w-2xl lg:max-w-4xl mx-auto w-full flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    data-glass="back-btn"
                    onClick={resetCreateModal}
                    aria-label="Back to Tasks"
                    className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-transform"
                  >
                    <ArrowLeft className="w-[22px] h-[22px] stroke-[2.25]" />
                  </button>
                  <div className="min-w-0">
                    <h2 className="text-[22px] sm:text-2xl font-black tracking-tight truncate">
                      New Task
                    </h2>
                    <p
                      className={`text-[15px] sm:text-base font-semibold truncate ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      {taskLists.find((l) => l.id === activeListId)?.name || 'My Tasks'}
                    </p>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!newTaskTitle.trim()}
                  className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-extrabold text-base shadow-sm cursor-pointer active:scale-95 transition-all shrink-0 inline-flex items-center gap-1.5"
                >
                  <Check className="w-[18px] h-[18px] stroke-[2.75]" />
                  <span>Add Task</span>
                </button>
                </div>
              </div>

              {/* Dedicated Full-Page Scrollable Entry Canvas with Generous Above-Keyboard Runway */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 pt-2 pb-[44vh] sm:pb-28">
                <div className="max-w-2xl lg:max-w-4xl mx-auto w-full space-y-5">
                  {/* Primary Title & Description Writing Canvas */}
                  <div
                    data-glass="surface"
                    className="rounded-2xl p-4 sm:p-5 border border-white/75 space-y-3.5"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="new-task-title-input"
                          className={`text-sm sm:text-[15px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                            isDark ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          <Edit3 className="w-4 h-4 stroke-[2.15]" />
                          <span>Task Title</span>
                        </label>
                        <span
                          className={`text-sm sm:text-[15px] font-bold tabular-nums ${
                            countWords(newTaskTitle) >= MAX_TITLE_WORDS
                              ? 'text-rose-600'
                              : isDark
                              ? 'text-slate-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {countWords(newTaskTitle)} / {MAX_TITLE_WORDS} words
                        </span>
                      </div>
                      <textarea
                        id="new-task-title-input"
                        ref={newTaskTitleRef}
                        rows={2}
                        autoFocus
                        maxLength={UI_INPUT_LIMITS.taskTitleChars}
                        value={newTaskTitle}
                        onKeyDown={(e) => {
                          if (e.ctrlKey || e.metaKey || e.altKey) return;
                          const insertChar =
                            e.key === 'Enter' ? '\n' : e.key === 'Tab' ? ' ' : e.key.length === 1 ? e.key : '';
                          if (!insertChar) return;
                          const target = e.currentTarget;
                          if (
                            shouldBlockWordLimitInput(
                              newTaskTitle,
                              target.selectionStart,
                              target.selectionEnd,
                              insertChar,
                              MAX_TITLE_WORDS,
                              UI_INPUT_LIMITS.taskTitleChars
                            )
                          ) {
                            e.preventDefault();
                            showNotification({
                              id: 'task-title-word-limit',
                              message: `Task title is limited to ${MAX_TITLE_WORDS} words (${UI_INPUT_LIMITS.taskTitleChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                          }
                        }}
                        onBeforeInput={(e) => {
                          const data = (e as unknown as InputEvent).data;
                          if (!data) return;
                          const target = e.currentTarget;
                          if (
                            shouldBlockWordLimitInput(
                              newTaskTitle,
                              target.selectionStart,
                              target.selectionEnd,
                              data,
                              MAX_TITLE_WORDS,
                              UI_INPUT_LIMITS.taskTitleChars
                            )
                          ) {
                            e.preventDefault();
                            showNotification({
                              id: 'task-title-word-limit',
                              message: `Task title is limited to ${MAX_TITLE_WORDS} words (${UI_INPUT_LIMITS.taskTitleChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                          }
                        }}
                        onPaste={(e) =>
                          handleClampedPaste(e, newTaskTitle, (raw) => {
                            const res = enforceWordLimitEdit(
                              newTaskTitle,
                              raw,
                              MAX_TITLE_WORDS,
                              null,
                              UI_INPUT_LIMITS.taskTitleChars
                            );
                            if (res.blocked) {
                              showNotification({
                                id: 'task-title-word-limit',
                                message: `Task title is limited to ${MAX_TITLE_WORDS} words (${UI_INPUT_LIMITS.taskTitleChars} chars).`,
                                type: 'warning',
                                duration: 2400,
                              });
                            }
                            return res.value;
                          }, setNewTaskTitle)
                        }
                        onChange={(e) => {
                          const target = e.target;
                          const scrollSnaps = captureAncestorScrolls(target);
                          const result = enforceWordLimitEdit(
                            newTaskTitle,
                            target.value,
                            MAX_TITLE_WORDS,
                            target.selectionEnd,
                            UI_INPUT_LIMITS.taskTitleChars
                          );
                          if (result.blocked) {
                            showNotification({
                              id: 'task-title-word-limit',
                              message: `Task title is limited to ${MAX_TITLE_WORDS} words (${UI_INPUT_LIMITS.taskTitleChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                            lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                          }
                          if (result.value !== newTaskTitle) {
                            setNewTaskTitle(result.value);
                          }
                        }}
                        placeholder="What needs to be done?"
                        aria-label="Task title"
                        className={`w-full bg-transparent border-0 p-0 text-[28px] sm:text-[32px] font-black tracking-tight focus:outline-none focus:ring-0 resize-none overflow-hidden whitespace-pre-wrap break-words leading-snug scroll-mb-40 ${
                          isDark
                            ? 'text-slate-100 placeholder:text-slate-500'
                            : 'text-slate-900 placeholder:text-slate-400'
                        }`}
                      />
                    </div>

                    <div
                      className={`border-t pt-3.5 space-y-1.5 ${
                        isDark ? 'border-slate-700/60' : 'border-slate-200/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="new-task-desc-input"
                          className={`text-sm sm:text-[15px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                            isDark ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          <FileText className="w-4 h-4 stroke-[2.15]" />
                          <span>Description</span>
                        </label>
                        <span
                          className={`text-sm sm:text-[15px] font-bold tabular-nums ${
                            countWords(newTaskDesc) >= MAX_BODY_WORDS
                              ? 'text-rose-600'
                              : isDark
                              ? 'text-slate-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {countWords(newTaskDesc)} / {MAX_BODY_WORDS} words
                        </span>
                      </div>
                      <textarea
                        id="new-task-desc-input"
                        ref={newTaskDescRef}
                        maxLength={UI_INPUT_LIMITS.taskDescChars}
                        value={newTaskDesc}
                        onKeyDown={(e) => {
                          if (e.ctrlKey || e.metaKey || e.altKey) return;
                          const insertChar =
                            e.key === 'Enter' ? '\n' : e.key === 'Tab' ? ' ' : e.key.length === 1 ? e.key : '';
                          if (!insertChar) return;
                          const target = e.currentTarget;
                          if (
                            shouldBlockWordLimitInput(
                              newTaskDesc,
                              target.selectionStart,
                              target.selectionEnd,
                              insertChar,
                              MAX_BODY_WORDS,
                              UI_INPUT_LIMITS.taskDescChars
                            )
                          ) {
                            e.preventDefault();
                            showNotification({
                              id: 'task-body-word-limit',
                              message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                          }
                        }}
                        onBeforeInput={(e) => {
                          const data = (e as unknown as InputEvent).data;
                          if (!data) return;
                          const target = e.currentTarget;
                          if (
                            shouldBlockWordLimitInput(
                              newTaskDesc,
                              target.selectionStart,
                              target.selectionEnd,
                              data,
                              MAX_BODY_WORDS,
                              UI_INPUT_LIMITS.taskDescChars
                            )
                          ) {
                            e.preventDefault();
                            showNotification({
                              id: 'task-body-word-limit',
                              message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                          }
                        }}
                        onPaste={(e) =>
                          handleClampedPaste(e, newTaskDesc, (raw) => {
                            const res = enforceWordLimitEdit(
                              newTaskDesc,
                              raw,
                              MAX_BODY_WORDS,
                              null,
                              UI_INPUT_LIMITS.taskDescChars
                            );
                            if (res.blocked) {
                              showNotification({
                                id: 'task-body-word-limit',
                                message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                                type: 'warning',
                                duration: 2400,
                              });
                            }
                            return res.value;
                          }, setNewTaskDesc)
                        }
                        onChange={(e) => {
                          const target = e.target;
                          const scrollSnaps = captureAncestorScrolls(target);
                          const result = enforceWordLimitEdit(
                            newTaskDesc,
                            target.value,
                            MAX_BODY_WORDS,
                            target.selectionEnd,
                            UI_INPUT_LIMITS.taskDescChars
                          );
                          if (result.blocked) {
                            showNotification({
                              id: 'task-body-word-limit',
                              message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                            lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                          }
                          if (result.value !== newTaskDesc) {
                            setNewTaskDesc(result.value);
                          }
                        }}
                        placeholder="Add notes, details, or action steps..."
                        rows={5}
                        className={`w-full min-h-[144px] bg-transparent border-0 p-0 text-[21px] sm:text-[23px] focus:outline-none focus:ring-0 resize-none overflow-hidden leading-[1.65] scroll-mb-40 ${
                          isDark
                            ? 'text-slate-200 placeholder:text-slate-500'
                            : 'text-slate-700 placeholder:text-slate-400'
                        }`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                  {/* Priority Selector */}
                  <div className="space-y-2">
                    <span
                      className={`text-sm sm:text-[15px] font-bold uppercase tracking-wider flex items-center gap-1.5 px-1 ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      <Flag className="w-4 h-4 stroke-[2.15]" />
                      <span>Priority</span>
                    </span>
                    <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2.5">
                      {(['high', 'medium', 'low'] as TaskPriority[]).map((pri) => {
                        const badge = getPriorityBadgeConfig(pri);
                        const active = newTaskPriority === pri;
                        return (
                          <button
                            key={pri}
                            type="button"
                            data-glass={active ? 'control-active' : 'category'}
                            onClick={() => setNewTaskPriority(pri)}
                            className="min-h-[48px] py-2.5 px-3 rounded-xl text-base sm:text-[17px] font-bold transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
                          >
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                pri === 'high'
                                  ? 'bg-rose-500'
                                  : pri === 'medium'
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                              }`}
                            />
                            <span>{badge.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Due Date & Reminder */}
                  <div
                    data-glass="surface"
                    className="rounded-2xl p-4 border border-white/75 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm sm:text-[15px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        <CalendarClock className="w-4 h-4 stroke-[2.15]" />
                        <span>Due Date &amp; Reminder</span>
                      </span>
                      {newTaskDueDate && (
                        <button
                          type="button"
                          onClick={() => setNewTaskDueDate('')}
                          className="text-sm sm:text-[15px] font-bold text-rose-500 hover:text-rose-600 cursor-pointer px-2 py-0.5 rounded-md"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <input
                      type="datetime-local"
                      value={newTaskDueDate}
                      onChange={(e) => setNewTaskDueDate(e.target.value)}
                      className={`w-full min-h-[48px] rounded-xl px-3.5 py-2.5 text-base sm:text-[17px] font-semibold border focus:outline-none focus:ring-2 focus:ring-blue-400/40 scroll-mb-36 ${
                        isDark
                          ? 'bg-slate-900/70 border-slate-700 text-slate-100'
                          : 'bg-white/80 border-slate-200/90 text-slate-800'
                      }`}
                    />

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        data-glass="category"
                        onClick={() => setNewTaskDueDate(formatLocalDateTimePreset(0, 18, 0))}
                        className="px-3.5 py-2 rounded-xl text-[15.5px] sm:text-base font-bold cursor-pointer active:scale-95 transition-transform inline-flex items-center gap-1.5"
                      >
                        <Clock3 className="w-4 h-4 stroke-[2.15]" />
                        <span>Today 6:00 PM</span>
                      </button>
                      <button
                        type="button"
                        data-glass="category"
                        onClick={() => setNewTaskDueDate(formatLocalDateTimePreset(1, 9, 0))}
                        className="px-3.5 py-2 rounded-xl text-[15.5px] sm:text-base font-bold cursor-pointer active:scale-95 transition-transform inline-flex items-center gap-1.5"
                      >
                        <Clock3 className="w-4 h-4 stroke-[2.15]" />
                        <span>Tomorrow 9:00 AM</span>
                      </button>
                    </div>
                  </div>
                  </div>

                  {/* Target List Selector (Shown when multiple task lists exist) */}
                  {taskLists.length > 1 && (
                    <div className="space-y-2">
                      <span
                        className={`text-sm sm:text-[15px] font-bold uppercase tracking-wider flex items-center gap-1.5 px-1 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        <ListChecks className="w-4 h-4 stroke-[2.15]" />
                        <span>Save To List</span>
                      </span>
                      <HorizontalFadeBar
                        ariaLabel="Save task to list"
                        showScrollButton={false}
                        watchKey={taskLists.length}
                        trackClassName="gap-2 pb-1"
                      >
                        {taskLists.map((list) => {
                          const isTarget = list.id === activeListId;
                          return (
                            <button
                              key={list.id}
                              type="button"
                              data-glass={isTarget ? 'control-active' : 'category'}
                              onClick={() => setActiveListId(list.id)}
                              className="shrink-0 min-h-[44px] px-4 py-2 rounded-xl text-[15.5px] sm:text-base font-bold cursor-pointer active:scale-95 transition-transform"
                            >
                              {list.name}
                            </button>
                          );
                        })}
                      </HorizontalFadeBar>
                    </div>
                  )}
                </div>
              </div>
            </motion.form>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* FULL-SCREEN TASK DETAIL VIEW (Matching Reference Design Center Screen) */}
      {isMounted && typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isActive && detailTask && (
            <motion.div
              key={detailTask.id}
              initial={{ opacity: 0, x: '100%' }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: '100%' }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              data-task-card="true"
              data-task-detail="true"
              data-task-priority={detailTask.completed ? 'completed' : resolvePriority(detailTask)}
              style={{
                backgroundColor: isDark
                  ? '#0f172a'
                  : getTaskCardSurface(resolvePriority(detailTask), detailTask.completed, false, false).bg,
                willChange: 'transform, opacity',
              }}
              className="fixed inset-0 z-[99999] w-full h-[100dvh] flex flex-col overscroll-none touch-manipulation"
            >
          {/* Compact Detail Top Bar: < Back + Dynamic Date & 12h AM/PM Timestamp on left, Three-Dot Menu on right */}
          <header
            data-glass="header"
            className="sticky top-0 z-40 px-3 sm:px-6 pt-3 pb-2 bg-transparent backdrop-blur-lg shrink-0"
          >
            <div className="w-full max-w-3xl lg:max-w-4xl mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                data-glass="back-btn"
                onClick={() => handleCloseDetailFromBackRef.current?.()}
                className="min-h-[44px] min-w-[44px] rounded-2xl text-slate-800 flex items-center justify-center transition-colors cursor-pointer active:scale-95 shrink-0"
                aria-label="Back to tasks"
                title="Back to tasks"
              >
                <ArrowLeft className="w-[22px] h-[22px] stroke-[2.25]" />
              </button>

              <time
                dateTime={detailTask.updatedAt || detailTask.createdAt || undefined}
                data-item-edit-timestamp="task"
                className={`text-[15.5px] sm:text-base font-semibold tabular-nums tracking-tight truncate select-none ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {formatDynamicItemDateTime(
                  isEditingDetail
                    ? new Date(liveClockMs).toISOString()
                    : detailTask.updatedAt || detailTask.createdAt,
                  liveClockMs
                )}
              </time>
            </div>

            {/* Right Controls: Edit / Save pill + Three-Dot Menu */}
            <div className="flex items-center gap-2 shrink-0">
              {isEditingDetail ? (
                <button
                  type="button"
                  onClick={async () => {
                    await handleSaveDetailChanges();
                    showNotification({
                      id: 'tasks-save',
                      message: 'Task saved',
                      type: 'success',
                      duration: 2000,
                    });
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-base font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer active:scale-95"
                >
                  <Check className="w-[18px] h-[18px] stroke-[2.6]" />
                  <span>Save</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-glass="control"
                  onClick={() => setIsEditingDetail(true)}
                  className="min-h-[42px] px-3.5 rounded-2xl text-slate-800 text-[15px] font-bold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                  aria-label="Edit task"
                  title="Edit task"
                >
                  <Edit3 className="w-[17px] h-[17px] stroke-[2.2]" />
                  <span>Edit</span>
                </button>
              )}

              <div className="relative shrink-0">
                <button
                  ref={detailMenuBtnRef}
                  type="button"
                  id="task-detail-three-dot-btn"
                  data-glass={showDetailMenu ? 'control-active' : 'control'}
                  onClick={() => setShowDetailMenu((prev) => !prev)}
                  aria-label="Task actions menu"
                  aria-expanded={showDetailMenu}
                  title="Task Actions"
                  className="min-h-[44px] min-w-[46px] px-2.5 rounded-xl flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95"
                >
                  <Ellipsis className="w-[22px] h-[22px] stroke-[2.2]" />
                </button>

                <FrostedMenuPortal
                  open={showDetailMenu}
                  anchorRef={detailMenuBtnRef}
                  onClose={() => setShowDetailMenu(false)}
                  widthClassName="w-68"
                  ariaLabel="Task actions"
                  className="overflow-hidden divide-y divide-slate-200/70 py-0"
                >
                  <button
                    type="button"
                    onClick={async () => {
                      setShowDetailMenu(false);
                      if (isEditingDetail) {
                        await handleSaveDetailChanges();
                        showNotification({
                          id: 'tasks-save',
                          message: 'Task saved',
                          type: 'success',
                          duration: 2000,
                        });
                      } else {
                        setIsEditingDetail(true);
                      }
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-medium text-slate-800 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    {isEditingDetail ? (
                      <>
                        <Save className="w-5 h-5 stroke-[2.1] text-emerald-600 shrink-0" />
                        <span>Save Changes</span>
                      </>
                    ) : (
                      <>
                        <Edit3 className="w-5 h-5 stroke-[2.1] shrink-0" />
                        <span>Edit Task</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowDetailMenu(false);
                      void handleShareTasks([detailTask], true);
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-medium text-slate-800 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-5 h-5 stroke-[2.1] text-sky-600 shrink-0" />
                    <span>Share</span>
                  </button>

                  {activeTaskSourceHistory && (
                    <button
                      type="button"
                      onClick={() => void handleReturnTaskToHistory()}
                      disabled={isReturningToHistory}
                      className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-semibold text-blue-700 flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <History className="w-5 h-5 stroke-[2.1] text-blue-600 shrink-0" />
                      <span>{isReturningToHistory ? 'Returning...' : 'Return to History'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      setShowDetailMenu(false);
                      promptDeleteSingle(detailTask, e);
                    }}
                    className="w-full px-4 py-3.5 text-left text-base sm:text-[17px] font-medium text-rose-700 flex items-center gap-3 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-5 h-5 stroke-[2.1] text-rose-600 shrink-0" />
                    <span>Delete</span>
                  </button>
                </FrostedMenuPortal>
              </div>
              </div>
            </div>
          </header>

          {/* Compact Task Detail Workspace */}
          <div className="flex-1 overflow-y-auto overscroll-contain w-full max-w-full px-4 sm:px-6 pt-3 sm:pt-4 pb-[42vh] sm:pb-24">
            <div className="w-full max-w-3xl lg:max-w-4xl mx-auto space-y-4">
            {/* Compact Title + High-Visibility Completion Checkbox */}
            <div className="space-y-1.5">
              <div className="flex items-start gap-3 min-w-0">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={detailTask.completed}
                  onClick={(e) => handleToggleComplete(detailTask.id, e)}
                  aria-label={detailTask.completed ? 'Mark task incomplete' : 'Mark task complete'}
                  title={detailTask.completed ? 'Completed — tap to mark active' : 'Active — tap to mark complete'}
                  className="mt-1 p-1 shrink-0 cursor-pointer active:scale-90 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-xl"
                >
                  {detailTask.completed ? (
                    <span className="w-6 h-6 rounded-[8px] bg-gradient-to-br from-emerald-500 to-teal-600 border-2 border-emerald-500 text-white flex items-center justify-center ring-2 ring-emerald-500/25 shadow-[0_2px_8px_rgba(16,185,129,0.36)] transition-all">
                      <Check className="w-4 h-4 stroke-[3.25]" />
                    </span>
                  ) : (
                    <span
                      className={`w-6 h-6 rounded-[8px] border-[2.25px] flex items-center justify-center shadow-[0_1px_5px_rgba(15,23,42,0.12)] transition-all ${
                        resolvePriority(detailTask) === 'high'
                          ? isDark
                            ? 'border-rose-400 bg-slate-900/90 ring-2 ring-rose-500/25 hover:bg-rose-950/60'
                            : 'border-rose-500 bg-white ring-2 ring-rose-500/15 hover:bg-rose-50'
                          : resolvePriority(detailTask) === 'medium'
                          ? isDark
                            ? 'border-amber-400 bg-slate-900/90 ring-2 ring-amber-500/25 hover:bg-amber-950/60'
                            : 'border-amber-500 bg-white ring-2 ring-amber-500/15 hover:bg-amber-50'
                          : isDark
                          ? 'border-sky-400 bg-slate-900/90 ring-2 ring-sky-500/25 hover:bg-sky-950/60'
                          : 'border-blue-600 bg-white ring-2 ring-blue-500/15 hover:bg-blue-50'
                      }`}
                    />
                  )}
                </button>

                {isEditingDetail ? (
                  <textarea
                    ref={detailTitleRef}
                    rows={1}
                    autoFocus
                    maxLength={UI_INPUT_LIMITS.taskTitleChars}
                    value={editTitle}
                    onKeyDown={(e) => {
                      if (e.ctrlKey || e.metaKey || e.altKey) return;
                      const insertChar =
                        e.key === 'Enter' ? '\n' : e.key === 'Tab' ? ' ' : e.key.length === 1 ? e.key : '';
                      if (!insertChar) return;
                      const target = e.currentTarget;
                      if (
                        shouldBlockWordLimitInput(
                          editTitle,
                          target.selectionStart,
                          target.selectionEnd,
                          insertChar,
                          MAX_TITLE_WORDS,
                          UI_INPUT_LIMITS.taskTitleChars
                        )
                      ) {
                        e.preventDefault();
                        showNotification({
                          id: 'task-title-word-limit',
                          message: `Task title is limited to ${MAX_TITLE_WORDS} words (${UI_INPUT_LIMITS.taskTitleChars} chars).`,
                          type: 'warning',
                          duration: 2400,
                        });
                      }
                    }}
                    onBeforeInput={(e) => {
                      const data = (e as unknown as InputEvent).data;
                      if (!data) return;
                      const target = e.currentTarget;
                      if (
                        shouldBlockWordLimitInput(
                          editTitle,
                          target.selectionStart,
                          target.selectionEnd,
                          data,
                          MAX_TITLE_WORDS,
                          UI_INPUT_LIMITS.taskTitleChars
                        )
                      ) {
                        e.preventDefault();
                        showNotification({
                          id: 'task-title-word-limit',
                          message: `Task title is limited to ${MAX_TITLE_WORDS} words (${UI_INPUT_LIMITS.taskTitleChars} chars).`,
                          type: 'warning',
                          duration: 2400,
                        });
                      }
                    }}
                    onPaste={(e) =>
                      handleClampedPaste(
                        e,
                        editTitle,
                        (raw) => {
                          const res = enforceWordLimitEdit(
                            editTitle,
                            raw,
                            MAX_TITLE_WORDS,
                            null,
                            UI_INPUT_LIMITS.taskTitleChars
                          );
                          if (res.blocked) {
                            showNotification({
                              id: 'task-title-word-limit',
                              message: `Task title is limited to ${MAX_TITLE_WORDS} words (${UI_INPUT_LIMITS.taskTitleChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                          }
                          return res.value;
                        },
                        (next) => {
                          setEditTitle(next);
                          setLiveClockMs(Date.now());
                        }
                      )
                    }
                    onChange={(e) => {
                      const target = e.target;
                      const scrollSnaps = captureAncestorScrolls(target);
                      const result = enforceWordLimitEdit(
                        editTitle,
                        target.value,
                        MAX_TITLE_WORDS,
                        target.selectionEnd,
                        UI_INPUT_LIMITS.taskTitleChars
                      );
                      if (result.blocked) {
                        showNotification({
                          id: 'task-title-word-limit',
                          message: `Task title is limited to ${MAX_TITLE_WORDS} words (${UI_INPUT_LIMITS.taskTitleChars} chars).`,
                          type: 'warning',
                          duration: 2400,
                        });
                        lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                      }
                      if (result.value !== editTitle) {
                        setEditTitle(result.value);
                        setLiveClockMs(Date.now());
                      }
                    }}
                    placeholder="Task title"
                    aria-label="Task title"
                    className={`flex-1 min-w-0 bg-transparent border-b-2 border-blue-500/70 py-0.5 text-[28px] sm:text-[32px] font-black tracking-tight leading-snug focus:outline-none resize-none overflow-hidden whitespace-pre-wrap break-words ${
                      isDark ? 'text-slate-100' : 'text-slate-900'
                    }`}
                  />
                ) : (
                  <h2
                    className={`flex-1 min-w-0 text-[28px] sm:text-[32px] font-black tracking-tight leading-snug whitespace-pre-wrap break-words ${
                      detailTask.completed
                        ? isDark
                          ? 'line-through text-slate-400'
                          : 'line-through text-slate-500'
                        : isDark
                        ? 'text-slate-100'
                        : 'text-slate-900'
                    }`}
                  >
                    <LinkifiedText text={detailTask.title} />
                  </h2>
                )}
              </div>

              {isEditingDetail && (
                <div className="flex items-center justify-end gap-3 text-sm sm:text-[15px] font-bold tabular-nums px-1">
                  <span
                    className={
                      countWords(editTitle) >= MAX_TITLE_WORDS
                        ? 'text-rose-600'
                        : isDark
                        ? 'text-slate-400'
                        : 'text-slate-500'
                    }
                  >
                    Title: {countWords(editTitle)} / {MAX_TITLE_WORDS} words
                  </span>
                  <span className="text-slate-300">·</span>
                  <span
                    className={
                      countWords(editDesc) >= MAX_BODY_WORDS
                        ? 'text-rose-600'
                        : isDark
                        ? 'text-slate-400'
                        : 'text-slate-500'
                    }
                  >
                    Body: {countWords(editDesc)} / {MAX_BODY_WORDS} words
                  </span>
                </div>
              )}
            </div>

            {/* Compact Inline Status, Priority & Due Date Bar */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleToggleComplete(detailTask.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[15px] sm:text-base font-bold border transition-colors cursor-pointer ${
                  detailTask.completed
                    ? isDark
                      ? 'bg-emerald-950/65 text-emerald-300 border-emerald-500/40'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : isDark
                    ? 'bg-slate-800/85 text-slate-100 border-slate-700/80 hover:bg-slate-800'
                    : 'bg-white/85 text-slate-700 border-black/10 hover:bg-white'
                }`}
              >
                <CheckCircle2 className="w-[18px] h-[18px] stroke-[2.15]" />
                <span>{detailTask.completed ? 'Completed' : 'Active'}</span>
              </button>

              <div
                className={`inline-flex items-center gap-1 border rounded-xl p-1 ${
                  isDark ? 'bg-slate-800/85 border-slate-700/80' : 'bg-white/75 border-black/10'
                }`}
              >
                {(['high', 'medium', 'low'] as TaskPriority[]).map((pri) => {
                  const badge = getPriorityBadgeConfig(pri);
                  const isCurrent = resolvePriority(detailTask) === pri;
                  return (
                    <button
                      key={pri}
                      type="button"
                      onClick={() => void handleChangeDetailPriority(pri)}
                      className={`px-3 py-1.5 rounded-lg text-[15px] sm:text-base font-bold transition-all cursor-pointer ${
                        isCurrent
                          ? `${badge.className} shadow-2xs`
                          : isDark
                          ? 'text-slate-300 hover:bg-slate-700/70'
                          : 'text-slate-600 hover:bg-slate-100/80'
                      }`}
                    >
                      {badge.label}
                    </button>
                  );
                })}
              </div>

              <div
                className={`inline-flex items-center gap-1.5 border rounded-xl px-3 py-2 text-[15px] sm:text-base font-semibold ${
                  isDark
                    ? 'bg-slate-800/85 border-slate-700/80 text-slate-100'
                    : 'bg-white/85 border-black/10 text-slate-700'
                }`}
              >
                <CalendarClock
                  className={`w-[18px] h-[18px] stroke-[2.15] shrink-0 ${
                    isDark ? 'text-slate-300' : 'text-slate-500'
                  }`}
                />
                <input
                  type="datetime-local"
                  value={editDueDate}
                  onChange={(e) => void handleChangeDetailDueDate(e.target.value)}
                  aria-label="Task due date"
                  className={`bg-transparent text-[15px] sm:text-base font-semibold focus:outline-none max-w-[210px] ${
                    isDark ? 'text-slate-100' : 'text-slate-700'
                  }`}
                />
                {editDueDate && (
                  <button
                    type="button"
                    onClick={() => void handleChangeDetailDueDate('')}
                    aria-label="Clear due date"
                    className={`cursor-pointer ${
                      isDark ? 'text-slate-300 hover:text-rose-400' : 'text-slate-400 hover:text-rose-600'
                    }`}
                  >
                    <X className="w-4 h-4 stroke-[2.25]" />
                  </button>
                )}
              </div>
            </div>

            {/* Compact Description / Body Details Card */}
            <div
              className={`rounded-2xl border p-4 sm:p-5 shadow-2xs ${
                isDark
                  ? 'bg-slate-800/70 border-slate-700/80'
                  : 'bg-white/90 border-black/10'
              }`}
            >
              {isEditingDetail ? (
                <div className="space-y-2.5">
                  <textarea
                    ref={detailDescRef}
                    maxLength={UI_INPUT_LIMITS.taskDescChars}
                    value={editDesc}
                    onKeyDown={(e) => {
                      if (e.ctrlKey || e.metaKey || e.altKey) return;
                      const insertChar =
                        e.key === 'Enter' ? '\n' : e.key === 'Tab' ? ' ' : e.key.length === 1 ? e.key : '';
                      if (!insertChar) return;
                      const target = e.currentTarget;
                      if (
                        shouldBlockWordLimitInput(
                          editDesc,
                          target.selectionStart,
                          target.selectionEnd,
                          insertChar,
                          MAX_BODY_WORDS,
                          UI_INPUT_LIMITS.taskDescChars
                        )
                      ) {
                        e.preventDefault();
                        showNotification({
                          id: 'task-body-word-limit',
                          message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                          type: 'warning',
                          duration: 2400,
                        });
                      }
                    }}
                    onBeforeInput={(e) => {
                      const data = (e as unknown as InputEvent).data;
                      if (!data) return;
                      const target = e.currentTarget;
                      if (
                        shouldBlockWordLimitInput(
                          editDesc,
                          target.selectionStart,
                          target.selectionEnd,
                          data,
                          MAX_BODY_WORDS,
                          UI_INPUT_LIMITS.taskDescChars
                        )
                      ) {
                        e.preventDefault();
                        showNotification({
                          id: 'task-body-word-limit',
                          message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                          type: 'warning',
                          duration: 2400,
                        });
                      }
                    }}
                    onPaste={(e) =>
                      handleClampedPaste(
                        e,
                        editDesc,
                        (raw) => {
                          const res = enforceWordLimitEdit(
                            editDesc,
                            raw,
                            MAX_BODY_WORDS,
                            null,
                            UI_INPUT_LIMITS.taskDescChars
                          );
                          if (res.blocked) {
                            showNotification({
                              id: 'task-body-word-limit',
                              message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                          }
                          return res.value;
                        },
                        (next) => {
                          setEditDesc(next);
                          setLiveClockMs(Date.now());
                        }
                      )
                    }
                    onChange={(e) => {
                      const target = e.target;
                      const scrollSnaps = captureAncestorScrolls(target);
                      const result = enforceWordLimitEdit(
                        editDesc,
                        target.value,
                        MAX_BODY_WORDS,
                        target.selectionEnd,
                        UI_INPUT_LIMITS.taskDescChars
                      );
                      if (result.blocked) {
                        showNotification({
                          id: 'task-body-word-limit',
                          message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                          type: 'warning',
                          duration: 2400,
                        });
                        lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                      }
                      if (result.value !== editDesc) {
                        setEditDesc(result.value);
                        setLiveClockMs(Date.now());
                      }
                    }}
                    rows={4}
                    placeholder="Add detailed task description or notes..."
                    className={`w-full min-h-[144px] bg-transparent text-[21px] sm:text-[23px] placeholder:text-slate-400 focus:outline-none resize-none overflow-hidden leading-[1.65] whitespace-pre-wrap break-words ${
                      isDark ? 'text-slate-100' : 'text-slate-800'
                    }`}
                  />
                </div>
              ) : (
                (() => {
                  const formattedLines = parseFormattedDetailLines(detailTask.description);
                  if (formattedLines.length === 0) {
                    return (
                      <p
                        className={`text-[20px] sm:text-[22px] leading-[1.65] ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        No details added yet. Tap ⋯ to edit or add a note below.
                      </p>
                    );
                  }
                  const hasLongDetails =
                    formattedLines.length > 5 || (detailTask.description || '').length > 240;
                  const visibleLines =
                    hasLongDetails && !isDescriptionExpanded
                      ? formattedLines.slice(0, 5)
                      : formattedLines;

                  return (
                    <div className="space-y-2">
                      {visibleLines.map((line, idx) =>
                        line.isGap ? (
                          <div key={idx} className="h-1.5" aria-hidden="true" />
                        ) : line.label ? (
                          <div
                            key={idx}
                            className={`text-[21px] sm:text-[23px] leading-[1.65] break-words ${
                              isDark ? 'text-slate-100' : 'text-slate-800'
                            }`}
                          >
                            <span
                              className={`font-bold ${
                                isDark ? 'text-white' : 'text-slate-900'
                              }`}
                            >
                              {line.label}:{' '}
                            </span>
                            <span className="font-normal">
                              <LinkifiedText text={line.text} stopPropagation />
                            </span>
                          </div>
                        ) : (
                          <p
                            key={idx}
                            className={`text-[21px] sm:text-[23px] leading-[1.65] whitespace-pre-wrap break-words ${
                              isDark ? 'text-slate-100' : 'text-slate-800'
                            }`}
                          >
                            <LinkifiedText text={line.text} stopPropagation />
                          </p>
                        )
                      )}
                      {hasLongDetails && (
                        <button
                          type="button"
                          onClick={() => setIsDescriptionExpanded((prev) => !prev)}
                          className="pt-1.5 inline-flex items-center gap-1.5 text-[15.5px] sm:text-base font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
                        >
                          {isDescriptionExpanded ? (
                            <>
                              <ChevronUp className="w-[18px] h-[18px] stroke-[2.25]" />
                              <span>Show less</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-[18px] h-[18px] stroke-[2.25]" />
                              <span>Show full details</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })()
              )}
            </div>

            {/* Compact Inline Subtasks Section */}
            <div
              className={`rounded-2xl border shadow-2xs overflow-hidden p-4 sm:p-5 space-y-3 ${
                isDark
                  ? 'bg-slate-800/70 border-slate-700/80'
                  : 'bg-white/90 border-black/10'
              }`}
            >
              <div
                className={`text-sm sm:text-[15px] font-bold uppercase tracking-wider flex items-center justify-between ${
                  isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <ListChecks className="w-[18px] h-[18px] stroke-[2.15]" />
                  <span>
                    Subtasks ({(detailTask.subtasks || []).filter((s) => s.completed).length}/
                    {(detailTask.subtasks || []).length})
                  </span>
                </span>
              </div>

              {(detailTask.subtasks || []).length > 0 && (
                <div className="space-y-2.5">
                  {(detailTask.subtasks || []).map((sub) => (
                    <div key={sub.id} className="flex items-start justify-between gap-2 py-1">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={sub.completed}
                          aria-label={sub.completed ? 'Mark subtask incomplete' : 'Mark subtask complete'}
                          onClick={() => handleToggleSubtask(detailTask.id, sub.id)}
                          className="p-0.5 mt-0.5 cursor-pointer shrink-0 active:scale-90 transition-transform rounded-lg"
                        >
                          {sub.completed ? (
                            <span className="w-[21px] h-[21px] rounded-[6px] bg-gradient-to-br from-emerald-500 to-teal-600 border-2 border-emerald-500 text-white flex items-center justify-center ring-2 ring-emerald-500/20 shadow-[0_2px_6px_rgba(16,185,129,0.3)]">
                              <Check className="w-3.5 h-3.5 stroke-[3.25]" />
                            </span>
                          ) : (
                            <span
                              className={`w-[21px] h-[21px] rounded-[6px] border-2 flex items-center justify-center shadow-xs transition-colors ${
                                isDark
                                  ? 'border-sky-400 bg-slate-900/90 ring-2 ring-sky-500/20 hover:bg-sky-950/60'
                                  : 'border-blue-600 bg-white ring-2 ring-blue-500/15 hover:bg-blue-50'
                              }`}
                            />
                          )}
                        </button>
                        <span
                          className={`text-[17px] sm:text-[18px] leading-snug break-words min-w-0 flex-1 ${
                            sub.completed
                              ? 'line-through text-slate-400'
                              : isDark
                              ? 'text-slate-100 font-medium'
                              : 'text-slate-800 font-medium'
                          }`}
                        >
                          <LinkifiedText text={sub.title} />
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSubtask(detailTask.id, sub.id)}
                        className="text-slate-400 hover:text-rose-600 p-0.5 cursor-pointer shrink-0"
                        title="Delete subtask"
                      >
                        <X className="w-4 h-4 stroke-[2.25]" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  maxLength={UI_INPUT_LIMITS.taskSubtaskChars}
                  value={detailSubtaskTitle}
                  onChange={(e) =>
                    setDetailSubtaskTitle(clampChars(e.target.value, UI_INPUT_LIMITS.taskSubtaskChars))
                  }
                  onPaste={(e) =>
                    handleClampedPaste(
                      e,
                      detailSubtaskTitle,
                      (raw) => clampChars(raw, UI_INPUT_LIMITS.taskSubtaskChars),
                      setDetailSubtaskTitle
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSubtask(detailTask.id, detailSubtaskTitle);
                    }
                  }}
                  placeholder="Add a subtask..."
                  className={`flex-1 min-w-0 border rounded-xl px-3.5 py-2.5 text-[17px] sm:text-[18px] focus:outline-none focus:ring-1 focus:ring-blue-500 ${
                    isDark
                      ? 'bg-slate-900/90 border-slate-700 text-slate-100 placeholder:text-slate-400'
                      : 'bg-slate-50 border-slate-200 text-slate-800 placeholder:text-slate-400'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => handleAddSubtask(detailTask.id, detailSubtaskTitle)}
                  disabled={!detailSubtaskTitle.trim()}
                  className={`px-4 py-2.5 disabled:opacity-40 text-white font-bold text-base rounded-xl cursor-pointer shrink-0 transition-colors ${
                    isDark ? 'bg-blue-600 hover:bg-blue-500' : 'bg-slate-900'
                  }`}
                >
                  Add
                </button>
              </div>
            </div>

            {/* Compact Inline Quick Note Section */}
            {!isAddingNoteInDetail ? (
              <button
                type="button"
                onClick={() => {
                  setIsAddingNoteInDetail(true);
                  setDetailQuickNote('');
                }}
                className={`w-full rounded-2xl border px-4 py-3.5 text-base sm:text-[17px] font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-slate-800/70 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                    : 'bg-white/85 border-black/10 text-slate-700 hover:bg-white'
                }`}
              >
                <FileText className="w-5 h-5 stroke-[2.1]" />
                <span>Add Quick Note</span>
              </button>
            ) : (
              <div
                className={`rounded-2xl border shadow-2xs overflow-hidden p-4 space-y-2.5 ${
                  isDark
                    ? 'bg-slate-800/70 border-slate-700/80'
                    : 'bg-white/90 border-black/10'
                }`}
              >
                {(() => {
                  const existingText = detailTask.description || '';
                  const existingWords = countWords(existingText);
                  const remainingWords = Math.max(0, MAX_BODY_WORDS - existingWords);
                  const separatorLen = existingText.trim().length > 0 ? 1 : 0;
                  const remainingChars = Math.max(
                    0,
                    UI_INPUT_LIMITS.taskDescChars - existingText.length - separatorLen
                  );
                  const draftWords = countWords(detailQuickNote);
                  return (
                    <>
                      <div className="flex items-center justify-between text-sm sm:text-[15px] font-bold tabular-nums">
                        <span className={isDark ? 'text-slate-300' : 'text-slate-600'}>
                          Quick Note
                        </span>
                        <span
                          className={
                            draftWords >= remainingWords || remainingChars === 0
                              ? 'text-rose-600'
                              : isDark
                              ? 'text-slate-400'
                              : 'text-slate-500'
                          }
                        >
                          {existingWords + draftWords} / {MAX_BODY_WORDS} total words
                        </span>
                      </div>
                      <textarea
                        autoFocus
                        maxLength={remainingChars}
                        value={detailQuickNote}
                        onKeyDown={(e) => {
                          if (e.ctrlKey || e.metaKey || e.altKey) return;
                          const insertChar =
                            e.key === 'Enter' ? '\n' : e.key === 'Tab' ? ' ' : e.key.length === 1 ? e.key : '';
                          if (!insertChar) return;
                          const target = e.currentTarget;
                          if (
                            shouldBlockWordLimitInput(
                              detailQuickNote,
                              target.selectionStart,
                              target.selectionEnd,
                              insertChar,
                              remainingWords,
                              remainingChars
                            )
                          ) {
                            e.preventDefault();
                            showNotification({
                              id: 'task-body-word-limit',
                              message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                          }
                        }}
                        onBeforeInput={(e) => {
                          const data = (e as unknown as InputEvent).data;
                          if (!data) return;
                          const target = e.currentTarget;
                          if (
                            shouldBlockWordLimitInput(
                              detailQuickNote,
                              target.selectionStart,
                              target.selectionEnd,
                              data,
                              remainingWords,
                              remainingChars
                            )
                          ) {
                            e.preventDefault();
                            showNotification({
                              id: 'task-body-word-limit',
                              message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                          }
                        }}
                        onPaste={(e) =>
                          handleClampedPaste(e, detailQuickNote, (raw) => {
                            const res = enforceWordLimitEdit(
                              detailQuickNote,
                              raw,
                              remainingWords,
                              null,
                              remainingChars
                            );
                            if (res.blocked) {
                              showNotification({
                                id: 'task-body-word-limit',
                                message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                                type: 'warning',
                                duration: 2400,
                              });
                            }
                            return res.value;
                          }, setDetailQuickNote)
                        }
                        onChange={(e) => {
                          const target = e.target;
                          const scrollSnaps = captureAncestorScrolls(target);
                          const result = enforceWordLimitEdit(
                            detailQuickNote,
                            target.value,
                            remainingWords,
                            target.selectionEnd,
                            remainingChars
                          );
                          if (result.blocked) {
                            showNotification({
                              id: 'task-body-word-limit',
                              message: `Task description is limited to ${MAX_BODY_WORDS} words (${UI_INPUT_LIMITS.taskDescChars} chars).`,
                              type: 'warning',
                              duration: 2400,
                            });
                            lockCursorAndScroll(target, result.cursorPos, scrollSnaps);
                          }
                          if (result.value !== detailQuickNote) {
                            setDetailQuickNote(result.value);
                          }
                        }}
                        rows={2}
                        placeholder={
                          remainingWords === 0 || remainingChars === 0
                            ? `Description has reached the ${MAX_BODY_WORDS}-word limit.`
                            : 'Write a quick note for this task...'
                        }
                        disabled={remainingWords === 0 || remainingChars === 0}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-[19px] sm:text-[21px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none leading-[1.65] disabled:opacity-60"
                      />
                    </>
                  );
                })()}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingNoteInDetail(false)}
                    className="px-4 py-2 text-[15.5px] sm:text-base font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleAppendNoteInDetail}
                    disabled={!detailQuickNote.trim()}
                    className="px-4 py-2 bg-slate-900 disabled:opacity-40 text-white font-bold text-[15.5px] sm:text-base rounded-lg cursor-pointer"
                  >
                    Save Note
                  </button>
                </div>
              </div>
            )}
            </div>
          </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* New List Modal */}
      {isActive && showNewListModal && isMounted && typeof document !== 'undefined' && createPortal(
        <div
          data-glass="backdrop"
          className="fixed inset-0 z-[99995] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xl"
        >
          <div
            data-glass="modal"
            className="w-full max-w-md bg-white/75 rounded-3xl p-6 shadow-2xl border border-white/80 space-y-4"
          >
            <h3 className="text-xl font-black text-slate-900">Create new list</h3>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5">List Title</label>
              <input
                type="text"
                autoFocus
                maxLength={UI_INPUT_LIMITS.taskListNameChars}
                value={newListName}
                onChange={(e) =>
                  setNewListName(clampChars(e.target.value, UI_INPUT_LIMITS.taskListNameChars))
                }
                onPaste={(e) =>
                  handleClampedPaste(
                    e,
                    newListName,
                    (raw) => clampChars(raw, UI_INPUT_LIMITS.taskListNameChars),
                    setNewListName
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateList();
                  }
                }}
                placeholder="e.g. Retail Orders, Inventory, Personal"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-base font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewListModal(false)}
                className="px-4 py-2.5 text-[15px] font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateList}
                disabled={!newListName.trim()}
                className="px-5 py-2.5 text-[15px] font-bold bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl shadow-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* EXPLICIT CONFIRMATION DIALOG (DELETION SAFEGUARD FOR TASKS) */}
      {isMounted && typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isActive && confirmDeleteTarget && (
            <motion.div
              key="tasks-delete-confirm-backdrop"
              data-glass="backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xl"
            >
              <motion.div
                data-delete-modal="true"
                data-glass="modal"
                initial={{ opacity: 0, scale: 0.94, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.92, y: 10 }}
                transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                className="relative w-full max-w-md bg-white/75 rounded-3xl p-6 shadow-2xl border border-white/80 space-y-4 overflow-hidden isolate"
              >
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-100 overflow-hidden">
                    <AlertTriangle className="w-5 h-5 text-rose-600" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900">
                      {confirmDeleteTarget.type === 'single'
                        ? 'Delete Task Permanently?'
                        : `Delete ${confirmDeleteTarget.ids.length} Selected Tasks?`}
                    </h3>
                    <p className="text-sm text-slate-500">
                      This action requires explicit approval and cannot be undone.
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 text-[15px] text-slate-600 leading-relaxed overflow-hidden">
                  {confirmDeleteTarget.type === 'single' ? (
                    <span>
                      Are you sure you want to delete{' '}
                      <strong className="text-slate-900 font-bold">
                        &quot;{confirmDeleteTarget.task.title}&quot;
                      </strong>
                      ? Any nested sub-tasks will also be removed permanently.
                    </span>
                  ) : (
                    <span>
                      Are you sure you want to delete all{' '}
                      <strong className="text-rose-700 font-bold">{confirmDeleteTarget.ids.length}</strong> selected
                      tasks? Any of their nested sub-tasks will also be permanently deleted.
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

  function renderTaskCard(task: TaskItem) {
    const priority = resolvePriority(task);
    const surface = getTaskCardSurface(priority, task.completed, isDark);
    const badge = getPriorityBadgeConfig(priority);
    const dueLabel = formatDueDateShort(task.dueDate || task.reminderAt);
    const isOverdue =
      !task.completed && (task.dueDate || task.reminderAt)
        ? new Date(task.dueDate || task.reminderAt!).getTime() < Date.now()
        : false;
    const subtaskCount = task.subtasks?.length || 0;
    const completedSubCount = (task.subtasks || []).filter((s) => s.completed).length;
    const isSelected = selectedTaskIds.includes(task.id);
    const normalizedTitle = (task.title || '').replace(/\s+/g, ' ').trim() || 'Untitled Task';
    const cleanedDescription = task.description
      ? formatCleanBodyText(task.description).replace(/\n{2,}/g, '\n')
      : '';

    return (
      <article
        key={task.id}
        data-task-card="true"
        data-task-priority={task.completed ? 'completed' : priority}
        data-component-panel={task.completed ? 'completed' : 'active'}
        onTouchStart={(e) => handleStartLongPress(task.id, e.touches[0]?.clientX, e.touches[0]?.clientY)}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleCancelLongPress}
        onMouseDown={(e) => handleStartLongPress(task.id, e.clientX, e.clientY)}
        onMouseUp={handleCancelLongPress}
        onMouseLeave={handleCancelLongPress}
        onClick={(e) => {
          if (isLongPressFiredRef.current) {
            isLongPressFiredRef.current = false;
            return;
          }
          if (selectedTaskIds.length > 0) {
            handleToggleSelectTask(task.id, e);
          } else {
            openTaskDetail(task);
          }
        }}
        style={{
          backgroundColor: surface.bg,
          borderColor: isSelected ? '#3b82f6' : surface.border,
        }}
        className={`group relative w-full max-h-[188px] sm:max-h-[196px] rounded-2xl px-4 py-4 sm:px-5 sm:py-4 border backdrop-blur-[16px] transition-all duration-150 hover:shadow-md cursor-pointer flex flex-col gap-2.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)] select-none overflow-hidden ${
          isSelected ? 'ring-2 ring-blue-500 shadow-md' : ''
        }`}
      >
        {/* Top Metadata Row (Strictly Single-Line) */}
        <div className="flex items-center justify-between gap-2 min-w-0 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-nowrap overflow-hidden">
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs sm:text-[13px] font-bold shrink-0 ${badge.className}`}
            >
              {badge.label}
            </span>
            <span
              className={`text-[13px] sm:text-[13.5px] font-medium truncate ${
                isOverdue
                  ? 'text-rose-700 font-semibold'
                  : isDark
                  ? 'text-slate-400'
                  : 'text-slate-600'
              }`}
            >
              {dueLabel ? `${isOverdue ? 'Overdue' : 'Due'} ${dueLabel}` : 'No due date'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs sm:text-[13px] font-bold shrink-0">
            {currentUser?.id && task.syncStatus === 'unsynced' && (
              <span
                title="Saved offline — pending cloud sync"
                className="text-red-500 flex items-center justify-center"
              >
                <CloudOff className="w-4 h-4 stroke-[2.15]" />
              </span>
            )}
            {task.completed ? (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <CheckCircle2 className="w-4 h-4 stroke-[2.15]" />
                <span>Done</span>
              </span>
            ) : subtaskCount > 0 ? (
              <span
                className={`inline-flex items-center gap-1 tabular-nums ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                <ListChecks className="w-4 h-4 stroke-[2.15]" />
                <span>
                  {completedSubCount}/{subtaskCount}
                </span>
              </span>
            ) : task.reminderAt || task.dueDate ? (
              <span
                className={`inline-flex items-center gap-1 ${
                  isOverdue ? 'text-rose-600' : 'text-slate-500'
                }`}
                title={isOverdue ? 'Overdue task' : 'Scheduled task'}
              >
                <BellRing className="w-4 h-4 stroke-[2.15]" />
              </span>
            ) : (
              <span className={isDark ? 'text-slate-400 font-semibold' : 'text-slate-500 font-semibold'}>
                Active
              </span>
            )}
          </div>
        </div>

        {/* Main Row: Checkbox with Internal Padding + Strictly Clamped 2-Line Title & 2-Line Description */}
        <div className="flex items-start gap-3 min-w-0 flex-1">
          {selectedTaskIds.length > 0 ? (
            <button
              type="button"
              onClick={(e) => handleToggleSelectTask(task.id, e)}
              aria-label={isSelected ? 'Deselect task' : 'Select task'}
              className={`w-8 h-8 p-1 mt-0.5 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-transform hover:scale-105 ${
                isSelected ? 'text-blue-600' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {isSelected ? (
                <CheckCircle2 className="w-5 h-5 fill-blue-600 text-white" />
              ) : (
                <Square className="w-5 h-5 bg-white/90 rounded-sm" />
              )}
            </button>
          ) : (
            <button
              type="button"
              role="checkbox"
              aria-checked={task.completed}
              onClick={(e) => handleToggleComplete(task.id, e)}
              aria-label={task.completed ? 'Mark task incomplete' : 'Mark task complete'}
              title={task.completed ? 'Completed — tap to mark active' : 'Active — tap to mark complete'}
              className="w-8 h-8 p-1 mt-0.5 rounded-xl flex items-center justify-center shrink-0 cursor-pointer active:scale-90 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              {task.completed ? (
                <span className="w-[22px] h-[22px] rounded-[7px] bg-gradient-to-br from-emerald-500 to-teal-600 border-2 border-emerald-500 text-white flex items-center justify-center ring-2 ring-emerald-500/25 shadow-[0_2px_6px_rgba(16,185,129,0.34)] transition-all">
                  <Check className="w-3.5 h-3.5 stroke-[3.25]" />
                </span>
              ) : (
                <span
                  className={`w-[22px] h-[22px] rounded-[7px] border-2 flex items-center justify-center shadow-[0_1px_4px_rgba(15,23,42,0.12)] transition-all ${
                    priority === 'high'
                      ? isDark
                        ? 'border-rose-400 bg-slate-900/90 ring-2 ring-rose-500/25 group-hover:bg-rose-950/60'
                        : 'border-rose-500 bg-white ring-2 ring-rose-500/15 group-hover:bg-rose-50'
                      : priority === 'medium'
                      ? isDark
                        ? 'border-amber-400 bg-slate-900/90 ring-2 ring-amber-500/25 group-hover:bg-amber-950/60'
                        : 'border-amber-500 bg-white ring-2 ring-amber-500/15 group-hover:bg-amber-50'
                      : isDark
                      ? 'border-sky-400 bg-slate-900/90 ring-2 ring-sky-500/25 group-hover:bg-sky-950/60'
                      : 'border-blue-600 bg-white ring-2 ring-blue-500/15 group-hover:bg-blue-50'
                  }`}
                />
              )}
            </button>
          )}

          <div className="min-w-0 flex-1 overflow-hidden space-y-1">
            <h4
              className={`font-extrabold text-[18px] sm:text-[19px] tracking-tight leading-snug line-clamp-2 break-words ${
                task.completed
                  ? isDark
                    ? 'line-through text-slate-400'
                    : 'line-through text-slate-500'
                  : isDark
                  ? 'text-slate-100'
                  : 'text-slate-900'
              }`}
            >
              <LinkifiedText text={normalizedTitle} stopPropagation />
            </h4>

            {cleanedDescription && (
              <p
                className={`text-[15px] sm:text-base leading-snug whitespace-pre-line line-clamp-2 break-words ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}
              >
                <LinkifiedText text={cleanedDescription} stopPropagation />
              </p>
            )}
          </div>
        </div>
      </article>
    );
  }
}
