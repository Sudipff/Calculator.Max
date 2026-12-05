'use client';

import { runDedupedSync, scheduleBackgroundSync } from './cacheFirst';

export type PreloadSectionKey =
  | 'history'
  | 'history-preview'
  | 'bill'
  | 'notes'
  | 'tasks'
  | 'profile'
  | 'settings-devices'
  | 'settings-subscription'
  | 'settings-backup'
  | 'settings-currency'
  | 'storage-modal'
  | 'calculator'
  | 'age'
  | 'emi'
  | 'wishlist'
  | 'currency';

const chunkPromiseMap = new Map<PreloadSectionKey, Promise<unknown>>();
const chunkLoadedSet = new Set<PreloadSectionKey>();
let activeStartupPreloadController: { cancel: () => void } | null = null;

function canRunNetworkChunkPrefetch(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (navigator.onLine === false) return false;
  const conn = (
    navigator as unknown as {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (conn?.saveData) return false;
  if (conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') return false;
  return true;
}

function getChunkImporter(key: PreloadSectionKey): (() => Promise<unknown>) | null {
  switch (key) {
    case 'history':
      return () => import('../components/HistoryView');
    case 'history-preview':
      return () => import('../components/HistoryPreviewModal');
    case 'bill':
      return () => import('../components/PosBillingView');
    case 'notes':
      return () => import('../components/NotesManager/NotesView');
    case 'tasks':
      return () => import('../components/NotesManager/TasksView');
    case 'profile':
      return () => import('../components/ProfileSettingsView');
    case 'settings-devices':
      return () => import('../components/ActiveDevicesPanel');
    case 'settings-subscription':
      return () => import('../components/SubscriptionView');
    case 'settings-backup':
      return () => import('../components/BackupSettingsView');
    case 'settings-currency':
      return () => import('../components/CurrencySelectionModal');
    case 'storage-modal':
      return () => import('../components/StorageFullModal');
    case 'calculator':
      return () =>
        Promise.all([
          import('../components/ScientificCalculator'),
          import('../components/CalculatorErrorBoundary'),
        ]);
    case 'age':
      return () => import('../components/AgeCalculator');
    case 'emi':
      return () => import('../components/EmiCalculator');
    case 'wishlist':
      return () => import('../components/WishlistPlanner');
    case 'currency':
      return () => import('../components/CurrencyExchange');
    default:
      return null;
  }
}

/**
 * Single-flight chunk loader shared across background startup preloading,
 * hover/pointer prefetch triggers, and tab switches.
 */
export function preloadSectionChunk(
  key: PreloadSectionKey | string
): Promise<unknown> | null {
  if (typeof window === 'undefined') return null;
  const typedKey = key as PreloadSectionKey;
  if (chunkLoadedSet.has(typedKey)) {
    return chunkPromiseMap.get(typedKey) ?? Promise.resolve();
  }
  const existing = chunkPromiseMap.get(typedKey);
  if (existing) return existing;

  const importer = getChunkImporter(typedKey);
  if (!importer) return null;

  const promise = importer()
    .then((mod) => {
      chunkLoadedSet.add(typedKey);
      return mod;
    })
    .catch(() => {
      chunkPromiseMap.delete(typedKey);
      return null;
    });

  chunkPromiseMap.set(typedKey, promise);
  return promise;
}

export function isSectionChunkPreloaded(key: PreloadSectionKey | string): boolean {
  return chunkLoadedSet.has(key as PreloadSectionKey);
}

/**
 * Resolves only after the initial Home screen frame has committed, painted,
 * and settled through an animation-frame cycle so user interactions stay immediate.
 */
export function waitForHomeInteractive(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();

  return new Promise<void>((resolve) => {
    const afterReady = () => {
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            resolve();
          });
        });
      } else {
        window.setTimeout(resolve, 16);
      }
    };

    if (typeof document !== 'undefined' && document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', afterReady, { once: true });
    } else {
      afterReady();
    }
  });
}

