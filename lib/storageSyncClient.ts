'use client';

import { createClient } from '@/utils/supabase/client';
import {
  getCalculationHistory,
  getPendingCalculationSyncCount,
  type HistoryItem,
} from '@/lib/historyStorage';
import {
  getLocalNotes,
  getLocalTasks,
  getLocalTaskLists,
  getOfflineSyncQueue,
} from '@/lib/notesTasksStorage';
import { getBackupPermissions } from '@/lib/backupPermissions';
import type { NoteItem, TaskItem, TaskList } from '@/lib/types/notes-tasks';
import {
  StorageSnapshot,
  SubscriptionPlanId,
  getCachedStorageSnapshot,
  getPlanLimitBytes,
  getSavedPlanId,
  isValidPlanId,
  markInitialCloudSyncCompleted,
  saveCachedStorageSnapshot,
} from '@/lib/subscriptionPlans';
import { invalidateCacheKey, runDedupedSync } from '@/lib/cacheFirst';

const DEFAULT_SEEDED_TASK_LIST_IDS = new Set([
  'default-my-tasks',
  'default-work',
  'default-shopping',
]);

export function measureUtf8Bytes(data: unknown): number {
  try {
    const raw = typeof data === 'string' ? data : JSON.stringify(data ?? '');
    return new TextEncoder().encode(raw).length;
  } catch {
    return 0;
  }
}

function measureCanonicalLocalUsage(uid?: string | null) {
  const localCalcs: HistoryItem[] = getCalculationHistory(uid);
  const localNotes: NoteItem[] = getLocalNotes(uid);
  const localTasks: TaskItem[] = getLocalTasks(uid);
  const localLists: TaskList[] = getLocalTaskLists(uid);

  const canonicalCalcs = localCalcs.map((c) => ({
    type: c.type || '',
    details: c.details || '',
    result: c.result || '',
  }));

  const canonicalNotes = localNotes.map((n) => ({
    id: n.id || '',
    title: n.title || '',
    content: n.content || '',
    color: n.color || 'default',
    is_pinned: Boolean(n.isPinned),
    is_checklist: Boolean(n.isChecklist),
    checklist_items: Array.isArray(n.checklistItems) ? n.checklistItems : [],
    labels: Array.isArray(n.labels) ? n.labels : [],
    reminder_at: n.reminderAt || null,
    is_emergency: Boolean(n.isEmergency),
  }));

  const flattenedTasks: Array<Record<string, unknown>> = [];
  localTasks.forEach((t) => {
    flattenedTasks.push({
      id: t.id || '',
      list_id: t.listId || null,
      parent_id: t.parentId || null,
      title: t.title || '',
      description: t.description || '',
      completed: Boolean(t.completed),
      is_starred: Boolean(t.isStarred),
      priority: t.priority || (t.isStarred ? 'high' : 'medium'),
      due_date: t.dueDate || null,
      reminder_at: t.reminderAt || null,
    });
    if (Array.isArray(t.subtasks) && t.subtasks.length > 0) {
      t.subtasks.forEach((st) => {
        flattenedTasks.push({
          id: st.id || '',
          list_id: st.listId || t.listId || null,
          parent_id: t.id,
          title: st.title || '',
          description: st.description || '',
          completed: Boolean(st.completed),
          is_starred: Boolean(st.isStarred),
          priority: st.priority || (st.isStarred ? 'high' : 'medium'),
          due_date: st.dueDate || null,
          reminder_at: st.reminderAt || null,
        });
      });
    }
  });

  const customLists =
    localTasks.length > 0
      ? localLists
          .filter((l) => l?.id && !DEFAULT_SEEDED_TASK_LIST_IDS.has(l.id))
          .map((l) => ({
            id: l.id,
            name: l.name || '',
            color: l.color || 'blue',
            is_default: Boolean(l.isDefault),
          }))
      : [];

  const calcBytes = canonicalCalcs.length > 0 ? measureUtf8Bytes(canonicalCalcs) : 0;
  const notesBytes = canonicalNotes.length > 0 ? measureUtf8Bytes(canonicalNotes) : 0;
  const tasksBytes =
    (flattenedTasks.length > 0 ? measureUtf8Bytes(flattenedTasks) : 0) +
    (customLists.length > 0 ? measureUtf8Bytes(customLists) : 0);

  return {
    localCalcs,
    localNotes,
    localTasks,
    calcBytes,
    notesBytes,
    tasksBytes,
  };
}

