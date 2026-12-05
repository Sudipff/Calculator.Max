'use client';

import React from 'react';
import dynamic from 'next/dynamic';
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
  | 'calculator-boundary'
  | 'age'
  | 'emi'
  | 'wishlist'
  | 'currency';

const chunkPromiseMap = new Map<PreloadSectionKey, Promise<unknown>>();
const chunkLoadedSet = new Set<PreloadSectionKey>();
const resolvedComponentCache = new Map<PreloadSectionKey, React.ComponentType<any>>();
const chunkReadyListeners = new Set<(key: PreloadSectionKey) => void>();
let activeStartupPreloadController: { cancel: () => void } | null = null;

function notifyChunkReady(key: PreloadSectionKey): void {
  chunkReadyListeners.forEach((listener) => {
    try {
      listener(key);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeSectionChunkReady(
  listener: (key: PreloadSectionKey) => void
): () => void {
  chunkReadyListeners.add(listener);
  return () => {
    chunkReadyListeners.delete(listener);
  };
}

function cacheResolvedComponent(key: PreloadSectionKey, mod: unknown): void {
  if (!mod) return;
  if (key === 'calculator' && Array.isArray(mod)) {
    const calcMod = mod[0] as { default?: React.ComponentType<any> } | undefined;
    const boundaryMod = mod[1] as { default?: React.ComponentType<any> } | undefined;
    if (calcMod?.default) resolvedComponentCache.set('calculator', calcMod.default);
    if (boundaryMod?.default) resolvedComponentCache.set('calculator-boundary', boundaryMod.default);
    return;
  }
  const maybeDefault = (mod as { default?: unknown }).default ?? mod;
  if (
    typeof maybeDefault === 'function' ||
    (typeof maybeDefault === 'object' && maybeDefault !== null && '$$typeof' in maybeDefault)
  ) {
    resolvedComponentCache.set(key, maybeDefault as React.ComponentType<any>);
  }
}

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
    case 'calculator-boundary':
      return () => import('../components/CalculatorErrorBoundary');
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
      cacheResolvedComponent(typedKey, mod);
      chunkLoadedSet.add(typedKey);
      if (typedKey === 'calculator') {
        chunkLoadedSet.add('calculator-boundary');
      }
      notifyChunkReady(typedKey);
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
 * Creates a component wrapper that renders the preloaded module synchronously
 * on frame 0 when already cached in RAM (eliminating dynamic loading skeleton flash),
 * while falling back cleanly to `next/dynamic` if navigated to before preload completes.
 */
export function createPreloadedDynamic<P extends object>(
  key: PreloadSectionKey | string,
  importer: () => Promise<any>,
  LoadingFallback?: () => React.ReactNode
): React.ComponentType<P> {
  const typedKey = key as PreloadSectionKey;
  const LazyDynamic = dynamic<P>(
    () =>
      importer().then((mod) => {
        cacheResolvedComponent(typedKey, mod);
        chunkLoadedSet.add(typedKey);
        return mod;
      }),
    {
      ssr: false,
      loading: LoadingFallback,
    }
  );

  const FastPreloadedComponent: React.ComponentType<P> = (props: P) => {
    // Capture synchronously resolved component on first mount of this instance so
    // an instance never switches trees mid-flight if preload completes after mount.
    const directRef = React.useRef<React.ComponentType<P> | null | undefined>(undefined);
    if (directRef.current === undefined) {
      directRef.current =
        (resolvedComponentCache.get(typedKey) as React.ComponentType<P> | undefined) ?? null;
    }
    const DirectComponent = directRef.current;
    if (DirectComponent) {
      return React.createElement(DirectComponent, props);
    }
    return React.createElement(LazyDynamic, props);
  };
  FastPreloadedComponent.displayName = `PreloadedSection(${String(key)})`;
  return FastPreloadedComponent;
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
  onSectionReady?: (key: PreloadSectionKey) => void;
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
  'settings-subscription',
  'settings-backup',
  'settings-devices',
  'settings-currency',
  'history-preview',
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
 * Warms in-memory L1 caches from localStorage for Bill, Notes, Tasks, History,
 * Active Devices, and Settings in idle slices without blocking initial Home paint.
 */
export async function warmSecondaryLocalCaches(
  userId?: string | null,
  isCancelled?: () => boolean
): Promise<void> {
  if (typeof window === 'undefined' || isCancelled?.()) return;

  await yieldToIdleSlice(140);
  if (isCancelled?.()) return;

  await runDedupedSync(
    `local-warm:${userId || 'guest'}`,
    async () => {
      const [posMod, notesMod, historyMod, subPlansMod, backupMod, devicesMod] = await Promise.all([
        import('./posStorage').catch(() => null),
        import('./notesTasksStorage').catch(() => null),
        import('./historyStorage').catch(() => null),
        import('./subscriptionPlans').catch(() => null),
        import('./backupPermissions').catch(() => null),
        import('./activeDevicesCache').catch(() => null),
      ]);

      if (isCancelled?.()) return;

      posMod?.getLocalPosProducts(userId);
      posMod?.getLocalPosInvoices(userId);
      posMod?.getPosBusinessProfile(userId);

      await yieldToIdleSlice(100);
      if (isCancelled?.()) return;

      notesMod?.getLocalNotes(userId);
      notesMod?.getLocalTasks(userId);
      notesMod?.getLocalTaskLists(userId);
      historyMod?.getCalculationHistory(userId);
      subPlansMod?.getCachedStorageSnapshot(userId);
      subPlansMod?.getSavedPlanId(userId);
      backupMod?.getBackupPermissions(userId);
      devicesMod?.readCachedSessions(userId);
    },
    { staleMs: 20_000 }
  ).catch(() => {});
}

/**
 * Initiates aggressive, non-blocking deferred background preloading for all
 * secondary sections (History, Bill, Notes, Tasks, Settings, AND Settings subviews)
 * strictly after the primary Home screen has painted and become interactive.
 *
 * Chunk preloading (Track A) and local/cloud cache warming (Track B) execute
 * concurrently so Settings sub-view readiness never waits behind slow network calls.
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
      const jobs = slice.map(async (k) => {
        if (!chunkLoadedSet.has(k)) {
          await preloadSectionChunk(k);
        }
        if (!isCancelled() && chunkLoadedSet.has(k)) {
          ctx.onSectionReady?.(k);
        }
      });

      await Promise.allSettled(jobs);

      if (isCancelled()) return;
      if (gapMs > 0) {
        await waitMs(gapMs);
      }
      await yieldToIdleSlice(isDev ? 220 : 120);
    }
  };

  void (async () => {
    // 1. Wait until the primary Home UI has finished layout, paint, and frame settling
    await waitForHomeInteractive();
    if (isCancelled()) return;

    // 2. Yield one idle slice so immediate post-mount user gestures win over background work
    await yieldToIdleSlice(isDev ? 260 : 90);
    if (isCancelled()) return;

    // 3. Track A (Chunks: Primary Tabs -> Settings Subviews & Modals -> Calculator Tools)
    const runTrackAChunks = async () => {
      // In dev mode, serialize 1-by-1 with tiny spacing so Next.js dev compiler never saturates.
      // In production, batch rapidly across idle slices so all views + Settings subviews prime fast.
      await preloadChunkList(
        PRIMARY_SECONDARY_SECTIONS,
        isDev ? 1 : 2,
        isDev ? 80 : 25
      );
      if (isCancelled()) return;

      await yieldToIdleSlice(isDev ? 180 : 80);
      if (isCancelled()) return;

      await preloadChunkList(
        SETTINGS_AND_MODAL_CHUNKS,
        isDev ? 1 : 3,
        isDev ? 80 : 30
      );
      if (isCancelled()) return;

      await yieldToIdleSlice(isDev ? 240 : 140);
      if (isCancelled()) return;

      await preloadChunkList(
        HOME_TOOL_CHUNKS,
        isDev ? 1 : 2,
        isDev ? 100 : 40
      );
    };

    // 4. Track B (Local L1 Cache Warmup + Background Cloud Revalidation & Active Devices Preload)
    const runTrackBDataCaches = async () => {
      await warmSecondaryLocalCaches(ctx.userId, isCancelled);
      if (isCancelled()) return;

      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (ctx.userId && isOnline) {
        await yieldToIdleSlice(140);
        if (isCancelled()) return;

        const [notesMod, storageMod, backupMod, posMod, devicesMod] = await Promise.all([
          import('./notesTasksStorage').catch(() => null),
          import('./storageSyncClient').catch(() => null),
          import('./backupPermissions').catch(() => null),
          import('./posStorage').catch(() => null),
          import('./activeDevicesCache').catch(() => null),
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
          devicesMod ? devicesMod.preloadActiveDevicesCache(ctx.userId) : Promise.resolve(),
        ]);
      } else if (!isOnline) {
        const storageMod = await import('./storageSyncClient').catch(() => null);
        storageMod?.refreshLocalStorageSnapshot(ctx.userId ?? undefined);
      } else {
        const storageMod = await import('./storageSyncClient').catch(() => null);
        await storageMod?.fetchAndCacheStorageSnapshot(undefined).catch(() => {});
      }
    };

    await Promise.allSettled([runTrackAChunks(), runTrackBDataCaches()]);
  })();

  return cancel;
}