function yieldToIdleSlice(timeoutMs = 250): Promise<void> {
  return new Promise<void>((resolve) => {
    scheduleBackgroundSync(resolve, timeoutMs);
  });
}

function waitMs(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export interface DeferredPreloadContext {
  userId?: string | null;
  syncHistory?: () => Promise<void>;
  onNotesLoaded?: (notes: unknown[]) => void;
  onTasksCountLoaded?: (count: number) => void;
  isCancelled?: () => boolean;
}

const PRIMARY_SECONDARY_SECTIONS: PreloadSectionKey[] = [
  'history',
  'bill',
  'notes',
  'tasks',
  'profile',
];

const SETTINGS_AND_MODAL_CHUNKS: PreloadSectionKey[] = [
  'history-preview',
  'settings-devices',
  'settings-subscription',
  'settings-backup',
  'settings-currency',
  'storage-modal',
];

const HOME_TOOL_CHUNKS: PreloadSectionKey[] = [
  'calculator',
  'age',
  'emi',
  'wishlist',
  'currency',
];

/**
 * Warms in-memory L1 caches from localStorage for Bill, Notes, Tasks, History, and Settings
 * in idle slices without blocking initial Home paint.
 */
export async function warmSecondaryLocalCaches(
  userId?: string | null,
  isCancelled?: () => boolean
): Promise<void> {
  if (typeof window === 'undefined' || isCancelled?.()) return;

  await yieldToIdleSlice(180);
  if (isCancelled?.()) return;

  await runDedupedSync(
    `local-warm:${userId || 'guest'}`,
    async () => {
      const [posMod, notesMod, historyMod, subPlansMod, backupMod] = await Promise.all([
        import('./posStorage').catch(() => null),
        import('./notesTasksStorage').catch(() => null),
        import('./historyStorage').catch(() => null),
        import('./subscriptionPlans').catch(() => null),
        import('./backupPermissions').catch(() => null),
      ]);

      if (isCancelled?.()) return;

      posMod?.getLocalPosProducts(userId);
      posMod?.getLocalPosInvoices(userId);
      posMod?.getPosBusinessProfile(userId);

      await yieldToIdleSlice(120);
      if (isCancelled?.()) return;

      notesMod?.getLocalNotes(userId);
      notesMod?.getLocalTasks(userId);
      notesMod?.getLocalTaskLists(userId);
      historyMod?.getCalculationHistory(userId);
      subPlansMod?.getCachedStorageSnapshot(userId);
      backupMod?.getBackupPermissions(userId);
    },
    { staleMs: 20_000 }
  ).catch(() => {});
}

/**
 * Initiates deferred, asynchronous background preloading for all secondary sections
 * (History, Bill, Notes, Tasks, Settings, plus subviews and calculator tools) strictly
 * after the Home screen is painted and interactive.
 */
export function startDeferredSecondaryPreload(
  ctx: DeferredPreloadContext
): () => void {
  if (typeof window === 'undefined') return () => {};

  activeStartupPreloadController?.cancel();

  let locallyCancelled = false;
  const isCancelled = () => locallyCancelled || Boolean(ctx.isCancelled?.());

  const cancel = () => {
    locallyCancelled = true;
  };
  activeStartupPreloadController = { cancel };

  const isDev = process.env.NODE_ENV !== 'production';

  const preloadChunkList = async (keys: PreloadSectionKey[], batchSize: number, gapMs: number) => {
    if (!canRunNetworkChunkPrefetch()) return;

    for (let i = 0; i < keys.length; i += batchSize) {
      if (isCancelled()) return;
      const slice = keys.slice(i, i + batchSize);
      const pending = slice
        .filter((k) => !chunkLoadedSet.has(k))
        .map((k) => preloadSectionChunk(k))
        .filter((p): p is Promise<unknown> => Boolean(p));

      if (pending.length > 0) {
        await Promise.allSettled(pending);
      }

      if (isCancelled()) return;
      if (gapMs > 0) {
        await waitMs(gapMs);
      }
      await yieldToIdleSlice(isDev ? 350 : 180);
    }
  };

  void (async () => {
    // 1. Wait until the primary Home UI has finished layout, paint, and frame settling
    await waitForHomeInteractive();
    if (isCancelled()) return;

    // 2. Yield briefly so immediate post-mount user gestures win over background work
    await yieldToIdleSlice(isDev ? 420 : 140);
    if (isCancelled()) return;

    // 3. Warm local L1 caches for History, Bill, Notes, Tasks, and Settings
    await warmSecondaryLocalCaches(ctx.userId, isCancelled);
    if (isCancelled()) return;

    // 4. Preload primary secondary section JS chunks (History, Bill, Notes, Tasks, Settings)
    // In dev mode, serialize strictly 1-by-1 so Next.js dev compiler never saturates or hits ChunkLoadError timeouts.
    // In production, fetch in tiny idle-yielded pairs for rapid zero-jank readiness.
    await preloadChunkList(
      PRIMARY_SECONDARY_SECTIONS,
      isDev ? 1 : 2,
      isDev ? 140 : 40
    );
    if (isCancelled()) return;

    // 5. Revalidate cloud/background data caches for all secondary sections asynchronously
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (ctx.userId && isOnline) {
      await yieldToIdleSlice(220);
      if (isCancelled()) return;

      const [notesMod, storageMod, backupMod, posMod] = await Promise.all([
        import('./notesTasksStorage').catch(() => null),
        import('./storageSyncClient').catch(() => null),
        import('./backupPermissions').catch(() => null),
        import('./posStorage').catch(() => null),
      ]);
      if (isCancelled()) return;

      await Promise.allSettled([
        ctx.syncHistory ? ctx.syncHistory() : Promise.resolve(),
        notesMod
          ? notesMod.fetchNotes(ctx.userId).then((freshNotes) => {
              if (!isCancelled() && Array.isArray(freshNotes)) {
                ctx.onNotesLoaded?.(freshNotes);
              }
            })
          : Promise.resolve(),
        notesMod
          ? notesMod.fetchTasks(ctx.userId).then((freshTasks) => {
              if (!isCancelled() && Array.isArray(freshTasks)) {
                ctx.onTasksCountLoaded?.(freshTasks.length);
              }
            })
          : Promise.resolve(),
        notesMod ? notesMod.fetchTaskLists(ctx.userId) : Promise.resolve(),
        storageMod ? storageMod.fetchAndCacheStorageSnapshot(ctx.userId) : Promise.resolve(),
        backupMod ? backupMod.fetchBackupPermissionsFromCloud(ctx.userId) : Promise.resolve(),
        posMod ? posMod.syncPosDataWithCloud(ctx.userId, { delta: true }) : Promise.resolve(),
      ]);
    } else if (!isOnline) {
      const storageMod = await import('./storageSyncClient').catch(() => null);
      storageMod?.refreshLocalStorageSnapshot(ctx.userId ?? undefined);
    } else {
      const storageMod = await import('./storageSyncClient').catch(() => null);
      await storageMod?.fetchAndCacheStorageSnapshot(undefined).catch(() => {});
    }

    if (isCancelled()) return;

    // 6. Lowest-priority idle preloading: Settings sub-views, modals, and secondary Home calculators
    await yieldToIdleSlice(isDev ? 500 : 250);
    await preloadChunkList(
      SETTINGS_AND_MODAL_CHUNKS,
      isDev ? 1 : 2,
      isDev ? 160 : 50
    );
    if (isCancelled()) return;

    await yieldToIdleSlice(isDev ? 500 : 300);
    await preloadChunkList(
      HOME_TOOL_CHUNKS,
      isDev ? 1 : 2,
      isDev ? 180 : 60
    );
  })();

  return cancel;
}
