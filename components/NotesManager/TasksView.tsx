'use client';

import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Circle,
  Plus,
  Trash2,
  Calendar,
  Clock,
  Bell,
  BellOff,
  ListTodo,
  ChevronDown,
  ChevronUp,
  Check,
  X,
  FolderPlus,
  AlertTriangle,
  RotateCw,
  Square,
  Search,
  ArrowLeft,
  FileText,
  Flag,
  MoreVertical,
  MoreHorizontal,
  Edit3,
  Save,
  CloudOff,
  User,
  ChevronRight,
  History,
  Share2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { TaskItem, TaskList, TaskPriority, type SourceHistoryMeta } from '@/lib/types/notes-tasks';
import { formatTasksForShare, shareTextContent } from '@/lib/shareUtils';
import { showNotification, suppressOfflineSyncNotifications } from '@/lib/notifications';
import AnimatedDeleteButton from '../AnimatedDeleteButton';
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
import {
  resolveTaskSourceHistory,
  formatCleanBodyText,
  parseFormattedDetailLines,
} from '@/lib/historyProvenance';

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
        ? { bg: 'rgba(20, 42, 74, 0.74)', border: 'rgba(96, 165, 250, 0.46)' }
        : { bg: '#142a4a', border: '#3b82f6' };
    }
    switch (priority) {
      case 'high':
        return translucent
          ? { bg: 'rgba(72, 22, 34, 0.74)', border: 'rgba(251, 113, 133, 0.46)' }
          : { bg: '#481622', border: '#f43f5e' };
      case 'low':
        return translucent
          ? { bg: 'rgba(15, 56, 42, 0.74)', border: 'rgba(52, 211, 153, 0.46)' }
          : { bg: '#0f382a', border: '#10b981' };
      case 'medium':
      default:
        return translucent
          ? { bg: 'rgba(62, 46, 18, 0.74)', border: 'rgba(251, 191, 36, 0.46)' }
          : { bg: '#3e2e12', border: '#f59e0b' };
    }
  }
  if (completed) {
    return translucent
      ? { bg: 'rgba(219, 234, 254, 0.76)', border: 'rgba(96, 165, 250, 0.58)' }
      : { bg: '#dbeafe', border: '#93c5fd' };
  }
  switch (priority) {
    case 'high':
      return translucent
        ? { bg: 'rgba(255, 228, 230, 0.78)', border: 'rgba(251, 113, 133, 0.62)' }
        : { bg: '#ffe4e6', border: '#fda4af' };
    case 'low':
      return translucent
        ? { bg: 'rgba(209, 250, 229, 0.78)', border: 'rgba(52, 211, 153, 0.62)' }
        : { bg: '#d1fae5', border: '#6ee7b7' };
    case 'medium':
    default:
      return translucent
        ? { bg: 'rgba(254, 243, 199, 0.78)', border: 'rgba(251, 191, 36, 0.62)' }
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
}: TasksViewProps) {
  const { isDark } = useTheme();
  const [isMounted, setIsMounted] = useState(false);
  const [taskLists, setTaskLists] = useState<TaskList[]>([]);
  const [activeListId, setActiveListId] = useState<string>('default-my-tasks');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);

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
  const managerMenuRef = useRef<HTMLDivElement | null>(null);
  const detailMenuRef = useRef<HTMLDivElement | null>(null);
  const detailTitleRef = useRef<HTMLTextAreaElement | null>(null);
  const detailDescRef = useRef<HTMLTextAreaElement | null>(null);
  const newTaskTitleRef = useRef<HTMLTextAreaElement | null>(null);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressFiredRef = useRef<boolean>(false);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!showManagerMenu && !showDetailMenu) return;
    const onOutsideClick = (event: MouseEvent) => {
      if (showManagerMenu && managerMenuRef.current && !managerMenuRef.current.contains(event.target as Node)) {
        setShowManagerMenu(false);
      }
      if (showDetailMenu && detailMenuRef.current && !detailMenuRef.current.contains(event.target as Node)) {
        setShowDetailMenu(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [showManagerMenu, showDetailMenu]);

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

  // Sync full-screen overlay flag with app/page.tsx for hardware Back button & scroll lock
  useEffect(() => {
    if (detailTask) {
      onFullScreenChange?.(true);
      const originalBodyOverflow = document.body.style.overflow;
      const originalHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';

      return () => {
        onFullScreenChange?.(false);
        document.body.style.overflow = originalBodyOverflow;
        document.documentElement.style.overflow = originalHtmlOverflow;
      };
    } else {
      onFullScreenChange?.(false);
    }
  }, [detailTask, onFullScreenChange]);

  // Keep dynamic timestamp fresh while full-page task detail/edit view is open
  const isDetailTaskOpen = Boolean(detailTask);
  useEffect(() => {
    if (!isDetailTaskOpen) return;
    setLiveClockMs(Date.now());
    const interval = setInterval(() => {
      setLiveClockMs(Date.now());
    }, 15000);
    return () => clearInterval(interval);
  }, [isDetailTaskOpen, isEditingDetail]);

  // Auto-resize task title & description textareas so multi-line titles/details never clip
  useLayoutEffect(() => {
    if (!isDetailTaskOpen || !isEditingDetail) return;
    const syncHeights = () => {
      if (detailTitleRef.current) {
        detailTitleRef.current.style.height = 'auto';
        detailTitleRef.current.style.height = `${detailTitleRef.current.scrollHeight}px`;
      }
      if (detailDescRef.current) {
        detailDescRef.current.style.height = 'auto';
        detailDescRef.current.style.height = `${Math.max(140, detailDescRef.current.scrollHeight)}px`;
      }
    };
    syncHeights();
    window.addEventListener('resize', syncHeights);
    return () => window.removeEventListener('resize', syncHeights);
  }, [isDetailTaskOpen, isEditingDetail, detailTaskId, editTitle, editDesc]);

  useLayoutEffect(() => {
    if (!isCreateModalOpen || !newTaskTitleRef.current) return;
    const el = newTaskTitleRef.current;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [isCreateModalOpen, newTaskTitle]);

  // Lock background scroll while partial overlay for creating new tasks is open without hiding main layout
  useEffect(() => {
    if (!isCreateModalOpen) return;
    const originalBodyOverflow = document.body.style.overflow;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overflow = originalHtmlOverflow;
    };
  }, [isCreateModalOpen]);

  const hasOpenSubOverlay = Boolean(
    detailTaskId || isCreateModalOpen || showNewListModal || confirmDeleteTarget || selectedTaskIds.length > 0
  );
  useEffect(() => {
    onSubOverlayChange?.(hasOpenSubOverlay);
    return () => {
      onSubOverlayChange?.(false);
    };
  }, [hasOpenSubOverlay, onSubOverlayChange]);

  const lastCloseSignalRef = useRef(closeEditorSignal);
  const handleCloseDetailFromBackRef = useRef<(() => void) | null>(null);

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
        setIsCreateModalOpen(false);
      } else if (detailTaskId) {
        handleCloseDetailFromBackRef.current?.();
      } else if (selectedTaskIds.length > 0) {
        setSelectedTaskIds([]);
      }
    }
  }, [closeEditorSignal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Synchronously seed local task lists & tasks before first paint so switching to Tasks never flashes a collapsed loader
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

  // Background-sync lists & tasks & subscribe to automatic offline-to-cloud sync updates
  useEffect(() => {
    let isSubscribed = true;

    Promise.all([fetchTaskLists(currentUser?.id), fetchTasks(currentUser?.id)]).then(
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

    const handleSyncUpdated = () => {
      setTaskLists(getLocalTaskLists(currentUser?.id));
      setTasks(getLocalTasks(currentUser?.id));
    };

    window.addEventListener('calcmax:sync-updated', handleSyncUpdated);
    return () => {
      isSubscribed = false;
      window.removeEventListener('calcmax:sync-updated', handleSyncUpdated);
    };
  }, [currentUser]); // eslint-disable-line react-hooks/exhaustive-deps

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
        fetchTaskLists(currentUser?.id),
        fetchTasks(currentUser?.id),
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

  // Reset Quick Create Modal
  const resetCreateModal = () => {
    setNewTaskTitle('');
    setNewTaskDesc('');
    setNewTaskDueDate('');
    setNewTaskPriority('medium');
    setIsCreateModalOpen(false);
  };

  // Create Task immediately to localStorage, sync/queue with Supabase
  const handleCreateTask = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!newTaskTitle.trim()) return;

    if (newTaskDueDate && alertsEnabled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      void requestNotificationPermission(currentUser?.id);
    }

    const newTask: TaskItem = {
      id: 'task-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      userId: currentUser?.id,
      listId: activeListId,
      parentId: null,
      title: newTaskTitle.trim(),
      description: newTaskDesc.trim(),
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
    if (!detailTask || !editTitle.trim()) return;
    const dueIso = editDueDate ? new Date(editDueDate).toISOString() : null;
    if (dueIso && alertsEnabled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      void requestNotificationPermission(currentUser?.id);
    }
    const updatedTask: TaskItem = {
      ...detailTask,
      title: editTitle.trim(),
      description: editDesc.trim(),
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
    const combinedDesc = detailTask.description?.trim()
      ? `${detailTask.description.trim()}\n\nNote: ${detailQuickNote.trim()}`
      : detailQuickNote.trim();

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
    if (!titleValue.trim()) return;

    const newSubtask: TaskItem = {
      id: 'sub-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      userId: currentUser?.id,
      listId: activeListId,
      parentId,
      title: titleValue.trim(),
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
    if (!newListName.trim()) return;

    const newList: TaskList = {
      id: 'list-' + Date.now(),
      userId: currentUser?.id,
      name: newListName.trim(),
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

  const listStripScrollRef = useRef<HTMLDivElement | null>(null);
  const handleScrollListStripRight = () => {
    listStripScrollRef.current?.scrollBy({ left: 150, behavior: 'smooth' });
  };

  return (
    <div className="w-full max-w-full min-w-0 space-y-3 pb-6">
      {/* Sticky Header: Back + Title + Profile Avatar, Search Bar + Three-Dot Menu (with Alert Toggle), Filter Chips, and List Tabs */}
      <div
        data-sticky-secondary-header="tasks"
        className="sticky top-0 z-40 w-full pt-[max(0.625rem,env(safe-area-inset-top))] pb-3 bg-transparent transition-colors"
      >
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 md:px-8 space-y-2.5">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            {onBack && (
              <button
                type="button"
                data-glass="back-btn"
                onClick={onBack}
                className="min-w-[38px] min-h-[38px] -ml-1 flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-200/60 active:scale-95 transition-all cursor-pointer shrink-0"
                aria-label="Back"
                title="Back"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight uppercase truncate">
              Tasks Manager
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <OfflineWifiIndicator />
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              whileHover={{ scale: 1.04 }}
              onClick={() => onOpenProfile?.()}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-slate-200/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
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
                  className="w-9 h-9 rounded-full border border-slate-200 object-cover shadow-xs"
                  referrerPolicy="no-referrer"
                />
              ) : currentUser ? (
                <span className="w-9 h-9 rounded-full bg-slate-900 text-white font-bold text-sm flex items-center justify-center shadow-xs">
                  {(
                    (currentUser.user_metadata?.full_name || currentUser.email || 'U')[0] ||
                    'U'
                  ).toUpperCase()}
                </span>
              ) : (
                <span className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-xs">
                  <User className="w-4.5 h-4.5" />
                </span>
              )}
            </motion.button>
          </div>
        </div>

        {/* Shortened Search Bar + Three-Dot Overflow Menu (contains Alert Toggle) */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-glass="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks..."
              aria-label="Search tasks"
              className="w-full min-h-[42px] bg-white/60 border border-white/75 text-slate-900 font-medium text-xs sm:text-sm rounded-2xl py-2 pl-10 pr-9 shadow-[0_1px_4px_rgba(15,23,42,0.03)] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-400 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                aria-label="Clear task search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="relative shrink-0" ref={managerMenuRef}>
            <button
              type="button"
              id="tasks-header-menu-btn"
              data-glass="control"
              onClick={() => setShowManagerMenu((prev) => !prev)}
              className="relative min-w-[42px] min-h-[42px] rounded-2xl bg-white/60 border border-white/75 text-slate-700 hover:bg-slate-50 active:scale-95 flex items-center justify-center shadow-[0_1px_4px_rgba(15,23,42,0.03)] transition-all cursor-pointer"
              aria-label="Tasks actions menu"
              aria-expanded={showManagerMenu}
              title="Tasks actions"
            >
              <MoreVertical className="w-4.5 h-4.5" />
              {selectedTaskIds.length > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs">
                  {selectedTaskIds.length}
                </span>
              )}
            </button>

            <AnimatePresence>
              {showManagerMenu && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.9, y: -6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9, y: -6 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  data-frosted-glass="true"
                  className="absolute right-0 top-full mt-2 w-52 bg-white/96 rounded-2xl border border-slate-200/90 shadow-2xl py-1.5 z-[70] origin-top-right"
                >
                  {/* 1. Select All */}
                  <button
                    type="button"
                    disabled={filteredTasks.length === 0}
                    onClick={() => {
                      setShowManagerMenu(false);
                      handleSelectAll();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" />
                      <span>
                        {filteredTasks.length > 0 && selectedTaskIds.length === filteredTasks.length
                          ? 'Deselect All'
                          : 'Select All'}
                      </span>
                    </span>
                    {selectedTaskIds.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-bold">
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
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Share2 className="w-3.5 h-3.5 text-sky-600" />
                      <span>Share</span>
                    </span>
                    {selectedTaskIds.length > 0 && (
                      <span className="text-[10px] font-bold text-slate-400">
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
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </span>
                    {selectedTaskIds.length > 0 && (
                      <span className="text-[10px] font-extrabold text-rose-600">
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
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                    title={`Click to ${alertsEnabled ? 'disable' : 'enable'} task push alerts`}
                  >
                    <span className="flex items-center gap-2">
                      {alertsEnabled ? (
                        <Bell className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <BellOff className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <span>{alertsEnabled ? 'Alerts On' : 'Alerts Off'}</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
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
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-slate-500" />
                    <span>New Task List</span>
                  </button>

                  <div className="my-1 border-t border-slate-100" />

                  <button
                    type="button"
                    onClick={() => {
                      setShowManagerMenu(false);
                      void handleManualRefreshTasks();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5 text-slate-500" />
                    <span>Sync & Refresh Tasks</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Interactive Status & Priority Filter Bar: All, Active, Completed, Priority */}
        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 scrollbar-none min-h-[34px]">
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
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activeFilter === tab.id
                  ? 'bg-slate-900 text-white shadow-2xs font-bold'
                  : 'bg-white/60 text-slate-700 hover:bg-white/80 border border-white/75'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Compact Task List Tabs Strip (Preserves custom list management) with right-side scroll indicator icon */}
        <div className="relative flex items-center min-w-0 min-h-[34px]">
          <div
            ref={listStripScrollRef}
            className="flex items-center gap-1.5 overflow-x-auto pr-9 scrollbar-none min-h-[34px]"
          >
            {taskLists.map((list) => (
              <div
                key={list.id}
                data-glass={activeListId === list.id ? 'tab-active' : 'tab'}
                className={`shrink-0 inline-flex items-center rounded-xl text-[11px] font-bold transition-all ${
                  activeListId === list.id
                    ? 'bg-blue-100 text-blue-800 border border-blue-300'
                    : 'bg-white/60 text-slate-600 hover:bg-white/80 border border-white/75'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveListId(list.id)}
                  className={`py-1.5 cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                    !list.isDefault ? 'pl-2.5 pr-1' : 'px-2.5'
                  }`}
                >
                  <span>{list.name}</span>
                </button>
                {!list.isDefault && (
                  <button
                    type="button"
                    onClick={() => handleDeleteList(list.id)}
                    className="mr-1.5 p-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                    aria-label={`Delete ${list.name} list`}
                    title="Delete list"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}

            <button
              type="button"
              data-glass="control"
              onClick={() => setShowNewListModal(true)}
              className="px-2.5 py-1.5 bg-white/60 hover:bg-white/80 text-slate-700 font-bold text-[11px] rounded-xl transition-all shrink-0 cursor-pointer flex items-center gap-1 whitespace-nowrap"
            >
              <FolderPlus className="w-3 h-3 text-blue-600" />
              <span>+ List</span>
            </button>
          </div>

          <button
            type="button"
            data-glass="control"
            onClick={handleScrollListStripRight}
            aria-label="More categories to the right"
            title="More categories"
            className="absolute right-0 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/70 border border-white/80 text-slate-600 hover:text-slate-900 hover:bg-white shadow-xs flex items-center justify-center cursor-pointer shrink-0 z-10"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        </div>
      </div>

      <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 md:px-8">
      {/* Clean Vertical Tasks List (Matching History Layout) */}
      {loading ? (
        <div
          aria-busy="true"
          aria-label="Loading tasks"
          className="min-h-[420px] flex flex-col gap-3 w-full min-w-0"
        >
          {[0, 1, 2, 3].map((slot) => (
            <div
              key={slot}
              data-glass="surface"
              className="rounded-2xl p-4 sm:p-5 border border-white/75 bg-white/60 animate-pulse flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="h-5 w-20 rounded-md bg-slate-200/80" />
                <div className="h-4 w-16 rounded-md bg-slate-200/60" />
              </div>
              <div className="h-5 w-3/4 rounded-md bg-slate-200/80" />
              <div className="h-3.5 w-full rounded-md bg-slate-100" />
            </div>
          ))}
        </div>
      ) : filteredTasks.length === 0 ? (
        <div
          data-glass="surface"
          className="min-h-[360px] flex flex-col items-center justify-center py-14 text-center max-w-sm mx-auto space-y-3 bg-white/60 rounded-2xl border border-white/75 p-6"
        >
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center mx-auto shadow-md shadow-blue-500/25">
            <ListTodo className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-800">
            {searchQuery || activeFilter !== 'all' ? 'No matching tasks' : 'No tasks in this list'}
          </h3>
          <p className="text-sm text-slate-500 leading-relaxed">
            {searchQuery || activeFilter !== 'all'
              ? 'Try clearing your search or switching the active filter.'
              : 'Tap the + button below to create a task with priority and due date.'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3 w-full min-w-0">
          {filteredTasks.map((task) => renderTaskCard(task))}
        </div>
      )}
      </div>

      {/* Large Fixed Floating + Action Button (Portaled to body so parent transforms never unpin it) */}
      {isMounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            {!detailTask && !isCreateModalOpen && selectedTaskIds.length === 0 && (
              <button
                type="button"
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
                className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] right-4 sm:right-6 z-[90] w-14 h-14 sm:w-16 sm:h-16 min-w-[56px] min-h-[56px] rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-95 text-white shadow-[0_10px_28px_rgba(37,99,235,0.42)] border-2 border-white/90 flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <Plus className="w-7 h-7 stroke-[2.75]" />
              </button>
            )}
          </>,
          document.body
        )}

      {/* Quick Create Task Partial Overlay Modal / Sheet */}
      {isMounted && typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isCreateModalOpen && (
            <motion.div
              data-glass="backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-[99990] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/45 backdrop-blur-xl"
              onClick={resetCreateModal}
            >
              <motion.form
                initial={{ opacity: 0, y: 28, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 24, scale: 0.98 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                data-glass="modal"
                onClick={(e) => e.stopPropagation()}
                onSubmit={handleCreateTask}
                className="w-full max-w-lg bg-white/75 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-white/80 p-4 sm:p-5 space-y-3.5 max-h-[85dvh] overflow-y-auto overscroll-contain pb-[max(1.25rem,env(safe-area-inset-bottom))]"
              >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">New Task</h3>
              <button
                type="button"
                onClick={resetCreateModal}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="Close new task modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <textarea
                ref={newTaskTitleRef}
                rows={1}
                autoFocus
                value={newTaskTitle}
                onChange={(e) => {
                  const target = e.target;
                  target.style.height = 'auto';
                  target.style.height = `${target.scrollHeight}px`;
                  setNewTaskTitle(target.value);
                }}
                placeholder="Task title (e.g. Finish Q3 Report)"
                aria-label="Task title"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-400 resize-none overflow-hidden whitespace-pre-wrap break-words leading-snug"
              />

              <textarea
                value={newTaskDesc}
                onChange={(e) => setNewTaskDesc(e.target.value)}
                placeholder="Description or quick note..."
                rows={2}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-400 resize-none leading-relaxed"
              />

              {/* Priority Selector */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Flag className="w-3.5 h-3.5" />
                  <span>Priority</span>
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(['high', 'medium', 'low'] as TaskPriority[]).map((pri) => {
                    const badge = getPriorityBadgeConfig(pri);
                    const active = newTaskPriority === pri;
                    return (
                      <button
                        key={pri}
                        type="button"
                        onClick={() => setNewTaskPriority(pri)}
                        className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          active
                            ? 'border-slate-900 ring-2 ring-slate-900/15 bg-slate-900 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {badge.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Due Date & Reminder */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Due Date &amp; Reminder</span>
                </span>
                <input
                  type="datetime-local"
                  value={newTaskDueDate}
                  onChange={(e) => setNewTaskDueDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={resetCreateModal}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newTaskTitle.trim()}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-extrabold text-xs rounded-xl shadow-xs cursor-pointer transition-all"
              >
                Add Task
              </button>
            </div>
              </motion.form>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* FULL-SCREEN TASK DETAIL VIEW (Matching Reference Design Center Screen) */}
      {isMounted && typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {detailTask && (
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
              className="fixed inset-0 z-[99999] w-screen h-[100dvh] flex flex-col overscroll-none touch-manipulation"
            >
          {/* Compact Detail Top Bar: < Back + Dynamic Date & 12h AM/PM Timestamp on left, Three-Dot Menu on right */}
          <header
            data-glass="header"
            className="sticky top-0 z-40 px-3 sm:px-6 py-2 bg-transparent backdrop-blur-lg flex items-center justify-between gap-2 shrink-0 pt-[max(0.75rem,env(safe-area-inset-top))]"
          >
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                data-glass="back-btn"
                onClick={() => handleCloseDetailFromBackRef.current?.()}
                className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer active:scale-95 shrink-0 ${
                  isDark ? 'text-slate-100 hover:bg-white/10' : 'text-slate-800 hover:bg-black/5'
                }`}
                aria-label="Back to tasks"
                title="Back to tasks"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              <time
                dateTime={detailTask.updatedAt || detailTask.createdAt || undefined}
                data-item-edit-timestamp="task"
                className={`text-xs sm:text-[13px] font-semibold tabular-nums tracking-tight truncate select-none ${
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

            {/* Right Controls: Save pill (when editing) + Three-Dot Menu */}
            <div className="flex items-center gap-2 shrink-0">
              {isEditingDetail && (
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
                  className="min-h-[38px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer active:scale-95"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Save</span>
                </button>
              )}

              <div ref={detailMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  id="task-detail-three-dot-btn"
                  data-glass={showDetailMenu ? undefined : 'control'}
                  onClick={() => setShowDetailMenu((prev) => !prev)}
                  aria-label="Task actions menu"
                  aria-expanded={showDetailMenu}
                  title="Task Actions"
                  className={`min-h-[40px] min-w-[44px] px-2.5 rounded-xl border flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95 shadow-2xs ${
                    showDetailMenu
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white/60 border-white/75 text-slate-700 hover:bg-white'
                  }`}
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>

                <AnimatePresence>
                  {showDetailMenu && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.9 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      data-frosted-glass="true"
                      className="absolute right-0 top-full mt-2 w-56 bg-white/96 rounded-2xl border border-slate-200/90 shadow-2xl overflow-hidden divide-y divide-slate-200/70 z-[70] origin-top-right"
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
                        className="w-full px-4 py-3 text-left text-sm font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        {isEditingDetail ? (
                          <>
                            <Save className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>Save Changes</span>
                          </>
                        ) : (
                          <>
                            <Edit3 className="w-4 h-4 text-slate-700 shrink-0" />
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
                        className="w-full px-4 py-3 text-left text-sm font-medium text-slate-800 hover:bg-sky-50/70 flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        <Share2 className="w-4 h-4 text-sky-600 shrink-0" />
                        <span>Share</span>
                      </button>

                      {activeTaskSourceHistory && (
                        <button
                          type="button"
                          onClick={() => void handleReturnTaskToHistory()}
                          disabled={isReturningToHistory}
                          className="w-full px-4 py-3 text-left text-sm font-semibold text-blue-700 hover:bg-blue-50 flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <History className="w-4 h-4 text-blue-600 shrink-0" />
                          <span>{isReturningToHistory ? 'Returning...' : 'Return to History'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          setShowDetailMenu(false);
                          promptDeleteSingle(detailTask, e);
                        }}
                        className="w-full px-4 py-3 text-left text-sm font-medium text-rose-700 hover:bg-rose-50 flex items-center gap-3 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>Delete</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </header>

          {/* Compact Task Detail Workspace */}
          <div className="flex-1 overflow-y-auto overscroll-contain w-full max-w-2xl mx-auto px-4 sm:px-6 pt-1 pb-8 space-y-3.5 pb-[max(2rem,env(safe-area-inset-bottom))]">
            {/* Compact Title + Checkbox */}
            <div className="flex items-start gap-2.5 min-w-0">
              <button
                type="button"
                onClick={(e) => handleToggleComplete(detailTask.id, e)}
                aria-label={detailTask.completed ? 'Mark task incomplete' : 'Mark task complete'}
                className="mt-1 shrink-0 cursor-pointer"
              >
                {detailTask.completed ? (
                  <span className="w-5.5 h-5.5 rounded-md bg-slate-900 text-white flex items-center justify-center shadow-2xs">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                ) : (
                  <span className="w-5.5 h-5.5 rounded-md border-2 border-slate-500 bg-white/90 flex items-center justify-center hover:border-slate-800" />
                )}
              </button>

              {isEditingDetail ? (
                <textarea
                  ref={detailTitleRef}
                  rows={1}
                  autoFocus
                  value={editTitle}
                  onChange={(e) => {
                    const target = e.target;
                    target.style.height = 'auto';
                    target.style.height = `${target.scrollHeight}px`;
                    setEditTitle(target.value);
                    setLiveClockMs(Date.now());
                  }}
                  placeholder="Task title"
                  aria-label="Task title"
                  className={`flex-1 min-w-0 bg-transparent border-b-2 border-blue-500/70 py-0.5 text-xl sm:text-2xl font-black tracking-tight leading-snug focus:outline-none resize-none overflow-hidden whitespace-pre-wrap break-words ${
                    isDark ? 'text-slate-100' : 'text-slate-900'
                  }`}
                />
              ) : (
                <h2
                  className={`flex-1 min-w-0 text-xl sm:text-2xl font-black tracking-tight leading-snug whitespace-pre-wrap break-words ${
                    detailTask.completed
                      ? isDark
                        ? 'line-through text-slate-400'
                        : 'line-through text-slate-500'
                      : isDark
                      ? 'text-slate-100'
                      : 'text-slate-900'
                  }`}
                >
                  {detailTask.title}
                </h2>
              )}
            </div>

            {/* Compact Inline Status, Priority & Due Date Bar */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => void handleToggleComplete(detailTask.id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                  detailTask.completed
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-white/85 text-slate-700 border-black/10 hover:bg-white'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{detailTask.completed ? 'Completed' : 'Active'}</span>
              </button>

              <div className="inline-flex items-center gap-1 bg-white/75 border border-black/10 rounded-lg p-0.5">
                {(['high', 'medium', 'low'] as TaskPriority[]).map((pri) => {
                  const badge = getPriorityBadgeConfig(pri);
                  const isCurrent = resolvePriority(detailTask) === pri;
                  return (
                    <button
                      key={pri}
                      type="button"
                      onClick={() => void handleChangeDetailPriority(pri)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                        isCurrent
                          ? `${badge.className} shadow-2xs`
                          : 'text-slate-600 hover:bg-slate-100/80'
                      }`}
                    >
                      {badge.label}
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex items-center gap-1 bg-white/85 border border-black/10 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700">
                <Calendar className="w-3 h-3 text-slate-500 shrink-0" />
                <input
                  type="datetime-local"
                  value={editDueDate}
                  onChange={(e) => void handleChangeDetailDueDate(e.target.value)}
                  aria-label="Task due date"
                  className="bg-transparent text-[11px] font-semibold text-slate-700 focus:outline-none max-w-[145px]"
                />
                {editDueDate && (
                  <button
                    type="button"
                    onClick={() => void handleChangeDetailDueDate('')}
                    aria-label="Clear due date"
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Compact Description / Body Details Card */}
            <div
              className={`rounded-2xl border p-3.5 sm:p-4 shadow-2xs ${
                isDark
                  ? 'bg-slate-800/70 border-slate-700/80'
                  : 'bg-white/90 border-black/10'
              }`}
            >
              {isEditingDetail ? (
                <textarea
                  ref={detailDescRef}
                  value={editDesc}
                  onChange={(e) => {
                    const target = e.target;
                    target.style.height = 'auto';
                    target.style.height = `${Math.max(110, target.scrollHeight)}px`;
                    setEditDesc(target.value);
                    setLiveClockMs(Date.now());
                  }}
                  rows={4}
                  placeholder="Add detailed task description or notes..."
                  className={`w-full min-h-[110px] bg-transparent text-sm sm:text-base placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed whitespace-pre-wrap break-words ${
                    isDark ? 'text-slate-100' : 'text-slate-800'
                  }`}
                />
              ) : (
                (() => {
                  const formattedLines = parseFormattedDetailLines(detailTask.description);
                  if (formattedLines.length === 0) {
                    return (
                      <p
                        className={`text-xs sm:text-sm leading-relaxed ${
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
                    <div className="space-y-1.5">
                      {visibleLines.map((line, idx) =>
                        line.isGap ? (
                          <div key={idx} className="h-1" aria-hidden="true" />
                        ) : line.label ? (
                          <div
                            key={idx}
                            className={`text-xs sm:text-sm leading-relaxed break-words ${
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
                            <span className="font-normal">{line.text}</span>
                          </div>
                        ) : (
                          <p
                            key={idx}
                            className={`text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                              isDark ? 'text-slate-100' : 'text-slate-800'
                            }`}
                          >
                            {line.text}
                          </p>
                        )
                      )}
                      {hasLongDetails && (
                        <button
                          type="button"
                          onClick={() => setIsDescriptionExpanded((prev) => !prev)}
                          className="pt-1 inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
                        >
                          {isDescriptionExpanded ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5" />
                              <span>Show less</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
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
              className={`rounded-2xl border shadow-2xs overflow-hidden p-3.5 sm:p-4 space-y-2.5 ${
                isDark
                  ? 'bg-slate-800/70 border-slate-700/80'
                  : 'bg-white/90 border-black/10'
              }`}
            >
              <div
                className={`text-[11px] font-bold uppercase tracking-wider flex items-center justify-between ${
                  isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <ListTodo className="w-3.5 h-3.5" />
                  <span>
                    Subtasks ({(detailTask.subtasks || []).filter((s) => s.completed).length}/
                    {(detailTask.subtasks || []).length})
                  </span>
                </span>
              </div>

              {(detailTask.subtasks || []).length > 0 && (
                <div className="space-y-1.5">
                  {(detailTask.subtasks || []).map((sub) => (
                    <div key={sub.id} className="flex items-start justify-between gap-2 py-1">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handleToggleSubtask(detailTask.id, sub.id)}
                          className="mt-0.5 text-slate-500 hover:text-blue-600 cursor-pointer shrink-0"
                        >
                          {sub.completed ? (
                            <CheckCircle2 className="w-4 h-4 text-blue-600" />
                          ) : (
                            <Circle className="w-4 h-4" />
                          )}
                        </button>
                        <span
                          className={`text-xs sm:text-sm leading-snug break-words min-w-0 flex-1 ${
                            sub.completed
                              ? 'line-through text-slate-400'
                              : isDark
                              ? 'text-slate-100 font-medium'
                              : 'text-slate-800 font-medium'
                          }`}
                        >
                          {sub.title}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSubtask(detailTask.id, sub.id)}
                        className="text-slate-400 hover:text-rose-600 p-0.5 cursor-pointer shrink-0"
                        title="Delete subtask"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={detailSubtaskTitle}
                  onChange={(e) => setDetailSubtaskTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSubtask(detailTask.id, detailSubtaskTitle);
                    }
                  }}
                  placeholder="Add a subtask..."
                  className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => handleAddSubtask(detailTask.id, detailSubtaskTitle)}
                  disabled={!detailSubtaskTitle.trim()}
                  className="px-3.5 py-2 bg-slate-900 disabled:opacity-40 text-white font-bold text-xs rounded-xl cursor-pointer shrink-0"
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
                className={`w-full rounded-2xl border px-3.5 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-slate-800/70 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                    : 'bg-white/85 border-black/10 text-slate-700 hover:bg-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Add Quick Note</span>
              </button>
            ) : (
              <div
                className={`rounded-2xl border shadow-2xs overflow-hidden p-3.5 space-y-2.5 ${
                  isDark
                    ? 'bg-slate-800/70 border-slate-700/80'
                    : 'bg-white/90 border-black/10'
                }`}
              >
                <textarea
                  autoFocus
                  value={detailQuickNote}
                  onChange={(e) => setDetailQuickNote(e.target.value)}
                  rows={2}
                  placeholder="Write a quick note for this task..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none leading-relaxed"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingNoteInDetail(false)}
                    className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleAppendNoteInDetail}
                    disabled={!detailQuickNote.trim()}
                    className="px-3.5 py-1.5 bg-slate-900 disabled:opacity-40 text-white font-bold text-xs rounded-lg cursor-pointer"
                  >
                    Save Note
                  </button>
                </div>
              </div>
            )}
          </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* New List Modal */}
      {showNewListModal && isMounted && typeof document !== 'undefined' && createPortal(
        <div
          data-glass="backdrop"
          className="fixed inset-0 z-[99995] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xl"
        >
          <div
            data-glass="modal"
            className="w-full max-w-md bg-white/75 rounded-3xl p-6 shadow-2xl border border-white/80 space-y-4"
          >
            <h3 className="text-lg font-black text-slate-900">Create new list</h3>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">List Title</label>
              <input
                type="text"
                autoFocus
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateList();
                  }
                }}
                placeholder="e.g. Retail Orders, Inventory, Personal"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewListModal(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateList}
                disabled={!newListName.trim()}
                className="px-5 py-2 text-xs font-bold bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl shadow-xs cursor-pointer"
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
          {confirmDeleteTarget && (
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
                    <h3 className="text-base font-black text-slate-900">
                      {confirmDeleteTarget.type === 'single'
                        ? 'Delete Task Permanently?'
                        : `Delete ${confirmDeleteTarget.ids.length} Selected Tasks?`}
                    </h3>
                    <p className="text-xs text-slate-500">
                      This action requires explicit approval and cannot be undone.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 text-xs text-slate-600 leading-relaxed overflow-hidden">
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
                    className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer min-h-[42px]"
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
        className={`group relative w-full rounded-2xl p-4 sm:p-5 border transition-all duration-150 hover:shadow-md cursor-pointer flex flex-col gap-2.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)] select-none overflow-hidden ${
          isSelected ? 'ring-2 ring-blue-500 shadow-md' : ''
        }`}
      >
        {/* Top Metadata Row (Matches History Card Header Rhythm) */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${badge.className}`}
            >
              {badge.label}
            </span>
            <span
              className={`text-[12px] font-medium truncate ${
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

          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold shrink-0">
            {currentUser?.id && task.syncStatus === 'unsynced' && (
              <span
                title="Saved offline — pending cloud sync"
                className="text-red-500 flex items-center justify-center"
              >
                <CloudOff className="w-3.5 h-3.5" />
              </span>
            )}
            {task.completed ? (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Done</span>
              </span>
            ) : subtaskCount > 0 ? (
              <span
                className={`inline-flex items-center gap-1 tabular-nums ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                <ListTodo className="w-3.5 h-3.5" />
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
                <Bell className="w-3.5 h-3.5" />
              </span>
            ) : (
              <span className={isDark ? 'text-slate-400 font-semibold' : 'text-slate-500 font-semibold'}>
                Active
              </span>
            )}
          </div>
        </div>

        {/* Main Row: Checkbox + Prominent Multi-Line Wrapping Title & Readable Description */}
        <div className="flex items-start gap-2.5 min-w-0">
          {selectedTaskIds.length > 0 ? (
            <button
              type="button"
              onClick={(e) => handleToggleSelectTask(task.id, e)}
              aria-label={isSelected ? 'Deselect task' : 'Select task'}
              className={`mt-1 shrink-0 cursor-pointer transition-transform hover:scale-110 ${
                isSelected ? 'text-blue-600' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {isSelected ? (
                <CheckCircle2 className="w-4.5 h-4.5 fill-blue-600 text-white" />
              ) : (
                <Square className="w-4.5 h-4.5 bg-white/90 rounded-sm" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => handleToggleComplete(task.id, e)}
              aria-label={task.completed ? 'Mark task incomplete' : 'Mark task complete'}
              className="w-6 h-6 -ml-0.5 mt-0.5 rounded-md flex items-center justify-center shrink-0 cursor-pointer active:scale-90 transition-transform"
            >
              {task.completed ? (
                <span className="w-5 h-5 rounded-md bg-slate-900 text-white flex items-center justify-center shadow-2xs">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </span>
              ) : (
                <span className="w-5 h-5 rounded-md border-[1.75px] border-slate-500/80 bg-white/85 hover:border-slate-800 transition-colors" />
              )}
            </button>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <h4
              className={`font-extrabold text-[17px] sm:text-[18px] tracking-tight leading-snug whitespace-pre-wrap break-words ${
                task.completed
                  ? isDark
                    ? 'line-through text-slate-400'
                    : 'line-through text-slate-500'
                  : isDark
                  ? 'text-slate-100'
                  : 'text-slate-900'
              }`}
            >
              {task.title}
            </h4>

            {task.description && (
              <p
                className={`text-[14px] sm:text-[15px] leading-relaxed whitespace-pre-line line-clamp-3 break-words ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}
              >
                {formatCleanBodyText(task.description)}
              </p>
            )}
          </div>
        </div>
      </article>
    );
  }
}
