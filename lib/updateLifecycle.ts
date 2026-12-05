'use client';

import { isDevOrPreviewHost } from './chunkRecovery';

export const UPDATE_RESTORE_SNAPSHOT_KEY = 'calcmax_post_update_restore_v1';
export const UPDATE_APPLIED_SESSION_KEY = 'calcmax_app_update_applied';

export interface PostUpdateStateSnapshot {
  version: string;
  timestamp: number;
  activeTab: string;
  posSubTab: 'pos' | 'inventory' | 'invoices' | 'reports';
  posReportRange: 'today' | '7days' | 'month' | 'all';
  currency: string;
  currencyCountryCode: string;
  unitSystem: 'metric' | 'imperial';
  theme: 'light' | 'dark';
  scrollY: number;
  cachedUserId: string | null;
}

const VALID_TABS = new Set<string>([
  'home',
  'age',
  'calculator',
  'emi',
  'wishlist',
  'discount',
  'weight',
  'unit',
  'currency',
  'quick',
  'bill',
  'notes',
  'tasks',
  'history',
  'profile',
]);

const VALID_POS_SUB_TABS = new Set<string>(['pos', 'inventory', 'invoices', 'reports']);
const VALID_POS_REPORT_RANGES = new Set<string>(['today', '7days', 'month', 'all']);