export function buildLocalStorageSnapshot(uid?: string | null): StorageSnapshot {
  const cached = getCachedStorageSnapshot(uid);
  const resolvedPlan: SubscriptionPlanId = cached?.planId || getSavedPlanId(uid) || 'starter';
  const limitBytes = cached?.limitBytes || getPlanLimitBytes(resolvedPlan);

  if (uid && cached) {
    return {
      ...cached,
      planId: resolvedPlan,
      limitBytes,
    };
  }

  const live = measureCanonicalLocalUsage(uid);
  return {
    planId: resolvedPlan,
    usedBytes: live.calcBytes + live.notesBytes + live.tasksBytes,
    limitBytes,
    breakdown: {
      calculationsBytes: live.calcBytes,
      notesBytes: live.notesBytes,
      tasksBytes: live.tasksBytes,
    },
    counts: {
      calculations: live.localCalcs.length,
      notes: live.localNotes.length,
      tasks: live.localTasks.length,
    },
    syncedAt: cached?.syncedAt || null,
  };
}

/**
 * Recomputes live local usage immediately after adding or deleting items
 * so freed/added storage reflects instantly in quota checks & UI cards.
 */
export function refreshLocalStorageSnapshot(uid?: string | null): StorageSnapshot {
  const cached = getCachedStorageSnapshot(uid);
  const live = measureCanonicalLocalUsage(uid);

  const resolvedPlan: SubscriptionPlanId = cached?.planId || getSavedPlanId(uid) || 'starter';
  const limitBytes = cached?.limitBytes || getPlanLimitBytes(resolvedPlan);

  const snapshot: StorageSnapshot = {
    planId: resolvedPlan,
    usedBytes: live.calcBytes + live.notesBytes + live.tasksBytes,
    limitBytes,
    breakdown: {
      calculationsBytes: live.calcBytes,
      notesBytes: live.notesBytes,
      tasksBytes: live.tasksBytes,
    },
    counts: {
      calculations: live.localCalcs.length,
      notes: live.localNotes.length,
      tasks: live.localTasks.length,
    },
    syncedAt: cached?.syncedAt || null,
  };

  saveCachedStorageSnapshot(uid, snapshot);
  invalidateCacheKey(`storage-snapshot:${uid || 'guest'}`);
  return snapshot;
}

export interface QuotaCheckResult {
  allowed: boolean;
  usedBytes: number;
  limitBytes: number;
  projectedBytes: number;
  snapshot: StorageSnapshot;
}

export function checkStorageQuotaBeforeAdd(
  uid?: string | null,
  incomingPayload?: unknown,
  freedPayload?: unknown
): QuotaCheckResult {
  const snapshot = buildLocalStorageSnapshot(uid);
  const incomingBytes = incomingPayload !== undefined ? measureUtf8Bytes(incomingPayload) : 0;
  const freedBytes = freedPayload !== undefined ? measureUtf8Bytes(freedPayload) : 0;
  const effectiveBaseBytes = Math.max(0, snapshot.usedBytes - freedBytes);
  const projectedBytes = effectiveBaseBytes + incomingBytes;
  const allowed =
    freedBytes > 0
      ? projectedBytes <= snapshot.limitBytes
      : snapshot.usedBytes < snapshot.limitBytes && projectedBytes <= snapshot.limitBytes;

  return {
    allowed,
    usedBytes: snapshot.usedBytes,
    limitBytes: snapshot.limitBytes,
    projectedBytes,
    snapshot,
  };
}

export function triggerStorageFullPopup(
  snapshot?: StorageSnapshot | null,
  uid?: string | null
): void {
  if (typeof window === 'undefined') return;
  const resolved = snapshot || buildLocalStorageSnapshot(uid);
  window.dispatchEvent(
    new CustomEvent('calcmax:storage-full', {
      detail: { snapshot: resolved },
    })
  );
}

