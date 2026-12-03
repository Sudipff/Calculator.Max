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
  theme: 'light' | 'dark';
  scrollY: number;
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

function scheduleIdleTask(task: () => void, timeoutMs = 600): void {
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

/**
 * Captures a schema-validated snapshot of user state right before an update reload.
 * Defaults to restoring onto the Home screen instantly unless a safe state is explicitly requested.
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
      theme: overrides?.theme || theme,
      scrollY: typeof overrides?.scrollY === 'number' ? Math.max(0, overrides.scrollY) : 0,
    };

    window.sessionStorage.setItem(UPDATE_RESTORE_SNAPSHOT_KEY, JSON.stringify(snapshot));
    window.sessionStorage.setItem(UPDATE_APPLIED_SESSION_KEY, snapshot.version);
    document.documentElement.dataset.skipStartupSplash = 'true';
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
          theme: parsed.theme === 'dark' ? 'dark' : 'light',
          scrollY: typeof parsed.scrollY === 'number' ? Math.max(0, parsed.scrollY) : 0,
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
        theme:
          window.localStorage.getItem('calculator-max-user-theme-set') === 'true' &&
          window.localStorage.getItem('calculator-max-theme') === 'dark'
            ? 'dark'
            : 'light',
        scrollY: 0,
      };
    }
  } catch {
    // Ignore storage read/parse errors
  }
  return null;
}

/**
 * Asynchronously refreshes browser caches and removes outdated cache buckets in non-blocking
 * yielded micro-batches so the main thread never freezes during or after an update.
 */
export async function refreshCachesAsync(targetDeploymentVer?: string): Promise<void> {
  if (typeof window === 'undefined' || isDevOrPreviewHost()) return;

  const bundleUrls = collectActiveStaticBundleUrls();

  // Instruct active/waiting service worker to refresh caches asynchronously off the main thread
  if ('serviceWorker' in navigator) {
    try {
      const reg =
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.getRegistration());
      const payload = {
        type: 'REFRESH_CACHES_ASYNC',
        targetVersion: targetDeploymentVer || null,
        preloadUrls: bundleUrls,
      };
      reg?.active?.postMessage(payload);
      reg?.waiting?.postMessage(payload);
      navigator.serviceWorker.controller?.postMessage(payload);
    } catch {
      // Ignore SW messaging failures
    }
  }

  if (!('caches' in window)) return;

  await new Promise<void>((resolve) => {
    scheduleIdleTask(() => {
      void (async () => {
        try {
          const keys = await window.caches.keys();
          for (const key of keys) {
            const isCurrentPrefix = key.startsWith('calculator-max-pwa-v12');
            const matchesTarget =
              !targetDeploymentVer || key.endsWith(targetDeploymentVer);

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
            // Yield back to browser event loop between cache buckets
            await new Promise((r) => window.setTimeout(r, 0));
          }
        } catch {
          // Ignore cache inspection errors
        } finally {
          resolve();
        }
      })();
    }, 350);
  });
}

/**
 * Preloads core application shell, icons, and active static chunks in the background
 * during the update process so the post-update launch renders in 0ms from warm cache.
 */
export async function preloadResourcesInBackground(): Promise<void> {
  if (typeof window === 'undefined' || isDevOrPreviewHost()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const urls = collectActiveStaticBundleUrls();

  // Ask Service Worker to prewarm its active cache bucket concurrently
  if ('serviceWorker' in navigator) {
    try {
      navigator.serviceWorker.controller?.postMessage({
        type: 'PRELOAD_UPDATE_RESOURCES',
        urls,
      });
    } catch {
      // Ignore SW postMessage failure
    }
  }

  // Also warm the browser HTTP cache in non-blocking idle slices
  await new Promise<void>((resolve) => {
    scheduleIdleTask(() => {
      void (async () => {
        try {
          const batchSize = 4;
          for (let i = 0; i < urls.length; i += batchSize) {
            const slice = urls.slice(i, i + batchSize);
            await Promise.allSettled(
              slice.map((urlPath) =>
                fetch(urlPath, {
                  method: 'GET',
                  credentials: 'same-origin',
                  cache: 'no-cache',
                }).catch(() => null)
              )
            );
            await new Promise((r) => window.setTimeout(r, 0));
          }
        } catch {
          // Ignore background fetch errors
        } finally {
          resolve();
        }
      })();
    }, 300);
  });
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