const CORE_PRELOAD_ASSETS = [
  '/',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

let inFlightCacheRefresh: Promise<void> | null = null;
let inFlightPreload: Promise<void> | null = null;
const preloadedUrlsThisSession = new Set<string>();

export function scheduleIdleTask(task: () => void, timeoutMs = 600): void {
  if (typeof window === 'undefined') return;
  const ric = (
    window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  if (typeof ric === 'function') {
    ric(task, { timeout: timeoutMs });
  } else {
    window.setTimeout(task, 16);
  }
}

/**
 * Discovers active Next.js script/style chunk URLs from the live DOM so they can be
 * preloaded into the new Service Worker cache before reload.
 */
export function collectActiveStaticBundleUrls(): string[] {
  if (typeof document === 'undefined') return [...CORE_PRELOAD_ASSETS];
  const urls = new Set<string>(CORE_PRELOAD_ASSETS);

  try {
    const nodes = document.querySelectorAll<HTMLElement>(
      'script[src*="/_next/static/"], link[href*="/_next/static/"]'
    );
    nodes.forEach((node) => {
      const raw =
        (node as HTMLScriptElement).src || (node as HTMLLinkElement).href || '';
      if (!raw) return;
      try {
        const parsed = new URL(raw, window.location.origin);
        if (
          parsed.origin === window.location.origin &&
          !parsed.pathname.includes('/webpack/') &&
          /\.(?:js|css|woff2?)$/i.test(parsed.pathname)
        ) {
          urls.add(parsed.pathname);
        }
      } catch {
        // ignore malformed URL
      }
    });
  } catch {
    // ignore DOM query error
  }

  return Array.from(urls);
}

function readCachedUserIdSafe(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('retail_calc_auth_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.id === 'string' ? parsed.id : null;
  } catch {
    return null;
  }
}

/**
 * Captures a schema-validated snapshot of user state right before an update reload.
 * Ensures post-update relaunch restores directly onto the Home screen with zero state mismatch.
 */
export function capturePreUpdateSnapshot(
  version = 'v12',
  overrides?: Partial<PostUpdateStateSnapshot>
): void {
  if (typeof window === 'undefined') return;
  try {
    const rawTheme = window.localStorage.getItem('calculator-max-theme');
    const userSetTheme =
      window.localStorage.getItem('calculator-max-user-theme-set') === 'true';
    const theme: 'light' | 'dark' =
      userSetTheme && (rawTheme === 'light' || rawTheme === 'dark') ? rawTheme : 'light';

    const currency = window.localStorage.getItem('retail-calc-currency') || '₹';
    const currencyCountryCode =
      window.localStorage.getItem('retail-calc-currency-country') || 'IN';
    const rawUnitSystem = window.localStorage.getItem('calculator-max-unit-system');
    const unitSystem: 'metric' | 'imperial' =
      rawUnitSystem === 'imperial' ? 'imperial' : 'metric';

    const snapshot: PostUpdateStateSnapshot = {
      version: overrides?.version || version,
      timestamp: Date.now(),
      activeTab:
        overrides?.activeTab && VALID_TABS.has(overrides.activeTab)
          ? overrides.activeTab
          : 'home',
      posSubTab:
        overrides?.posSubTab && VALID_POS_SUB_TABS.has(overrides.posSubTab)
          ? overrides.posSubTab
          : 'pos',
      posReportRange:
        overrides?.posReportRange && VALID_POS_REPORT_RANGES.has(overrides.posReportRange)
          ? overrides.posReportRange
          : 'today',
      currency: overrides?.currency || currency,
      currencyCountryCode: overrides?.currencyCountryCode || currencyCountryCode,
      unitSystem: overrides?.unitSystem || unitSystem,
      theme: overrides?.theme || theme,
      scrollY: typeof overrides?.scrollY === 'number' ? Math.max(0, overrides.scrollY) : 0,
      cachedUserId:
        overrides?.cachedUserId !== undefined
          ? overrides.cachedUserId
          : readCachedUserIdSafe(),
    };

    window.sessionStorage.setItem(UPDATE_RESTORE_SNAPSHOT_KEY, JSON.stringify(snapshot));
    window.sessionStorage.setItem(UPDATE_APPLIED_SESSION_KEY, snapshot.version);
  } catch {
    // Ignore sessionStorage restrictions
  }
}

/**
 * Reads and consumes the post-update state snapshot once on launch.
 * Discards snapshots older than 5 minutes to prevent stale state mismatches.
 */
export function consumePostUpdateSnapshot(): PostUpdateStateSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(UPDATE_RESTORE_SNAPSHOT_KEY);
    const appliedVer = window.sessionStorage.getItem(UPDATE_APPLIED_SESSION_KEY);
    window.sessionStorage.removeItem(UPDATE_RESTORE_SNAPSHOT_KEY);
    window.sessionStorage.removeItem(UPDATE_APPLIED_SESSION_KEY);

    if (!raw && !appliedVer) return null;

    const fallbackUnitSystem: 'metric' | 'imperial' =
      window.localStorage.getItem('calculator-max-unit-system') === 'imperial'
        ? 'imperial'
        : 'metric';

    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PostUpdateStateSnapshot>;
      const ageMs = Date.now() - (typeof parsed.timestamp === 'number' ? parsed.timestamp : 0);
      if (ageMs >= 0 && ageMs < 5 * 60 * 1000) {
        return {
          version: typeof parsed.version === 'string' ? parsed.version : appliedVer || 'v12',
          timestamp: typeof parsed.timestamp === 'number' ? parsed.timestamp : Date.now(),
          activeTab:
            typeof parsed.activeTab === 'string' && VALID_TABS.has(parsed.activeTab)
              ? parsed.activeTab
              : 'home',
          posSubTab:
            typeof parsed.posSubTab === 'string' && VALID_POS_SUB_TABS.has(parsed.posSubTab)
              ? (parsed.posSubTab as PostUpdateStateSnapshot['posSubTab'])
              : 'pos',
          posReportRange:
            typeof parsed.posReportRange === 'string' &&
            VALID_POS_REPORT_RANGES.has(parsed.posReportRange)
              ? (parsed.posReportRange as PostUpdateStateSnapshot['posReportRange'])
              : 'today',
          currency: typeof parsed.currency === 'string' ? parsed.currency : '₹',
          currencyCountryCode:
            typeof parsed.currencyCountryCode === 'string' ? parsed.currencyCountryCode : 'IN',
          unitSystem:
            parsed.unitSystem === 'imperial' || parsed.unitSystem === 'metric'
              ? parsed.unitSystem
              : fallbackUnitSystem,
          theme: parsed.theme === 'dark' ? 'dark' : 'light',
          scrollY: typeof parsed.scrollY === 'number' ? Math.max(0, parsed.scrollY) : 0,
          cachedUserId:
            typeof parsed.cachedUserId === 'string'
              ? parsed.cachedUserId
              : readCachedUserIdSafe(),
        };
      }
    }

    if (appliedVer) {
      return {
        version: appliedVer,
        timestamp: Date.now(),
        activeTab: 'home',
        posSubTab: 'pos',
        posReportRange: 'today',
        currency: window.localStorage.getItem('retail-calc-currency') || '₹',
        currencyCountryCode:
          window.localStorage.getItem('retail-calc-currency-country') || 'IN',
        unitSystem: fallbackUnitSystem,
        theme:
          window.localStorage.getItem('calculator-max-user-theme-set') === 'true' &&
          window.localStorage.getItem('calculator-max-theme') === 'dark'
            ? 'dark'
            : 'light',
        scrollY: 0,
        cachedUserId: readCachedUserIdSafe(),
      };
    }
  } catch {
    // Ignore storage read/parse errors
  }
  return null;
}