export async function fetchAndCacheStorageSnapshot(
  uid?: string | null,
  options?: { force?: boolean }
): Promise<StorageSnapshot> {
  const scopeKey = `storage-snapshot:${uid || 'guest'}`;

  return runDedupedSync(
    scopeKey,
    async () => {
      const live = measureCanonicalLocalUsage(uid);

      let finalCalcBytes = live.calcBytes;
      let finalNotesBytes = live.notesBytes;
      let finalTasksBytes = live.tasksBytes;
      let finalCalcCount = live.localCalcs.length;
      let finalNotesCount = live.localNotes.length;
      let finalTasksCount = live.localTasks.length;
      let resolvedPlan: SubscriptionPlanId = getSavedPlanId(uid) || 'starter';
      let resolvedLimitBytes = getPlanLimitBytes(resolvedPlan);

      if (uid) {
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const headers: Record<string, string> = {};
      if (session?.access_token) {
        headers['Authorization'] = `Bearer ${session.access_token}`;
      }

      const res = await fetch('/api/storage', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });

      if (res.ok) {
        const cloudData = await res.json();
        const permissions = getBackupPermissions(uid);
        const pendingCalcCount = getPendingCalculationSyncCount(uid);
        const offlineQueue = getOfflineSyncQueue(uid);

        const hasPendingNotes =
          offlineQueue.some(
            (op) => op.type === 'upsert_note' || op.type === 'delete_note'
          ) || live.localNotes.some((n) => n.syncStatus === 'unsynced');

        const hasPendingTasks =
          offlineQueue.some(
            (op) =>
              op.type === 'upsert_task' ||
              op.type === 'delete_task' ||
              op.type === 'upsert_task_list' ||
              op.type === 'delete_task_list'
          ) || live.localTasks.some((t) => t.syncStatus === 'unsynced');

        if (permissions.calculatorHistory && pendingCalcCount === 0) {
          finalCalcBytes = Number(cloudData.breakdown?.calculationsBytes) || 0;
          finalCalcCount = Number(cloudData.counts?.calculations) || 0;
        }

        if (permissions.notes && !hasPendingNotes) {
          finalNotesBytes = Number(cloudData.breakdown?.notesBytes) || 0;
          finalNotesCount = Number(cloudData.counts?.notes) || 0;
        }

        if (permissions.tasks && !hasPendingTasks) {
          finalTasksBytes = Number(cloudData.breakdown?.tasksBytes) || 0;
          finalTasksCount = Number(cloudData.counts?.tasks) || 0;
        }

        if (
          (cloudData.hasCloudPlan && isValidPlanId(cloudData.planId)) ||
          (isValidPlanId(cloudData.planId) && cloudData.planId !== 'starter')
        ) {
          resolvedPlan = cloudData.planId;
          resolvedLimitBytes = Math.max(
            Number(cloudData.limitBytes) || 0,
            getPlanLimitBytes(resolvedPlan)
          );
        } else {
          resolvedLimitBytes = getPlanLimitBytes(resolvedPlan);
        }
      }
    } catch {
      // Offline fallback to local measurements
    }
  }

  const snapshot: StorageSnapshot = {
    planId: resolvedPlan,
    usedBytes: finalCalcBytes + finalNotesBytes + finalTasksBytes,
    limitBytes: resolvedLimitBytes,
    breakdown: {
      calculationsBytes: finalCalcBytes,
      notesBytes: finalNotesBytes,
      tasksBytes: finalTasksBytes,
    },
    counts: {
      calculations: finalCalcCount,
      notes: finalNotesCount,
      tasks: finalTasksCount,
    },
    syncedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };

      saveCachedStorageSnapshot(uid, snapshot);
      markInitialCloudSyncCompleted();
      return snapshot;
    },
    {
      force: options?.force,
      staleMs: 30_000,
      fallback: () => buildLocalStorageSnapshot(uid),
    }
  );
}