function waitForSwMessageAck(expectedType: string, timeoutMs = 2800): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timerId);
      navigator.serviceWorker.removeEventListener('message', onMsg);
      resolve();
    };
    const onMsg = (event: MessageEvent) => {
      if (event.data?.type === expectedType) {
        finish();
      }
    };
    const timerId = window.setTimeout(finish, timeoutMs);
    navigator.serviceWorker.addEventListener('message', onMsg);
  });
}

/**
 * Waits for any actively installing or waiting Service Worker update to finish installing
 * and activating before the app transitions to the main interface.
 * Resolves immediately on dev/preview hosts or when no update is in progress.
 */
export async function waitForActiveUpdateInstallation(timeoutMs = 4500): Promise<void> {
  if (typeof window === 'undefined' || isDevOrPreviewHost() || !('serviceWorker' in navigator)) {
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    let trackedWorker: ServiceWorker | null = null;
    let onWorkerStateChange: (() => void) | null = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timerId);
      navigator.serviceWorker.removeEventListener('controllerchange', finish);
      if (trackedWorker && onWorkerStateChange) {
        trackedWorker.removeEventListener('statechange', onWorkerStateChange);
      }
      resolve();
    };

    const timerId = window.setTimeout(finish, timeoutMs);

    void (async () => {
      try {
        const reg =
          (await navigator.serviceWorker.getRegistration('/')) ||
          (await navigator.serviceWorker.getRegistration());

        if (!reg) {
          finish();
          return;
        }

        const pendingWorker = reg.waiting || reg.installing;
        if (!pendingWorker) {
          finish();
          return;
        }

        trackedWorker = pendingWorker;
        navigator.serviceWorker.addEventListener('controllerchange', finish);

        onWorkerStateChange = () => {
          if (!trackedWorker) return;
          if (trackedWorker.state === 'installed') {
            try {
              trackedWorker.postMessage({ type: 'SKIP_WAITING' });
            } catch {
              // ignore
            }
          } else if (
            trackedWorker.state === 'activated' ||
            trackedWorker.state === 'redundant'
          ) {
            finish();
          }
        };

        pendingWorker.addEventListener('statechange', onWorkerStateChange);

        if (pendingWorker.state === 'installed') {
          try {
            pendingWorker.postMessage({ type: 'SKIP_WAITING' });
          } catch {
            // ignore
          }
        } else if (
          pendingWorker.state === 'activated' ||
          pendingWorker.state === 'redundant'
        ) {
          finish();
        }
      } catch {
        finish();
      }
    })();
  });
}

/**
 * Waits for web fonts and two paint frames after state updates commit so the main UI
 * is completely laid out and stable before dismissing the loading screen.
 */
export async function waitForLayoutAndFontsStability(maxFontWaitMs = 800): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  try {
    const fontsReady = (document as unknown as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
    if (fontsReady && typeof fontsReady.then === 'function') {
      await Promise.race([
        fontsReady.catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, maxFontWaitMs)),
      ]);
    }
  } catch {
    // ignore FontFaceSet errors
  }

  if (typeof window.requestAnimationFrame === 'function') {
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => resolve());
      });
    });
  }
}

/**
 * Asynchronously refreshes browser caches and removes outdated cache buckets in non-blocking
 * yielded micro-batches so the main thread never freezes during or after an update.
 * When `options.immediate` is true (e.g. during update installation), awaits SW ack directly.
 */
export async function refreshCachesAsync(
  targetDeploymentVer?: string,
  options?: { immediate?: boolean }
): Promise<void> {
  if (typeof window === 'undefined' || isDevOrPreviewHost()) return;
  if (inFlightCacheRefresh) return inFlightCacheRefresh;

  const immediate = Boolean(options?.immediate);

  inFlightCacheRefresh = (async () => {
    const bundleUrls = collectActiveStaticBundleUrls();
    let swAckPromise: Promise<void> = Promise.resolve();

    // Instruct active/waiting service worker to refresh caches asynchronously off the main thread
    if ('serviceWorker' in navigator) {
      try {
        const reg =
          (await navigator.serviceWorker.getRegistration('/')) ||
          (await navigator.serviceWorker.getRegistration());
        const targetWorker = reg?.waiting || reg?.active || navigator.serviceWorker.controller;
        if (targetWorker) {
          if (immediate) {
            swAckPromise = waitForSwMessageAck('CALCMAX_SW_CACHE_REFRESHED', 2800);
          }
          const payload = {
            type: 'REFRESH_CACHES_ASYNC',
            targetVersion: targetDeploymentVer || null,
            preloadUrls: bundleUrls,
          };
          reg?.active?.postMessage(payload);
          reg?.waiting?.postMessage(payload);
          if (
            navigator.serviceWorker.controller &&
            navigator.serviceWorker.controller !== reg?.active &&
            navigator.serviceWorker.controller !== reg?.waiting
          ) {
            navigator.serviceWorker.controller.postMessage(payload);
          }
        }
      } catch {
        // Ignore SW messaging failures
      }
    }

    const runLocalCacheCleanup = async () => {
      if (!('caches' in window)) return;
      try {
        const keys = await window.caches.keys();
        for (const key of keys) {
          const isCurrentPrefix = key.startsWith('calculator-max-pwa-v12');
          const matchesTarget =
            !targetDeploymentVer ||
            key.endsWith(targetDeploymentVer) ||
            key.endsWith(`${targetDeploymentVer}-api`);

          if (!isCurrentPrefix || !matchesTarget) {
            await window.caches.delete(key).catch(() => false);
          } else {
            const cache = await window.caches.open(key).catch(() => null);
            if (cache) {
              await Promise.allSettled([
                cache.delete('/manifest.webmanifest', { ignoreSearch: true }),
                cache.delete('/manifest.json', { ignoreSearch: true }),
              ]);
            }
          }
          await new Promise((r) => window.setTimeout(r, 0));
        }
      } catch {
        // Ignore cache inspection errors
      }
    };

    if (immediate) {
      await Promise.allSettled([runLocalCacheCleanup(), swAckPromise]);
    } else {
      await new Promise<void>((resolve) => {
        scheduleIdleTask(() => {
          void runLocalCacheCleanup().finally(resolve);
        }, 350);
      });
    }
  })().finally(() => {
    inFlightCacheRefresh = null;
  });

  return inFlightCacheRefresh;
}

/**
 * Preloads core application shell, icons, and active static chunks in the background
 * during the update process so the post-update launch renders cleanly from warm cache.
 * When `options.immediate` is true, runs immediately and waits for SW preload completion.
 */
export async function preloadResourcesInBackground(
  options?: { immediate?: boolean }
): Promise<void> {
  if (typeof window === 'undefined' || isDevOrPreviewHost()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (inFlightPreload) return inFlightPreload;

  const immediate = Boolean(options?.immediate);

  inFlightPreload = (async () => {
    const allUrls = collectActiveStaticBundleUrls();
    const urls = immediate
      ? allUrls
      : allUrls.filter((u) => !preloadedUrlsThisSession.has(u));
    if (urls.length === 0) return;

    let swPreloadAck: Promise<void> = Promise.resolve();

    // Ask Service Worker to prewarm its active cache bucket concurrently
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      try {
        if (immediate) {
          swPreloadAck = waitForSwMessageAck('CALCMAX_SW_PRELOAD_COMPLETE', 2800);
        }
        navigator.serviceWorker.controller.postMessage({
          type: 'PRELOAD_UPDATE_RESOURCES',
          urls: allUrls,
        });
      } catch {
        // Ignore SW postMessage failure
      }
    }

    const runHttpPreload = async () => {
      try {
        const batchSize = 4;
        for (let i = 0; i < urls.length; i += batchSize) {
          const slice = urls.slice(i, i + batchSize);
          await Promise.allSettled(
            slice.map(async (urlPath) => {
              const res = await fetch(urlPath, {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-cache',
                priority: immediate ? 'high' : 'low',
              } as RequestInit).catch(() => null);
              if (res && res.ok) {
                preloadedUrlsThisSession.add(urlPath);
              }
            })
          );
          await new Promise((r) => window.setTimeout(r, 0));
        }
      } catch {
        // Ignore background fetch errors
      }
    };

    if (immediate) {
      await Promise.allSettled([runHttpPreload(), swPreloadAck]);
    } else {
      await new Promise<void>((resolve) => {
        scheduleIdleTask(() => {
          void runHttpPreload().finally(resolve);
        }, 300);
      });
    }
  })().finally(() => {
    inFlightPreload = null;
  });

  return inFlightPreload;
}

/**
 * Single-flight reload guard so PwaRuntime and ProfileSettingsView never trigger
 * competing reloads or freeze the UI on controllerchange.
 */
export function triggerSingleFlightUpdateReload(version = 'v12'): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as Record<string, unknown>;
  if (win.__calcmaxReloadInFlight) {
    return false;
  }
  win.__calcmaxReloadInFlight = true;
  capturePreUpdateSnapshot(version, { activeTab: 'home', scrollY: 0 });
  window.location.reload();
  return true;
}
